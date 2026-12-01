# Execution prompt — complete the Cloudflare-native migration (CF-1 → CF-6)

> **How to use:** paste this whole document into a fresh agent session (or tell
> the agent: _"Read `docs/CLOUDFLARE_MIGRATION_EXECUTION_PROMPT.md` and execute
> it phase by phase"_). It is self-contained: it carries the decisions, the
> verified platform facts, the constraints, and the per-phase work. The agent
> must not re-research settled questions and must not relitigate decisions.
>
> **Author date:** 2026-12-02 · **Written after:** phase CF-0 complete
> (`468cd7c`, `f9a4a0c`, `966a95d`, `db53995` on `feature/cloudflare-foundation`)

---

## 1. Mission

Move RevenueLens/Tartly — a Next.js 16 + Prisma 7 + PostgreSQL modular
monolith (~264k LOC, 140 API routes, tracker + session replay + first/last-touch
attribution + payment integrations) — to a **100% Cloudflare-native stack**,
phase by phase, keeping `pnpm gate` green at every merge, proving each phase
with real functional tests (not claims), until all seven release gates in
`docs/PRODUCTION_READINESS.md` are VERIFIED and the product is deployed on
Cloudflare.

**Definition of done (overall):**

1. The full Next.js app runs on Workers via `@opennextjs/cloudflare`
   (`main` = `.open-next/worker.js`), deployed to a real Cloudflare account.
2. All data lives in Cloudflare: D1 (relational), KV (cache), R2 (replay +
   backups), Queues (buffer), Analytics Engine or D1 rollups (time-series),
   Cron Triggers (jobs), Cloudflare Email Service (transactional mail).
3. Functional test suite (unit + HTTP harness + security probes + load) is
   green against the deployed environment, with raw output recorded.
4. `docs/PRODUCTION_READINESS.md` gates R1–R7 are VERIFIED with evidence rows;
   `docs/PHASES.md` has a dated entry per phase; `docs/production/LEAK_REGISTER.md`
   rows are re-verified against D1/KV/R2.
5. Costs are measured (rows-written per event, requests, storage) and recorded
   in `docs/architecture/CLOUDFLARE_MIGRATION.md` §7 — no guessed numbers.

---

## 2. Non-negotiable rules (from AGENTS.md — violating any of these fails review)

1. **VERIFY BEFORE ASSUMING.** Read the actual code, lockfile, schema. Nothing
   in this prompt replaces reading the file it points at.
2. **PRESERVE the analytics engine.** Tracker, ingest, replay, attribution,
   payment integrations change only for a verified bug, a tenant-isolation
   need, or a measured commercial reason. Port, don't rewrite.
3. **No technology upgrades out of preference.** Keep versions unless there is
   a documented reason.
4. **Modular monolith.** No microservices, no new infrastructure classes
   without written cost/complexity justification.
5. **Tenant isolation is the top security requirement.** Every tenant-owned
   read/write/delete is scoped by workspace/website and authorized centrally.
   Frontend hiding is never security. A cross-tenant leak is a critical
   failure.
6. **Two payment contexts, never mixed:** (A) platform billing = Dodo
   (unchanged, external SaaS); (B) customer analytics integrations =
   Stripe/Dodo/Lemon Squeezy/Polar/Yolfi webhooks (unchanged, external SaaS).
   Cloudflare replaces neither; only webhook host URLs change.
7. **Secrets:** never hardcode, never commit, never expose to browser code or
   API responses or logs. `.dev.vars` is gitignored; production secrets go
   through `wrangler secret put`.
8. **LICENSE/BRAND:** MIT LICENSE intact; remove Talivia branding from
   customer-facing UI; never imply affiliation.
9. **Centralize** branding in `src/lib/brand.ts`, plans/entitlements in
   `src/lib/plans.ts` (authoritative — no limit hardcoded in a component).
10. **NO FABRICATION.** Any external fact (price, quota, competitor claim) must
    be fetched from a source with URL + read date, or marked `UNVERIFIED`.
    Claim only what was actually run.
11. **IF BLOCKED** (no credential/service): stub behind the existing
    interface, label `UNVERIFIED`, document the exact human action, continue
    the rest of the phase. Never silently skip.
12. **KEEP THE BUILD GREEN.** `pnpm gate` (format, lint, typecheck app+cf,
    docs, tests w/ coverage, scripts, secret-scan, audit, production build)
    must pass before every merge.
13. **NO DARK PATTERNS.** No fake invoices/statuses/testimonials/counts.
14. **Both repo skills are binding** on every feature:
    `.opencode/skills/production-backend-readiness/SKILL.md` and
    `.opencode/skills/high-scale-low-cost-deployment/SKILL.md`; tick the
    per-feature gate in `docs/ENGINEERING_STANDARDS.md` for every phase slice.

**Status vocabulary — use only these:** `VERIFIED` (ran it, captured output)
· `UNVERIFIED` (implemented, not proven) · `BLOCKED` (needs credential/human/
decision) · `N/A: <reason>`.

---

## 3. Current state (post CF-0) — what exists, what does not

**Branch:** `feature/cloudflare-foundation` (from `main` at `2acdbfd`).
**Gate:** `pnpm gate` GREEN on this branch — 251 test files / 1,313 tests
passed (1 skipped), full pipeline, receipt `/tmp/opencode/cf0-gate.log`
(the log is ephemeral; re-run to refresh).

| Artefact                                                    | Path                                                                                 | State                                                                                                                                                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Worker config (D1 + commented binding inventory)            | `wrangler.jsonc`                                                                     | DONE — `database_id` is a **placeholder**; replace after `wrangler d1 create revenuelens`                                                                          |
| D1 schema (website, session, website_event, event_data)     | `cf/migrations/0001_core.sql`                                                        | DONE — epoch-ms INTEGER times, reduced index set (documented divergence)                                                                                           |
| D1 schema (per-website hashed API keys)                     | `cf/migrations/0002_slice_api_key.sql`                                               | DONE — `sha512(token + sha512(APP_SECRET))`, byte-identical to `src/features/websites/lib/api-key.ts`                                                              |
| Slice worker: health / tracker ingest / tenant-scoped stats | `cf/worker.ts`                                                                       | DONE — proven locally (matrix below)                                                                                                                               |
| OpenNext config (used from CF-2)                            | `open-next.config.ts`                                                                | DONE — R2 incremental cache                                                                                                                                        |
| Credential inventory                                        | `.dev.vars.example`                                                                  | DONE — copy to `.dev.vars` (gitignored)                                                                                                                            |
| Typecheck split                                             | `tsconfig.cf.json` + `cf` excluded from `tsconfig.json`; `gate:typecheck` runs both  | DONE — **never merge these configs**: loading workers-types into the app merges Response/Request with lib.dom and breaks ~30 call sites (verified both directions) |
| Scripts                                                     | `cf:dev`, `cf:migrate`, `cf:migrate:remote`, `cf:deploy`, `cf:types`, `cf:typecheck` | DONE                                                                                                                                                               |
| Architecture plan CF-0…CF-6                                 | `docs/architecture/CLOUDFLARE_MIGRATION.md`                                          | DONE — read §2 (verified quotas/limits), §5 (phase table), §6 (CF-0 evidence), §7 (open risks)                                                                     |

**Local slice verification matrix (all VERIFIED 2026-12-02, local workerd +
local D1):** migrations apply (12 + 4 statements); health 200 + security
headers; ingest 202; duplicate `eventId` → `duplicate:true` (one row); origin
mismatch 403; unknown website 404; bot UA acknowledged not stored; stats 401
(no/bad key) → 200 (own key) → 404 (cross-tenant probe) → 200 via
`x-talivia-api-key` header. **The BOLA/IDOR defect found during CF-0 (global
bearer token allowed reading any `website_id`) was fixed by key-scoped auth —
every new endpoint you build must pass this same probe matrix.**

**Not yet done:** CF-1…CF-6 (below). No Cloudflare account resources exist
(no D1 database, no KV/R2/queues, no deploy). `pnpm cf:types` deliberately
never run — its generated reference file would leak workers globals into the
app typecheck.

**Foreign work in the tree:** 41 modified/untracked `src/**` files belong to
`feature/landing-polish` (another session). **Never stage them.** If a branch
switch blocks on a dirty file, park only that file:
`git stash push -m "WIP: <file> (parked)" -- <file>` (pattern proven).

---

## 4. Decisions already made — do not relitigate

| #   | Decision                                                                                                                                                                                                                                                                            | Source                        |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| 1   | **All-Cloudflare: D1 everywhere.** Postgres → D1 (not Hyperdrive+Neon, not a split architecture).                                                                                                                                                                                   | owner, 2026-12-02             |
| 2   | Redis → KV + isolate memo · ClickHouse → Analytics Engine **or** D1 rollups (decide in CF-3 by measurement) · Kafka → Queues · replay blobs → R2 · Resend → Cloudflare Email Service · croner → Cron Triggers · Docker VPS → Workers · maxmind → `request.cf` · `sharp` → CF Images | `CLOUDFLARE_MIGRATION.md` §1  |
| 3   | Unchanged (no Cloudflare equivalent): Dodo platform billing, all customer payment integrations, Google OAuth. Only webhook URLs change host.                                                                                                                                        | AGENTS.md rule 7              |
| 4   | Strangler pattern: `cf/worker.ts` owns the Worker until CF-2 flips `main` to `.open-next/worker.js`; slice routes are re-homed then.                                                                                                                                                | `wrangler.jsonc` header       |
| 5   | D1 index set stays reduced (Postgres had 12+14 indexes on session/website_event; every index is an extra written row). Read-perf trade, not correctness.                                                                                                                            | `cf/migrations/0001_core.sql` |
| 6   | Fallback if D1 proves unworkable: **Hyperdrive + Neon** — may only be proposed in writing to the owner with measured evidence; never switch unilaterally.                                                                                                                           | owner decision 1              |

---

## 5. Verified platform facts (read 2026-12-02 — cite these, do not re-research)

Sources: `developers.cloudflare.com/d1/platform/pricing|limits`,
`developers.cloudflare.com/workers/platform/pricing`,
`developers.cloudflare.com/email-service/platform/pricing`,
`opennext.js.org/cloudflare` — full URL list in `CLOUDFLARE_MIGRATION.md` §3.

**Quotas**

|                  | Free                           | Paid                                                      |
| ---------------- | ------------------------------ | --------------------------------------------------------- |
| Workers requests | 100k/day                       | 10M/mo incl., +$0.30/M                                    |
| Workers CPU      | 10 ms/inv                      | 30M CPU-ms/mo incl., +$0.02/M; 5 min max                  |
| Static assets    | free, unlimited                | free, unlimited                                           |
| D1 rows read     | 5M/day                         | 25B/mo incl., +$0.001/M                                   |
| D1 rows written  | **100k/day**                   | 50M/mo incl., +$1.00/M                                    |
| D1 storage       | 5 GB                           | 5 GB incl., +$0.75/GB-mo; max DB 10 GB paid / 500 MB free |
| Email Sending    | **verified destinations only** | 3,000/mo incl., then $0.35/1,000                          |

**Hard limits that change code:** bound params/query **100** (chunk `IN`
lists at ≤90 — Minilytics does) · `UNION` terms **5** · `LIKE`/`GLOB`
pattern **50 bytes** · columns/table **100** · row/value size **2 MB** (replay
payloads cannot live in D1 → R2) · SQL statement 100 KB · query 30 s ·
queries/invocation 1000 paid · simultaneous D1 connections **6** ·
**single-threaded per database** → `db.batch()` (one round trip) is the
primary throughput lever · unindexed filters billed as full scans.

**Cost floor (this is the low-cost practice baseline):** Workers Paid $5/mo is
required at launch (Free's 100k req/day and 100k rows-written/day cannot serve
a commercial tracker); email paid is required for real recipients; D1 has **no
egress charges** — **writes** are the cost risk, so every phase must measure
`meta.rows_written` per event.

**Toolchain:** `next@16.4.6`, `wrangler@4.170.0`,
`@opennextjs/cloudflare@1.20.19` (supports all Next 16 minor/patch; Next 16.1+
needs wrangler ≥ 4.59.2), `@cloudflare/workers-types@5.20261129.1`.

---

## 6. Environment constraints (this machine)

- 7.1 GB RAM total, **~2.5–5 GB available**, Firefox + opencode are the big
  consumers; swap in use. **Check `free -h` before heavy steps.**
- Never run two heavy jobs in parallel. Stop `wrangler dev` before
  `gate:build` / `gate:test`. One `next build` at a time.
- Websearch tool returns HTTP 402 (quota exhausted) — use Firecrawl or
  Context7 for any needed web research; better: don't re-research §5.
- `pnpm` only (lockfile `pnpm-lock.yaml`). Node v24.
- Local dev loop: `pnpm cf:migrate` (apply D1 migrations locally) →
  `pnpm cf:dev` (workerd on :8787, reads `.dev.vars`) → curl matrix →
  `pkill` by PID (never `pkill -f "wrangler dev"` — it matches your own
  shell's command line).

---

## 7. Testing strategy (applies to every phase — this is the backbone)

Four layers; a phase is not done until all applicable ones pass and the raw
output is captured.

1. **Unit tests (vitest, existing harness).** Co-located `*.test.ts` next to
   the module, same day as the code. Existing mocks of `@/lib/prisma` must be
   updated when the data layer changes — never delete a test to make a port
   easier. Repo bar: keep the suite at 100% of prior test count + new tests.
2. **Functional HTTP harness.** Extend the pattern of
   `scripts/local-smoke.mjs` into `scripts/cf-smoke.mjs`: starts from a clean
   local D1, seeds a workspace+website+API key, drives the full journey over
   HTTP (tracker beacon → stored row → dashboard read → auth flows → webhook
   signature → cron job invocation), prints a PASS/FAIL line per check, exits
   non-zero on any failure. Run it against `wrangler dev` each phase and
   against the deployed `workers.dev` URL in CF-6. Also run
   `pnpm smoke:local` (existing) to prove the Node side still works until
   CF-2 retires it.
3. **Security probe matrix (mandatory for every new/changed endpoint).**
   Scripted curl assertions: no credentials → 401; wrong/expired/revoked
   credential → 401; valid credential + **another tenant's id** → 404 (never
   403, never 200-with-zeros); SQLi-shaped inputs in every string field →
   stored/returned verbatim, never executed; body over cap → 413; rate-limit
   → 429 with `Retry-After`. Output appended to the phase evidence.
4. **Load + cost measurement.** Adapt `scripts/load-ingest.mjs` to hit the
   slice/ingest endpoint with N events at concurrency C; record p50/p95/p99,
   error rate, and **`meta.rows_written` per event** (the D1 cost driver) and
   rows-read per dashboard query. Seed a dataset of ≥100k events for query
   timing in CF-3. Raw output → `docs/LOAD_TEST.md` + evidence ledger (R7).

**Also keep green every phase:** `pnpm gate` (includes coverage), the CF-0
matrix (regression), tracker/recorder rollup builds, and webhook signature
fixtures (payment webhooks are money-path — a broken signature check is an R4
failure).

**Evidence discipline:** append one ledger row per proof to
`docs/PRODUCTION_READINESS.md` §3 and a dated entry to `docs/PHASES.md` per
phase (append-only — never rewrite old entries). Mark production-only claims
`UNVERIFIED` until they run against the deployed account.

---

## 8. Phase plan

Each phase: branch `feature/cf-<N>-<slug>` from the current integration branch
→ build code + tests together → `pnpm gate` green → commit in reviewable
chunks → append PHASES.md + evidence rows → continue. CI does not exist
(removed 2026-11-30); **the local gate is the gate** — record its receipt.

### CF-1 — Identity, attribution, edge controls (goal: a real event is fully attributed in D1)

**Tasks**

1. **Visitor identity:** port the visitor derivation + first/last-touch
   attribution from `src/features/analytics/server/send/handler.ts`
   (`captureFirstTouch`, visitor upserts) and `prisma/schema.prisma` models
   `Visitor`, `VisitorIdentityLink`, `CustomerIdentity` into D1 tables
   (new migration `0003_*.sql`; keep `@map` column names; epoch-ms times;
   only indexes that serve the two dominant query shapes). The slice currently
   writes `visitor_id = NULL` — make it real.
2. **UTM/click-id parsing:** parse `utm_*`, `gclid`, `fbclid`, `msclkid`,
   `ttclid` from the beacon URL on ingest (columns already exist in
   `website_event`; the slice writes NULLs). Unit-test edge cases
   (missing/empty/oversized/malformed).
3. **Geo:** port `src/features/analytics/lib/detect.ts` header precedence
   (`cf-*` first) to read `request.cf` on Workers; **delete the maxmind path**
   (`node:fs` cannot run on Workers; the `geo/GeoLite2-City.mmdb` file was
   operator-provisioned and is now unnecessary). Keep `SKIP_LOCATION_HEADERS`.
4. **Rate limiting:** keep the isolate fixed-window for the hot path, but
   document (and implement if cheap) the global ceiling: Cloudflare WAF
   rate-limiting rules — add a §4 row + human step for the dashboard rule.
   Auth/brute-force limiting stays the Postgres fixed-window design in
   `src/lib/rate-limit.ts` — port it to D1 in CF-2 with the auth stack.
5. **Queues (buffer):** implement `EVENT_QUEUE` binding (create with
   `wrangler queues create revenuelens-events`, uncomment in `wrangler.jsonc`).
   Make ingest write-path selectable: `direct` (default, Minilytics-style
   single `db.batch`) vs `queued` (enqueue; consumer batch-writes). The
   decision between them is made by **measurement in this phase**: run the
   load harness both ways, compare p99 and rows-written, record the number.
   Do not assume queues are better.
6. **`meta.rows_written` instrumentation:** every write path records its
   rows-written count (from D1 `run()` meta) so the cost model in §5 stays
   measured, not guessed.

**Tests:** attribution unit tests (first touch, last non-direct touch,
returning visitor), UTM parser units, geo precedence units, origin-binding
regression, duplicate- eventId under concurrency (`Promise.all` of same beacon
→ exactly one row), rate-limit probe (1201st request → 429), queue-vs-direct
parity test (same input → same stored rows), full `cf-smoke` journey.
**Exit gate:** an event round-trips with visitor + first/last-touch attribution
in D1, proven by a query in the harness output; `pnpm gate` green; load numbers
(rows-written/event, p99) recorded in `CLOUDFLARE_MIGRATION.md` §7.

### CF-2 — Full app on Workers (the big one: Prisma/Next → D1/Workers)

**Investigate first (do not assume):** Prisma 7 driver-adapter support for D1 —
search npm/GitHub for an official or maintained community
`@prisma/adapter-d1`-style package; record URL + date + version. Two accepted
strategies:

- **Strategy A (adapter):** a maintained D1 driver adapter exists →
  `src/lib/prisma.ts` swaps `@prisma/adapter-pg` for it; retry layer
  (`src/lib/db-retry.ts` Neon codes) is re-scoped to D1 errors; per-query
  `SET search_path` removed (D1 has no schemas); `$transaction` mapped to
  `db.batch`.
- **Strategy B (repository rewrite):** no adapter → inventory the **used**
  Prisma surface with a script (model × operation × call-site counts; known
  baseline: 386 model call sites / 132 importers / 30 raw sites / 9
  transactions), then implement a thin Prisma-client-compatible facade over
  D1 **only for the used surface**, behind the existing `src/lib/prisma.ts`
  import path so call sites don't churn. Port order: auth/session →
  workspaces/memberships → websites → billing → analytics mirror tables.

Either way: **raw-SQL sites (116) port by hand with bound params**, respecting
§5 limits (100 params, 50-byte LIKE). This is the largest work item — timebox
it, and keep tenant scoping (`workspace_id`/`website_id` in every WHERE) as
the review focus.

**Other CF-2 tasks**

1. OpenNext build: run `opennextjs-cloudflare build` (create
   `NEXT_INC_CACHE_R2_BUCKET` per §4 of the arch doc), flip `wrangler.jsonc`
   `main` to `.open-next/worker.js`, keep `cf/worker.ts` routes re-homed into
   the pipeline (or kept as Worker routes ahead of the Next handler — match
   Minilytics's `run_worker_first: ["/api/*"]` pattern where it helps).
2. `next.config.ts`: add `initOpenNextCloudflareForDev()` for local dev;
   keep `headers()` (CSP/HSTS/CORS for `/api/send|batch|record|heartbeat`) —
   verify they still apply under OpenNext; remove `output: 'standalone'` and
   `dotenv/config` for the CF target.
3. **node:crypto idioms:** `pbkdf2Sync` → async WebCrypto `deriveBits`
   (password hashing path in `src/lib/crypto.ts` — verify stored hashes still
   verify: same PBKDF2 params, migrate-on-login if needed); `timingSafeEqual`
   → a constant-time compare helper (webhook signatures in
   `src/features/{billing,payments}/server/webhooks/*` are money-path);
   `createCipheriv('aes-256-gcm')` → WebCrypto AES-GCM (encrypted provider
   secrets must decrypt with the same `APP_SECRET` — test round-trip with an
   existing ciphertext fixture).
4. **node:zlib sync gzip** (replay write/read, umami import) →
   `CompressionStream`/`DecompressionStream` (async). `Buffer` stays via
   `nodejs_compat`.
5. **`src/lib/safe-fetch.ts`** (DNS-pinned SSRF guard, `node:http`): replace
   with a Workers-safe fetch policy (block private IP ranges by resolving via
   `dns.resolve`-equivalent is impossible on Workers — use a documented
   allowlist/`fetch` + Cloudflare's own protections, or keep the check as a
   pre-resolve via an external resolver; justify in writing).
6. **`sharp`/`next/image`:** disable the default optimizer for the CF target
   (`images: { unoptimized: true }`) or wire CF Images; verify the 3 `next/image`
   call sites render.
7. **Auth stack to D1:** sessions (`AuthSession`), rate-limit bucket
   (`RateLimitBucket`), API keys (already in D1), login lockout — port with
   the auth feature tests; `src/proxy.ts` needs no change (cookie-presence only).
8. **13 `runtime = 'nodejs'` routes** (imports ×3, backup, preflight, oss/
   updates, first-party-proxies): each either becomes Workers-compatible or is
   explicitly deferred with a written reason.
9. Secrets: `APP_SECRET` must be identical on Node (`.env`) and Workers
   (`.dev.vars`/`wrangler secret put`) during the dual-run window — one value,
   two homes, tested by minting a session on one side and verifying on the other.

**Tests:** strategy-A/B facade unit tests per model/operation; session cookie
round-trip; password hash verify (old hash + new hash); ciphertext decrypt
fixture; all five webhook signature verifications (stripe/lemonsqueezy/polar/
yolfi/dodo) against recorded fixtures; `cf-smoke` extended to register →
onboarding → create website → tracker beacon → dashboard read; cross-tenant
matrix on every newly ported endpoint; `pnpm gate` green (app typecheck must
still exclude `cf/`, cf typecheck must still pass).
**Exit gate:** deployed (or local-workerd) `/api/health` + login + one full
dashboard page render with `main = .open-next/worker.js`, evidence captured.

### CF-3 — Analytics query layer + replay + rollups

1. Port the Prisma branch of the71 dual-implemented report files
   (`src/features/analytics/server/queries/sql/**`) to D1 (the ClickHouse
   branch dies with CF-3; `runQuery()` collapses to one implementation — keep
   its fallback shape until proven, then simplify in one reviewed commit).
2. **Limit audit (likely the largest single work item):** grep every raw query
   for `IN (`, `UNION`, `LIKE`, `SELECT *`, unbounded `LIMIT`; rewrite to
   chunked params (≤90), ≤5 UNIONs, LIKE patterns ≤50 bytes (truncate or
   switch to prefix-indexed range scans), explicit column lists, hard result
   caps (Minilytics caps at 200 rows instead of cursors). Add a gate script
   `gate:d1-lint` (regex over `src/**/sql/**`) so a violating query cannot
   land again.
3. **Rollups:** add `website_event_stats_hourly`-equivalent in D1 (port the
   existing rollup shape from `db/clickhouse/schema.sql`), maintained by cron
   (CF-4) or on-write increments; measure dashboard p95 on a ≥100k-event
   seeded dataset with and without rollups — record both numbers, keep the
   winner.
4. **Replay → R2:** `REPLAY` bucket (create per §4); replay chunks gzip →
   R2 objects keyed `website_id/session_id/chunk`; metadata in D1; D1's 2 MB
   value cap makes this mandatory. 500-chunk/session and 10 MB caps preserved.
   Leak-register row re-check: raw replay payloads must never appear in
   relational tenant tables (AGENTS.md rule 5).
5. **ClickHouse/Kafka/Redis deletion:** with analytics on D1+R2, remove
   `src/lib/{clickhouse,kafka,redis}.ts` call paths **only after** the parity
   tests pass; update `runQuery`, retention job, and the import/backup
   features. Keep the modules as dead code only until CF-6, then delete.

**Tests:** query-shape lint (gate:d1-lint), report parity tests (seeded
fixture → expected aggregates), replay write/read round-trip through R2
(gzip correctness + size caps), retention job on seeded old rows (deletes
bounded batches — D1 migration guidance: batch ≤~1k rows per statement),
dashboard p95 measurement recorded.
**Exit gate:** p95 under target on seeded data with numbers in §7; replay
round-trip VERIFIED; no `LIKE`/`IN` violations (lint green).

### CF-4 — Cron, email, retention (operational jobs)

1. Replace `croner` (`src/instrumentation.ts` + `src/features/system/cron`)
   with `triggers.crons` in `wrangler.jsonc` — five jobs, same UTC schedules:
   `* * * * *` provider-webhook-cleanup (consider: per-minute on D1 is
   1,440 invocations/day — measure and, if needed, fold into a 5-minute
   cadence with a written reason), `15 3 * * *` auth-maintenance,
   `30 3 * * *` analytics-retention, `45 3 * * *` operational-data-retention,
   `0 4 * * *` usage-notices. Map `scheduled()` handler → existing job
   functions; keep each job's logic intact (port, don't rewrite).
2. **Email → Cloudflare Email Service:** new transport in `src/lib/email.ts`
   (fetch-based, same interface as `ResendTransport`), `EMAIL_FROM` /
   `CF_EMAIL_SENDER_ADDRESS` per `.dev.vars.example`; add the DNS records
   Cloudflare shows for the sending domain (human step — see §11).
   `LogTransport`'s `node:fs` outbox dies (keep it only for Node dev until
   CF-2 retires Node). Free-plan caveat: only verified recipients — paid plan
   required before launch (recorded in arch doc §2.1).
