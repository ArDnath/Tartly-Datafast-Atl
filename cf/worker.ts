/**
 * Cloudflare foundation slice — phase CF-0.
 *
 * This is the first vertical slice of the "everything on Cloudflare" migration:
 * tracker ingest -> D1 -> aggregate read, proven end to end on local workerd.
 *
 * It is deliberately NOT the full application. The full Next.js app moves onto
 * this Worker in phase CF-2 by switching `main` in wrangler.jsonc to
 * `.open-next/worker.js`; at that point this file's routes are re-homed into
 * the OpenNext request pipeline. Until then this entry point exists so the
 * Cloudflare data layer can be built and proven without waiting for the whole
 * 264k-LOC app to be ported (strangler pattern).
 *
 * Contracts matched from the existing product (do not drift from these):
 *   - request body  : { type, payload }            (src/tracker/index.js:623)
 *   - response body : { cache, disabled, duplicate } (src/tracker/index.js:633+)
 *   - health        : { ok, service, database, version } (docs/ENVIRONMENT.md §5)
 *   - event types   : EVENT_TYPE in src/lib/constants.ts
 */

import type { D1Database, ExportedHandler } from '@cloudflare/workers-types';

export interface Env {
  DB: D1Database;
  /** Signs/derives credential hashes. Must equal APP_SECRET in .env. */
  APP_SECRET: string;
  /** Public origin of this deployment, used to build absolute URLs. */
  APP_URL?: string;
}

const MAX_BODY_BYTES = 8 * 1024;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 1200; // matches src/features/analytics/server/send/handler.ts:219

const EVENT_TYPE = {
  pageView: 1,
  customEvent: 2,
} as const;

/** Coarse bot filter. The full `isbot` set is ported in CF-2; this is the hot-path guard. */
const BOT_RE =
  /\b(bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|monitoring|pingdom|uptime)\b|googlebot|bingbot|yandex|baidu|applebot|gptbot|claudebot|anthropic-ai|bytespider|duckduckbot|semrush|ahrefs/i;

interface TrackerPayload {
  website?: unknown;
  sessionId?: unknown;
  eventId?: unknown;
  url?: unknown;
  referrer?: unknown;
  hostname?: unknown;
  title?: unknown;
  screen?: unknown;
  language?: unknown;
  tag?: unknown;
  name?: unknown;
}

/** In-isolate fixed window. Documented limitation: per-isolate, not global.
 *  Global enforcement belongs at the Cloudflare edge (WAF rate-limiting rules)
 *  and is tracked in docs/architecture/CLOUDFLARE_MIGRATION.md. */
const buckets = new Map<string, { count: number; resetAt: number }>();

function rateLimited(key: string, now: number): boolean {
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  existing.count += 1;
  return existing.count > RATE_LIMIT_MAX;
}

const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

const asTrimmedString = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.length > 0 ? value.slice(0, max) : null;

/** Split a URL into path/query/referrer parts without ever throwing. */
function splitUrl(raw: unknown): { path: string; query: string | null } {
  if (typeof raw !== 'string' || raw.length === 0) return { path: '/', query: null };
  try {
    const url = new URL(raw, 'https://placeholder.invalid');
    return {
      path: (url.pathname || '/').slice(0, 500),
      query: (url.search || '').slice(0, 500) || null,
    };
  } catch {
    return { path: '/', query: null };
  }
}

function hostnameOf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    return new URL(raw, 'https://placeholder.invalid').hostname.slice(0, 100) || null;
  } catch {
    return null;
  }
}

/**
 * Always-on origin binding: an event whose URL host is not the site's domain
 * (or a subdomain of it) is rejected. This is the control recommended by
 * docs/architecture/MINILYTICS_BACKEND_COMPARISON.md §6 item 1 — it prevents
 * cross-site event poisoning when a website id is public.
 */
