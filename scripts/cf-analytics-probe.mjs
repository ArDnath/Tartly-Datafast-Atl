#!/usr/bin/env node
/**
 * Analytics probe for the Workers + D1 runtime (CF-3).
 *
 * Seeds a deterministic dataset, then calls every analytics endpoint the
 * dashboard and the reports UI use, and prints one line per check. A failure
 * here is not a rendering bug: it is a query the D1 dialect cannot answer, and
 * the point of the matrix is to name it.
 *
 * Usage:
 *   node scripts/cf-analytics-probe.mjs --seed        # seed, then probe
 *   node scripts/cf-analytics-probe.mjs               # probe only
 *   node scripts/cf-analytics-probe.mjs --base=http://127.0.0.1:8790
 */

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const base = (args.find(arg => arg.startsWith('--base=')) || '--base=http://127.0.0.1:8790')
  .split('=')[1]
  .replace(/\/$/, '');
const seed = args.includes('--seed');
// `--remote` seeds the deployed D1 (production probe) instead of the local one.
const remote = args.includes('--remote');
const username = process.env.PROBE_USER || 'probe@example.com';
const password = process.env.PROBE_PASSWORD || 'Sup3rSecret!pass';

const DAY = 86_400_000;
const now = Date.now();
const startAt = now - 7 * DAY;

const jar = new Map();
let passed = 0;
const failures = [];

function line(ok, label, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`  PASS  ${label}`);
  } else {
    failures.push(`${label}${detail ? ` — ${detail}` : ''}`);
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function request(path, options = {}) {
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(jar.size > 0 ? { cookie: cookieHeader() } : {}),
      ...(options.headers || {}),
    },
  });

  for (const raw of response.headers.getSetCookie()) {
    const [pair] = raw.split(';');
    const separator = pair.indexOf('=');
    jar.set(pair.slice(0, separator), pair.slice(separator + 1));
  }

  const text = await response.text();
  let body = text;

  try {
    body = JSON.parse(text);
  } catch {
    // HTML error pages stay as text so the failure message is useful.
  }

  return { status: response.status, body };
}

function cookieHeader() {
  return [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
}

function sqlString(value) {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replaceAll("'", "''")}'`;
}

function buildSeed(websiteId) {
  const statements = [];
  const iso = ms => new Date(ms).toISOString().replace('Z', '+00:00');

  for (let day = 0; day < 7; day += 1) {
    for (let index = 0; index < 4; index += 1) {
      const sessionId = randomUUID();
      const visitorId = randomUUID();
      const at = now - day * DAY - index * 900_000;
      const paid = index % 2 === 0;
      const country = paid ? 'US' : 'DE';
      const browser = paid ? 'Chrome' : 'Firefox';
      const os = paid ? 'Mac OS' : 'Linux';
      const device = index === 3 ? 'mobile' : 'desktop';

      statements.push(
        `INSERT INTO session (session_id, website_id, visitor_id, browser, os, device, screen, language, country, region, city, distinct_id, created_at) VALUES (${sqlString(sessionId)}, ${sqlString(websiteId)}, ${sqlString(visitorId)}, ${sqlString(browser)}, ${sqlString(os)}, ${sqlString(device)}, '1920x1080', 'en-US', ${sqlString(country)}, ${sqlString(paid ? 'California' : 'Berlin')}, ${sqlString(paid ? 'San Francisco' : 'Berlin')}, ${sqlString(`probe-${index}`)}, ${sqlString(iso(at))});`,
      );

      const pages = ['/', '/pricing', '/docs'];
      for (let page = 0; page < pages.length; page += 1) {
        statements.push(
          `INSERT INTO website_event (event_id, website_id, visitor_id, session_id, created_at, url_path, url_query, utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer_path, referrer_query, referrer_domain, page_title, gclid, event_type, event_name, tag, hostname) VALUES (${sqlString(randomUUID())}, ${sqlString(websiteId)}, ${sqlString(visitorId)}, ${sqlString(sessionId)}, ${sqlString(iso(at + page * 60_000))}, ${sqlString(pages[page])}, ${sqlString(paid ? 'utm_source=google&utm_medium=cpc' : 'utm_source=newsletter&utm_medium=email')}, ${sqlString(paid ? 'google' : 'newsletter')}, ${sqlString(paid ? 'cpc' : 'email')}, ${sqlString(paid ? 'launch' : 'weekly')}, ${sqlString('header')}, ${sqlString('analytics')}, ${sqlString('/')}, ${sqlString('')}, ${sqlString(paid ? 'google.com' : 'news.ycombinator.com')}, ${sqlString('Probe title')}, ${sqlString(paid ? 'probe-gclid' : '')}, 1, NULL, NULL, ${sqlString(`probe-${day}.example.com`)});`,
        );
      }

      statements.push(
        `INSERT INTO website_event (event_id, website_id, visitor_id, session_id, created_at, url_path, url_query, referrer_domain, page_title, event_type, event_name, tag, hostname) VALUES (${sqlString(randomUUID())}, ${sqlString(websiteId)}, ${sqlString(visitorId)}, ${sqlString(sessionId)}, ${sqlString(iso(at + 240_000))}, '/pricing', '', ${sqlString(paid ? 'google.com' : 'news.ycombinator.com')}, 'Probe title', 2, 'signup', ${sqlString(`plan-${index}`)}, ${sqlString(`probe-${day}.example.com`)});`,
      );

      statements.push(
        `INSERT INTO website_event (event_id, website_id, visitor_id, session_id, created_at, url_path, url_query, referrer_domain, page_title, event_type, lcp, inp, cls, fcp, ttfb, hostname) VALUES (${sqlString(randomUUID())}, ${sqlString(websiteId)}, ${sqlString(visitorId)}, ${sqlString(sessionId)}, ${sqlString(iso(at + 300_000))}, '/pricing', '', ${sqlString(paid ? 'google.com' : 'news.ycombinator.com')}, 'Probe title', 5, ${1200 + index * 700}, ${120 + index * 60}, ${0.05 + index * 0.04}, ${900 + index * 300}, ${200 + index * 120}, ${sqlString(`probe-${day}.example.com`)});`,
      );
    }
  }

  return statements.join('\n');
}