3. Retention jobs must run as **bounded batched deletes** (loop with LIMIT,
   sleep between batches) — D1 statements are single-threaded; a 30 s query
   timeout kills an unbounded DELETE.

**Tests:** cron handler unit tests (each job invoked with seeded rows →
expected deletes/notices); email transport unit test (payload shape, from
address) + one **real** send in production verification (UNVERIFIED until a
real inbox capture); usage-notice email content matches `src/lib/plans.ts`.
**Exit gate:** all five jobs fire on the deployed cron (execution logs
captured), a real email arrives, retention deletes seeded rows.

### CF-5 — Backups, alerting, load proof (R3/R6/R7)

1. **Backups:** scheduled export of D1 → SQL/CSV → R2 bucket
   (`revenuelens-backups`), retention policy, and a **restore drill**: restore
   into a scratch D1, row counts match, recorded (closes leak rows L13/L14 —
   update `docs/production/LEAK_REGISTER.md`).
2. **Alerting:** Cloudflare-native — Graphite/analytics alerts + email/webhook
   notifications for: worker error rate, D1 failures, cron failures, queue
   depth, budget thresholds. Named on-call contact + rollback path documented
   in `docs/RUNBOOK.md` (rewrite the VPS runbook for Workers).
3. **Load test (R7):** against the deployed environment, sustained ingest with
   p50/p95/p99, error rate, rows-written per event, cost per million events
   (compute from §5 quota prices with the measured numbers), dashboard read
   latency under load, retention still runs under that load. Raw output →
   `docs/LOAD_TEST.md`, ledger row for R7.
