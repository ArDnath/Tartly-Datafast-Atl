/**
 * Cloudflare slice — phases CF-0 and CF-1.
 *
 * Tracker ingest -> D1 -> tenant-scoped read, now with visitor identity,
 * first/last-touch attribution, UTM/click-id capture, edge geo (`request.cf`)
 * and an optional queued write path.
 *
 * It is still NOT the full application. The full Next.js app moves onto this
 * Worker in phase CF-2 by switching `main` in wrangler.jsonc to
 * `.open-next/worker.js`; these routes are re-homed into the OpenNext request
 * pipeline then. Until then this entry point exists so the Cloudflare data
 * layer can be built and proven without waiting for the whole app to be ported
 * (strangler pattern).
 *
 * Contracts matched from the existing product (verified in the Node code):
 *   - request body  : { type, payload }              src/tracker/index.js:623
 *   - response body : { cache, disabled, duplicate }  src/tracker/index.js:633+
 *   - id tokens     : tracker sends `e_<uuid>` / `s_<uuid>` tokens, NOT uuids.
 *                     Stored ids are derived exactly like the Node collector:
 *                     uuid(websiteId, 'client-event'|'visitor'|'session', token)
 *                     (src/features/analytics/lib/{event-id,tracking-identity}.ts)
 *   - event types   : EVENT_TYPE in src/lib/constants.ts
 */

import type { D1Database, ExportedHandler, MessageBatch, Queue } from '@cloudflare/workers-types';
import { firstTouchSource, isOwnedHostname, parseAttribution } from './lib/attribution';
import { clientLocation, getBrowser, getDevice, getOs, type RequestCf } from './lib/geo';
import {
  clientEventId,
  deriveSessionToken,
  deriveVisitorToken,
  trackingSessionId,
  trackingVisitorId,
  truncateToken,
} from './lib/identity';
import { type IngestEvent, eventExists, readStats, writeEvent } from './lib/store';

export interface Env {
  DB: D1Database;
  /** Signs/derives credential hashes. Must equal APP_SECRET in .env. */
  APP_SECRET: string;
  /** Public origin of this deployment, used to build absolute URLs. */
  APP_URL?: string;
  /** 'day' | 'week' | 'month' — matches SALT_ROTATION on the Node side. */
  SALT_ROTATION?: string;
  /** Set to "true" to ignore edge geo headers (local testing). */
  SKIP_LOCATION_HEADERS?: string;
  /** 'direct' (default) or 'queued'. Chosen by measurement in CF-1. */
  INGEST_MODE?: string;
  /** Emit x-d1-rows-written on ingest responses. Local verification only. */
  INGEST_DEBUG?: string;
  /** Replaces Kafka for the ingest buffer. */
  EVENT_QUEUE?: Queue<IngestEvent>;
}

/** Body cap parity with the Node collector (src/lib/request.ts:1 MB). */
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_EVENT_FUTURE_MS = 5 * 60 * 1000;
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
  title?: unknown;
  screen?: unknown;
  language?: unknown;
  tag?: unknown;
  name?: unknown;
  timestamp?: unknown;
}

/** In-isolate fixed window. Documented limitation: per-isolate, not global.
 *  Global enforcement belongs at the Cloudflare edge (WAF rate-limiting rules)
 *  and is tracked in docs/architecture/CLOUDFLARE_MIGRATION.md §4. */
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

export function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

function asTrimmedString(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length > 0 ? value.slice(0, max) : null;
}

function opaqueToken(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? truncateToken(value) : null;
}

export function hostnameMatchesSite(hostname: string | null, siteDomain: string | null): boolean {
  if (!hostname || !siteDomain) return true; // no domain configured -> cannot enforce
  const site = siteDomain.toLowerCase().replace(/^www\./, '');
  const host = hostname.toLowerCase().replace(/^www\./, '');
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
    'Access-Control-Allow-Headers':
      'Content-Type, x-talivia-cache, x-talivia-api-key, Authorization',
    'Access-Control-Max-Age': '86400',
  };
}

/**
 * Read a text body with a hard byte cap, including chunked requests that carry
 * no Content-Length (the Node collector does the same in readRequestBody).
 */
export async function readTextWithLimit(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    return null;
  }

  if (!request.body) return '';

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(bytes);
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
        version: 'cf-1.0.0',
      },
      200,
    );
  } catch {
    return json({ ok: false, service: 'revenuelens-cloudflare', database: 'down' }, 503);
  }
}

function debugHeaders(env: Env, rows: { written: number; read: number }): Record<string, string> {
  if (env.INGEST_DEBUG !== '1') return {};
  return {
    'x-d1-rows-written': String(rows.written),
    'x-d1-rows-read': String(rows.read),
  };
}

