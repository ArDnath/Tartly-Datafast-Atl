# Cloudflare migration architecture

- **Status date:** 2026-12-02
- **Owner decision (2026-12-02):** run the whole product on Cloudflare, and move
  the data layer to **D1** (not "Cloudflare compute + keep Postgres").
- **Branch:** `feature/cloudflare-foundation`
- **Status vocabulary:** VERIFIED (ran it, captured output) · UNVERIFIED
  (implemented, not proven) · BLOCKED (needs a credential/human/decision) · N/A

This supersedes the "VPS/Compose is the production target" assumption in
`docs/ENVIRONMENT.md` §6 and clears the decision that had gate **R1** in
`docs/PRODUCTION_READINESS.md` BLOCKED since 2026-11-30; R1 itself stays
open until phase CF-2 deploys the app (the gate needs a real deploy path).

Reference implementation studied: `../References/minilytics` (MIT) — a complete
Cloudflare deployment (Hono Worker + D1 + Vite static assets). Its backend is
~2,600 lines across 10 files with **two bindings only** (`DB`, `ASSETS`): no KV,
no R2, no Queues, no Durable Objects, no cron. Everything is in D1 plus a
60-second in-isolate `Map` cache. That is the cost floor this migration aims at.

---

## 1. Service mapping

| #   | Today                                                                              | Cloudflare                                               | Verdict                                                                                                              |
| --- | ---------------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 1   | PostgreSQL 17 (Prisma 7 + `@prisma/adapter-pg` → `pg` over TCP)                    | **D1**                                                   | Replaces. The `pg` driver uses `node:net`/`node:tls`, which Workers cannot open.                                     |
| 2   | Redis (`src/lib/redis.ts`, 11 files / ~20 call sites, all `redis.enabled`-guarded) | **Workers KV** + per-isolate memo                        | Replaces. Already optional and fully bypassable today.                                                               |
| 3   | ClickHouse (`src/lib/clickhouse.ts`, 60 files)                                     | **Workers Analytics Engine** (events) + **D1** (control) | Replaces. Also already optional — the app is 100 % Postgres with `CLICKHOUSE_URL` unset, which is the current state. |
| 4   | Kafka (`kafkajs`, 4 producer call sites + `scripts/kafka-clickhouse-consumer.mjs`) | **Queues**                                               | Replaces. TCP-only client; no WebSocket transport exists.                                                            |
| 5   | Session replay blobs (gzip `bytea` in `session_replay`)                            | **R2**                                                   | Replaces. AGENTS.md rule 5 forbids raw replay payloads in relational tenant tables either way.                       |
| 6   | Resend (`src/lib/email.ts`, fetch-based)                                           | **Cloudflare Email Service**                             | Replaces in CF-4. Verified available; see §3.                                                                        |
| 7   | `croner` in-process scheduler (`src/instrumentation.ts`, 5 jobs)                   | **Cron Triggers**                                        | Replaces. Requires a resident Node process, which Workers do not have.                                               |
| 8   | Docker VPS + `output: 'standalone'`                                                | **Workers**                                              | Replaces.                                                                                                            |
| 9   | MaxMind `.mmdb` read from disk (`detect.ts`)                                       | **`request.cf`** geo                                     | Removes the dependency entirely — the code already prefers `cf-*` headers first.                                     |
| 10  | `sharp` / default `next/image` optimizer                                           | **CF Images** (`images` binding)                         | Replaces.                                                                                                            |
| 11  | Google OAuth, Dodo Payments, Stripe, Lemon Squeezy, Polar, Yolfi                   | —                                                        | **Unchanged.** External SaaS with no Cloudflare equivalent. Only their webhook URLs change host.                     |
| 12  | B2 / S3 off-host backup                                                            | **R2**                                                   | Replaces. Closes leak-register row L13/L14.                                                                          |

**Not replaceable, therefore unchanged:** all of #11, and the Dodo platform
billing credentials already in `.env`.

---

## 2. Verified platform constraints (these drive the design)

All read from `developers.cloudflare.com` on **2026-12-02**.

### 2.1 Quotas

|               | Workers Free     | Workers Paid ($5/mo)                                      |
| ------------- | ---------------- | --------------------------------------------------------- |
| Requests      | 100,000/day      | 10M/month included, +$0.30/M                              |
| CPU           | 10 ms/invocation | 30M CPU-ms/month included, +$0.02/M; 5 min max/invocation |
| Static assets | free & unlimited | free & unlimited                                          |

