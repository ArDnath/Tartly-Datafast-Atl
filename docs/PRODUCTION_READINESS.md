# Production readiness program

- **Status date:** 2026-12-02
- **Production revision:** `12227158e5716de3a19a50104705210e15858c54`
- **Verdict:** **NOT READY TO CHARGE CUSTOMERS.** The product is deployed and
  the core tracking path is proven end to end; gates R2–R7 below are open. The
  2026-11-29 owner decision replaced the two monthly plans with three one-time
  lifetime plans; R4 is re-opened against that model until live Dodo proof and
  add-on cost proof exist. On 2026-11-30 the owner removed all CI/CD and the
  VPS deploy path; R1 is re-opened until the new production environment has a
  verified gate. **2026-12-02: the owner decided the new production
  environment — everything runs on Cloudflare (Workers + D1), per
  `docs/architecture/CLOUDFLARE_MIGRATION.md`. That decision clears the
  blocker; R1 now rides on completing migration phases CF-0…CF-2.**
- **This is the only forward-looking readiness plan.** `docs/PHASES.md` is the
  historical record; `docs/LAUNCH_CHECKLIST.md` is the derived sign-off sheet;
  `docs/production/LEAK_REGISTER.md` holds the isolation controls.

Status vocabulary (used everywhere, no other words):

| Value          | Meaning                                                                      |
| -------------- | ---------------------------------------------------------------------------- |
| **VERIFIED**   | A command, stored row, or captured artefact proves it, with a date.          |
| **UNVERIFIED** | Implemented and tested in isolation, but not proven in the real environment. |
| **BLOCKED**    | Cannot proceed without a credential, a human action, or a decision.          |
| **N/A**        | Does not apply at this stage, with a one-line reason and a trigger.          |

## 1. Definition of production ready

Production ready means all seven release gates are **VERIFIED**. A green build
is not a gate; it is a precondition.

| Gate | Name              | Pass condition (evidence, not opinion)                                                                                                                                                                                                                             |
| ---- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R1   | Code and pipeline | `pnpm gate` green locally on the release revision; automated checks and deploy retired 2026-11-30 — the production environment was decided 2026-12-02 (Cloudflare Workers); **BLOCKED** until migration phase CF-2 deploys the app there and a deploy gate exists. |
| R2   | Tenant isolation  | A live A/B probe shows 401/403/404 and zero data for every cross-workspace and cross-website attempt; leak register rows L1–L5 are VERIFIED.                                                                                                                       |
| R3   | Data lifecycle    | Seeded old rows are actually deleted by the analytics retention job; account and website deletion purge every store; a restore from an off-host backup succeeds.                                                                                                   |
| R4   | Money             | Real Dodo test-mode checkouts for each one-time lifetime plan and forward upgrade, signed webhook entitlement, add-on purchase/cancellation, portal visit, and replayed webhook are recorded; add-on cost proof is in `docs/PRICING_ECONOMICS.md`.                 |
| R5   | Trust             | Verification, reset, invitation, usage, and dunning emails arrive from the verified domain; Google OAuth completes; legal pages are reviewed.                                                                                                                      |
| R6   | Operations        | Alerts fire for downtime, disk, worker lag, cron failure, and failed deploy; an on-call contact and a rollback path exist and were exercised.                                                                                                                      |
| R7   | Scale             | A deployed load test records p50/p95/p99, error rate, DB/queue saturation, and cost per million events; retention still runs under that load.                                                                                                                      |

## 2. Phase plan

Each phase has one exit gate. Work that does not move a gate does not belong in
the phase.

