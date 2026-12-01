# Tartly — Production Blockers, Phased

**Purpose:** single, agent-executable checklist of everything still blocking a
paid launch. Each item is a discrete task an agent (or human) can pick up and
close independently. Status vocabulary matches `docs/PRODUCTION_READINESS.md`:
**VERIFIED / UNVERIFIED / BLOCKED / N/A**.

**How to use:** work phases in order. Within a phase, items are independent
unless a dependency is noted. Every closed item needs dated evidence (command
output, row count, screenshot, or stored artefact) recorded in
`docs/PHASES.md`. Code changes must pass `pnpm gate` before merge.

**Already fixed (do not redo):** A1 idempotent payment replay attribution; A2
last-touch attribution for multi-page sessions. See `docs/PHASES.md`
2026-12-01 entry.

---

## Phase 0 — Code & pipeline (gate R1)

**Goal:** a reproducible, automated release path exists for the new production
host.

| #    | Item                                                                     | Status           | Owner     | Agent task                                                                                                                                                                      | Acceptance evidence                                                                                                  |
| ---- | ------------------------------------------------------------------------ | ---------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| P0-1 | Define the new production environment (host, access path, backup target) | BLOCKED          | human     | Document host/SSH/deploy procedure in `docs/RUNBOOK.md` and `docs/CI_CD.md`                                                                                                     | Written procedure committed                                                                                          |
| P0-2 | Replace retired CI with a minimal local/remote gate runner               | BLOCKED          | human+eng | Re-add lint/typecheck/test/build to a script or GitHub Actions on the new host                                                                                                  | Green run on `main`                                                                                                  |
| P0-3 | Re-run `pnpm gate` on the exact release revision                         | VERIFIED (local) | eng       | `pnpm gate` locally                                                                                                                                                             | Log file                                                                                                             |
| P0-4 | Dependency scan replacement (Gitleaks/CodeQL/Trivy retired with CI)      | VERIFIED         | eng       | Added `gate:audit` (`pnpm audit --prod --audit-level critical`) and `gate:secret-scan` (`scripts/secret-scan.mjs`) to `pnpm gate`; both pass clean                              | `pnpm gate:audit`: no vulnerabilities; `pnpm gate:secret-scan`: 1128 files clean                                     |
| P0-5 | Merge/resolve open PR #84 (dependency-review-action)                     | BLOCKED          | human     | Rebase and fix CI or close as superseded                                                                                                                                        | PR state recorded                                                                                                    |
| P0-6 | `ua-parser-js` AGPL licence risk (PR-3)                                  | VERIFIED         | eng       | Replaced with a dependency-free regex classifier in `src/features/analytics/lib/detect.ts`; dependency + override removed from `package.json`; `THIRD_PARTY_NOTICES.md` updated | Typecheck pass; `pnpm audit --prod --audit-level critical`: no vulnerabilities; grep confirms no ua-parser-js import |

---

## Phase 1 — Isolation & data lifecycle (gates R2, R3)

**Goal:** every tenant boundary and deletion path is proven, including the new
host.

| #    | Item                                                                                 | Status     | Owner       | Agent task                                                                                                                                                                                                            | Acceptance evidence                                 |
| ---- | ------------------------------------------------------------------------------------ | ---------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| P1-1 | Live cross-workspace A/B probe on the new production host (read/write/delete/export) | BLOCKED    | human (SSH) | Run `scripts`/probe against two throwaway tenants                                                                                                                                                                     | All probes 401/403/404, zero data leaked            |
| P1-2 | Operational retention job exercised (webhook payloads, audit IPs, billing rows)      | VERIFIED   | eng         | Seeded old/new rows in `talivia_test`, ran `runOperationalDataRetentionJob`; old provider payload nulled, old billing payload emptied, old audit IP nulled; new rows untouched; counts 1/1/1; 0 deleted (120d < 365d) | `scripts/exercise-retention.ts` output (2026-12-01) |
| P1-3 | Encrypted off-host backup (S3/B2) configured                                         | BLOCKED    | human       | Provision bucket + credentials, configure rclone, run backup                                                                                                                                                          | Object listing + checksum                           |
| P1-4 | Restore drill from off-host backup                                                   | BLOCKED    | human+eng   | Download dump, `pg_restore`, compare counts, clean up                                                                                                                                                                 | Restore log + matching counts                       |
| P1-5 | Leak-register rows L5–L11 moved to VERIFIED                                          | UNVERIFIED | eng         | Add integration tests / live proof for each control                                                                                                                                                                   | Register updated with dates                         |
| P1-6 | Leak-register row L14 (dependency compromise) closed                                 | VERIFIED   | eng         | `pnpm gate:audit` (no vulnerabilities) + `pnpm gate:secret-scan` (1128 files clean)                                                                                                                                   | Scan output                                         |

---