/**
 * POST /api/send — tracker ingest.
 *
 * Direct mode writes visitor+session+event in one `db.batch()` (one round trip;
 * D1 is single-threaded per database). Queued mode enqueues the fully computed
 * row and the consumer performs the same batch, which trades latency for write
 * batching — the choice is made by measurement, not assumption (see
 * docs/architecture/CLOUDFLARE_MIGRATION.md §7).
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

  const raw = await readTextWithLimit(request, MAX_BODY_BYTES);
  if (raw === null) {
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
  if (!isUuid(websiteId)) {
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

  const attribution = parseAttribution(
    url,
    typeof payload.referrer === 'string' ? payload.referrer : null,
  );

  if (!hostnameMatchesSite(attribution.hostname, site.domain)) {
    return json({ error: 'origin_mismatch' }, 403, corsHeaders(request));
  }

  // A public collector must not accept arbitrarily old or future events:
  // backdating distorts reports and can burn another tenant's usage window.
  const timestamp = typeof payload.timestamp === 'number' ? payload.timestamp : null;
  const occurredAt = timestamp !== null ? timestamp * 1000 : now;
  if (occurredAt < now - MAX_EVENT_AGE_MS || occurredAt > now + MAX_EVENT_FUTURE_MS) {
    return json({ error: 'timestamp_out_of_range' }, 400, corsHeaders(request));
  }

  const appSecret = env.APP_SECRET;
  if (!appSecret) {
    return json({ error: 'server_misconfigured' }, 500, corsHeaders(request));
  }

  // --- identity (same derivation as the Node collector)
  const visitorToken = await deriveVisitorToken({
    websiteId,
    ip,
    userAgent,
    saltRotation: env.SALT_ROTATION || 'month',
    occurredAt,
    appSecret,
  });
  const sessionToken =
    opaqueToken(payload.sessionId) ?? (await deriveSessionToken(visitorToken, occurredAt));

  const visitorId = await trackingVisitorId(websiteId, visitorToken, appSecret);
  const sessionId = await trackingSessionId(websiteId, sessionToken, appSecret);

  const eventId = opaqueToken(payload.eventId)
    ? await clientEventId(websiteId, truncateToken(payload.eventId as string), appSecret)
    : crypto.randomUUID();

  if (await eventExists(env.DB, eventId)) {
    return json({ cache: '', disabled: false, duplicate: true }, 202, corsHeaders(request));
  }

  // --- geo/device: request.cf first, provider headers second
  const cf = (request as Request & { cf?: RequestCf }).cf;
  const location = clientLocation({
    cf,
    headers: request.headers,
    skipHeaders: env.SKIP_LOCATION_HEADERS === 'true',
  });

  // Referrers on the site's own domain are internal navigation, not acquisition.
  const ownedReferrer = isOwnedHostname(attribution.referrerDomain, [attribution.hostname]);
  const eventType = payload.name != null ? EVENT_TYPE.customEvent : EVENT_TYPE.pageView;
  const firstSource = firstTouchSource({
    utmSource: attribution.utmSource,
    referrerDomain: attribution.referrerDomain,
    siteHostname: attribution.hostname,
  });

  const event: IngestEvent = {
    eventId,
    websiteId,
    sessionId,
    visitorId,
    visitorToken,
    createdAt: occurredAt,

    urlPath: attribution.path,
    urlQuery: attribution.query,
    referrerPath: ownedReferrer ? '' : attribution.referrerPath,
    referrerQuery: ownedReferrer ? '' : attribution.referrerQuery,
    referrerDomain: ownedReferrer ? '' : attribution.referrerDomain,
    pageTitle: asTrimmedString(payload.title, 500),
    hostname: attribution.hostname,
    eventType,
    eventName: asTrimmedString(payload.name, 50),
    tag: asTrimmedString(payload.tag, 50),

    utmSource: attribution.utmSource,
    utmMedium: attribution.utmMedium,
    utmCampaign: attribution.utmCampaign,
    utmContent: attribution.utmContent,
    utmTerm: attribution.utmTerm,
    gclid: attribution.gclid,
    gclsrc: attribution.gclsrc,
    wbraid: attribution.wbraid,
    gbraid: attribution.gbraid,
    fbclid: attribution.fbclid,
    msclkid: attribution.msclkid,
    ttclid: attribution.ttclid,
    lifatid: attribution.lifatid,
    twclid: attribution.twclid,

    browser: getBrowser(userAgent),
    os: getOs(userAgent),
    device: getDevice(userAgent, typeof payload.screen === 'string' ? payload.screen : ''),
    screen: asTrimmedString(payload.screen, 11),
    language: asTrimmedString(payload.language, 35),
    country: asTrimmedString(location?.country, 2),
    region: asTrimmedString(location?.region, 20),
    city: asTrimmedString(location?.city, 50),

    captureFirstTouch: eventType === EVENT_TYPE.pageView,
    firstTouch: {
      source: firstSource,
      medium: attribution.utmMedium,
      campaign: attribution.utmCampaign,
      referrerDomain: ownedReferrer ? null : attribution.referrerDomain || null,
      referrerPath: ownedReferrer ? null : attribution.referrerPath || null,
      referrerQuery: ownedReferrer ? null : attribution.referrerQuery || null,
      landingPath: attribution.path || '/',
    },
  };

  if (env.INGEST_MODE === 'queued' && env.EVENT_QUEUE) {
    await env.EVENT_QUEUE.send(event);
    return json({ cache: '', disabled: false, duplicate: false }, 202, corsHeaders(request));
  }

  const result = await writeEvent(env.DB, event);

  return json({ cache: '', disabled: false, duplicate: result.duplicate }, 202, {
    ...corsHeaders(request),
    ...debugHeaders(env, { written: result.rowsWritten, read: result.rowsRead }),
  });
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
  const body = await readStats(env.DB, apiKey.website_id, since);

  return json(body, 200);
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

  /** Queue consumer: the same write path used by direct mode. */
  async queue(batch: MessageBatch<IngestEvent>, env: Env): Promise<void> {
    for (const message of batch.messages) {
      try {
        const result = await writeEvent(env.DB, message.body);
        console.log('cf.queue.write', {
          eventId: message.body.eventId,
          websiteId: message.body.websiteId,
          duplicate: result.duplicate,
          rowsWritten: result.rowsWritten,
          rowsRead: result.rowsRead,
        });
        message.ack();
      } catch (error) {
        console.error('cf.queue.write_failed', {
          websiteId: message.body?.websiteId,
          message: error instanceof Error ? error.message : String(error),
        });
        message.retry();
      }
    }
  },
} satisfies ExportedHandler<Env, IngestEvent>;