4. **Cost record:** fill `CLOUDFLARE_MIGRATION.md` §7 with measured usage →
   projected monthly cost at Free/Paid tiers (arithmetic shown, inputs cited).

**Exit gate:** restore drill VERIFIED, alerts fire in a synthetic failure,
R7 evidence row written.

### CF-6 — Launch review (close R1–R7)

1. Re-run the full security probe matrix against production (every endpoint,
   both auth forms, cross-tenant A/B) — R2 evidence.
2. Verify leak register L1–L14 against the Cloudflare stores — update rows.
3. `pnpm gate` on the release revision; tag; release ritual per
   `PRODUCTION_READINESS.md` §6 (adapted: `wrangler deploy` instead of VPS).
4. Owner sign-off on `docs/LAUNCH_CHECKLIST.md`; only then is the product
   ready to charge customers (R4 still needs the Dodo human items — see §11).

---

## 9. Security practices (every phase, checked in review)

- **Object-level authorization by construction:** the tenant id served to a
  caller comes from the credential (session → workspace membership → website),
  never from the URL; URL mismatch → 404. Probe every new endpoint with the
  CF-0 matrix (§7.3).
- **Bound parameters only** in SQL — never string interpolation (the ingest
  URL fields are attacker-controlled).
- **Origin binding always on:** event host must equal/be-subdomain-of the
  site domain (already in `cf/worker.ts`; keep it when re-homing routes).