## Phase 2 — Money path (gate R4) — BLOCKED on Dodo credentials

**Goal:** real Dodo test-mode money flows work end to end and are recorded.

**Prerequisite (human):** `DODO_PAYMENTS_API_KEY`, webhook secret, lifetime/
upgrade/add-on product IDs, caller IP allowlist, test customer, measured add-on
cost proof. See `docs/PLATFORM_BILLING.md`, `docs/PRICING_ECONOMICS.md`.

| #     | Item                                                                     | Status  | Owner     | Agent task                                            | Acceptance evidence                                             |
| ----- | ------------------------------------------------------------------------ | ------- | --------- | ----------------------------------------------------- | --------------------------------------------------------------- |
| P2-1  | Allowlist this host (or supply unrestricted test key)                    | BLOCKED | human     | Add IP to Dodo API key allowlist                      | Successful API call                                             |
| P2-2  | Test-mode checkout for each lifetime plan (Solo/Studio/Agency)           | BLOCKED | human+eng | Run checkout for each plan                            | Entitlement row + `/api/billing/access` `requiresPayment:false` |
| P2-3  | Test-mode checkout for each forward tier upgrade                         | BLOCKED | human+eng | Run upgrade checkout                                  | Higher-tier entitlement confirmed                               |
| P2-4  | Signed webhook unlocks workspace without redirect                        | BLOCKED | eng       | Deliver signed `payment.succeeded`                    | `platform_subscription` lifetime row                            |
| P2-5  | Replayed + out-of-order webhooks are idempotent                          | BLOCKED | eng       | Replay same delivery twice                            | Second delivery 200, no row change                              |
| P2-6  | Customer portal opens with real provider invoices                        | BLOCKED | human+eng | Open portal for test customer                         | Portal URL + invoices                                           |
| P2-7  | Monthly add-on purchase + cancellation keeps capacity to period end      | BLOCKED | human+eng | Buy then cancel an add-on                             | `workspace_addon` row + period-end behaviour                    |
| P2-8  | Measured incremental infra cost justifies add-on prices                  | BLOCKED | human     | Record numbers in `docs/PRICING_ECONOMICS.md` §3      | Cost proof committed                                            |
| P2-9  | Failed one-time payment → retry/dunning path                             | BLOCKED | eng       | Simulate failed payment event                         | Email sent + honest entitlement state                           |
| P2-10 | Add-on prices relabelled from PROPOSED/UNVERIFIED once cost proof exists | BLOCKED | eng       | Update `src/lib/plans.ts` + `pnpm docs:check --write` | Green docs check                                                |

---

## Phase 3 — Trust path (gate R5)

**Goal:** email, OAuth, security headers, and legal are production-ready.

**Prerequisite (human):** `RESEND_API_KEY` + verified domain; Google OAuth client; counsel.

| #    | Item                                                                                    | Status     | Owner     | Agent task                                         | Acceptance evidence                                                                                               |
| ---- | --------------------------------------------------------------------------------------- | ---------- | --------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| P3-1 | Resend delivers verification/reset/invitation/usage/dunning emails from verified domain | BLOCKED    | human+eng | Send each template, capture inbox                  | Inbox captures                                                                                                    |
| P3-2 | Google OAuth completes sign-in and creates a session                                    | BLOCKED    | human+eng | Run OAuth round trip                               | Session cookie + `/api/me` identity                                                                               |
| P3-3 | Security headers verified live (HSTS, CSP, nosniff, frame)                              | UNVERIFIED | eng       | `curl -I` against prod, record output              | Local prod-mode `curl -I http://localhost:3000/` captured CSP, nosniff, SAMEORIGIN, HSTS; live host still pending |
| P3-4 | Replace AGPL `ua-parser-js` (see P0-6)                                                  | VERIFIED   | eng       | Same as P0-6                                       | Licence audit clean                                                                                               |
| P3-5 | Legal pages reviewed by counsel                                                         | BLOCKED    | human     | Obtain written sign-off; confirm subprocessor list | Sign-off document                                                                                                 |

---

## Phase 4 — Operational floor (gate R6)

**Goal:** the system is observable and recoverable; nothing fails silently.

