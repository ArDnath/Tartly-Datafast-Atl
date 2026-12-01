-- 0002_slice_api_key.sql — machine credentials for the CF-0 read slice.
--
-- Mirrors prisma/schema.prisma model ApiKey (@map "api_key") so the eventual
-- bulk port is column-for-column. Only the columns the slice needs are carried.
--
-- WHY THIS EXISTS (security):
-- The first cut of the slice read endpoint authorised with a single global
-- bearer token, which meant anyone holding it could query ANY website_id —
-- a broken object-level authorization (BOLA/IDOR) defect. Probed and rejected
-- on 2026-12-02; see docs/architecture/CLOUDFLARE_MIGRATION.md §6.
--
-- Correct model, matching src/features/websites/lib/api-key.ts:
--   * a key is scoped to exactly ONE website (website_id NOT NULL here);
--   * the website id served to a caller comes from the KEY, never from the URL;
--   * key_hash is sha512(token || sha512(APP_SECRET)) — the raw token is never
--     stored, so a database read cannot yield a usable credential;
--   * revoked_at disables a key without deleting the row.

CREATE TABLE IF NOT EXISTS api_key (
  api_key_id  TEXT PRIMARY KEY,
  website_id  TEXT NOT NULL REFERENCES website (website_id),
  key_hash    TEXT NOT NULL,
  name        TEXT NOT NULL,
  last_used_at INTEGER,
  revoked_at  INTEGER,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

-- Credential lookup is by hash on every authenticated request: must be indexed.
CREATE UNIQUE INDEX IF NOT EXISTS idx_api_key_hash
  ON api_key (key_hash);

-- "revoke every key for this website" on website deletion.
CREATE INDEX IF NOT EXISTS idx_api_key_website
  ON api_key (website_id);
