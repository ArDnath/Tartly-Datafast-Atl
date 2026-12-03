/**
 * D1 persistence for the ingest + read slice.
 *
 * Every statement is tenant-scoped by a bound `website_id`; there is no path
 * that interpolates caller input into SQL. The write path is one `db.batch()`
 * so the whole event costs one round trip to a single-threaded database
 * (D1 limits: https://developers.cloudflare.com/d1/platform/limits/, read
 * 2026-12-02).
 */

import type { D1Database, D1Result } from '@cloudflare/workers-types';

export interface IngestEvent {
  eventId: string;
  websiteId: string;
  sessionId: string;
  visitorId: string;
  visitorToken: string;
  createdAt: number;

  urlPath: string;
  urlQuery: string;
  referrerPath: string;
  referrerQuery: string;
  referrerDomain: string;
  pageTitle: string | null;
  hostname: string;
  eventType: number;
  eventName: string | null;
  tag: string | null;

  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  gclid: string | null;
  gclsrc: string | null;
  wbraid: string | null;
  gbraid: string | null;
  fbclid: string | null;
  msclkid: string | null;
  ttclid: string | null;
  lifatid: string | null;
  twclid: string | null;

  browser: string | null;
  os: string | null;
  device: string | null;
  screen: string | null;
  language: string | null;
  country: string | null;
  region: string | null;
  city: string | null;

  /** First-touch fields are only captured on a page view. */
  captureFirstTouch: boolean;
  firstTouch: {
    source: string | null;
    medium: string | null;
    campaign: string | null;
    referrerDomain: string | null;
    referrerPath: string | null;
    referrerQuery: string | null;
    landingPath: string | null;
  };
}

export interface WriteResult {
  duplicate: boolean;
  rowsWritten: number;
  rowsRead: number;
}

/**
 * Timestamps are stored as ISO-8601 text, because that is the representation
 * Prisma's D1 adapter reads and writes for `DateTime` columns. The same table is
 * queried by the ingest slice and by the Prisma-backed application, so both must
 * agree: an epoch-millisecond integer written here would read back as a string
 * to Prisma, and a range filter would compare a number against a string.
 *
 * The generated migration defaults `created_at` to
 * `strftime('%Y-%m-%dT%H:%M:%fZ','now')`, which produces exactly this format, so
 * database-defaulted and application-written values sort together as text.
 */
/**
 * The one timestamp representation in D1.
 *
 * Prisma's D1 adapter binds a `Date` as `…+00:00`, not `…Z`. Since timestamps
 * are stored as text and compared with `between`, a database that mixes the two
 * forms orders equal instants inconsistently (`'Z' > '+'`). One form, everywhere.
 */
export function toIsoTimestamp(ms: number): string {
  return new Date(ms).toISOString().replace('Z', '+00:00');
}

function sumMeta(results: D1Result<unknown>[], key: 'rows_written' | 'rows_read'): number {
  return results.reduce((total, result) => total + (result.meta?.[key] ?? 0), 0);
}

/**
 * Insert the visitor if new; otherwise refresh last-seen and fill first-touch
 * fields only while they are still empty.
 *
 * This is `upsertVisitorContext()` + `getFirstTouchUpdate()` from
 * `src/features/payments/server/queries/attribution.ts`, expressed as one
 * statement so the hot path does not read-then-write:
 *   - `getFirstTouchUpdate` returns `{}` when the visitor already has a
 *     landing path, or when the event is not a page view -> every CASE below
 *     keeps the stored value in that situation;
 *   - each field is written only when it is currently NULL, matching the
 *     `if (!existing.firstX && input.x)` checks.
 */