| #    | Item                                                   | Status      | Owner     | Agent task                                            | Acceptance evidence            |
| ---- | ------------------------------------------------------ | ----------- | --------- | ----------------------------------------------------- | ------------------------------ |
| P4-1 | External uptime check on `/api/health/ready` every 60s | NOT STARTED | human+eng | Configure external monitor (UptimeRobot/Better Stack) | Deliberate failure pages owner |
| P4-2 | Disk alert at 75% and 85%                              | NOT STARTED | human+eng | Configure host disk alert                             | Test notification recorded     |
| P4-3 | Kafka worker heartbeat / consumer-lag alert            | NOT STARTED | eng       | Add heartbeat metric + alert rule                     | Forced pause produces alert    |
| P4-4 | Cron completion alert (daily jobs silent 26h)          | NOT STARTED | eng       | Add cron watchdog                                     | Skipped run produces alert     |
| P4-5 | Failed release alert                                   | NOT STARTED | human+eng | Wire deploy failure → notification                    | Notification received          |
| P4-6 | Encrypted off-host backup (see P1-3)                   | BLOCKED     | human     | Same as P1-3                                          | Object listing + checksum      |
| P4-7 | Documented on-call contact + escalation                | NOT STARTED | human     | Update `docs/RUNBOOK.md` with named contact           | Contact recorded               |
| P4-8 | Rollback drill on current host                         | NOT STARTED | human+eng | Rehearse previous-SHA serve + forward-restore         | Drill log                      |

---

## Phase 5 — Scale proof (gate R7)

**Goal:** deployed load evidence exists with real numbers.

**Prerequisite (human):** agreed load window + permission to generate traffic.

| #    | Item                                                              | Status  | Owner     | Agent task                                                               | Acceptance evidence      |
| ---- | ----------------------------------------------------------------- | ------- | --------- | ------------------------------------------------------------------------ | ------------------------ |
| P5-1 | Load window agreed with owner                                     | BLOCKED | human     | Written window + rollback plan                                           | Document committed       |
| P5-2 | Sustained ingest test with p50/p95/p99 + error rate               | BLOCKED | human+eng | Run distributed load generator, record raw output in `docs/LOAD_TEST.md` | Raw output + percentiles |
| P5-3 | Saturation captured (CPU, memory, disk IOPS, DB connections, lag) | BLOCKED | eng       | Capture metrics for the same window                                      | Metrics snapshot         |
| P5-4 | Cost per million events derived from measured run                 | BLOCKED | eng       | Update `docs/PRICING_ECONOMICS.md` with real number                      | Updated doc              |
| P5-5 | Retention job completes under load                                | BLOCKED | eng       | Run retention during load window                                         | Job log                  |

---

## Phase 6 — Launch review (all gates R1–R7)

**Goal:** final sign-off.

| #    | Item                                                 | Status      | Owner     | Agent task                                    | Acceptance evidence |
| ---- | ---------------------------------------------------- | ----------- | --------- | --------------------------------------------- | ------------------- |
| P6-1 | Every gate R1–R7 has a dated VERIFIED row            | NOT STARTED | eng       | Update `docs/PRODUCTION_READINESS.md` ledger  | Ledger rows         |
| P6-2 | `docs/LAUNCH_CHECKLIST.md` signed off by owner       | NOT STARTED | human     | Owner signs                                   | Committed checklist |
| P6-3 | Pricing + competitor claims re-fetched on launch day | NOT STARTED | eng       | Re-fetch with URL + date                      | Sources recorded    |
| P6-4 | Support inbox + status page live                     | NOT STARTED | human     | Publish addresses on `/support` and `/status` | Live pages          |
| P6-5 | Rollback rehearsal on current host (see P4-8)        | NOT STARTED | human+eng | Same as P4-8                                  | Drill log           |

---

## Code-level quick wins (no credentials needed)

| #   | Item                                         | Status        | Agent task                                                     | Evidence              |
| --- | -------------------------------------------- | ------------- | -------------------------------------------------------------- | --------------------- |
| C-1 | `LandingPage.test.tsx` environmental timeout | ENVIRONMENTAL | Raise per-test timeout in CI config (no code change)           | Test green under load |
| C-2 | B1 allowlist fix (`idle.ts`, `intl.ts`)      | FIXED         | Already done                                                   | Test 16/16            |
| C-3 | Graceful shutdown verification               | UNVERIFIED    | Exercise SIGTERM locally, record drain                         | Signal test output    |
| C-4 | Circuit breakers on external calls           | NOT PRESENT   | Add bounded retries to provider calls (optional, launch-stage) | Tests                 |
| C-5 | N+1 / index audit on high-volume queries     | UNVERIFIED    | Run `EXPLAIN ANALYZE` on top queries                           | Query plans           |

---

## Suggested agent execution order

1. **P0-6** (ua-parser replacement) — code-only, unblocks R5 licence risk.
2. **P1-5 / P1-6** (leak-register proof) — test additions, no creds.
3. **P2-1** (human) → then **P2-2 … P2-9** in order.
4. **P3-1, P3-2** (human creds) → **P3-3, P3-5**.
5. **P4-1 … P4-8** (ops setup).
6. **P5-1 … P5-5** (load window).
7. **P6-1 … P6-5** (sign-off).

Items marked **BLOCKED** cannot start without the named human credential/action;
an agent should stub behind the existing interface, label **UNVERIFIED**, and
continue with the rest of the phase rather than stop. See `AGENTS.md` rule 13.
EOF
echo done