- **Idempotency:** `event_id` PK + probe; webhook handlers keep their
  duplicate/forged-secret behaviour (tests exist — keep them green).
- **Secrets hygiene:** no secret in responses/logs/client bundles; per-website
  provider secrets stay encrypted at rest with `APP_SECRET`; rotation procedure
  documented in `src/lib/crypto.ts` stays valid on Workers.
- **Headers:** `nosniff`, `Referrer-Policy`, `X-Frame-Options`, CSP/HSTS from
  `next.config.ts` must survive the OpenNext port — verify by capture.
- **Rate limits + body caps + bot filter** on every public ingest surface.
- **Regression:** after each phase, run the cross-tenant probe suite and the
  webhook forgery suite; a failure blocks the merge.

## 10. Backend / scalability / cost practices (every phase)

- One `db.batch()` per request where possible (D1 single-threaded); ≤6
  concurrent D1 connections per invocation.
- Chunk any `IN (...)` at ≤90 params; ≤5 UNIONs; LIKE ≤50 bytes; explicit
  columns; hard LIMITs; 30 s query ceiling respected by bounded jobs.
- **Write amplification is the cost enemy:** measure `meta.rows_written` per
  event every phase; keep the reduced index set; prefer denormalised columns
  or hourly rollups over new indexes; batch retention deletes (~1k rows/stmt).