function hostnameMatchesSite(hostname: string | null, siteDomain: string | null): boolean {
  if (!hostname || !siteDomain) return true; // no domain configured -> cannot enforce
  const site = siteDomain.toLowerCase().replace(/^www\./, '');
  const host = hostname.toLowerCase();
  return host === site || host.endsWith(`.${site}`);
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

function securityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'DENY');
  return new Response(response.body, { status: response.status, headers });
}

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin');
  return {
    // The tracker is loaded cross-origin from customer sites; this matches the
    // Access-Control-Allow-Origin: * already set for /api/send in next.config.ts.
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS, GET',
    'Access-Control-Allow-Headers': 'Content-Type, x-talivia-cache, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

/** GET /api/health — same shape as the existing readiness probe. */
async function health(env: Env): Promise<Response> {
  try {
    await env.DB.prepare('SELECT 1 AS ok').first();
    return json(
      {
        ok: true,
        service: 'revenuelens-cloudflare',
        database: 'up',
        version: 'cf-foundation-0.1.0',
      },
      200,
    );
  } catch {
    return json({ ok: false, service: 'revenuelens-cloudflare', database: 'down' }, 503);
  }
}

interface StoredEvent {
  duplicate: boolean;
  cache: string;
}

/**
 * POST /api/send — tracker ingest.
 *
 * Write path is a single `db.batch()`: one D1 round trip for the whole event.
 * D1 is single-threaded per database, so minimising per-request round trips is
 * the primary throughput lever (developers.cloudflare.com/d1/platform/limits).
 */
async function ingest(request: Request, env: Env): Promise<Response> {
  const now = Date.now();
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown';

  if (rateLimited(`send:${ip}`, now)) {
    return json({ error: 'rate_limited' }, 429, { 'Retry-After': '60', ...corsHeaders(request) });
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return json({ error: 'payload_too_large' }, 413, corsHeaders(request));
  }

  let body: { type?: unknown; payload?: TrackerPayload };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return json({ error: 'invalid_json' }, 400, corsHeaders(request));
  }

  if (body.type !== 'event' || typeof body.payload !== 'object' || body.payload === null) {
    return json({ error: 'unsupported_type' }, 400, corsHeaders(request));
  }

  const payload = body.payload;

  const userAgent = request.headers.get('User-Agent') ?? '';
  if (!userAgent || BOT_RE.test(userAgent)) {
    // Bots are acknowledged, not rejected: the tracker only reads `disabled`.
    return json({ cache: '', disabled: false, duplicate: false }, 202, corsHeaders(request));
  }

  const websiteId = payload.website;
  const sessionId = payload.sessionId;
  const eventId = payload.eventId;
  if (!isUuid(websiteId) || !isUuid(sessionId) || !isUuid(eventId)) {
    return json({ error: 'invalid_identifiers' }, 400, corsHeaders(request));
  }

  // --- authorization anchor: resolve the site, reject unknown/deleted tenants
  const site = await env.DB.prepare(
    'SELECT website_id, domain FROM website WHERE website_id = ?1 AND deleted_at IS NULL',
  )
    .bind(websiteId)
    .first<{ website_id: string; domain: string | null }>();

  if (!site) {
    return json({ disabled: true, error: 'unknown_website' }, 404, corsHeaders(request));
  }

  const url = typeof payload.url === 'string' ? payload.url.slice(0, 2000) : null;
  if (!url) {
    return json({ error: 'missing_url' }, 400, corsHeaders(request));
  }

  const urlHostname = hostnameOf(url);
  if (!hostnameMatchesSite(urlHostname, site.domain)) {
    return json({ error: 'origin_mismatch' }, 403, corsHeaders(request));
  }

  const { path, query } = splitUrl(url);
  const referrer = asTrimmedString(payload.referrer, 2000);
  const referrerHostname = referrer ? hostnameOf(referrer) : null;
  const referrerParts = referrer ? splitUrl(referrer) : { path: '', query: null };

  const cf = (request as Request & { cf?: Record<string, string> }).cf ?? {};
  const eventType = payload.name != null ? EVENT_TYPE.customEvent : EVENT_TYPE.pageView;

  const event = {
    event_id: eventId,
    website_id: websiteId,
    session_id: sessionId,
    visitor_id: null, // visitor identity derivation is ported in CF-1
    created_at: now,
    url_path: path,
    url_query: query,
    referrer_path: referrer ? referrerParts.path : null,
    referrer_query: referrer ? referrerParts.query : null,
    referrer_domain: referrerHostname,
    page_title: asTrimmedString(payload.title, 500),
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
    utm_content: null,
    utm_term: null,
    event_type: eventType,
    event_name: asTrimmedString(payload.name, 50),
    tag: asTrimmedString(payload.tag, 50),
    hostname: urlHostname,
    gclid: null,
    fbclid: null,
    msclkid: null,
    ttclid: null,
  };

  // Idempotency: event_id is the primary key, so a retried beacon cannot
  // double-count. Probe first so we can answer `duplicate` honestly.
  const alreadyThere = await env.DB.prepare('SELECT 1 AS x FROM website_event WHERE event_id = ?1')
    .bind(eventId)
    .first();
  if (alreadyThere) {
    return json({ cache: '', disabled: false, duplicate: true }, 202, corsHeaders(request));
  }

  const session = await env.DB.prepare(
    'SELECT 1 AS x FROM session WHERE session_id = ?1 AND website_id = ?2',
  )
    .bind(sessionId, websiteId)
    .first();

  const statements = [
    env.DB.prepare(
      `INSERT INTO session (session_id, website_id, visitor_id, browser, os, device, screen, language,
                            country, region, city, distinct_id, created_at)
       VALUES (?1, ?2, NULL, NULL, NULL, NULL, ?3, ?4, ?5, ?6, ?7, NULL, ?8)
       ON CONFLICT (session_id) DO NOTHING`,
    ).bind(
      sessionId,
      websiteId,
      asTrimmedString(payload.screen, 11),
      asTrimmedString(payload.language, 35),
      asTrimmedString(cf.country, 2),
      asTrimmedString(cf.region, 20),
      asTrimmedString(cf.city, 50),
      now,
    ),
    env.DB.prepare(
      `INSERT INTO website_event (event_id, website_id, session_id, visitor_id, created_at, url_path, url_query,
                                  referrer_path, referrer_query, referrer_domain, page_title, utm_source, utm_medium,
                                  utm_campaign, utm_content, utm_term, event_type, event_name, tag, hostname,
                                  gclid, fbclid, msclkid, ttclid)
       VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24)
       ON CONFLICT (event_id) DO NOTHING`,
    ).bind(
      event.event_id,
      event.website_id,
      event.session_id,
      event.visitor_id,
      event.created_at,
      event.url_path,
      event.url_query,
      event.referrer_path,
      event.referrer_query,
      event.referrer_domain,
      event.page_title,
      event.utm_source,
      event.utm_medium,
      event.utm_campaign,
      event.utm_content,
      event.utm_term,
      event.event_type,
      event.event_name,
      event.tag,
      event.hostname,
      event.gclid,
      event.fbclid,
      event.msclkid,
      event.ttclid,
    ),
  ];

  // session creation and event insert in ONE round trip
  await env.DB.batch(statements);

  const result: StoredEvent = { duplicate: false, cache: '' };
  void session;
  return json(
    { cache: result.cache, disabled: false, duplicate: result.duplicate },
    202,
    corsHeaders(request),
  );
}