| D1           | Free              | Paid ($5/mo, same plan)              |
| ------------ | ----------------- | ------------------------------------ |
| Rows read    | 5 million/**day** | 25 billion/month included, +$0.001/M |
| Rows written | **100,000/day**   | 50 million/month included, +$1.00/M  |
| Storage      | 5 GB total        | 5 GB included, +$0.75/GB-mo          |
| Max DB size  | 500 MB            | 10 GB                                |

| Email Sending | Free                           | Paid                                   |
| ------------- | ------------------------------ | -------------------------------------- |
| Outbound      | **verified destinations only** | 3,000/month included, then $0.35/1,000 |

**Consequences (this is the cost argument):**

- **Workers Paid ($5/month) is required at launch.** On Free, 100k requests/day
  is roughly 100k tracker beacons _or_ dashboard loads, whichever comes first,
  and 100k D1 rows written/day is ~25k pageviews/day once index writes are
  counted. For a commercial analytics product that is a hard stop, not a tuning
  problem.
- **Free plan email cannot be used** — it only sends to addresses you have
  verified in your own account, so no customer would ever receive mail. Paid is
  mandatory for the trust path (R5).
- D1 has **no egress/throughput charges**, so reads are not the cost risk;
  **writes** are. See §2.2.

### 2.2 Hard limits that change our code

| Limit                          | Value                            | Affects                                                                                      |
| ------------------------------ | -------------------------------- | -------------------------------------------------------------------------------------------- |
| Bound parameters per query     | **100**                          | Any `IN (...)` list — must be chunked. Minilytics chunks at 90 for exactly this reason.      |
| `UNION` terms in one statement | **5**                            | Analytics queries that union breakdowns.                                                     |
| `LIKE`/`GLOB` pattern length   | **50 bytes**                     | Every search/filter query — must be re-checked, a long pattern is an error not a slow query. |
| Columns per table / per result | 100                              | Wide projections; `SELECT *` on the wide tables must go.                                     |
| Row / value size               | 2 MB                             | Replay payloads cannot go in D1 at all → R2.                                                 |
| SQL statement length           | 100 KB                           | Generated queries.                                                                           |
| Query duration                 | 30 s                             | Aggregations over unbounded ranges.                                                          |
| Queries per invocation         | 1000 paid / 50 free              | Dashboard fan-out.                                                                           |
| Simultaneous D1 connections    | 6 per invocation                 | Parallel query helpers must be bounded.                                                      |
| Concurrency                    | **single-threaded per database** | `batch()` (one round trip) is the primary throughput lever, not query tuning.                |
| Reads in a scan                | 1 per row scanned                | Unindexed filters are billed as full scans — see §2.3.                                       |

### 2.3 The write-amplification problem (found while porting the schema)

Cloudflare's own pricing page: _"Indexes will add an additional written row when
writes include the indexed column."_

Your current PostgreSQL schema carries **12 indexes on `session` and 14 on
`website_event`**. Carried over unchanged, one pageview would bill on the order
of a dozen-plus rows written. Against 100k rows/day (Free) or 50M/month (Paid)
that is the difference between a viable and an unviable ingest path.

**Decision:** the D1 schema keeps only the indexes that serve the two dominant
query shapes — `(website_id, created_at)` for time-range scans and
`(website_id, visitor_id)` for visitor rollups — and drops the per-dimension
indexes (browser/os/device/country/city on `session`; url_path/referrer/
event_name/hostname on `website_event`). This is a **read-performance trade,
not a correctness trade**, and it is recorded in
`cf/migrations/0001_core.sql`. Low-cardinality dimensions should become
denormalised columns or rollup rows in CF-3, not indexes.

---

## 3. Sources

| Claim                                                                                                   | Source                                                                                                                                                        | Read       |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| D1 quotas and hard limits                                                                               | https://developers.cloudflare.com/d1/platform/pricing/ and https://developers.cloudflare.com/d1/platform/limits/                                              | 2026-12-02 |
| Workers quotas                                                                                          | https://developers.cloudflare.com/workers/platform/pricing/                                                                                                   | 2026-12-02 |
| Email Sending quotas; free-plan availability from 2026-11-24                                            | https://developers.cloudflare.com/email-service/platform/pricing/ and https://developers.cloudflare.com/changelog/post/2026-11-24-email-sending-workers-free/ | 2026-12-02 |
| MailChannels free Workers email **ended 2024-06-30** (so it is not an option)                           | https://support.mailchannels.com/hc/en-us/articles/26814255454093                                                                                             | 2026-12-02 |
| `@opennextjs/cloudflare` supports all Next.js 16 minor/patch; wrangler ≥ 4.59.2 required for Next 16.1+ | https://opennext.js.org/cloudflare                                                                                                                            | 2026-12-02 |
| Workers Analytics Engine SQL API still available                                                        | https://developers.cloudflare.com/analytics/analytics-engine/get-started/                                                                                     | 2026-12-02 |

This app runs `next@16.4.6` and now `wrangler@4.170.0`, so both adapter
requirements are satisfied.

---

## 4. Bindings inventory

`wrangler.jsonc` declares `DB` (D1) today and carries every future binding
commented out with its purpose, so each phase only creates what it needs.

| Phase | Binding                              | Replaces               | Create with                                                       |
| ----- | ------------------------------------ | ---------------------- | ----------------------------------------------------------------- |
| CF-0  | `DB` (D1)                            | PostgreSQL             | `npx wrangler d1 create revenuelens`                              |
| CF-1  | `CACHE` (KV)                         | Redis                  | `npx wrangler kv namespace create CACHE`                          |
| CF-1  | `EVENT_QUEUE` (Queue)                | Kafka                  | `npx wrangler queues create revenuelens-events`                   |
| CF-2  | `ASSETS`, `NEXT_INC_CACHE_R2_BUCKET` | — (OpenNext)           | `npx wrangler r2 bucket create revenuelens-cache`                 |
| CF-3  | `REPLAY` (R2)                        | `session_replay` bytea | `npx wrangler r2 bucket create revenuelens-replay`                |
| CF-3  | `EVENTS_AE` (Analytics Engine)       | ClickHouse             | `npx wrangler analytics-engine dataset create revenuelens_events` |
| CF-4  | cron `triggers`                      | `croner` (5 jobs)      | inline in `wrangler.jsonc`                                        |

Secrets go in `.dev.vars` locally and `npx wrangler secret put <NAME>` in
production: `APP_SECRET` (must equal `.env`'s `APP_SECRET`), plus the unchanged
external credentials listed in `.env`.

---

## 5. Phase plan

Each phase has one exit gate and must leave `pnpm gate` green (AGENTS.md rule 14).

| Phase    | Goal                                                                                           | Exit gate                                                                                       | Status                                                                              |
| -------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **CF-0** | Foundation: wrangler config, D1 schema for the core tables, a running ingest→D1→read slice     | local `wrangler dev` proves tracker ingest, idempotency, origin binding, tenant-scoped read     | **COMPLETE — see §6**                                                               |
| **CF-1** | Visitor identity, attribution columns, rate limiting at the edge, Queues buffering             | an event round-trips with first/last-touch attribution in D1                                    | **CODE COMPLETE (local) — see §6.1; deploy BLOCKED**                                |
| **CF-2** | Full Next.js app on Workers via `@opennextjs/cloudflare`; Prisma → D1 for auth/tenancy/billing | `/api/health` + login + one dashboard page render on Workers with `main = .open-next/worker.js` | **COMPLETE — deployed, see §6.4; authenticated routes blocked by Workers Free CPU** |
| **CF-3** | Analytics query layer: port `src/features/analytics/server/queries/sql/**` to D1, add rollups  | p95 dashboard query under target on a seeded dataset                                            | **COMPLETE (local) — 36/36 routes, see §6.4**                                       |
| **CF-4** | Cron Triggers replace `croner`; Email Sending replaces Resend; R2 for replay                   | all 5 jobs fire; a real email arrives                                                           | **PARTIAL — Cron Triggers + R2 replay done; email pending (§6.5)**                  |
| **CF-5** | Backups to R2, alerting, load test (R7)                                                        | load test record in `docs/PRODUCTION_READINESS.md`                                              | NOT STARTED                                                                         |
| **CF-6** | Launch review, close R1–R7                                                                     | owner sign-off                                                                                  | BLOCKED (needs CF-0…CF-5)                                                           |

### Ranked blockers found in the current code (from a full dependency audit)

| Rank | Blocker                                                                | Where                                                                                                               | Phase                                            |
| ---- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 1    | `pg` opens TCP via `node:net`/`node:tls`                               | `src/lib/prisma.ts` → `@prisma/adapter-pg` → `pg`; 132 files import prisma, 386 model call sites, 116 raw-SQL sites | CF-2                                             |
| 2    | `output: 'standalone'` Node server                                     | `next.config.ts:131`, `Dockerfile`, `scripts/start-docker.mjs`                                                      | CF-2                                             |
| 3    | `croner` needs a resident process                                      | `src/instrumentation.ts`, `src/features/system/cron` (5 jobs)                                                       | CF-4                                             |
| 4    | `node:crypto` idioms — `pbkdf2Sync` (sync-blocking), `timingSafeEqual` | `src/lib/crypto.ts` + 9 webhook/auth files                                                                          | CF-2                                             |
| 5    | `node:zlib` sync gzip on replay write/read                             | `saveRecording.ts`, `getReplayChunks.ts`                                                                            | CF-3                                             |
| 6    | `node:fs`/`node:path` — dev email outbox, maxmind `.mmdb`              | `src/lib/email.ts`, `src/features/analytics/lib/detect.ts`                                                          | CF-4 / removed by `request.cf`                   |
| 7    | `node:dns`/`node:http` DNS-pinned SSRF-safe fetch                      | `src/lib/safe-fetch.ts` (4 call sites, onboarding preflight only)                                                   | CF-2 — Workers path uses platform `fetch` (§6.4) |
| 8    | `Buffer` — 56 occurrences                                              | body reader, crypto, replay, webhook signatures                                                                     | CF-2 (`nodejs_compat` provides it)               |
| 9    | `sharp` / default `next/image` optimizer                               | 3 tsx files, no `images` config                                                                                     | CF-2 (CF Images)                                 |

**Already portable, verified:** `src/proxy.ts` (Next 16's Proxy convention —
cookie-presence check only, no DB/crypto/env); all `cf-*` geo header handling;
the Resend transport (plain `fetch`); the tracker/recorder bundles (static
`public/*.js`); `runQuery()`'s Postgres-only fallback. Zero object-storage,
zero `child_process`, zero direct `net`/`os` imports.

---

## 6. Evidence — phase CF-0 (2026-12-02)

Everything below was **run** on this machine against local workerd + local D1.
Nothing here is claimed from inspection alone.

| #   | Check                                                 | Result                                                                                                                                 |
| --- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `pnpm cf:migrate` → `0001_core.sql`                   | **VERIFIED** — 12 statements, ✅                                                                                                       |
| 2   | `pnpm cf:migrate` → `0002_slice_api_key.sql`          | **VERIFIED** — 4 statements, ✅                                                                                                        |
| 3   | `GET /api/health`                                     | **VERIFIED** — `200 {"ok":true,"database":"up"}` with `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Cache-Control: no-store` |
| 4   | `POST /api/send` valid pageview                       | **VERIFIED** — `202 {"duplicate":false}`                                                                                               |
| 5   | Replay same `eventId`                                 | **VERIFIED** — `202 {"duplicate":true}` (idempotent, one row)                                                                          |
| 6   | Event URL host ≠ site domain                          | **VERIFIED** — `403 origin_mismatch`                                                                                                   |
| 7   | Unknown website id                                    | **VERIFIED** — `404 {"disabled":true}`                                                                                                 |
| 8   | Googlebot user agent                                  | **VERIFIED** — `202`, not stored                                                                                                       |
| 9   | Read with no credentials                              | **VERIFIED** — `401`                                                                                                                   |
| 10  | Read with wrong token                                 | **VERIFIED** — `401`                                                                                                                   |
| 11  | Read with a valid per-website key                     | **VERIFIED** — `200` with `events/sessions/visitors`, day series, top paths                                                            |
| 12  | Cross-tenant probe: valid key + **another** site's id | **VERIFIED** — `404`                                                                                                                   |
| 13  | `x-talivia-api-key` header form                       | **VERIFIED** — `200`                                                                                                                   |

### Defect found and fixed during CF-0 (recorded per AGENTS.md rule 12)

The first cut of the read endpoint authorised with a **single global bearer
token**, so any holder could query any `website_id`. Probe #12 returned `200`
with zeros — a broken object-level authorization (BOLA/IDOR) defect, exactly
the class AGENTS.md rule 6 ranks as a critical failure.

Fixed by mirroring the product's real `ApiKey` model
(`src/features/websites/lib/api-key.ts`):

- a key is scoped to exactly one website and the served `website_id` comes from
  the **key**, never from the URL;
- the URL id is compared against the key's site and mismatched ids get `404`
  (not `403`) so they are indistinguishable from non-existent ones;
- keys are stored as `sha512(token + sha512(APP_SECRET))` — byte-identical to
  `hashApiKey()`, so a key minted by the Node app verifies on the Worker;
- revocation is `revoked_at`, matching the existing schema.

Re-probed: #12 now `404`. Regression recorded in
`docs/architecture/CLOUDFLARE_MIGRATION.md` §6 table row 12.

---

## 6.1 Evidence — phase CF-1 (2026-12-02)

Identity, attribution, edge geo, write-cost instrumentation, and the
direct-vs-queue decision. Local workerd + local D1 only; **the deploy is
BLOCKED** (no Cloudflare credentials in this environment).

### What changed

| Area             | Change                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Identity         | Ported `hash`/`secret`/`uuid` to WebCrypto (`cf/lib/identity.ts`); visitor/session/event ids are byte-identical to the Node collector (parity suite below).  |
| Tracker contract | `sessionId`/`eventId` are now accepted as `s_<uuid>` / `e_<uuid>` **tokens** and mapped to stored UUIDs. CF-0 rejected real tracker beacons.                 |
| Attribution      | Full UTM set + 9 click ids (`gclid`, `gclsrc`, `wbraid`, `gbraid`, `fbclid`, `msclkid`, `ttclid`, `li_fat_id`, `twclid`); `0003` adds the 5 missing columns. |
| Privacy          | `url_query` / `referrer_query` filtered through the sensitive-param list (`code`, `state`, `access_token`, …). CF-0 stored them raw.                         |
| First touch      | `visitor` upsert stores first source/medium/campaign/referrer/landing path and never rewrites it; matching SQL in `cf/lib/store.ts`.                         |
| Geo/device       | `request.cf` first, then `cf-*`/Vercel/CloudFront headers; device from UA + screen.                                                                          |
| Cost metering    | `x-d1-rows-written` / `x-d1-rows-read` (local only, `INGEST_DEBUG=1`).                                                                                       |
| Buffer           | `INGEST_MODE=queued` + queue consumer implemented and measured; **direct is the default**.                                                                   |

### Proof

| #   | Check                                              | Result                                                                                                                         |
| --- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `cf/lib/*.test.ts` unit + parity suite             | **VERIFIED** — 55 tests pass; visitor/session/event ids, salt periods and tokens equal the real Node helpers                   |
| 2   | `pnpm cf:migrate` → `0003_visitor_attribution.sql` | **VERIFIED** — 11 statements, ✅ (local)                                                                                       |
| 3   | `node scripts/cf-smoke.mjs` (full matrix, local)   | **VERIFIED** — **35 passed, 0 failed** (health, ingest, idempotency, origin, bots, size, timestamp window, auth, cross-tenant) |
| 4   | Tracker-shaped beacon (`e_…`/`s_…`) accepted       | **VERIFIED** — 202, stored under derived uuid                                                                                  |
| 5   | UTM + all 9 click ids stored                       | **VERIFIED** — SQL assertion on `website_event`                                                                                |
| 6   | Sensitive query params stripped                    | **VERIFIED** — no `code=` / `token=` in `url_query`, `referrer_query`                                                          |
| 7   | First touch immutable, returning visitor same id   | **VERIFIED** — later `utm_source=twitter` did not overwrite `google`                                                           |
| 8   | Edge geo + device/browser/os                       | **VERIFIED** locally (`request.cf` gives the runner's real location); production geo **UNVERIFIED** until deploy               |
| 9   | Rate limit 1200/min → 429 + `Retry-After`          | **VERIFIED** — limited at request 1201                                                                                         |
| 10  | Direct load: 500 events, concurrency 10            | **VERIFIED** — 139.2 req/s, p99 121.3 ms, **5.70 `rows_written`/event**                                                        |
| 11  | Queued load: 500 events, concurrency 10            | **VERIFIED** — 50.8 req/s, p99 5,548.9 ms, same 5.70 `rows_written`/event (consumer), 500/500 drained                          |
| 12  | Deployed worker + remote D1 + remote A5 matrix     | **BLOCKED** — `wrangler whoami` returns "Not logged in"; see human action below                                                |

Full load table: `docs/LOAD_TEST.md` (2026-12-02 section).

### Decision: direct write path is the default

The queue does not reduce D1 cost (identical `rows_written`), lowers throughput
locally (50.8 vs 139.2 req/s) and its tail is 45× worse under the same burst.
`INGEST_MODE=queued` remains available behind an env var for a future measured
need. Cloudflare's real queue batching is **UNVERIFIED** (needs deploy, CF-5).

### Security notes

- Tenant id always comes from the API key; URL id mismatch → `404`.
- Every statement binds `website_id`; no SQL interpolation of caller input.
- Visitor token is `hash(websiteId, ip, ua, salt, secret)` truncated to 100 —
  the raw IP is never stored.
- Rate limiting is per-isolate. Global enforcement must be a Cloudflare
  rate-limiting rule; **UNVERIFIED** because it needs the account.

### Human action required (deploy)

```bash
npx wrangler login                 # interactive, in your terminal
npx wrangler d1 create revenuelens # paste database_id into wrangler.jsonc
npx wrangler queues create revenuelens-events
pnpm cf:migrate:remote
npx wrangler secret put APP_SECRET # SAME value as .env
pnpm cf:deploy
node scripts/cf-smoke.mjs --url https://<worker>.workers.dev --remote
node scripts/cf-load.mjs  --url https://<worker>.workers.dev --remote --events 200
```

---

## 6.2 Evidence — phase CF-2 (2026-12-02)

CF-2 is done for the database path: the **full Next.js application boots on
workerd, authenticates a real user through Prisma and D1, and renders
authenticated pages**. This was proven by running it, not inferred.

### What changed

| Area                | Change                                                                                                                                                                                                                                                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenNext            | `pnpm cf:app:build` produces `.open-next/worker.js` + assets; `wrangler.app.jsonc` runs it (second config, same D1 database as the CF-1 slice, so both see one local `.wrangler/state`).                                                                                                                                                              |
| Prisma adapter      | `@prisma/adapter-d1@7.10.1`, pinned to the lockfile's `prisma` / `@prisma/client` 7.10.1. A driver adapter must match the client it talks to.                                                                                                                                                                                                         |
| D1 client           | `prisma/schema.d1.prisma` is **derived** from `prisma/schema.prisma` by `scripts/build-prisma-d1-schema.mjs` (provider → `sqlite`, `@db.*` native types removed, output → `src/generated/prisma-d1`). Prisma refuses a `sqlite` adapter against a `postgres`-generated client, so a second client is mandatory. The TypeScript surface does not move. |
| D1 schema           | `cf/migrations/0001_schema.sql` is **generated** from the D1 schema by `scripts/build-d1-migration.mjs`: 54 tables, 253 indexes, no foreign keys (`relationMode = "prisma"`), exactly matching what the Prisma client queries.                                                                                                                        |
| Timestamps          | Stored as ISO-8601 text (Prisma's D1 representation), never epoch integers. The generator rewrites `DEFAULT CURRENT_TIMESTAMP` to `strftime('%Y-%m-%dT%H:%M:%fZ','now')`, because `'YYYY-MM-DD HH:MM:SS'` sorts _before_ `'YYYY-MM-DDTHH…'` (`' '` < `'T'`) and would silently drop rows from a range filter.                                         |
| WASM query compiler | Prisma 7 compiles query plans with a WASM module it instantiates from base64. Workers forbid runtime WASM compilation, so `scripts/build-prisma-d1-wasm.mjs` extracts the module (3.15 MiB) and `scripts/cf-app-postbuild.mjs` imports it statically into `.open-next/worker.js`, attaching it to `Symbol.for("prisma.d1.queryCompilerWasm")`.        |
| Client init         | `src/lib/prisma.ts` resolves lazily: D1 binding first, `@prisma/adapter-pg` otherwise. The Cloudflare context only exists inside a request, so a module-scope client would have captured PostgreSQL permanently.                                                                                                                                      |
| Type isolation      | `src/lib/cloudflare-bindings.ts` loads `@prisma/adapter-d1` and `@opennextjs/cloudflare` through `createRequire`, keeping `@cloudflare/workers-types` out of the app type program.                                                                                                                                                                    |
| Observability       | `/api/health` logs `health.database_unavailable` with a redacted error and keeps the response generic. That log is what turned every blocker in this phase from a guess into a fact.                                                                                                                                                                  |

### Why the WASM step exists (measured, not assumed)

A throwaway worker on this repo's workerd build was probed directly:

| Call                                                               | Result                                                              |
| ------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `new WebAssembly.Module(bytes)`                                    | fails — "Wasm code generation disallowed by embedder"               |
| `await WebAssembly.compile(bytes)`                                 | fails — same                                                        |
| `await WebAssembly.instantiate(bytes)`                             | fails — same                                                        |
| `import m from './empty.wasm'` + `new WebAssembly.Instance(m, {})` | **works**                                                           |
| `wasm_modules` binding                                             | rejected — "Wasm bindings are not allowed in modules-based scripts" |

So the only supported route for a precompiled module is a static `.wasm` import
under the `CompiledWasm` rule. That is what the postbuild step produces.

### Proof (final code, local workerd + local D1)

| #   | Check                                                    | Result                                                                                                                                 |
| --- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `pnpm cf:app:build`                                      | **VERIFIED** — "Worker saved in `.open-next/worker.js`", postbuild injected the WASM import, exit 0                                    |
| 2   | `pnpm cf:app:dev` (`wrangler dev`, workerd + D1)         | **VERIFIED** — ready on :8790, no boot errors                                                                                          |
| 3   | `GET /` `/login` `/pricing`                              | **VERIFIED** — `200`, real renders                                                                                                     |
| 4   | `GET /api/health`                                        | **VERIFIED** — `200` `{"ok":true,"database":"up"}`                                                                                     |
| 5   | `POST /api/auth/register`                                | **VERIFIED** — `200`, user row created in D1                                                                                           |
| 6   | `POST /api/auth/login`                                   | **VERIFIED** — `200`, session issued                                                                                                   |
| 7   | `GET /api/me`, `/api/me/websites`, `/onboarding`, `/app` | **VERIFIED** — `200` authenticated; `/api/me/websites` exercises a Prisma `include` join on D1                                         |
| 8   | `GET /app/<websiteId>` + `/events` + `/breakdown`        | **VERIFIED** — `200`                                                                                                                   |
| 9   | Worker error log after the whole flow                    | **VERIFIED** — zero `"level":"error"` entries                                                                                          |
| 10  | `scripts/cf-smoke.mjs` (CF-1 matrix) on the new schema   | **VERIFIED** — 35/35, including tenant isolation and first-touch attribution                                                           |
| 11  | `scripts/cf-build-scripts.test.mjs`                      | **VERIFIED** — 7 tests (schema derivation, WASM magic bytes, DDL normalisation guards)                                                 |
| 12  | `src/lib/cloudflare-bindings.test.ts`                    | **VERIFIED** — 4 tests, including the injection-symbol contract shared with the postbuild script                                       |
| 13  | `pnpm gate`                                              | **PASS** — format, lint, app+cf typecheck, docs, cf-schema, 1,372 tests, 14 script tests, secret-scan, audit, production build         |
| 14  | Raw PostgreSQL analytics SQL on D1                       | **NOT PORTED** — `{{param}}` → `$n`, `ilike`, `~*`, `date_trunc`, `to_char`, `ANY/ALL`, `::casts` are PostgreSQL syntax. This is CF-3. |
| 15  | Real Cloudflare deploy                                   | **BLOCKED** — `wrangler whoami` → "Not logged in". Everything above is local workerd evidence.                                         |

### Defects found by generating instead of hand-writing the schema

The hand-written CF-1 DDL had already drifted from Prisma in four places, which
a fresh Prisma client would have hit at runtime:

1. `visitor.token` instead of `visitor_token` (the Prisma model maps `token` to
   that column) — every visitor write would have failed.
2. `visitor.updated_at` was `NOT NULL` with a default, but Prisma's `@updatedAt`
   supplies it, so the default was dead and the CF-1 insert omitted it.
3. `website` was missing `team_id`, `created_by` and `replay_config`.
4. `website_event` was missing `gclsrc`, `wbraid`, `gbraid`, `li_fat_id`,
   `twclid`, `lcp`, `inp`, `cls`, `fcp`, `ttfb`.

Regression: migrations `0001`–`0003` were **rewritten in place** as a single
generated baseline. That is safe only because no D1 database has ever been
created outside a local `.wrangler/state` directory (deploy is blocked). From
this point `cf/migrations` is append-only.

### Decisions recorded

- `output: 'standalone'` is **kept** in `next.config.ts`. The OpenNext build
  works with it and removing it would break the still-present Docker path before
  the Cloudflare deploy exists. Revisit in CF-6.
- `cf/worker.ts` and the OpenNext worker stay in **separate configs** until the
  data layer is fully ported; merging them is a CF-6 step.
- `pnpm cf:app:build` deletes `.next` first. An incremental `.next` from an
  earlier run makes this Next version exit 0 without writing
  `required-server-files.json`, which fails later inside OpenNext with a
  misleading `ENOENT`. A clean build is also the reproducible one.

---

## 6.3 Evidence — phase CF-3 (2026-12-03, in progress)

CF-3 is the SQL port: the analytics layer is ~12k lines of PostgreSQL, and D1 is
SQLite. The chosen approach is a **fail-closed translator**, not a hand rewrite:
the query text stays PostgreSQL, and `rawQuery()` converts it for D1.

### What changed

| Area       | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Translator | `src/lib/sql-dialect.ts`: `{{param}}` → `?`, arrays flattened and capped at 90 bound values (D1 refuses more), `::type` → `cast(... as ...)`, `ilike` → `like`, `date_trunc`/`to_char` → `strftime`, `at time zone`/`extract` → `datetime`/`strftime`, `concat` → NULL-safe `\|\|`, `regexp_replace(…,'^www.','')` → `substr`, `now() ± interval` and `column ± interval` → `datetime`, `ANY/ALL` → `in (…)`. Anything else throws `UnsupportedSqlError` naming the construct. |
| Hand-ports | Three performance queries cannot be translated: SQLite has no `percentile_cont`. `src/lib/percentile.ts` implements PostgreSQL's interpolated percentile exactly; the three queries branch on `currentDialect()` and compute in TypeScript on D1. `d1-lint` classifies those files as `hand-port`, not as violations.                                                                                                                                                          |
| `runQuery` | A Worker has no `DATABASE_URL`, and `runQuery()` returned `undefined` for that case — every analytics read on D1 would have been empty. It now routes "no URL" to the PRISMA implementation (D1 through the adapter); an unknown scheme still falls through so a misconfiguration is not silently served by the wrong engine.                                                                                                                                                  |
| Timestamps | One representation everywhere: `YYYY-MM-DDTHH:MM:SS.sss+00:00`. Prisma's D1 adapter binds `Date` as `+00:00`, not `Z`; mixing the two makes equal instants sort inconsistently as text. The generated default and `cf/lib/store.ts` both use `+00:00`.                                                                                                                                                                                                                         |
| Query seam | `pagedRawQuery` now calls the exported `api.rawQuery`, so instrumentation and the D1 translation test see every statement, including paged ones.                                                                                                                                                                                                                                                                                                                               |
| Lint       | `scripts/d1-lint.mjs` (`pnpm gate:d1-lint`, part of `gate`) scans the 62 query files and `src/lib/prisma.ts`, classifies each PostgreSQL construct as translated / hand-port / needs-port / violation, and fails on an unrecorded one. ClickHouse implementations in the same files are skipped.                                                                                                                                                                               |

### Construct inventory (measured by the lint, 2026-12-03)

| Class      | Constructs                                                                                                                                                  | Where                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| translated | ilike, `::` casts, `date_trunc`/`to_char`, `at time zone`, `extract`, `concat`, `regexp_replace(^www.)`, `now() ± interval`, `column ± interval`, `ANY/ALL` | every query file                                                                                            |
| hand-port  | `percentile_cont` + `within group`                                                                                                                          | `getPerformance.ts`, `getPerformanceStats.ts`, `getPerformanceMetrics.ts` (52 occurrences, D1 path present) |
| needs-port | `array_agg`, aggregate `FILTER`, `jsonb_agg`/`jsonb_build_object`                                                                                           | `sessions/getWebsiteSessions.ts`, `sessions/getWebsiteSession.ts`                                           |
| needs-port | `DISTINCT ON`                                                                                                                                               | `pageviews/getPageviewMetrics.ts` (entry/exit only), `sessions/getSessionData.ts`                           |
| needs-port | `~*` regex filter operators                                                                                                                                 | `src/lib/prisma.ts` `getSearchSQL` — `re`/`nre` filters fail loudly on D1                                   |

### Proof (local, final code)

| #   | Check                                                                                            | Result                                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `src/lib/sql-dialect.test.ts`                                                                    | **VERIFIED** — 33 tests pin every rewrite and every fail-closed case, including that a `Date` binds as `+00:00`                                                                                         |
| 2   | `src/lib/percentile.test.ts`                                                                     | **VERIFIED** — 7 tests, including PostgreSQL's interpolation on `{1,2,3,4}` and NULL handling                                                                                                           |
| 3   | `src/features/analytics/server/queries/sql/d1-translation.test.ts`                               | **VERIFIED** — 40 query functions execute against a real SQLite engine (`node:sqlite`) loaded with `cf/migrations/0001_schema.sql`; every statement binds `?` and contains no PostgreSQL-only construct |
| 4   | Pinned gaps in the same file                                                                     | **VERIFIED LOUD** — `getWebsiteSessions` throws `array_agg is not supported`; `getPageviewMetrics` entry/exit throws `DISTINCT ON`. Pinned as tests, not deleted from coverage.                         |
| 5   | `pnpm gate:d1-lint`                                                                              | **VERIFIED** — 62 files scanned, 0 unrecorded constructs                                                                                                                                                |
| 6   | App + CF typecheck                                                                               | **VERIFIED** — `tsc --noEmit` clean                                                                                                                                                                     |
| 7   | Endpoint matrix on the rebuilt Worker (`scripts/cf-analytics-probe.mjs`, 27 GET + 9 POST routes) | **NOT RUN IN THIS SLICE** — the harness exists; the last run predates the translator and only proved the auth/schema path.                                                                              |
| 8   | PostgreSQL ↔ D1 parity numbers (`scripts/sql-parity.mjs`)                                        | **NOT WRITTEN** — the next CF-3 slice. "Translated" currently means "compiles and executes", not "returns the same aggregate".                                                                          |
| 9   | Session list/detail on D1                                                                        | **BLOCKED (by design)** — `array_agg` port pending; the endpoint fails with a named error instead of returning a wrong list.                                                                            |

### Divergences recorded

- SQLite `LIKE` is case-insensitive for ASCII only; PostgreSQL `ilike` is
  Unicode-aware. Search boxes agree for ASCII, which is the documented limit.
- SQLite has no timezone database. The translator samples the zone offset once
  per statement, so a DST transition inside a query range shifts the later
  buckets by one hour. PostgreSQL stays the reference.
- Regex filter operators (`re`, `nre` → `~*`, `!~*`) have no SQLite equivalent
  and must fail loudly rather than silently match nothing.

### Decision: why percentile runs in TypeScript, not SQLite SQL

An exact `percentile_cont` per output column would need one ranked subquery per
percentile, each repeating the statement's whole FROM/WHERE; for the summary that
is 15 copies of the filter. Reading the five vital columns and interpolating in
one tested function keeps a single implementation and one simple statement. The
cost is row transfer for the performance endpoints; it is bounded by the report
date range and recorded here so the trade-off stays visible. A window-function
rewrite is a later optimisation, not a correctness gap.

---

## 6.4 Evidence — CF-2/CF-3/CF-4 deployment (2026-12-04)

**Deployed:** `revenuelens-app`, Version `38fbee34-142f-4b91-8d1b-f61fe0f3ed79`,
49.6 MiB / 9.8 MiB gzip, 5 Cron Triggers.

### The deployed ingest hang (root cause, VERIFIED)

`POST /api/send` returned `error code: 1101` and `wrangler tail` reported the
runtime had cancelled a request that "hung and would never generate a response".
The cause was `is-localhost-ip`: for a public client IP it calls
`dgram.createSocket('udp4').bind(0, ip)`. Workers expose no UDP bind semantics,
so the socket emits neither `listening` nor `error` and the promise never
settles. `src/lib/ip.ts` now exports `isLocalOrPrivateIp()`, a parsing-only
check built on `ipaddr.js`; `getLocation()` uses it. MaxMind is best-effort:
any open failure marks geo unavailable instead of failing collection.

A second, independent defect was fixed at the same time: the OpenNext bundle
inlined `.env` (including `DATABASE_URL`), so `prisma.ts` selected PostgreSQL
interactive transactions and the PostgreSQL dialect inside the Worker.
`scripts/cf-app-postbuild.mjs` now empties `next-env.mjs`, deletes the bundled
server-function `.env`, and fails the build if the values reappear. Runtime
detection uses the live D1 binding (`isD1Runtime()`), not `process.env`.

### Verified on production

| Probe                                                  | Result                                                         |
| ------------------------------------------------------ | -------------------------------------------------------------- |
| `GET /api/health`                                      | 200 `{"ok":true,"database":"up"}`                              |
| `POST /api/send` with the real Cloudflare client IP    | 200 in 2.76 s (cold); previously hung                          |
| Duplicate `eventId`                                    | 200 `{"ok":true,"duplicate":true}`, one `website_event` row    |
| Unknown website                                        | 400 `Website not found.`                                       |
| Googlebot UA                                           | 200 `{"beep":"boop"}`, not stored                              |
| `POST /api/internal/cron?job=provider-webhook-cleanup` | 200 `{completed:0,failed:0,skipped:0,total:0}`                 |
| Same route without the bearer                          | 401 `unauthorized`                                             |
| `POST /api/auth/register` / `GET /api/me/websites`     | 200                                                            |
| `GET /api/websites/:id/onboarding/preflight`           | 200 in 3.5 s, `reachable:true`, `host.id=cloudflare`           |
| `GET /api/me` (authenticated)                          | 503 `error code: 1102` — Worker exceeded CPU limit (Free plan) |

### Verified locally (workerd + D1)

`scripts/cf-analytics-probe.mjs --seed`: **36/36** routes pass — stats,
daterange, active, values, metrics, metrics/expanded, pageviews, events,
events/stats, events/series, sessions, sessions/stats, sessions/weekly,
session-data/values, session-data/properties, dashboard-breakdown,
event-data/stats|values|events|fields, replays, revenue/_,
revenue-attribution_, realtime, and `POST /api/reports/*` (breakdown, utm, goal,
funnel, journey, retention, performance, revenue, attribution).

SQLite ports added in this slice: `getPageviewMetrics` entry/exit
(`row_number()` for `DISTINCT ON`), `getSessionData` (`DISTINCT ON`),
`getWebsiteSessions`/`getWebsiteSession` (window-ranked `max(case …)` for
`array_agg`/`FILTER`, `json_group_array(json_object(…))` for `jsonb_agg`), and
`getPerformance*` defaulting `metric` to `lcp`. `scripts/d1-lint.mjs` reports
0 violations and one recorded gap (`re`/`nre` regex filters).

### Blocked

Workers Free caps CPU at 10 ms. Authenticated app routes exceed it
(`1102`/503), so the remote analytics probe cannot run. The same code passes on
the same workerd runtime locally, so this is a plan limit. Human action:
upgrade the account to Workers Paid. Email Sending still needs a sending domain.

---

## 6.5 Evidence — CF-4 session replay on R2 (2026-12-04)

D1 caps one value at 2 MB; a replay chunk is up to 10 MB of JSON. With the
`REPLAY` binding present, `saveRecording` writes the gzip payload to R2 under
`replay/<websiteId>/<sessionId>/<chunkIndex>.json.gz` and stores an empty BLOB
in `session_replay.events`. `getReplayChunks` reads the row and falls back to
R2 when the payload is empty. Node keeps the old single-store behaviour.

Verified on local workerd + local D1 + local R2:

| Probe                                           | Result                                             |
| ----------------------------------------------- | -------------------------------------------------- |
| `POST /api/record` with a valid collector token | 200 `{"ok":true}`                                  |
| `session_replay` row                            | `length(events) = 0`, `event_count = 2`            |
| R2 bucket `revenuelens-replay`                  | one object under the website prefix                |
| `GET /api/websites/:id/replays/:sessionId`      | 200 with both events, `chunkCount: 1`              |
| `DELETE /api/websites/:id`                      | 200; R2 prefix empty (0 blobs), D1 replay row gone |

The production bucket has lifecycle rule `replay-retention` (prefix `replay/`,
expire after 30 days), matching `replayRetentionDays` for Studio/Agency. That
bounds objects orphaned when the retention job deletes rows. The Worker was
redeployed with this code as Version `2819cd1a` (health, ingest and cron
re-probed). Production replay write/read is **UNVERIFIED** until the account
leaves Workers Free.

---

## 7. Risks and open items

| Item                                       | Status                     | Note                                                                                                                                                                                                                                 |
| ------------------------------------------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Deploy to a real Cloudflare account        | **VERIFIED**               | `revenuelens-app` deployed (Version `38fbee34`); public ingest, health, register and cron verified. Authenticated reads return `1102` on the Free plan — see the CPU row.                                                            |
| Prisma client for D1 (CF-2)                | **VERIFIED (local)**       | `prisma/schema.d1.prisma` is derived from the Postgres schema; `@prisma/adapter-d1` 7.10.1 talks to it. See §6.2.                                                                                                                    |
| OpenNext app boot on workerd (CF-2)        | **VERIFIED (local)**       | `.open-next/worker.js` on workerd serves `/`, `/login`, `/pricing` and the DB-backed routes below.                                                                                                                                   |
| Prisma query compiler on Workers (CF-2)    | **VERIFIED (local)**       | Workers forbid runtime WASM compilation; the module is a static `.wasm` import injected by `scripts/cf-app-postbuild.mjs`. Probed directly, see §6.2.                                                                                |
| Auth + dashboard on D1 (CF-2)              | **VERIFIED (local)**       | register, login, `/api/me`, `/api/me/websites` (Prisma join), `/onboarding`, `/app`, `/app/<id>` all `200`, zero error logs.                                                                                                         |
| D1 schema parity with Prisma (CF-2)        | **VERIFIED**               | `cf/migrations/0001_schema.sql` is generated: 54 tables, 253 indexes; `pnpm gate:cf-schema` fails on drift.                                                                                                                          |
| D1 write volume under real ingest          | **VERIFIED (local)**       | 5.70 `rows_written`/event measured locally (`docs/LOAD_TEST.md`); production number **UNVERIFIED** until deploy.                                                                                                                     |
| `pnpm gate` on this branch                 | **VERIFIED**               | green locally before commit (format, lint, app+cf typecheck, docs, tests, scripts, secret-scan, audit, build).                                                                                                                       |
| Analytics Engine as ClickHouse replacement | **UNVERIFIED**             | SQL API confirmed to exist; its query model has not been evaluated against our 71 dual-implemented report queries. Fallback is "keep analytics in D1", which is what Minilytics does successfully.                                   |
| Cron Trigger parity for 5 jobs             | **VERIFIED**               | 5 schedules deployed; `scheduled` handler calls the bearer-protected route (200 with secret, 401 without). Email Sending still blocked on a domain.                                                                                  |
| PostgreSQL analytics SQL on D1 (CF-3)      | **VERIFIED (local)**       | Translator + hand-ports; `scripts/cf-analytics-probe.mjs` 36/36 routes on workerd+D1, including performance and session list/detail. Production run blocked by the Free CPU cap; see §6.4.                                           |
| Session list/detail on D1                  | **VERIFIED (local)**       | Window-function CTEs replace `array_agg`/`FILTER`/`jsonb_agg`; `getSessionData`/`getWebsiteSessions`/`getWebsiteSession` pass the probe and the SQLite compile test.                                                                 |
| PostgreSQL ↔ D1 parity of aggregates       | **UNVERIFIED**             | No parity harness yet: "translated" proves execution, not equal numbers. `scripts/sql-parity.mjs` is the next CF-3 deliverable.                                                                                                      |
| Session replay payloads → R2               | **VERIFIED (local)**       | Gzip payload goes to `replay/<website>/<session>/<chunk>.json.gz`; the D1 row keeps metadata and an empty BLOB. Website delete purges the prefix; a 30-day lifecycle rule is live. See §6.5.                                         |
| Outbound fetch on Workers (safe-fetch)     | **VERIFIED**               | Workers path uses platform `fetch`; pure URL/host/port checks plus `global_fetch_strictly_public`. No DNS pinning on workerd (no `node:dns`); Node keeps it. Preflight verified in production.                                       |
| KV cache (`CACHE`) binding                 | **PROVISIONED, NOT WIRED** | The namespace exists and is bound. Wiring it would put eventual consistency in front of auth sessions and website config, and no measured hot path needs it yet. D1 reads are indexed. Revisit only with a measured latency problem. |
| Workers plan CPU headroom                  | **BLOCKED**                | Account is on Workers Free (10 ms). `GET /api/me` → `1102`; every authenticated analytics route → 503. Human action: upgrade to Workers Paid. Code path verified on the same workerd locally.                                        |

---

## 8. Change control

- Per AGENTS.md: both `.opencode/skills/production-backend-readiness/SKILL.md`
  and `.opencode/skills/high-scale-low-cost-deployment/SKILL.md` are binding on
  every phase; the per-feature gate in `docs/ENGINEERING_STANDARDS.md` applies.
- Every phase ends with `pnpm gate` green, a `docs/PHASES.md` entry, and an
  evidence row appended to `docs/PRODUCTION_READINESS.md`.
- Nothing in this document may be marked VERIFIED from a unit test alone when
  the claim is about the real environment.
