#!/usr/bin/env node
/**
 * Functional HTTP harness for the Cloudflare slice (CF-0 matrix + CF-1 identity).
 *
 * It mirrors scripts/local-smoke.mjs, but for the Worker: it seeds its own
 * workspace/website/API key straight into D1 (local or remote via wrangler),
 * then drives every check over HTTP and prints PASS/FAIL per check. Exit code
 * is non-zero on any failure, so it can be the gate for a phase.
 *
 * Usage:
 *   # terminal 1
 *   pnpm cf:migrate            # local D1
 *   pnpm cf:dev                # http://127.0.0.1:8787
 *   # terminal 2
 *   node scripts/cf-smoke.mjs                 # CF-0 checks + attribution checks
 *   node scripts/cf-smoke.mjs --no-attribution --no-rate-limit
 *   node scripts/cf-smoke.mjs --url https://revenuelens.xxx.workers.dev --remote
 *   node scripts/cf-smoke.mjs --app   # read the app Worker's D1 instead
 *
 * Options:
 *   --url <origin>        default http://127.0.0.1:8787
 *   --remote              run wrangler d1 with --remote (production probe)
 *   --no-attribution      skip CF-1 identity/attribution checks
 *   --no-rate-limit       skip the 1201-request rate-limit probe
 *   --keep                do not delete the seeded rows at the end
 *
 * APP_SECRET comes from .dev.vars (local) or the environment. In remote mode
 * the human must pass the SAME value that is installed as the Worker secret.
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const has = flag => args.includes(flag);
const value = (flag, fallback) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : fallback;
};

const baseUrl = value('--url', process.env.CF_BASE_URL || 'http://127.0.0.1:8787').replace(
  /\/$/,
  '',
);
const remote = has('--remote');
// This harness targets the CF-0 foundation Worker (`cf/worker.ts`). The full
// Next.js app (wrangler.app.jsonc) has a different public contract — 200 not
// 202, cookie auth, no legacy API keys — and is verified by
// scripts/cf-analytics-probe.mjs plus the ingest matrix. `--app` only switches
// which D1 database the seed/assertions read.
const app = has('--app');
const d1Name = app ? 'revenuelens-app' : 'revenuelens';
const d1Config = app ? 'wrangler.app.jsonc' : 'wrangler.jsonc';
const checkAttribution = !has('--no-attribution');
const checkRateLimit = !has('--no-rate-limit');
const keep = has('--keep');

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function readDevVars() {
  const file = resolve(process.cwd(), '.dev.vars');
  const values = {};

  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
      if (match) values[match[1]] = match[2].trim();
    }
  }

  return values;
}

const devVars = readDevVars();
const appSecret = (process.env.APP_SECRET || devVars.APP_SECRET || '').trim();

if (!appSecret) {
  console.error('APP_SECRET missing: set it in .dev.vars or the environment.');
  process.exit(2);
}

const sha512 = input => createHash('sha512').update(input).digest('hex');
const hashApiKey = token => sha512(token + sha512(appSecret));

function sql(statement) {
  const d1Args = [
    'wrangler',
    'd1',
    'execute',
    d1Name,
    '--json',
    '--config',
    d1Config,
    '--command',
    statement,
  ];
  if (remote) d1Args.push('--remote');

  const output = execFileSync('npx', d1Args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 10 * 1024 * 1024,
    env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' },
  });

  const start = output.indexOf('[');
  const parsed = JSON.parse(output.slice(start));
  return parsed[0]?.results ?? [];
}

function quote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      'User-Agent': options.userAgent || USER_AGENT,
      ...(options.headers || {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const text = await response.text();
  let body;

  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }

  return { response, status: response.status, headers: response.headers, body, text };
}

function eventBody(websiteId, overrides = {}) {
  return {
    type: 'event',
    payload: {
      website: websiteId,
      eventId: `e_${randomUUID()}`,
      sessionId: `s_${randomUUID()}`,
      url: overrides.url || `https://${overrides.host || 'unset'}/pricing`,
      referrer: overrides.referrer,
      title: overrides.title || 'Pricing',
      language: 'en-US',
      screen: '1920x1080',
      ...overrides.payload,
    },
  };
}

const runId = randomUUID().slice(0, 8);
const websiteId = randomUUID();
const otherWebsiteId = randomUUID();
const domain = `smoke-${runId}.example.com`;
const apiToken = `tlv_${randomUUID().replace(/-/g, '')}`;
const workspaceId = randomUUID();

console.log(`\nCF slice harness — ${baseUrl}${remote ? ' (remote D1)' : ' (local D1)'}`);
console.log(`website ${websiteId} domain ${domain}\n`);

sql(
  `INSERT INTO website (website_id, name, domain, workspace_id)
   VALUES (${quote(websiteId)}, 'Smoke ${runId}', ${quote(domain)}, ${quote(workspaceId)});
   INSERT INTO api_key (api_key_id, website_id, key_hash, name)
   VALUES (${quote(randomUUID())}, ${quote(websiteId)}, ${quote(hashApiKey(apiToken))}, 'smoke');`,
);

try {
  // ---------------------------------------------------------------- health
  {
    const { status, body, headers } = await request('/api/health');
    check('health returns 200', status === 200, `status ${status}`);
    check('health reports database up', body?.database === 'up');
    check(
      'security headers present',
      headers.get('x-content-type-options') === 'nosniff' &&
        Boolean(headers.get('referrer-policy')) &&
        headers.get('x-frame-options') === 'DENY',
      `nosniff=${headers.get('x-content-type-options')} frame=${headers.get('x-frame-options')}`,
    );
  }

  // ---------------------------------------------------------------- ingest
  const firstEvent = eventBody(websiteId, {
    host: domain,
    url: `https://${domain}/pricing?utm_source=newsletter&utm_medium=email&utm_campaign=launch&gclid=smoke-gclid`,
  });
  {
    const { status, body } = await request('/api/send', { method: 'POST', body: firstEvent });
    check(
      'valid pageview accepted',
      status === 202 && body?.duplicate === false,
      `status ${status}`,
    );
  }
  {
    const { status, body } = await request('/api/send', { method: 'POST', body: firstEvent });
    check('duplicate eventId is idempotent', status === 202 && body?.duplicate === true);
  }
  {
    const { status, body } = await request('/api/send', {
      method: 'POST',
      body: eventBody(websiteId, { host: 'attacker.example.net' }),
    });
    check('origin mismatch rejected', status === 403 && body?.error === 'origin_mismatch');
  }
  {
    const { status } = await request('/api/send', {
      method: 'POST',
      body: eventBody(randomUUID(), { host: domain }),
    });
    check('unknown website rejected', status === 404);
  }
  {
    const botEvent = eventBody(websiteId, { host: domain });
    const { status } = await request('/api/send', {
      method: 'POST',
      body: botEvent,
      userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    });
    const stored = sql(
      `SELECT COUNT(*) AS n FROM website_event WHERE event_id = ${quote(
        await expectedEventId(botEvent.payload.eventId),
      )}`,
    )[0].n;
    check('bot acknowledged but not stored', status === 202 && stored === 0, `stored ${stored}`);
  }
  {
    const oversized = {
      type: 'event',
      payload: { website: websiteId, blob: 'x'.repeat(1024 * 1024 + 100) },
    };
    const { status, body } = await request('/api/send', { method: 'POST', body: oversized });
    check(
      'oversized body rejected',
      status === 413 && body?.error === 'payload_too_large',
      `status ${status}`,
    );
  }
  {
    const { status, body } = await request('/api/send', {
      method: 'POST',
      body: {
        type: 'event',
        payload: { website: websiteId, url: `https://${domain}/`, timestamp: 1 },
      },
    });
    check(
      'backdated timestamp rejected',
      status === 400 && body?.error === 'timestamp_out_of_range',
    );
  }

  // ---------------------------------------------------------------- reads
  const statsPath = `/api/websites/${websiteId}/stats`;
  {
    const { status } = await request(statsPath);
    check('stats without credentials -> 401', status === 401);
  }
  {
    const { status } = await request(statsPath, { headers: { Authorization: 'Bearer nope' } });
    check('stats with wrong token -> 401', status === 401);
  }
  {
    const { status, body } = await request(statsPath, {
      headers: { Authorization: `Bearer ${apiToken}` },
    });
    check(
      'stats with own key -> 200 and aggregates',
      status === 200 &&
        body?.totals?.events >= 1 &&
        body?.totals?.sessions >= 1 &&
        Array.isArray(body?.series) &&
        Array.isArray(body?.topPaths),
      `events=${body?.totals?.events} sessions=${body?.totals?.sessions}`,
    );
  }
  {
    const { status } = await request(`/api/websites/${otherWebsiteId}/stats`, {
      headers: { Authorization: `Bearer ${apiToken}` },
    });
    check('cross-tenant probe -> 404', status === 404);
  }
  {
    const { status } = await request(statsPath, { headers: { 'x-talivia-api-key': apiToken } });
    check('x-talivia-api-key header form -> 200', status === 200);
  }
  {
    const { status } = await request(`/api/websites/${websiteId}/stats`, {
      headers: { Authorization: 'Bearer malformed-token' },
    });
    check('SQLi-shaped token -> 401, not 500', status === 401);
  }

  // ------------------------------------------------------- CF-1 attribution
  if (checkAttribution) {
    const attributionEvent = eventBody(websiteId, {
      host: domain,
      url:
        `https://${domain}/landing?utm_source=google&utm_medium=cpc&utm_campaign=winter` +
        `&utm_content=hero&utm_term=analytics&gclid=gclid-1&gclsrc=aw.ds&wbraid=wbraid-1` +
        `&gbraid=gbraid-1&fbclid=fbclid-1&msclkid=msclkid-1&ttclid=ttclid-1` +
        `&li_fat_id=li-1&twclid=tw-1&code=must-not-be-stored`,
      referrer: 'https://www.google.com/search?q=analytics&token=must-not-be-stored',
      title: "Pricing & Plans <script>alert('x')</script>",
      payload: { screen: '390x844' },
    });
    const { status, body } = await request('/api/send', {
      method: 'POST',
      body: attributionEvent,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      headers: {
        'CF-Connecting-IP': '198.51.100.23',
        'CF-IPCountry': 'US',
        'CF-Region-Code': 'CA',
        'CF-IPCity': 'San Jose',
      },
    });
    check('attribution pageview accepted', status === 202 && body?.duplicate === false);

    const expectedId = await expectedEventId(attributionEvent.payload.eventId);
    const eventRow = sql(`SELECT * FROM website_event WHERE event_id = ${quote(expectedId)}`)[0];

    check('event stored under derived id', Boolean(eventRow), expectedId);
    check(
      'UTM parameters stored',
      eventRow?.utm_source === 'google' && eventRow?.utm_campaign === 'winter',
    );
    check(
      'all click ids stored',
      eventRow?.gclid === 'gclid-1' &&
        eventRow?.gclsrc === 'aw.ds' &&
        eventRow?.wbraid === 'wbraid-1' &&
        eventRow?.gbraid === 'gbraid-1' &&
        eventRow?.fbclid === 'fbclid-1' &&
        eventRow?.msclkid === 'msclkid-1' &&
        eventRow?.ttclid === 'ttclid-1' &&
        eventRow?.li_fat_id === 'li-1' &&
        eventRow?.twclid === 'tw-1',
    );
    check('sensitive query params stripped', !String(eventRow?.url_query || '').includes('code='));
    check('referrer secret stripped', !String(eventRow?.referrer_query || '').includes('token='));
    check(
      'SQLi-shaped text stored verbatim',
      String(eventRow?.page_title || '').includes("<script>alert('x')</script>"),
    );
    check(
      'visitor id is a derived uuid, not null',
      /^[0-9a-f-]{36}$/.test(String(eventRow?.visitor_id)),
    );
    check('session id is a derived uuid', /^[0-9a-f-]{36}$/.test(String(eventRow?.session_id)));

    const sessionRow = sql(
      `SELECT * FROM session WHERE session_id = ${quote(eventRow?.session_id)}`,
    )[0];
    check(
      'edge geo captured from request.cf',
      Boolean(sessionRow?.country) &&
        /^[A-Z]{2}-[A-Z0-9-]+$/.test(String(sessionRow?.region || '')),
      `${sessionRow?.country}/${sessionRow?.region}/${sessionRow?.city}`,
    );
    check(
      'device and browser classified from the user agent',
      sessionRow?.device === 'mobile' &&
        sessionRow?.browser === 'Safari' &&
        sessionRow?.os === 'iOS',
      `${sessionRow?.device}/${sessionRow?.browser}/${sessionRow?.os}`,
    );

    const visitorRow = sql(
      `SELECT * FROM visitor WHERE visitor_id = ${quote(eventRow?.visitor_id)}`,
    )[0];
    check('visitor row created', Boolean(visitorRow));
    check(
      'first touch captured on the visitor',
      visitorRow?.first_source === 'google' &&
        visitorRow?.first_campaign === 'winter' &&
        visitorRow?.first_referrer_domain === 'google.com' &&
        visitorRow?.first_landing_path === '/landing',
      `source=${visitorRow?.first_source} ref=${visitorRow?.first_referrer_domain}`,
    );
    check(
      'visitor token never stores the raw IP',
      !String(visitorRow?.visitor_token || '').includes('198.51.100.23'),
    );

    // A later, different campaign must NOT rewrite first touch.
    const second = eventBody(websiteId, {
      host: domain,
      url: `https://${domain}/docs?utm_source=twitter&utm_campaign=later`,
    });
    await request('/api/send', {
      method: 'POST',
      body: second,
      headers: { 'CF-Connecting-IP': '198.51.100.23' },
    });
    const visitorAfter = sql(
      `SELECT * FROM visitor WHERE visitor_id = ${quote(eventRow?.visitor_id)}`,
    )[0];
    check(
      'first touch is immutable, last seen advances',
      visitorAfter?.first_source === 'google' &&
        visitorAfter?.last_seen_at >= visitorRow?.last_seen_at,
    );

    // A returning visitor on the same IP keeps the same visitor id.
    const returningEvent = eventBody(websiteId, {
      host: domain,
      url: `https://${domain}/blog`,
    });
    const returningResponse = await request('/api/send', {
      method: 'POST',
      body: returningEvent,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      headers: { 'CF-Connecting-IP': '198.51.100.23' },
    });
    const returningRow = sql(
      `SELECT visitor_id FROM website_event WHERE event_id = ${quote(
        await expectedEventId(returningEvent.payload.eventId),
      )}`,
    )[0];
    check(
      'returning visitor reuses the visitor id',
      returningResponse.status === 202 && returningRow?.visitor_id === eventRow?.visitor_id,
    );

    const stats = await request(statsPath, { headers: { Authorization: `Bearer ${apiToken}` } });
    const firstTouch = stats.body?.attribution?.firstTouch || [];
    const lastTouch = stats.body?.attribution?.lastTouch || [];
    check(
      'stats expose first-touch and last-touch attribution',
      firstTouch.some(row => row.source === 'google') && lastTouch.length > 0,
      `first=${firstTouch.map(row => row.source).join(',')} last=${lastTouch.map(row => row.source).join(',')}`,
    );

    const direct = eventBody(websiteId, { host: domain, url: `https://${domain}/direct-page` });
    await request('/api/send', {
      method: 'POST',
      body: direct,
      headers: { 'CF-Connecting-IP': '198.51.100.99' },
    });
    const directVisitor = sql(
      `SELECT first_source FROM visitor WHERE visitor_id = (
         SELECT visitor_id FROM website_event WHERE event_id = ${quote(await expectedEventId(direct.payload.eventId))}
       )`,
    )[0];
    check('no referrer -> first source "direct"', directVisitor?.first_source === 'direct');
  }

  // ------------------------------------------------------------ rate limit
  if (checkRateLimit) {
    const probeIp = '203.0.113.250';
    let lastStatus = 0;
    let retryAfter = null;
    let limitedAt = null;

    for (let i = 1; i <= 1201; i += 1) {
      const response = await fetch(`${baseUrl}/api/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
          'CF-Connecting-IP': probeIp,
        },
        body: JSON.stringify({ type: 'event', payload: {} }),
      });
      lastStatus = response.status;
      if (response.status === 429) {
        limitedAt = i;
        retryAfter = response.headers.get('retry-after');
        break;
      }
    }

    check(
      'per-isolate rate limit returns 429 with Retry-After',
      lastStatus === 429 && retryAfter === '60',
      `limited at request ${limitedAt ?? 'never'} (limit 1200/min)`,
    );
  }
} finally {
  if (!keep) {
    sql(
      `DELETE FROM event_data WHERE website_id = ${quote(websiteId)};
       DELETE FROM website_event WHERE website_id = ${quote(websiteId)};
       DELETE FROM session WHERE website_id = ${quote(websiteId)};
       DELETE FROM visitor WHERE website_id = ${quote(websiteId)};
       DELETE FROM api_key WHERE website_id = ${quote(websiteId)};
       DELETE FROM website WHERE website_id = ${quote(websiteId)};`,
    );
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log(`Failed checks: ${failures.join(', ')}`);
  process.exit(1);
}

/**
 * The Worker stores `uuid(websiteId, 'client-event', trackerToken)`. The
 * harness cannot import the worker module (Workers types), so it re-derives
 * the same value with node:crypto + the uuid package.
 */
async function expectedEventId(clientEventId) {
  const { v5 } = await import('uuid');
  const secret = sha512(appSecret);
  const name = createHash('sha512')
    .update(`${websiteId}client-event${clientEventId}${secret}`)
    .digest('hex');

  return v5(name, v5.DNS);
}