| Phase | Goal                             | Gate       | Owner               | Status                                                     |
| ----- | -------------------------------- | ---------- | ------------------- | ---------------------------------------------------------- |
| PR-0  | Truth, hygiene, green CI         | R1         | engineering         | COMPLETE — R1 VERIFIED                                     |
| PR-1  | Isolation and data lifecycle     | R2, R3     | engineering + VPS   | COMPLETE — R2/R3 VERIFIED                                  |
| PR-2  | Money path                       | R4         | human + engineering | BLOCKED (Dodo credentials/IP allowlist, add-on cost proof) |
| PR-3  | Trust path                       | R5         | human + engineering | BLOCKED (Resend, Google, counsel)                          |
| PR-4  | Operational floor                | R6         | engineering + human | NOT STARTED                                                |
| PR-5  | Scale proof                      | R7         | human (load window) | BLOCKED                                                    |
| PR-6  | Launch review                    | R1–R7      | owner               | NOT STARTED                                                |
| PR-CF | Cloudflare migration (CF-0…CF-6) | R1, R6, R7 | engineering + owner | IN PROGRESS — CF-2 done, CF-3 partial (2026-12-03)         |

### PR-0 — Truth, hygiene, green CI (gate R1)

| Task                                                               | Status   | Exit evidence                                                                     |
| ------------------------------------------------------------------ | -------- | --------------------------------------------------------------------------------- |
| One readiness plan, one docs index, one leak register              | VERIFIED | this file, `docs/README.md`, leak register                                        |
| Plan facts generated, not restated                                 | VERIFIED | `pnpm docs:check` + `src/lib/plan-facts.test.ts`                                  |
| Stale website limits corrected (retired Pro = 20)                  | VERIFIED | Historical PR-0 fix; current limits are generated from `src/lib/plans.ts`         |
| Pin the formatter so dependency PRs can pass                       | VERIFIED | `@biomejs/biome` = `2.6.6`; Dependabot ignores Biome; #58/#59/#60/#62 green       |
| Production build has no external network dependency                | VERIFIED | Inter is bundled in `src/fonts/`; `next/font/local`; build passes                 |
| Deploy-lock recovery documented for a cancelled build              | VERIFIED | `docs/RUNBOOK.md` → "another deploy is already running"                           |
| Deploy script survives rollback revisions (no stdin capture)       | VERIFIED | Historical: `scripts/deploy-script.test.mjs`, run 43936817147; removed 2026-11-30 |
| Current `main` deploy run is green (not a lock-contention failure) | VERIFIED | Historical: run 43934092294 for `2e88ca5`; VPS path retired 2026-11-30            |

### PR-1 — Isolation and data lifecycle (gates R2, R3)

| Task                                                                   | Status   | Exit evidence                                                                                                                    |
| ---------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Live cross-workspace probe on production (read, write, delete, export) | VERIFIED | 2026-11-17: A vs B IDs; every probe 401; B data intact; see PHASES                                                               |
| Analytics retention job with seeded old rows (ClickHouse)              | VERIFIED | 2026-11-17: PG+CH old rows deleted, fresh kept; see PHASES                                                                       |
| Operational retention job (webhook payloads, audit IPs, billing rows)  | VERIFIED | exercised against `talivia_test` 2026-12-01: old rows redacted, new rows untouched; 0 row deletions at 120 days (365-day window) |
| Website deletion purges PostgreSQL and ClickHouse                      | VERIFIED | 2026-11-17: all 8 PG tables + 5 CH tables = 0                                                                                    |
| Account deletion purges every store                                    | VERIFIED | 2026-11-17: B tombstoned, login 401, analytics 0; see PHASES                                                                     |
| Share links expire after 30 days                                       | VERIFIED | 2026-11-17: active 200, expired 404, cross-tenant 401                                                                            |
| Restore from an off-host backup                                        | VERIFIED | 2026-11-17: pg_restore 0 errors; counts match source; drill cleaned up                                                           |

### PR-2 — Money path (gate R4)

| Task                                                                 | Status  | Exit evidence                                                                  |
| -------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------ |
| Dodo test-mode one-time checkout for each lifetime plan              | BLOCKED | provider-confirmed entitlement + `/api/billing/access` `requiresPayment:false` |
| Dodo test-mode one-time checkout for each forward tier upgrade       | BLOCKED | upgrade product ID + confirmed higher-tier entitlement                         |
| Signed webhook unlocks the workspace without a redirect              | BLOCKED | `platform_subscription` lifetime row + confirmed webhook                       |
| Replayed and out-of-order webhooks are idempotent                    | BLOCKED | second delivery returns 200 and changes no row                                 |
| Customer portal opens and shows the real provider invoices           | BLOCKED | portal URL opens for the test customer                                         |
| Monthly add-on purchase and cancellation keep capacity to period end | BLOCKED | `workspace_addon` row + provider cancellation + period-end behaviour           |
| Measured incremental infrastructure cost justifies add-on prices     | BLOCKED | recorded numbers in `docs/PRICING_ECONOMICS.md` §3                             |
| A failed one-time payment produces a retry/dunning path              | BLOCKED | provider event → email → honest entitlement state                              |