function applySeed(sql) {
  const dir = mkdtempSync(join(tmpdir(), 'cf-probe-'));
  const file = join(dir, 'seed.sql');
  writeFileSync(file, sql);

  execFileSync(
    'pnpm',
    [
      'exec',
      'wrangler',
      'd1',
      'execute',
      'revenuelens-app',
      ...(remote ? ['--remote'] : ['--local']),
      '--config',
      'wrangler.app.jsonc',
      '--file',
      file,
      '--yes',
    ],
    { stdio: 'pipe' },
  );
}

async function main() {
  console.log(`\nAnalytics probe — ${base}\n`);

  let login = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

  if (login.status !== 200) {
    // A fresh local D1 has no account yet. Registering keeps the probe
    // self-contained; an existing account simply logs in above.
    const registered = await request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });

    if (registered.status !== 200) {
      console.error(
        `login failed: ${login.status} ${JSON.stringify(login.body).slice(0, 200)}; register: ${registered.status} ${JSON.stringify(registered.body).slice(0, 200)}`,
      );
      process.exit(1);
    }

    login = registered;
  }

  const websites = await request('/api/me/websites');
  let websiteId = websites.body?.data?.[0]?.id || websites.body?.[0]?.id;

  if (!websiteId) {
    // A fresh account has no workspace. Onboarding creates the invisible
    // workspace and the first website in one call, which is also what the
    // product does for a new customer.
    const created = await request('/api/onboarding/website', {
      method: 'POST',
      body: JSON.stringify({ domain: 'probe.example.com' }),
    });
    websiteId = created.body?.website?.id || created.body?.id;
  }

  if (!websiteId) {
    console.error(`no website: ${JSON.stringify(websites.body).slice(0, 300)}`);
    process.exit(1);
  }

  console.log(`website ${websiteId}\n`);

  if (seed) {
    applySeed(buildSeed(websiteId));
    console.log('seeded 7 days × 4 sessions\n');
  }

  const range = `startAt=${startAt}&endAt=${now}&unit=day&timezone=UTC&pageSize=25`;

  const gets = [
    ['stats', `/api/websites/${websiteId}/stats?${range}`],
    ['daterange', `/api/websites/${websiteId}/daterange`],
    ['active', `/api/websites/${websiteId}/active`],
    ['values', `/api/websites/${websiteId}/values?type=path&${range}`],
    ['metrics', `/api/websites/${websiteId}/metrics?${range}&type=path`],
    ['metrics/expanded', `/api/websites/${websiteId}/metrics/expanded?${range}&type=path`],
    ['pageviews', `/api/websites/${websiteId}/pageviews?${range}`],
    ['events', `/api/websites/${websiteId}/events?${range}`],
    ['events/stats', `/api/websites/${websiteId}/events/stats?${range}`],
    ['events/series', `/api/websites/${websiteId}/events/series?${range}`],
    ['sessions', `/api/websites/${websiteId}/sessions?${range}`],
    ['sessions/stats', `/api/websites/${websiteId}/sessions/stats?${range}`],
    ['sessions/weekly', `/api/websites/${websiteId}/sessions/weekly?${range}`],
    ['session-data/values', `/api/websites/${websiteId}/session-data/values?${range}`],
    ['session-data/properties', `/api/websites/${websiteId}/session-data/properties?${range}`],
    ['dashboard-breakdown', `/api/websites/${websiteId}/dashboard-breakdown?type=channel&${range}`],
    ['event-data/stats', `/api/websites/${websiteId}/event-data/stats?${range}`],
    [
      'event-data/values',
      `/api/websites/${websiteId}/event-data/values?${range}&event=signup&propertyName=plan`,
    ],
    ['event-data/events', `/api/websites/${websiteId}/event-data/events?${range}`],
    ['event-data/fields', `/api/websites/${websiteId}/event-data/fields?${range}`],
    ['replays', `/api/websites/${websiteId}/replays?${range}`],
    ['revenue/sessions', `/api/websites/${websiteId}/revenue/sessions?${range}&currency=USD`],
    ['revenue-attribution', `/api/websites/${websiteId}/revenue-attribution?${range}`],
    [
      'revenue-attribution/diagnostics',
      `/api/websites/${websiteId}/revenue-attribution/diagnostics?${range}`,
    ],
    [
      'revenue-attribution/journey',
      `/api/websites/${websiteId}/revenue-attribution/journey?${range}`,
    ],
    ['revenue-attribution/setup', `/api/websites/${websiteId}/revenue-attribution/setup`],
    ['realtime', `/api/realtime/${websiteId}`],
  ];

  for (const [label, path] of gets) {
    const { status, body } = await request(path);
    // A setup workspace (no paid plan) is correctly refused replay/journey
    // reads. That is the plan gate working, not a query failure.
    const planGated = status === 403 && body?.error?.code === 'plan_feature_required';
    line(
      status === 200 || planGated,
      `GET ${label}`,
      planGated ? 'plan-gated (expected)' : `status ${status} ${brief(body)}`,
    );
  }

  const reports = [
    [
      'breakdown',
      { type: 'breakdown', parameters: { startDate: startAt, endDate: now, fields: ['path'] } },
    ],
    ['utm', { type: 'utm', parameters: { startDate: startAt, endDate: now } }],
    [
      'goal',
      {
        type: 'goal',
        parameters: { startDate: startAt, endDate: now, type: 'event', value: 'signup' },
      },
    ],
    [
      'funnel',
      {
        type: 'funnel',
        parameters: {
          startDate: startAt,
          endDate: now,
          window: 60,
          steps: [
            { type: 'path', value: '/' },
            { type: 'path', value: '/pricing' },
          ],
        },
      },
    ],
    [
      'journey',
      {
        type: 'journey',
        parameters: { startDate: startAt, endDate: now, steps: 3 },
      },
    ],
    [
      'retention',
      { type: 'retention', parameters: { startDate: startAt, endDate: now, timezone: 'UTC' } },
    ],
    [
      'performance',
      {
        type: 'performance',
        parameters: { startDate: startAt, endDate: now, unit: 'day', timezone: 'UTC' },
      },
    ],
    [
      'revenue',
      {
        type: 'revenue',
        parameters: {
          startDate: startAt,
          endDate: now,
          unit: 'day',
          timezone: 'UTC',
          currency: 'USD',
        },
      },
    ],
    [
      'attribution',
      {
        type: 'attribution',
        parameters: {
          startDate: startAt,
          endDate: now,
          model: 'last-click',
          type: 'path',
          step: '/',
          currency: 'USD',
        },
      },
    ],
  ];

  for (const [type, payload] of reports) {
    const { status, body } = await request(`/api/reports/${type}`, {
      method: 'POST',
      body: JSON.stringify({ websiteId, filters: {}, ...payload }),
    });
    const planGated = status === 403 && body?.error?.code === 'plan_feature_required';
    line(
      status === 200 || planGated,
      `POST reports/${type}`,
      planGated ? 'plan-gated (expected)' : `status ${status} ${brief(body)}`,
    );
  }

  console.log(`\n${passed} passed, ${failures.length} failed\n`);

  if (failures.length > 0) {
    console.log('Failures:');
    for (const failure of failures) console.log(`  - ${failure}`);
    process.exit(1);
  }
}

function brief(body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return text.length > 180 ? `${text.slice(0, 180)}…` : text;
}

await main();
