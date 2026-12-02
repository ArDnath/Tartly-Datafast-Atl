-- 0003_visitor_attribution.sql — visitor identity and first-touch attribution.
--
-- Ports three Prisma models column-for-column (@map names preserved, epoch-ms
-- INTEGER times, same rationale as 0001_core.sql):
--
--   Visitor              -> visitor
--   CustomerIdentity     -> customer_identity
--   VisitorIdentityLink  -> visitor_identity_link
--
-- Plus five click-id columns that exist on the Postgres `website_event` table
-- but were not carried into the CF-0 slice (`gclsrc`, `wbraid`, `gbraid`,
-- `li_fat_id`, `twclid`). CF-1 parses them on ingest, so they must be stored
-- or the migration would silently drop attribution data.
--
-- Index policy (unchanged from 0001): D1 bills an extra written row for every
-- index touched. Only the lookups that run on the ingest hot path or that the
-- next phase's report queries need are indexed:
--   * visitor: UNIQUE (website_id, token) — the per-beacon upsert conflict key,
--     required for correctness (one row per token per site), not optional.
--   * visitor: (website_id, first_seen_at) — visitor/new-visitor reports.
--   * customer_identity / visitor_identity_link: only the natural-key uniques,
--     because their read shapes are per-visitor lookups by unique key.
-- Everything else is a read-performance trade, as recorded in 0001_core.sql.

-- ---------------------------------------------------------------------------
-- visitor — one row per cookieless visitor token, first-touch attribution
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS visitor (
  visitor_id            TEXT PRIMARY KEY,
  website_id            TEXT NOT NULL REFERENCES website (website_id),
  token                 TEXT NOT NULL,
  first_session_id      TEXT,
  last_session_id       TEXT,
  first_seen_at         INTEGER NOT NULL,
  last_seen_at          INTEGER NOT NULL,
  first_source          TEXT,
  first_medium          TEXT,
  first_campaign        TEXT,
  first_referrer_domain TEXT,
  first_referrer_path   TEXT,
  first_referrer_query  TEXT,
  first_landing_path    TEXT,
  -- Cloudflare's TOR exit-node country code is "T1"; one extra char keeps the
  -- same column semantics as the Postgres @db.Char(2) column.
  first_country         TEXT,
  first_device          TEXT,
  created_at            INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at            INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  -- Same natural key as Prisma `@@unique([websiteId, token])`. Declared as a
  -- table constraint so `ON CONFLICT (website_id, token)` works without
  -- depending on an index name.
  UNIQUE (website_id, token)
);

CREATE INDEX IF NOT EXISTS idx_visitor_website_first_seen
  ON visitor (website_id, first_seen_at);

-- ---------------------------------------------------------------------------
-- customer_identity — payment-provider identity resolved from identify events
-- (written from CF-2, when the identify collection is re-homed)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customer_identity (
  customer_identity_id TEXT PRIMARY KEY,
  website_id           TEXT NOT NULL REFERENCES website (website_id),
  external_customer_id TEXT,
  provider_customer_id TEXT,
  email_hash           TEXT,
  email_encrypted      TEXT,
  name                 TEXT,
  avatar_url           TEXT,
  metadata             TEXT,
  first_identified_at  INTEGER,
  last_identified_at   INTEGER,
  created_at           INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at           INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  UNIQUE (website_id, external_customer_id),
  UNIQUE (website_id, provider_customer_id),
  UNIQUE (website_id, email_hash)
);

-- ---------------------------------------------------------------------------
-- visitor_identity_link — visitor <-> customer identity, with match provenance
-- (written from CF-2, when the identify collection is re-homed)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS visitor_identity_link (
  link_id              TEXT PRIMARY KEY,
  website_id           TEXT NOT NULL REFERENCES website (website_id),
  visitor_id           TEXT NOT NULL,
  session_id           TEXT,
  customer_identity_id TEXT,
  provider_name        TEXT,
  provider_customer_id TEXT,
  email_hash           TEXT,
  match_method         TEXT NOT NULL,
  match_confidence     TEXT NOT NULL,
  first_matched_at     INTEGER NOT NULL,
  last_matched_at      INTEGER NOT NULL,
  created_at           INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at           INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  UNIQUE (website_id, visitor_id, customer_identity_id)
);

CREATE INDEX IF NOT EXISTS idx_visitor_identity_link_website_visitor
  ON visitor_identity_link (website_id, visitor_id);

-- ---------------------------------------------------------------------------
-- website_event — click ids parsed by CF-1
-- ---------------------------------------------------------------------------
ALTER TABLE website_event ADD COLUMN gclsrc TEXT;
ALTER TABLE website_event ADD COLUMN wbraid TEXT;
ALTER TABLE website_event ADD COLUMN gbraid TEXT;
ALTER TABLE website_event ADD COLUMN li_fat_id TEXT;
ALTER TABLE website_event ADD COLUMN twclid TEXT;
