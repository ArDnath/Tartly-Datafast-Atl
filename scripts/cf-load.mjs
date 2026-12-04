#!/usr/bin/env node
/**
 * Ingest load + D1 write-cost probe for the Cloudflare slice.
 *
 * Two numbers matter for this migration and neither is guessable:
 *   - latency percentiles (p50/p95/p99) of `POST /api/send`
 *   - `meta.rows_written` per event, because D1 bills writes, not requests
 *
 * Direct mode reads the Worker's `x-d1-rows-written` header (enabled by
 * INGEST_DEBUG=1 in .dev.vars; never set in production). Queued mode cannot
 * return a per-request number, so it reports the durable table-row delta and
 * the Worker's queue log instead. Both modes report observable row counts, so
 * `rows_written` (which includes index writes) and `rows_stored` (table rows)
 * are not confused.
 *
 * Usage:
 *   # terminal 1
 *   pnpm cf:migrate && pnpm cf:dev                       # direct mode
 *   pnpm cf:dev --var INGEST_MODE:queued                 # queued mode
 *   # terminal 2
 *   node scripts/cf-load.mjs --events 500 --concurrency 10
 *   node scripts/cf-load.mjs --url https://... --remote --events 200
 *
 * The run seeds and then deletes its own website, so it needs wrangler D1
 * access (`--local` by default, `--remote` for a deployed database).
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
const mode = value('--mode', process.env.INGEST_MODE || 'direct');
const total = Number(value('--events', 500));
const concurrency = Number(value('--concurrency', 10));
const remote = has('--remote');
const keep = has('--keep');
// The app Worker (wrangler.app.jsonc) accepts legacy websites with no
// workspace and answers 200; the CF-0 slice answers 202 and needs a workspace.
const app = has('--app');
const d1Name = app ? 'revenuelens-app' : 'revenuelens';
const d1Config = app ? 'wrangler.app.jsonc' : 'wrangler.jsonc';
const acceptedStatuses = app ? [200] : [202];

if (!Number.isInteger(total) || total < 1 || !Number.isInteger(concurrency) || concurrency < 1) {
  console.error('--events and --concurrency must be positive integers.');
  process.exit(2);
}

const devVars = {};
const devVarsFile = resolve(process.cwd(), '.dev.vars');
if (existsSync(devVarsFile)) {
  for (const line of readFileSync(devVarsFile, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (match) devVars[match[1]] = match[2].trim();
  }
}

const appSecret = (process.env.APP_SECRET || devVars.APP_SECRET || '').trim();
if (!appSecret) {
  console.error('APP_SECRET missing: set it in .dev.vars or the environment.');
  process.exit(2);
}

const sha512 = value => createHash('sha512').update(value).digest('hex');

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
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' },
  });

  return JSON.parse(output.slice(output.indexOf('[')))[0]?.results ?? [];
}

const quote = value => `'${String(value).replace(/'/g, "''")}'`;

const websiteId = randomUUID();
const domain = `load-${randomUUID().slice(0, 8)}.example.com`;
const apiKey = `tlv_${randomUUID().replace(/-/g, '')}`;

sql(
  `INSERT INTO website (website_id, name, domain, workspace_id)
   VALUES (${quote(websiteId)}, 'Load probe', ${quote(domain)}, ${app ? 'NULL' : quote(randomUUID())});
   INSERT INTO api_key (api_key_id, website_id, key_hash, name)
   VALUES (${quote(randomUUID())}, ${quote(websiteId)}, ${quote(sha512(apiKey + sha512(appSecret)))}, 'load');`,
);

function makeEvent(index) {
  const visitor = index % 50;
  const session = Math.floor(index / 10);
  return {
    body: {
      type: 'event',
      payload: {
        website: websiteId,
        eventId: `e_${randomUUID()}`,
        sessionId: `s_load_${session}`,
        url: `https://${domain}/load/${index % 20}?utm_source=load&utm_campaign=probe`,
        referrer: 'https://www.google.com/',
        title: `Load probe ${index}`,
        language: 'en-US',
        screen: '1920x1080',
      },
    },
    headers: {
      'Content-Type': 'application/json',
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'CF-Connecting-IP': `198.51.100.${visitor + 1}`,
    },
  };
}

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

async function sendOne(index) {
  const { body, headers } = makeEvent(index);
  const started = performance.now();
  try {
    const response = await fetch(`${baseUrl}/api/send`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      latency: performance.now() - started,
      rowsWritten: Number(response.headers.get('x-d1-rows-written') || 0),
      rowsRead: Number(response.headers.get('x-d1-rows-read') || 0),
      body: text,
    };
  } catch (error) {
    return {
      status: 0,
      latency: performance.now() - started,
      rowsWritten: 0,
      rowsRead: 0,
      body: error instanceof Error ? error.message : String(error),
    };
  }
}

async function waitForRows(expected, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  let count = 0;
  while (Date.now() < deadline) {
    count = sql(`SELECT COUNT(*) AS n FROM website_event WHERE website_id = ${quote(websiteId)}`)[0]
      .n;
    if (count >= expected) return count;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  return count;
}

async function run() {
  console.log(`\nCF load probe — ${baseUrl} (${remote ? 'remote' : 'local'} D1, ${mode} mode)`);
  console.log(`website ${websiteId} · ${total} events · concurrency ${concurrency}\n`);

  const results = [];
  let next = 0;

  const startedAt = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < total) {
        const index = next;
        next += 1;
        results.push(await sendOne(index));
      }
    }),
  );
  const wallMs = performance.now() - startedAt;

  const latencies = results.filter(result => result.status > 0).map(result => result.latency);
  const accepted = results.filter(result => acceptedStatuses.includes(result.status)).length;
  const rateLimited = results.filter(result => result.status === 429).length;
  const errors = results.filter(
    result => !acceptedStatuses.includes(result.status) && result.status !== 429,
  ).length;

  if (mode === 'queued') {
    const stored = await waitForRows(total);
    console.log(`queue drained to ${stored}/${total} stored events`);
  }

  const [eventCount, sessionCount, visitorCount] = ['website_event', 'session', 'visitor'].map(
    table => sql(`SELECT COUNT(*) AS n FROM ${table} WHERE website_id = ${quote(websiteId)}`)[0].n,
  );

  const rowsWritten = results.reduce((sum, result) => sum + result.rowsWritten, 0);
  const rowsRead = results.reduce((sum, result) => sum + result.rowsRead, 0);

  console.log(`accepted ${accepted} · rate-limited ${rateLimited} · errors ${errors}`);
  console.log(
    `wall ${Math.round(wallMs)} ms · throughput ${(results.length / (wallMs / 1000)).toFixed(1)} req/s`,
  );
  console.log(
    `latency p50 ${percentile(latencies, 50).toFixed(1)} ms · p95 ${percentile(
      latencies,
      95,
    ).toFixed(1)} ms · p99 ${percentile(latencies, 99).toFixed(1)} ms`,
  );
  console.log(
    `rows_written(total) ${rowsWritten} · per accepted event ${
      accepted ? (rowsWritten / accepted).toFixed(2) : 'n/a'
    } · rows_read(total) ${rowsRead}`,
  );
  console.log(
    `stored rows: website_event ${eventCount} · session ${sessionCount} · visitor ${visitorCount}`,
  );
  console.log(
    `observable rows per event: ${((eventCount + sessionCount + visitorCount) / Math.max(eventCount, 1)).toFixed(2)}`,
  );

  sql(
    `DELETE FROM event_data WHERE website_id = ${quote(websiteId)};` +
      (keep
        ? ''
        : ` DELETE FROM website_event WHERE website_id = ${quote(websiteId)};
            DELETE FROM session WHERE website_id = ${quote(websiteId)};
            DELETE FROM visitor WHERE website_id = ${quote(websiteId)};
            DELETE FROM api_key WHERE website_id = ${quote(websiteId)};
            DELETE FROM website WHERE website_id = ${quote(websiteId)};`),
  );

  if (errors > 0 || accepted !== total) {
    process.exitCode = 1;
  }
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