function visitorStatement(db: D1Database, event: IngestEvent) {
  const capture = event.captureFirstTouch ? 1 : 0;

  return db
    .prepare(
      `INSERT INTO visitor (
         visitor_id, website_id, visitor_token, first_session_id, last_session_id,
         first_seen_at, last_seen_at,
         first_source, first_medium, first_campaign,
         first_referrer_domain, first_referrer_path, first_referrer_query,
         first_landing_path, first_country, first_device, created_at, updated_at
       ) VALUES (?1,?2,?3,?4,?4,?5,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?16,?16)
       ON CONFLICT (website_id, visitor_token) DO UPDATE SET
         last_seen_at = excluded.last_seen_at,
         last_session_id = excluded.last_session_id,
         first_session_id = COALESCE(visitor.first_session_id, excluded.first_session_id),
         first_source = CASE WHEN ?15 = 1 AND visitor.first_landing_path IS NULL
                              AND visitor.first_source IS NULL
                             THEN excluded.first_source ELSE visitor.first_source END,
         first_medium = CASE WHEN ?15 = 1 AND visitor.first_landing_path IS NULL
                              AND visitor.first_medium IS NULL
                             THEN excluded.first_medium ELSE visitor.first_medium END,
         first_campaign = CASE WHEN ?15 = 1 AND visitor.first_landing_path IS NULL
                                AND visitor.first_campaign IS NULL
                               THEN excluded.first_campaign ELSE visitor.first_campaign END,
         first_referrer_domain = CASE WHEN ?15 = 1 AND visitor.first_landing_path IS NULL
                                       AND visitor.first_referrer_domain IS NULL
                                      THEN excluded.first_referrer_domain
                                      ELSE visitor.first_referrer_domain END,
         first_referrer_path = CASE WHEN ?15 = 1 AND visitor.first_landing_path IS NULL
                                     AND visitor.first_referrer_path IS NULL
                                    THEN excluded.first_referrer_path
                                    ELSE visitor.first_referrer_path END,
         first_referrer_query = CASE WHEN ?15 = 1 AND visitor.first_landing_path IS NULL
                                      AND visitor.first_referrer_query IS NULL
                                     THEN excluded.first_referrer_query
                                     ELSE visitor.first_referrer_query END,
         first_landing_path = CASE WHEN ?15 = 1 AND visitor.first_landing_path IS NULL
                                    THEN excluded.first_landing_path
                                    ELSE visitor.first_landing_path END,
         first_country = CASE WHEN ?15 = 1 AND visitor.first_landing_path IS NULL
                               AND visitor.first_country IS NULL
                              THEN excluded.first_country ELSE visitor.first_country END,
         first_device = CASE WHEN ?15 = 1 AND visitor.first_landing_path IS NULL
                              AND visitor.first_device IS NULL
                             THEN excluded.first_device ELSE visitor.first_device END,
         updated_at = excluded.last_seen_at`,
    )
    .bind(
      event.visitorId,
      event.websiteId,
      event.visitorToken,
      event.sessionId,
      toIsoTimestamp(event.createdAt),
      event.firstTouch.source,
      event.firstTouch.medium,
      event.firstTouch.campaign,
      event.firstTouch.referrerDomain,
      event.firstTouch.referrerPath,
      event.firstTouch.referrerQuery,
      event.firstTouch.landingPath,
      event.country,
      event.device,
      capture,
      toIsoTimestamp(event.createdAt),
    );
}

function sessionStatement(db: D1Database, event: IngestEvent) {
  return db
    .prepare(
      `INSERT INTO session (
         session_id, website_id, visitor_id, browser, os, device, screen, language,
         country, region, city, distinct_id, created_at
       ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,NULL,?12)
       ON CONFLICT (session_id) DO NOTHING`,
    )
    .bind(
      event.sessionId,
      event.websiteId,
      event.visitorId,
      event.browser,
      event.os,
      event.device,
      event.screen,
      event.language,
      event.country,
      event.region,
      event.city,
      toIsoTimestamp(event.createdAt),
    );
}

function eventStatement(db: D1Database, event: IngestEvent) {
  return db
    .prepare(
      `INSERT INTO website_event (
         event_id, website_id, session_id, visitor_id, created_at, url_path, url_query,
         referrer_path, referrer_query, referrer_domain, page_title, utm_source, utm_medium,
         utm_campaign, utm_content, utm_term, event_type, event_name, tag, hostname,
         gclid, gclsrc, wbraid, gbraid, fbclid, msclkid, ttclid, li_fat_id, twclid
       ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,
                 ?21,?22,?23,?24,?25,?26,?27,?28,?29)
       ON CONFLICT (event_id) DO NOTHING`,
    )
    .bind(
      event.eventId,
      event.websiteId,
      event.sessionId,
      event.visitorId,
      toIsoTimestamp(event.createdAt),
      event.urlPath,
      event.urlQuery,
      event.referrerPath,
      event.referrerQuery,
      event.referrerDomain,
      event.pageTitle,
      event.utmSource,
      event.utmMedium,
      event.utmCampaign,
      event.utmContent,
      event.utmTerm,
      event.eventType,
      event.eventName,
      event.tag,
      event.hostname,
      event.gclid,
      event.gclsrc,
      event.wbraid,
      event.gbraid,
      event.fbclid,
      event.msclkid,
      event.ttclid,
      event.lifatid,
      event.twclid,
    );
}