The earlier local harness proved the subscription-era signed-webhook reducer,
but it predates the lifetime model; its result is **UNVERIFIED** against the
one-time plan and add-on flows. R4 stays BLOCKED until real Dodo test-mode
checkouts, add-on cancellation, and the cost proof are recorded.

### PR-3 — Trust path (gate R5)

| Task                                                            | Status       | Exit evidence                                                                                                                                   |
| --------------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Resend delivers verification, reset, invitation, usage, dunning | BLOCKED      | inbox captures from the verified domain                                                                                                         |
| Google OAuth completes sign-in and creates a session            | BLOCKED      | session cookie + `/api/me` identity                                                                                                             |
| Security headers verified live (HSTS, CSP, nosniff, frame)      | UNVERIFIED   | `curl -I` output recorded                                                                                                                       |
| Licence risk closed: `ua-parser-js` is AGPL-3.0-or-later        | **VERIFIED** | replaced with a dependency-free regex classifier in `src/features/analytics/lib/detect.ts` (2026-12-01); dependency removed; `pnpm audit` clean |
| Legal pages reviewed by counsel                                 | BLOCKED      | written sign-off; subprocessor list confirmed                                                                                                   |

### PR-4 — Operational floor (gate R6)

Nothing in this phase exists today; it is the largest unmitigated risk.

| Task                                                     | Status      | Exit evidence                                   |
| -------------------------------------------------------- | ----------- | ----------------------------------------------- |
| External uptime check on `/api/health/ready` every 60 s  | NOT STARTED | a deliberate failure pages the owner            |
| Disk alert at 75% and 85%                                | NOT STARTED | test notification recorded                      |
| Kafka worker heartbeat / consumer lag alert              | NOT STARTED | forced pause produces an alert                  |
| Cron completion alert (daily jobs silent for 26 h)       | NOT STARTED | skipped run produces an alert                   |
| Failed release alert                                     | NOT STARTED | notification received from the new environment  |
| Encrypted off-host backup copy (S3/B2, not the same VPS) | BLOCKED     | object listing + checksum; restore drill passes |
| Documented on-call contact and escalation                | NOT STARTED | `docs/RUNBOOK.md` updated with a named contact  |

### PR-5 — Scale proof (gate R7)

| Task                                                             | Status  | Exit evidence                                            |
| ---------------------------------------------------------------- | ------- | -------------------------------------------------------- |
| Load window agreed with the owner (avoid real-customer impact)   | BLOCKED | written window and rollback plan                         |
| Sustained ingest test with p50/p95/p99 and error rate            | BLOCKED | `docs/LOAD_TEST.md` entry with the raw output            |
| Saturation observed: CPU, memory, disk IOPS, DB connections, lag | BLOCKED | captured metrics for the same window                     |
| Cost per million events derived from the measured run            | BLOCKED | updated `docs/PRICING_ECONOMICS.md` with the real number |
| Retention job still completes under that load                    | BLOCKED | job log for the same period                              |

### PR-6 — Launch review (all gates)

| Task                                                   | Status      | Exit evidence                                   |
| ------------------------------------------------------ | ----------- | ----------------------------------------------- |
| Every gate R1–R7 has a dated VERIFIED row below        | NOT STARTED | this file                                       |
| `docs/LAUNCH_CHECKLIST.md` signed off by the owner     | NOT STARTED | checklist committed                             |
| Pricing and competitor claims re-fetched on launch day | NOT STARTED | sources with URL + date                         |
| Support inbox and status page live                     | NOT STARTED | addresses published on `/support` and `/status` |
| Rollback rehearsal on the current host                 | NOT STARTED | previous SHA served, then forward-restored      |