/** Same digests as src/lib/crypto.ts so Node-minted keys verify on Workers. */
async function sha512Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** hashApiKey(value) = hash(value, secret()) = sha512(value + sha512(APP_SECRET)). */
async function hashApiKey(value: string, appSecret: string): Promise<string> {
  const secret = await sha512Hex(appSecret);
  return sha512Hex(value + secret);
}

function getApiKeyToken(request: Request): string | null {
  return (
    request.headers.get('x-talivia-api-key') ||
    request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  );
}

/**
 * GET /api/websites/:websiteId/stats — tenant-scoped aggregate read.
 *
 * Authorization is object-scoped, not global: the website that gets read is
 * taken from the API key, and a URL website id that disagrees with the key is
 * answered 404 so the endpoint cannot be used to probe for other tenants'
 * site ids.
 */
async function stats(request: Request, env: Env, websiteIdFromUrl: string): Promise<Response> {
  if (!isUuid(websiteIdFromUrl)) return json({ error: 'invalid_website_id' }, 400);

  const token = getApiKeyToken(request);
  if (!token) return json({ error: 'unauthorized' }, 401);

  const keyHash = await hashApiKey(token, env.APP_SECRET);

  const apiKey = await env.DB.prepare(
    'SELECT api_key_id, website_id FROM api_key WHERE key_hash = ?1 AND revoked_at IS NULL',
  )
    .bind(keyHash)
    .first<{ api_key_id: string; website_id: string }>();

  if (!apiKey) return json({ error: 'unauthorized' }, 401);

  // The site we serve comes from the credential, never from the caller.
  if (apiKey.website_id !== websiteIdFromUrl) {
    // 404 (not 403) so a wrong id is indistinguishable from a non-existent one.
    return json({ error: 'not_found' }, 404);
  }

  const site = await env.DB.prepare(
    'SELECT website_id FROM website WHERE website_id = ?1 AND deleted_at IS NULL',
  )
    .bind(apiKey.website_id)
    .first<{ website_id: string }>();

  if (!site) return json({ error: 'not_found' }, 404);

  const since = Date.now() - 7 * 24 * 60 * 60 * 1000;

  // Tenant scoping is IN the SQL: website_id is a bound parameter, never
  // derived from user input, and never omitted.
  const [totals, byDay, topPaths] = await env.DB.batch([
    env.DB.prepare(
      `SELECT
         COUNT(*) AS events,
         COUNT(DISTINCT session_id) AS sessions,
         COUNT(DISTINCT visitor_id) AS visitors
       FROM website_event
       WHERE website_id = ?1 AND created_at >= ?2`,
    ).bind(apiKey.website_id, since),
    env.DB.prepare(
      `SELECT (created_at / 86400000) AS day, COUNT(*) AS events
       FROM website_event
       WHERE website_id = ?1 AND created_at >= ?2
       GROUP BY day
       ORDER BY day ASC`,
    ).bind(apiKey.website_id, since),
    env.DB.prepare(
      `SELECT url_path AS path, COUNT(*) AS events
       FROM website_event
       WHERE website_id = ?1 AND created_at >= ?2
       GROUP BY url_path
       ORDER BY events DESC
       LIMIT 50`,
    ).bind(apiKey.website_id, since),
  ]);

  const totalRow = totals.results[0] as { events: number; sessions: number; visitors: number };

  return json(
    {
      websiteId: apiKey.website_id,
      range: { from: since, to: Date.now() },
      totals: {
        events: totalRow.events ?? 0,
        sessions: totalRow.sessions ?? 0,
        visitors: totalRow.visitors ?? 0,
      },
      series: byDay.results,
      topPaths: topPaths.results,
    },
    200,
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    let response: Response;

    if (request.method === 'GET' && url.pathname === '/api/health') {
      response = await health(env);
    } else if (request.method === 'POST' && url.pathname === '/api/send') {
      response = await ingest(request, env);
    } else {
      const match = url.pathname.match(/^\/api\/websites\/([^/]+)\/stats$/);
      if (request.method === 'GET' && match?.[1]) {
        response = await stats(request, env, match[1]);
      } else {
        response = json({ error: 'not_found' }, 404);
      }
    }

    return securityHeaders(response);
  },
} satisfies ExportedHandler<Env>;