- Cache aggressively at the edge (KV for website config/auth session, isolate
  memo for hot reads — Minilytics's60 s Map pattern) before adding DB reads.
- Static assets (tracker `script.js`, recorder, Next assets) are free and
  unlimited — serve them as assets, never through the Worker where avoidable.
- No new infra classes without written cost/complexity trade-off (AGENTS.md
  rule 4); every quota in §5 is a design input, not trivia.
- Keep the modular monolith: one Worker, one D1, optional bindings — the
  Minilytics cost floor (2 bindings) is the aspiration; add a binding only
  when a phase's measurement justifies it.

## 11. Credentials & setup (exact human actions, in order)

Ask the human for these when the phase needs them; never block the rest of a
phase (rule 11):

| When              | Need                         | Command / action                                                                                                                                                                                                                             |
| ----------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| before any deploy | Cloudflare auth              | `npx wrangler login` **or** `export CLOUDFLARE_API_TOKEN=…` + `CLOUDFLARE_ACCOUNT_ID=…` (token permissions: Account D1/Workers Scripts/Workers KV/R2/Queues Edit; Zone Workers Routes Edit for a custom domain) — see `.dev.vars.example` §1 |
| CF-0/CF-1         | real D1 database             | `npx wrangler d1 create revenuelens` → paste `database_id` into `wrangler.jsonc` → `pnpm cf:migrate:remote`                                                                                                                                  |
| CF-1              | queue                        | `npx wrangler queues create revenuelens-events`                                                                                                                                                                                              |
| CF-2              | app secrets                  | `npx wrangler secret put APP_SECRET` (same value as `.env`)                                                                                                                                                                                  |
| CF-2              | custom domain                | point zone at the deployment; update `APP_URL`, Dodo/Google redirect URIs                                                                                                                                                                    |
| CF-3              | R2 buckets                   | `npx wrangler r2 bucket create revenuelens-replay` (+ `revenuelens-cache`, `revenuelens-backups` in CF-5)                                                                                                                                    |
| CF-3              | Analytics Engine (if chosen) | `npx wrangler analytics-engine dataset create revenuelens_events`                                                                                                                                                                            |
| CF-4              | email sending domain         | add Cloudflare Email → Sending DNS records to the zone; confirm verified recipients/paid plan                                                                                                                                                |
| CF-4              | Dodo webhook host            | update Dodo dashboard webhook URL to the new origin (platform billing — context A)                                                                                                                                                           |
| CF-6              | R4 human items               | Dodo test-mode product IDs, IP allowlist, test customer, measured add-on cost (`docs/PRICING_ECONOMICS.md`)                                                                                                                                  |
| CF-6              | R5 human items               | Google OAuth redirect URI, counsel review of legal pages                                                                                                                                                                                     |

`.env` (Node side, unchanged contents) and `.dev.vars` (Worker side) coexist
during the migration; `APP_SECRET` must match across both.

## 12. Per-phase workflow (the loop — do not stop after one phase)

1. Read `docs/PHASES.md`, `docs/ENGINEERING_STANDARDS.md`, and the owning
   module before touching code; load both binding skills.
2. Branch `feature/cf-<N>-<slug>`; never stage foreign WIP (§3).
3. Build code **and** tests together; tenant isolation and validation first.
4. Run `pnpm gate`; fix all failures (receipt → log file under
   `/tmp/opencode/`).
5. Commit in reviewable chunks (feat/chore/docs prefixes, as in CF-0).
6. Append the dated `docs/PHASES.md` entry (proof, caveats, UNVERIFIED list,
   next step) + evidence-ledger rows; update `CLOUDFLARE_MIGRATION.md` §5
   status column and §7 measurements.
7. If a phase needs a human (§11 table), state it, continue the rest.
8. Repeat for the next phase. Finish with CF-6 and the R1–R7 sign-off.

**Success is measured in captured outputs, not in prose. If you did not run
it, mark it UNVERIFIED.**