export async function eventExists(db: D1Database, eventId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS x FROM website_event WHERE event_id = ?1')
    .bind(eventId)
    .first();
  return Boolean(row);
}

/** Visitor + session + event in one batch. Duplicate detection is the PK. */
export async function writeEvent(db: D1Database, event: IngestEvent): Promise<WriteResult> {
  const results = await db.batch([
    visitorStatement(db, event),
    sessionStatement(db, event),
    eventStatement(db, event),
  ]);

  const eventResult = results[2] as D1Result<unknown>;

  return {
    duplicate: (eventResult.meta?.changes ?? 0) === 0,
    rowsWritten: sumMeta(results as D1Result<unknown>[], 'rows_written'),
    rowsRead: sumMeta(results as D1Result<unknown>[], 'rows_read'),
  };
}

export interface StatsResponse {
  websiteId: string;
  range: { from: number; to: number };
  totals: { events: number; sessions: number; visitors: number };
  series: unknown[];
  topPaths: unknown[];
  attribution: {
    firstTouch: unknown[];
    lastTouch: unknown[];
  };
}

/**
 * Tenant-scoped dashboard read. The website id is always a bound parameter and
 * is taken from the API key by the caller, never from the URL.
 */
export async function readStats(
  db: D1Database,
  websiteId: string,
  since: number,
): Promise<StatsResponse> {
  // The public signature stays in epoch milliseconds (that is what callers have),
  // but the comparison is against stored ISO text. Because every timestamp in
  // the database is written in the same fixed-width ISO-8601 shape, text
  // ordering is chronological ordering and the `(website_id, created_at)`
  // indexes stay usable.
  const sinceIso = toIsoTimestamp(since);

  const [totals, byDay, topPaths, firstTouch, lastTouch] = await db.batch([
    db
      .prepare(
        `SELECT COUNT(*) AS events,
                COUNT(DISTINCT session_id) AS sessions,
                COUNT(DISTINCT visitor_id) AS visitors
         FROM website_event
         WHERE website_id = ?1 AND created_at >= ?2`,
      )
      .bind(websiteId, sinceIso),
    db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS events
         FROM website_event
         WHERE website_id = ?1 AND created_at >= ?2
         GROUP BY day
         ORDER BY day ASC`,
      )
      .bind(websiteId, sinceIso),
    db
      .prepare(
        `SELECT url_path AS path, COUNT(*) AS events
         FROM website_event
         WHERE website_id = ?1 AND created_at >= ?2
         GROUP BY url_path
         ORDER BY events DESC
         LIMIT 50`,
      )
      .bind(websiteId, sinceIso),
    // First touch: the visitor row records the acquisition that created it.
    db
      .prepare(
        `SELECT COALESCE(first_source, 'direct') AS source, COUNT(*) AS visitors
         FROM visitor
         WHERE website_id = ?1 AND first_seen_at >= ?2
         GROUP BY source
         ORDER BY visitors DESC
         LIMIT 20`,
      )
      .bind(websiteId, sinceIso),
    // Last touch: the newest event per session that carried acquisition data
    // (`utm_source` or a referrer domain). Sessions with no such event are
    // "direct". This mirrors the "last non-direct touch" rule in
    // src/features/payments/server/queries/payment.ts.
    db
      .prepare(
        `SELECT source, COUNT(*) AS sessions
         FROM (
           SELECT session_id,
                  COALESCE(utm_source, referrer_domain, 'direct') AS source,
                  ROW_NUMBER() OVER (
                    PARTITION BY session_id
                    ORDER BY created_at DESC, event_id DESC
                  ) AS rn
           FROM website_event
           WHERE website_id = ?1 AND created_at >= ?2
             AND (utm_source IS NOT NULL OR referrer_domain IS NOT NULL)
         )
         WHERE rn = 1
         GROUP BY source
         ORDER BY sessions DESC
         LIMIT 20`,
      )
      .bind(websiteId, sinceIso),
  ]);

  const totalRow = totals.results[0] as
    | { events: number; sessions: number; visitors: number }
    | undefined;

  return {
    websiteId,
    range: { from: since, to: Date.now() },
    totals: {
      events: totalRow?.events ?? 0,
      sessions: totalRow?.sessions ?? 0,
      visitors: totalRow?.visitors ?? 0,
    },
    series: byDay.results,
    topPaths: topPaths.results,
    attribution: {
      firstTouch: firstTouch.results,
      lastTouch: lastTouch.results,
    },
  };
}