## 3. Evidence ledger

Append only. One row per proof. Never overwrite a VERIFIED row; add a new one.

`core` rows record that the product works; they support R1 but do not close a
release gate on their own.

| Date       | Gate | Evidence                                                                                                                                                                                                                                                                                                                    | Result                                                                                                    |
| ---------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 2026-11-16 | R1   | `pnpm gate` on `8068012` (235 files, 1,156 tests, 78 pages)                                                                                                                                                                                                                                                                 | PASS — `/tmp/opencode/gate-rate-limit.log`                                                                |
| 2026-11-16 | R1   | `/api/health/ready` returned `8068012`, `database:"up"`                                                                                                                                                                                                                                                                     | VERIFIED                                                                                                  |
| 2026-11-16 | R1   | 9 public routes returned 200/307 (health, `/`, pricing, docs, login, signup, app, robots, sitemap)                                                                                                                                                                                                                          | VERIFIED                                                                                                  |
| 2026-11-16 | R1   | `/pricing` rendered "1 website" / "20 websites"                                                                                                                                                                                                                                                                             | VERIFIED — matches `src/lib/plans.ts`                                                                     |
| 2026-11-16 | core | Firefox → production tracker → ClickHouse; stats API 1/1/1; test rows deleted                                                                                                                                                                                                                                               | VERIFIED — see `docs/PHASES.md` 2026-11-16                                                                |
| 2026-11-16 | R3   | Six ClickHouse global TTLs applied and present in `system.tables`                                                                                                                                                                                                                                                           | PARTIAL — tenant-scoped job not run                                                                       |
| 2026-11-16 | R6   | No alerting configuration exists (no uptime check, no error tracker, no disk alert)                                                                                                                                                                                                                                         | FAIL — open                                                                                               |
| 2026-11-17 | R1   | `pnpm gate` on `91abed0` (236 files, 1,160 tests, 78 pages)                                                                                                                                                                                                                                                                 | PASS — `/tmp/opencode/gate-deploy-script-file.log`                                                        |
| 2026-11-17 | R1   | CI green on `main` `2e88ca5` (run 43932610094)                                                                                                                                                                                                                                                                              | VERIFIED                                                                                                  |
| 2026-11-17 | R1   | Deploy run 43934092294 for `2e88ca5`; `/api/health/ready` returns that SHA; 8/8 smoke routes 200                                                                                                                                                                                                                            | VERIFIED                                                                                                  |
| 2026-11-17 | R1   | Rollback run 43936817147 served `577c7a0`; forward run 43938446979 restored `2e88ca5`                                                                                                                                                                                                                                       | VERIFIED                                                                                                  |
| 2026-11-17 | R5   | Billing 503 incident: Dodo 409 `PREVIOUS_PAYMENT_PENDING` was blind-caught as 503 with no log; shared error mapping + logging shipped (#79); live 409 verified via `previewChangePlan`                                                                                                                                      | VERIFIED — see `docs/PHASES.md` 2026-11-17                                                                |
| 2026-11-17 | R5   | Deploy for `13f983f` (runs 44118022166, 44119574655); smoke passed; deployed bundle contains `change_plan.failed`                                                                                                                                                                                                           | VERIFIED                                                                                                  |
| 2026-11-17 | R1   | Deploy-script stdin capture found (runs 43913859561, 43927454606) and fixed (#68, #69)                                                                                                                                                                                                                                      | VERIFIED — regression test in gate                                                                        |
| 2026-11-17 | core | `docker builder prune` reclaimed 31.11 GB; host disk 76% → 46%                                                                                                                                                                                                                                                              | VERIFIED                                                                                                  |
| 2026-11-17 | R1   | Dependabot excludes `@biomejs/biome`; #61 closed (its only failure was the 2.6.7 Markdown format)                                                                                                                                                                                                                           | VERIFIED — policy in `.github/dependabot.yml`                                                             |
| 2026-11-17 | R2   | A/B probe on production: 11 cross-tenant attempts returned 401; B data intact                                                                                                                                                                                                                                               | VERIFIED                                                                                                  |
| 2026-11-17 | R2   | Share expiry: active 200, expired 404, cross-tenant share id 401                                                                                                                                                                                                                                                            | VERIFIED                                                                                                  |
| 2026-11-17 | R2   | API-key scope: key reads only its website; param ignored; revoked → 401                                                                                                                                                                                                                                                     | VERIFIED                                                                                                  |
| 2026-11-17 | R3   | Retention job on seeded rows: PG events/eventData/sessionData/replays/sessions 1 each deleted; fresh kept; CH 1 event + 1 replay deleted; 0 pending mutations                                                                                                                                                               | VERIFIED                                                                                                  |
| 2026-11-17 | R3   | Website deletion: 8 PG tables + 5 CH tables = 0 for the deleted website                                                                                                                                                                                                                                                     | VERIFIED                                                                                                  |
| 2026-11-17 | R3   | Account deletion: tombstoned, login 401, analytics purged by the job                                                                                                                                                                                                                                                        | VERIFIED                                                                                                  |
| 2026-11-17 | R3   | Off-host restore: no S3/B2 configured (L13 OPEN)                                                                                                                                                                                                                                                                            | BLOCKED — human                                                                                           |
| 2026-11-17 | R3   | Off-host restore drill: rclone copy to B2; pg_restore 0 errors; counts match source; drill cleaned up                                                                                                                                                                                                                       | VERIFIED                                                                                                  |
| 2026-11-25 | R1   | Dependency groups #86/#87 reconciled on head `427c361`; local `pnpm gate` green (1,227 tests), CI green on PR and on merged `1222715`                                                                                                                                                                                       | VERIFIED — see `docs/PHASES.md`                                                                           |
| 2026-11-25 | R1   | Deploy run `45580914994` for `1222715` succeeded after ~35 min; post-deploy smoke passed; `/api/health/ready` returns that SHA with `database:"up"`                                                                                                                                                                         | VERIFIED — supersedes the 2026-11-24 build timeout                                                        |
| 2026-11-25 | R1   | Open PR #84 (actions/dependency-review-action 5.0.1) still has failing CI                                                                                                                                                                                                                                                   | BLOCKED — not merged, not claimed green                                                                   |
| 2026-11-29 | core | Local harness: signed `subscription.active` leaves `requiresPayment:true`; signed `payment.succeeded` makes it `false`; replay returns `duplicate`; forged and wrong-context secrets are rejected                                                                                                                           | VERIFIED — `/tmp/opencode/qa-functional-final.log`                                                        |
| 2026-11-29 | R4   | Real Dodo checkout still rejects this host with `IP_ADDRESS_NOT_ALLOWED`                                                                                                                                                                                                                                                    | BLOCKED — human allowlist/test key                                                                        |
| 2026-11-29 | core | Collector non-billable types no longer consume quota; duplicate `eventId` returns `duplicate` and inserts one row                                                                                                                                                                                                           | VERIFIED — 19/19 collector tests + harness                                                                |
| 2026-11-29 | R7   | Local-only 200-event probe, concurrency 10: 200/200 status 200, p50 420 ms, p95 602 ms, p99 656 ms                                                                                                                                                                                                                          | UNVERIFIED — not a deployed load test                                                                     |
| 2026-11-29 | R1   | `pnpm gate` on the QA-hardening branch                                                                                                                                                                                                                                                                                      | PASS — `/tmp/opencode/qa-gate-final.log`                                                                  |
| 2026-11-29 | core | `pnpm smoke:local` register → onboarding → confirmed `platform_subscription` → `/api/send` → stats 1/1/1; install status flips                                                                                                                                                                                              | VERIFIED — local-smoke fix                                                                                |
| 2026-11-29 | R1   | Full suite on the QA branch: 245 files passed, 1 skipped; 1,257 tests passed, 1 skipped; typecheck, format, docs, deploy smoke (17/17), audit and production build (72s) all pass                                                                                                                                           | VERIFIED — `/tmp/opencode/qa-build.log`                                                                   |
| 2026-11-29 | R4   | Lifetime plan/add-on/upgrade facts generated from config; `pnpm gate:docs` pass and 16/16 scoped plan/plan-facts tests pass. This is config/doc proof only, not Money proof.                                                                                                                                                | UNVERIFIED — no live Dodo state                                                                           |
| 2026-11-29 | R4   | Add-on prices remain PROPOSED / UNVERIFIED; measured incremental infrastructure cost not recorded                                                                                                                                                                                                                           | BLOCKED — human cost proof                                                                                |
| 2026-11-29 | R1   | Full gate on lifetime-plan branch: 245 files / 1294 tests passed (1 skipped each), format/lint/typecheck/docs/deploy/build green                                                                                                                                                                                            | PASS — `/tmp/opencode/lifetime-gate-final.log`                                                            |
| 2026-11-29 | R4   | Local browser QA: lifetime prices, add-on status, top-nav logout and bottom upgrade verified; legacy payment separated from authoritative plan price                                                                                                                                                                        | VERIFIED UI only — live Dodo still BLOCKED                                                                |
| 2026-12-02 | R1   | Owner decided the production environment: everything on Cloudflare, data layer on D1 (all-Cloudflare)                                                                                                                                                                                                                       | VERIFIED — `docs/architecture/CLOUDFLARE_MIGRATION.md`                                                    |
| 2026-12-02 | R1   | Full `pnpm gate` on `feature/cloudflare-foundation`: format, lint, app+cf typecheck, docs, scripts, secret-scan, audit, 251 test files / 1,313 tests passed (1 skipped), production build                                                                                                                                   | PASS — `/tmp/opencode/cf0-gate.log`                                                                       |
| 2026-12-02 | core | CF-0 slice on local workerd+D1: migrations 0001/0002 apply (12+4 statements); ingest 202, duplicate `eventId` → `duplicate:true`, origin mismatch 403, unknown site 404, bot UA dropped; stats 401/401/200/404 (cross-tenant); BOLA defect found via probe and fixed with per-website hashed API keys                       | VERIFIED — `docs/architecture/CLOUDFLARE_MIGRATION.md` §6                                                 |
| 2026-12-02 | core | CF-1 identity parity: 55 unit tests prove Worker visitor/session/event ids, salt periods and tokens equal the Node collector; real tracker tokens (`e_…`/`s_…`) accepted, which CF-0 rejected                                                                                                                               | VERIFIED — `cf/lib/*.test.ts`                                                                             |
| 2026-12-02 | core | CF-1 functional matrix `scripts/cf-smoke.mjs` on local workerd+D1: **35/35 passed** (health, ingest, idempotency, origin, bots, body cap, timestamp window, auth, cross-tenant 404, UTM + 9 click ids, sensitive-param stripping, first touch immutable, returning visitor id, geo, device, rate limit 429 at request 1201) | VERIFIED — `docs/architecture/CLOUDFLARE_MIGRATION.md` §6.1                                               |
| 2026-12-02 | R7   | CF-1 local cost/latency probe, 500 events @ concurrency 10: direct 139.2 req/s, p99 121.3 ms, 5.70 `rows_written`/event; queued 50.8 req/s, p99 5,548.9 ms, same rows. Decision: direct default                                                                                                                             | VERIFIED (local) — `docs/LOAD_TEST.md`; production UNVERIFIED                                             |
| 2026-12-02 | R1   | Full `pnpm gate` on `feature/cf-1-identity` after CF-1 (format, lint, app+cf typecheck, docs, tests with coverage, scripts, secret-scan, audit, production build)                                                                                                                                                           | PASS — recorded in `docs/PHASES.md` 2026-12-02 CF-1                                                       |
| 2026-12-02 | R1   | Cloudflare deploy (D1 create, remote migrate, secret, `wrangler deploy`, remote A5 matrix)                                                                                                                                                                                                                                  | BLOCKED — `wrangler whoami` "Not logged in"; human `npx wrangler login`                                   |
| 2026-12-02 | core | CF-2 complete (local): derived D1 Prisma schema + generated 54-table/253-index D1 migration; `/api/health` `200 database up`; register, login, `/api/me`, `/api/me/websites` (Prisma join), `/onboarding`, `/app`, `/app/<id>` all `200` on workerd+D1 with zero error logs                                                 | VERIFIED — `docs/architecture/CLOUDFLARE_MIGRATION.md` §6.2                                               |
| 2026-12-02 | core | Workers cannot compile WASM at runtime (probed three APIs); Prisma's WASM query compiler is shipped as a static `.wasm` import injected by `scripts/cf-app-postbuild.mjs`, and `pnpm gate:cf-schema` fails on schema or migration drift                                                                                     | VERIFIED — `scripts/cf-build-scripts.test.mjs` (7 tests), `src/lib/cloudflare-bindings.test.ts` (4 tests) |
| 2026-12-02 | core | CF-3: raw analytics SQL is still PostgreSQL syntax (`$n`, `ilike`, `~*`, `date_trunc`, `to_char`, `ANY/ALL`, `::casts`) and does not run on D1                                                                                                                                                                              | SUPERSEDED 2026-12-03 — see the CF-3 row below                                                            |
| 2026-12-03 | core | CF-3 translator (`src/lib/sql-dialect.ts`) plus hand-ported percentiles: 40 query functions execute against real SQLite loaded with the generated D1 schema; every statement binds `?` and contains no PostgreSQL-only construct                                                                                            | VERIFIED — `d1-translation.test.ts` (42 tests), `sql-dialect.test.ts` (33), `percentile.test.ts` (7)      |
| 2026-12-03 | core | `runQuery()` returned `undefined` when `DATABASE_URL` was absent, i.e. every analytics read on a Worker; now routes to the Prisma/D1 implementation, unknown schemes still fall through                                                                                                                                     | VERIFIED — `d1-translation.test.ts`                                                                       |
| 2026-12-03 | core | Session list/detail on D1 (`array_agg`/`FILTER`/`jsonb_agg`) and entry/exit pageview metrics (`DISTINCT ON`) are unported and fail loudly with the construct name; pinned by tests so they cannot degrade silently                                                                                                          | BLOCKED — next CF-3 slice                                                                                 |
| 2026-12-03 | R1   | `pnpm gate:d1-lint` added to `gate`: classifies every PostgreSQL construct in the 62 query files, exits non-zero on an unrecorded one; current result 0 violations                                                                                                                                                          | VERIFIED — `scripts/d1-lint.mjs`                                                                          |
| 2026-12-03 | core | CF-3 endpoint matrix on the rebuilt Worker (`scripts/cf-analytics-probe.mjs`, 27 GET + 9 POST routes) and PostgreSQL↔D1 parity numbers                                                                                                                                                                                      | UNVERIFIED — harness written, not run; parity harness not written                                         |

## 4. Ownership and human actions

Everything below needs a human. Engineering work continues around it; none of
these may be silently skipped. The VPS rows are historical after 2026-11-30:
the production environment decision was made 2026-12-02 (Cloudflare), so the
new production host is Cloudflare Workers; its access path is a
`CLOUDFLARE_API_TOKEN` / `wrangler login`, and the backup target becomes R2
(bucket `revenuelens-replay`, created in CF-3/CF-5). Those remain **BLOCKED**
until the migration phases create them.

| Gate | What we need                                                                                                                                 | Where the steps live                                    |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| R2   | SSH access to the VPS (`/opt/tartly`) or a run by the operator                                                                               | `docs/RUNBOOK.md`                                       |
| R3   | Off-host object storage (S3/B2) + credentials                                                                                                | `docs/BACKUP_AND_RECOVERY.md`                           |
| R4   | `DODO_PAYMENTS_API_KEY`, webhook secret, lifetime/upgrade/add-on product IDs, caller IP allowlist, test customer, measured add-on cost proof | `docs/PLATFORM_BILLING.md`, `docs/PRICING_ECONOMICS.md` |
| R5   | `RESEND_API_KEY` + verified domain; Google OAuth client; counsel                                                                             | `docs/ENVIRONMENT.md`, `docs/GOOGLE_OAUTH.md`           |
| R6   | A notification channel (email/webhook) and a named on-call contact                                                                           | this file                                               |
| R7   | An agreed load window and permission to generate traffic on the VPS                                                                          | this file                                               |

## 5. Operational floor (gate R6 targets)

These are **initial targets**, not measurements. PR-5 replaces them with
observed numbers; until then they are the alert thresholds we build against.

| Signal                       | Target / threshold                        | Alert after         |
| ---------------------------- | ----------------------------------------- | ------------------- |
| App + collector availability | 99.5% monthly                             | 2 failed checks     |
| Collector `POST /api/send`   | p95 < 300 ms; 5xx < 1%                    | 5 min               |
| Dashboard stats API          | p95 < 800 ms                              | 10 min              |
| Event freshness              | event visible in dashboard < 60 s p95     | consumer lag > 60 s |
| Worker / cron health         | heartbeat fresh; each daily job completes | 5 min / 26 h        |
| Host disk                    | < 75% normal, < 85% warning               | immediate           |
| Backup freshness             | newest backup < 7 h old                   | 8 h                 |
| Release                      | every manual release is verified          | operator-reported   |

A signal without an alert is not monitored. A target without a recorded
measurement is a guess; label it as one.

## 6. Release ritual (every release)

No automated deploy exists after 2026-11-30; the new production target is
**BLOCKED** on an owner decision. Until it is provisioned, apply this ritual
manually and label unrun steps **UNVERIFIED**:

1. `pnpm gate` green locally on the exact revision to release.
2. Migrations reviewed separately from behaviour changes.
3. A pre-change PostgreSQL dump exists and its timestamp is recorded.
4. The rollback revision is recorded in `docs/PHASES.md` before the change.
5. Apply the release with the new environment's own procedure; verify
   `/api/health/ready` and the running version out of band.
6. Run a public-route smoke check from the new host; the retired
   `scripts/deploy-smoke.mjs` no longer exists.
7. Update the evidence ledger above if a gate changed state.
8. Record the outcome in `docs/PHASES.md` (revision, evidence, caveats).

## 7. Change control

- **Feature work:** `docs/ENGINEERING_STANDARDS.md` per-feature gate.
- **Readiness work:** add or move exactly one gate row here; proof goes in the
  ledger and in `docs/PHASES.md`.
- **Plan, add-on, or upgrade price changes:** change `src/lib/plans.ts`, then
  run `pnpm docs:check --write` and commit the regenerated plan/add-on/upgrade
  block. Add-on prices stay labelled PROPOSED / UNVERIFIED until §3 is measured.
- **New isolation control:** add a row to the leak register with the enforcing
  file and the test that fails if the control is removed.
- **Never** mark a gate VERIFIED from a unit test alone when the gate is about
  the real environment.

## 8. Status history

| Date       | Change                                                                                                                                                                                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-11-16 | Program created; supersedes four overlapping readiness documents.                                                                                                                                                                                                                                                                    |
| 2026-11-17 | R1 pipeline evidence recorded; deploy stdin bug found and fixed.                                                                                                                                                                                                                                                                     |
| 2026-11-25 | Green dependency PRs #86/#87 landed as `1222715` and deployed; production revision updated.                                                                                                                                                                                                                                          |
| 2026-11-29 | QA hardening: billing payment confirmation, collector idempotency, signature compatibility; R4 still blocked by Dodo IP allowlist.                                                                                                                                                                                                   |
| 2026-11-29 | Owner lifetime-pricing decision recorded across facts/docs/OpenAPI/copy; R4 re-opened for one-time plans, upgrades, add-on cancellation and cost proof. No live-provider verification claimed.                                                                                                                                       |
| 2026-11-30 | Owner removed CI/CD and the VPS deploy path: 3 workflows, CodeQL config, deploy automation and CI status checks deleted; GitHub deploy secrets and variables deleted. R1 and leak row L14 re-opened; R6 needs a new release path.                                                                                                    |
| 2026-12-02 | Owner decided the production environment: everything on Cloudflare (Workers + D1), superseding the VPS path and the MINILYTICS §5 "reject D1" row. Phase plan CF-0…CF-6 opened in `docs/architecture/CLOUDFLARE_MIGRATION.md`; CF-0 complete with a proven local slice; R1 unblocked on the decision, still open until CF-2 deploys. |
