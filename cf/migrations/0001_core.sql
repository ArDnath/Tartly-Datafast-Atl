-- 0001_core.sql — D1 (SQLite) baseline for the first migrated slice.
--
-- Ported from prisma/schema.prisma models: Website, Session, WebsiteEvent.
-- This is the beginning of the real migration, not a parallel toy schema:
-- table and column names match the Prisma @map() names so a later bulk copy
-- from PostgreSQL is a straight column-for-column import.
--
-- DELIBERATE DIVERGENCES FROM POSTGRESQL (each one is a D1 constraint):
--
--  1. Type mapping
--     @db.Uuid          -> TEXT
--     @db.Timestamptz(6)-> INTEGER, epoch milliseconds (UTC)
--     @db.VarChar(n)    -> TEXT (SQLite has no length enforcement)
--     @db.Decimal(p, s) -> REAL
--     Rationale: epoch-ms INTEGER is smaller than ISO text, sorts correctly,
--     and lets D1 do range scans on an INTEGER index without string parsing.
--     Minilytics uses the same convention.
--
--  2. Index reduction (the important one)
--     PostgreSQL: `session` had 12 indexes, `website_event` had 14.
--     D1:         `session` has  2,          `website_event` has  3.
--     Cloudflare bills and throttles by ROWS WRITTEN, and "indexes will add an
--     additional written row when writes include the indexed column"
--     (https://developers.cloudflare.com/d1/platform/pricing/ , read 2026-12-02).
--     Carrying the Postgres index set over would multiply every ingest write by
--     roughly an order of magnitude and hit the daily write quota immediately.
--     Kept only the indexes that serve the two dominant query shapes:
--       (a) per-tenant time range scan   -> (website_id, created_at)
--       (b) per-tenant per-visitor scan  -> (website_id, visitor_id)
--     The dropped dimension indexes (browser/os/device/country/city/... on
--     session; url_path/referrer/eventName/... on website_event) are candidates
--     for D1 read-replication + covering indexes in phase CF-3, or for keeping
--     low-cardinality dimensions denormalised in the row instead.
--     Dropping them is a READ perf trade, not a correctness trade.
--
--  3. No Prisma enums / no JSON columns
--     `replay_config` Json and enum types are not carried into this slice;
--     replay is out of scope for phase CF-0/CF-1 (payloads stay out of the
--     relational tenant tables either way).
--
--  4. Composite PRIMARY KEY convention
--     Minilytics keys tenant tables (site_id, id). We keep `id` as the PK to
--     match Prisma, and put website_id in every index instead, because the
--     existing application code addresses rows by id.

-- ---------------------------------------------------------------------------
-- website — tenant + site registry (the authorization anchor)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS website (
  website_id   TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  domain       TEXT,
  workspace_id TEXT,
  user_id      TEXT,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at   INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  deleted_at   INTEGER,
  replay_enabled INTEGER NOT NULL DEFAULT 0
);

-- Tenant lookup: "all live sites in this workspace" (list + authz probe).
CREATE INDEX IF NOT EXISTS idx_website_workspace
  ON website (workspace_id, deleted_at);

-- Tracker origin binding: resolve a site by its hostname on ingest.
CREATE INDEX IF NOT EXISTS idx_website_domain
  ON website (domain);

-- ---------------------------------------------------------------------------
-- session — one row per visitor session, denormalised attribution columns
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS session (
  session_id  TEXT PRIMARY KEY,
  website_id  TEXT NOT NULL REFERENCES website (website_id),
  visitor_id  TEXT,
  browser     TEXT,
  os          TEXT,
  device      TEXT,
  screen      TEXT,
  language    TEXT,
  country     TEXT,
  region      TEXT,
  city        TEXT,
  distinct_id TEXT,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

-- Dominant dashboard query: WHERE website_id = ? AND created_at BETWEEN ...
CREATE INDEX IF NOT EXISTS idx_session_website_created
  ON session (website_id, created_at);

-- Visitor rollup / first-last touch attribution.
CREATE INDEX IF NOT EXISTS idx_session_website_visitor
  ON session (website_id, visitor_id);

-- ---------------------------------------------------------------------------
-- website_event — pageviews, goals and custom events
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS website_event (
  event_id        TEXT PRIMARY KEY,
  website_id      TEXT NOT NULL REFERENCES website (website_id),
  session_id      TEXT NOT NULL,
  visitor_id      TEXT,
  created_at      INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  url_path        TEXT NOT NULL,
  url_query       TEXT,
  referrer_path   TEXT,
  referrer_query  TEXT,
  referrer_domain TEXT,
  page_title      TEXT,
  utm_source      TEXT,
  utm_medium      TEXT,
  utm_campaign    TEXT,
  utm_content     TEXT,
  utm_term        TEXT,
  event_type      INTEGER NOT NULL DEFAULT 1,
  event_name      TEXT,
  tag             TEXT,
  hostname        TEXT,
  gclid           TEXT,
  fbclid          TEXT,
  msclkid         TEXT,
  ttclid          TEXT
);

-- Dominant dashboard query: per-tenant time range scan.
CREATE INDEX IF NOT EXISTS idx_event_website_created
  ON website_event (website_id, created_at);

-- Session detail / journey timeline.
CREATE INDEX IF NOT EXISTS idx_event_session_created
  ON website_event (website_id, session_id, created_at);

-- ---------------------------------------------------------------------------
-- event_data — key/value properties attached to an event
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_data (
  event_data_id  TEXT PRIMARY KEY,
  website_id     TEXT NOT NULL REFERENCES website (website_id),
  website_event_id TEXT NOT NULL,
  data_key       TEXT NOT NULL,
  string_value   TEXT,
  number_value   REAL,
  data_type      INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE INDEX IF NOT EXISTS idx_event_data_website_created
  ON event_data (website_id, created_at);
