# Engineering standards and mandatory delivery gate

This document is binding. It turns the two skills below into a repeatable,
auditable rule set for every change in this repository.

| Skill                           | Binding file                                               | Use for                                                                          |
| ------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Production backend readiness    | `.opencode/skills/production-backend-readiness/SKILL.md`   | every API, service, migration, webhook, job, auth/permission change, release     |
| High-scale, low-cost deployment | `.opencode/skills/high-scale-low-cost-deployment/SKILL.md` | architecture, ingestion/query hot paths, caching, deployment, cost, load testing |

`AGENTS.md` declares these skills mandatory. A pull request is not ready to
merge until every applicable box in the gate below is ticked in the PR
description. A box that does not apply is ticked with a one-line reason
(`N/A: static marketing copy`). An unticked box is a blocker, not a comment.

## 1. The loop

For every feature, bug fix, or phase slice:

1. **Read** `docs/PRODUCTION_READINESS.md` (current gate), `docs/PHASES.md`
   (history), this file, and the owning feature module.
2. **Verify before assuming** — inspect the real code, schema, lockfile, and tests.
3. **Design** the smallest change that respects the existing architecture.
4. **Branch** from `main` as `feature/<phase>-<slug>`.
5. **Build** code and tests together.
6. **Tick the gate** in the PR description while working, not afterwards.
7. **Run** `pnpm gate` locally (format, lint, typecheck, docs:check, tests,
   remaining script checks, production build). Fix everything; never merge
   red.
8. **Push**, open a PR, record the local gate result, squash/merge with the
   branch rules, delete the branch. No hosted CI exists after 2026-11-30.
9. **Update** `docs/PHASES.md` (status, proof, caveats, next step).
10. **Repeat** the loop until the phase is complete and the next phase begins.

No feature is "done" because it renders. It is done when persistence,
authorization, validation, failure modes, tests, and docs are done.

## 2. Mandatory per-feature gate

Copy this block into every PR description and tick each line.

### Architecture and API

- [ ] Change is in the owning feature module; no business logic in route files.
- [ ] Route file is a thin adapter under `src/app`; handler lives in `features/<domain>/server`.
- [ ] Service/domain logic is independent of HTTP request/response objects.
- [ ] Persistence is in the owning `server/queries` repository, not in a handler.
- [ ] REST nouns, HTTP verbs, and status codes follow the shared API conventions.
- [ ] List endpoints paginate and return an empty array, never a 404.
- [ ] OpenAPI/machine-readable contract updated when a public API changes.

### Validation and data

- [ ] Request body, path, and query are validated with Zod before domain logic.
- [ ] Domain invariants are enforced again in the service/transaction layer.
- [ ] Inputs are normalized (trim, lowercase email, UTC dates).
- [ ] SQL is parameterized; no string-built queries.
- [ ] Migration is versioned SQL; no production schema auto-sync.
- [ ] Foreign keys, unique constraints, and check constraints exist where required.
- [ ] New filter/join/order columns are indexed; no full scan on a large table.
- [ ] N+1 queries are eliminated with joins/eager loading/batching.
- [ ] Transaction boundaries cover multi-row invariants; idempotency is explicit.

### Security and tenancy

- [ ] Every tenant read/write is scoped by workspace and website.
- [ ] BOLA/IDOR cannot be triggered by swapping an ID; unauthorized access returns 404/403.
- [ ] Authorization is centralized; no route relies on hidden UI.
- [ ] Suspended/deleted users and workspaces are rejected.
- [ ] CSRF protection applies to cookie-authenticated mutations.
- [ ] Rate limits apply to auth, ingestion, and abuse-prone endpoints.
- [ ] Secrets never appear in responses, logs, errors, or client bundles.
- [ ] Provider credentials remain encrypted at rest; webhook signatures are verified.
- [ ] Session/token comparisons use constant-time primitives where applicable.

### Reliability and operations

- [ ] Errors use the shared response shape; production leaks no stack or SQL detail.
- [ ] External calls have timeouts; retries are bounded and idempotent.
- [ ] Background jobs are idempotent, bounded, and safe to re-run.
- [ ] Heavy work is not on the synchronous hot path.
- [ ] Cache keys include tenant scope, have a TTL, and are invalidated on mutation.
- [ ] Structured log event added for new failure modes; no secret is logged.
- [ ] Health/readiness still reflects new critical dependencies.
- [ ] Graceful shutdown and in-flight work are considered for new workers.

### Scale and cost

- [ ] Hot path stays O(log N) or O(1); payloads stay small.
- [ ] Ingestion and replay remain bounded by plan entitlements and grace.
- [ ] New storage has a retention/deletion path.
- [ ] Query plan checked for new high-volume queries (`EXPLAIN ANALYZE` where relevant).
- [ ] Load-sensitive change has a load-test note or script update.
- [ ] The 1M-RPS checklist items that do not apply are recorded as staged, with a trigger.

### Tests and proof

- [ ] Unit tests cover domain rules and failure paths.
- [ ] Route/handler tests cover auth, validation, and tenant isolation.
- [ ] Integration test covers the real database path when SQL/constraints change.
- [ ] Regression test exists for the bug being fixed.
- [ ] New behavior is exercised, not only mocked.
- [ ] `pnpm gate` is green (format, lint, typecheck, tests, production build).
- [ ] Docs/PHASES proof updated with the exact command or evidence.
- [ ] External blockers are labelled **UNVERIFIED** with what the human must provide.

## 3. Review rules

- Two classes of change are always split: schema/migration changes and behavior changes.
- A PR over ~400 changed source lines must state why it cannot be split.
- Never delete or rewrite inherited analytics behavior without a verified bug, a
  tenant-isolation need, or a documented commercial reason.
- Never add a dependency, service, or infrastructure component without a written
  cost/complexity note in the PR and in the relevant doc.
- Never claim a live provider, browser, or load result that was not run. Mark it
  **UNVERIFIED** and name the missing credential or environment.
- Keep the MIT license and upstream attribution intact.

## 4. Scale staging (1M-RPS skill, applied honestly)

Tartly is a small multi-tenant SaaS, not a 1M-RPS edge fleet. The high-scale
skill is applied in stages so we do not buy complexity we cannot operate:

| Stage   | Trigger                                     | Required now                                                                                                               |
| ------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Launch  | current                                     | indexes, bounded payloads, plan limits, retention, connection pooling, structured logs, health checks, idempotent webhooks |
| Growth  | > 1k events/s sustained or p95 API > 500 ms | read replica routing, cache stampede guard, ingestion batching, PgBouncer, load-test baseline                              |
| Scale   | > 50k events/s or multi-region              | queue/buffer tier, partitioned event tables, edge rate limiting, horizontal workers                                        |
| Extreme | > 250k events/s                             | sharded cache, compiled hot path, dedicated ingestion cluster                                                              |

Every stage entry must record the measured trigger. "We might need it" is not a
trigger.

## 5. Evidence format

`docs/PHASES.md` entries use this shape:

```text
- [x] Task — proof: <file> + <command> + <result/date>.
- [ ] Blocked task — **UNVERIFIED**: missing <credential/environment>; exact steps in <doc>.
```

No fabricated numbers. No "should work". No green check without a stored row,
passing test, or captured command output.

## 6. Production release gate

The per-feature gate above answers "may this change merge?". This gate answers
"may this product take money?". Both apply to a release; neither substitutes
for the other.

| #   | Release gate      | Evidence that closes it                                                                    | Format                                   |
| --- | ----------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------- |
| R1  | Code and pipeline | `pnpm gate` green; CI and the current-head deploy green; dependency updates pass CI        | command log                              |
| R2  | Tenant isolation  | Live cross-workspace probe on production; zero leakage                                     | status codes + row counts                |
| R3  | Data lifecycle    | Retention job deletes seeded old rows; deletion purges every store; off-host restore works | job log + restored counts                |
| R4  | Money             | Dodo test-mode checkout → webhook → entitlement → portal → cancel                          | session IDs, webhook row, access JSON    |
| R5  | Trust             | Transactional email from the verified domain; OAuth round trip; legal sign-off             | inbox capture, session, written sign-off |
| R6  | Operations        | Uptime, disk, worker, cron, backup-age, and deploy alerts fire                             | test notification                        |
| R7  | Scale             | Deployed load test with p50/p95/p99, error rate, saturation, cost per million events       | raw output in `docs/LOAD_TEST.md`        |

Rules:

- A gate about the real environment cannot be closed by a unit test.
- A gate that cannot be run yet is **BLOCKED** with the missing credential or
  human action, never silently deferred.
- Gate status and the evidence ledger live only in
  `docs/PRODUCTION_READINESS.md`. Do not create a second readiness list.
- New isolation controls add a row to `docs/production/LEAK_REGISTER.md` in the
  same pull request.

## 7. Documentation truth

- Code is the source for every number that can drift: prices, limits, retention
  windows, page counts. `pnpm docs:check` fails if `docs/PRICING_ECONOMICS.md`
  disagrees with `src/lib/plans.ts`. Run
  `pnpm docs:check --write` after an intentional plan change and commit the
  result.
- `docs/README.md` says which document is canonical for which question. When
  two documents disagree, that table decides.
- Historical snapshots (dated audits, session reports) carry a banner and are
  never cited as current proof.
- A "VERIFIED" claim needs a date and an artefact. A "UNVERIFIED" claim names
  the missing credential or environment and the human action.

## 8. Feature gate record — 2026-11-23 marketing hero motion

- [x] Architecture/API: implementation stays in `src/features/marketing/landing`;
  route, REST, OpenAPI, pagination, and persistence checks are N/A because this
  change adds no endpoint or data access.
- [x] Validation/data and security/tenancy: N/A because no request input,
  tenant-owned data, authentication, secrets, or provider credentials are touched.
- [x] Reliability/operations and scale/cost: N/A because the change adds no
  network call, worker, storage, query, cache, or ingestion work.
- [x] Regression coverage: `LandingPage.test.tsx` exercises the two-line hero,
  FoldText integration, highlight clicks, and the preserved SVG path. FoldText
  unfolds on mount and uses pointer-driven hover refolding.
- [x] History: `docs/PHASES.md` records the command results and remaining
  verification steps.
- [ ] `pnpm gate`: blocked at format by the existing dirty
  `plans/010-feature-section-leaner-copy-and-line-figures.md` and
  `BuildProcess.tsx`; `pnpm typecheck` also reports existing figure type errors
  in `figures.test.ts` and `revenueColumns.ts`.
- [ ] Browser motion QA is **UNVERIFIED**: Playwright cannot start because
  Chrome is missing at `/opt/google/chrome/chrome`. Human action: provide a
  Chrome-enabled browser environment and inspect desktop, mobile, and reduced
  motion behavior.

## 9. Feature gate record — 2026-11-24 Revenue Journey scenes

- [x] Architecture: all changes stay inside
  `src/features/marketing/landing`; the section, figures and CSS are in the
  owning feature module. No route, endpoint, schema, or data access changed.
- [x] Validation/data, security/tenancy, reliability/operations, scale/cost:
  N/A because this is static marketing SVG/CSS with no request input, tenant
  data, credentials, network call, query, cache, worker or storage. The figure
  loop remains one IntersectionObserver-driven 30 fps loop that stops offscreen
  and under reduced motion; no second animator or dependency was added.
- [x] Accessibility: scenes are `role="img"` with descriptive labels; pointer
  read-out is `aria-live="off"`; reduced motion gets the full designed still;
  the existing section keeps normal page scroll and keyboard-accessible
  controls.
- [x] Tests: `figures.test.ts` 32 passed (key-order, bounds, hit-testing,
  held-pose, tour, wire dash and scene assertions); the features assertion in
  `LandingPage.test.tsx` passes with the six-SVG count. `tsc --noEmit`,
  `biome lint .` and `gate:docs` pass. Exact commands and the three unrelated
  pre-existing test failures are recorded in `docs/PHASES.md`.
- [x] History: `docs/PHASES.md` has the dated proof, the >400-line split
  rationale, and the UNVERIFIED items.
- [ ] `pnpm gate` remains **BLOCKED**: `gate:format` fails on pre-existing hero
  work (`landing.css` Poppins quotes, `HeroSection.tsx` blank lines) and three
  pre-existing `LandingPage.test.tsx` failures belong to the in-flight hero and
  `BuildProcess` changes. The owner asked to leave that work untouched.
- [ ] Visual parity with the attached PNG and browser QA at 1440/1024/375 px
  and under reduced motion is **UNVERIFIED**: the image cannot be read by this
  model, and no desktop browser is connected. Human action: describe or supply
  the image as text/SVG and inspect `http://localhost:3100/#features` in a
  connected browser.
- [ ] Production build is **BLOCKED** by environment memory: webpack compiled
  successfully, then the Next TypeScript phase was killed with exit 137 twice
  (once with a 4 GB heap); standalone `tsc --noEmit` is clean. Human action:
  rerun `pnpm gate:build` on a larger runner.

## 10. Feature gate record — 2026-11-24 standalone pricing page

- [x] Change is in the owning feature module: only
  `src/features/marketing/PricingPage.tsx`,
  `src/features/marketing/Pricing.module.css`, the new
  `PricingPage.test.tsx` and the two proof documents changed. The app route is
  still a thin adapter; the landing `#pricing` teaser was not touched.
- [x] Prices, traffic tiers, entitlements, feature copy and checkout paths
  remain sourced from `src/lib/plans.ts`, `buildCheckoutPath` and the existing
  page content. No plan limit, price or brand name was hardcoded into the new
  markup. `pnpm gate:docs` confirms the generated plan facts still match.
- [x] Accessibility and progressive enhancement: heading order is h1 then h2;
  the billing group has `aria-pressed`, the slider keeps its `aria-valuetext`,
  links remain real `next/link` anchors, focus rings are visible, decorative
  arcs are `aria-hidden`, and reduced motion disables every new animation.
- [x] Tests and browser proof: 5 new pricing tests pass; `pnpm gate:test`
  reached 1227 passed / 1 skipped / 2 failed, with both failures pre-existing
  in unrelated in-flight files. Chromium checks covered 1440 × 1000, 390 ×
  844, yearly toggle, traffic slider, hover, focus, animation sampling and
  forced reduced motion. Exact values and screenshot paths are in
  `docs/PHASES.md`.
- [x] Scale/cost: static server-rendered marketing markup, CSS-only motion, no
  new request, query, dependency, storage or background work. 1M-RPS stages
  are N/A: this page does not touch ingestion, cache, or data hot paths.
- [x] Security, tenancy, reliability and operations: N/A because no API,
  tenant data, mutation, credential, webhook, log event, health dependency,
  migration or deployment path changed.
- [x] Build half: `pnpm gate:build` → exit 0 (`✓ Compiled successfully in 106s`,
  TypeScript phase and `postbuild` completed). This supersedes the
  environment-specific OOM note in section 9.
- [ ] Full `pnpm gate` is **BLOCKED** by pre-existing work outside this
  feature: `gate:format` flags the earlier `docs/PHASES.md` entry plus
  `landing.css` and `HeroSection.tsx`; `gate:test` flags the stray
  `src/components/evil-buttons` directory and a literal brand string in
  `BuildProcess.tsx`. The owner asked to leave that work untouched.
- [ ] Exact reference-image parity and physical-display motion feel are
  **UNVERIFIED**: the supplied image could not be read by this model. Human
  action: compare the captured desktop/mobile screenshots with the reference
  and watch the toggle and underline at normal speed.
- [x] History: `docs/PHASES.md` has the dated proof, caveats and N/A record.

## 11. Feature gate record — 2026-11-29 functional QA hardening

- [x] Architecture: changes stay in the owning modules (`analytics/send`,
  `billing`, `payments/webhooks`, `app-shell`) plus one versioned Prisma
  migration. Webhook HTTP handlers remain thin; lifecycle decisions live in
  `src/features/billing/server/service.ts` and `src/lib/billing-lifecycle.ts`.
  No endpoint, worker, queue, cache, service, ORM or new infrastructure was
  added. REST/OpenAPI/pagination checks are N/A because no HTTP contract changed.
- [x] Validation and data: Dodo lifecycle order uses the verified body
  `timestamp`; product IDs are authoritative and unknown IDs are `unsupported`;
  a future `past_due_ends_at` is required for `PAST_DUE`. The collector schema
  still validates every beacon and now preserves only billable `event` types.
  The migration is additive, backfills existing rows and indexes the new
  invoice subscription link; the Prisma client was regenerated.
- [x] Security and tenancy: every billing read/write remains workspace-scoped.
  Forged analytics signatures, the platform secret replayed against an
  analytics webhook, cross-workspace reads/writes/checkout, and cross-origin
  state changes all fail in the local harness. No secret is logged or returned;
  Polar HMAC comparison uses a constant-time digest.
- [x] Reliability and idempotency: duplicate webhook IDs return `duplicate`
  with one `billing_event` row; duplicate collector `eventId` returns a
  duplicate result with one event and one usage slot; unmatched Dodo events
  remain retryable; out-of-order payments heal through the paid invoice link;
  `subscription.active` alone cannot unlock paid access.
- [x] Observability and operations: existing structured warnings cover failed
  plan changes and payment-email failures; deploy scripts and smoke tests pass.
  No new health, alert, backup or deployment dependency was introduced, so R6
  boxes remain N/A for this slice with trigger: R6 work starts separately.
- [x] Scale and cost: non-billable beacons no longer reserve quota, fixing a
  measurable cost/quotas defect. The 200-event local probe is evidence of the
  collector path only; R7 remains UNVERIFIED because it was not run on a
  deployed environment with saturation or cost measurements.
- [x] Tests: 8 targeted files passed 45/45; the full `pnpm gate` result is
  recorded in `docs/PHASES.md`. The functional harness passed 31 checks with
  one BLOCKED external dependency.
- [x] History and honesty: `docs/PHASES.md` and `docs/PRODUCTION_READINESS.md`
  record commands, artefacts, the Dodo IP blocker, and every UNVERIFIED item.
- [ ] R4 live checkout, portal and cancellation remain BLOCKED: add the caller
  IP to the Dodo API key allowlist or supply an unrestricted test key, then
  rerun the real test-mode journey.
- [ ] Browser/UAT, email delivery, OAuth completion, replay playback,
  production load and production pentest are UNVERIFIED in this environment.
- [ ] Deferred high findings are logged in `docs/PHASES.md` with scope reasons;
  each requires its own reviewed change rather than a silent skip.

## 12. Feature gate record — 2026-11-29 lifetime plans and add-ons

- [x] Architecture/API: changes stay in the owning billing, pricing, app-shell
  and docs modules. Checkout and cancel contracts, OpenAPI, provider config,
  webhook reducer and the versioned Prisma migration were updated together. No
  new service, queue, cache or infrastructure was introduced. Pagination is
  N/A because no collection endpoint changed.
- [x] Validation/data: purchases use a `plan | upgrade | addon` union and must
  match an exact configured provider product. Checkout metadata is signed and
  amount-checked; an add-on needs a paid provider event before capacity is
  granted. Migration backfills legacy `starter`/`pro` rows to `solo`/`studio`.
- [x] Security/tenancy: every billing read and write is workspace-scoped and
  role-checked. Platform Dodo billing stays separate from customer payment
  integrations. No secret is returned to the browser or written to logs; the
  browser contract exposes only descriptors and status. `N/A: no new customer
  analytics integration was added in this slice.`
- [x] Reliability/idempotency: webhook duplicate and out-of-order cases are
  covered by tests; cancellation keeps add-on capacity to period end; lifetime
  plans cannot be cancelled. Provider outage returns an honest unavailable
  state and charges nothing.
- [x] Observability/operations: existing structured billing log events and
  deploy scripts are retained and pass 17/17 smoke checks. `N/A: no new
  health check, alert, backup or deployment dependency was added; R6 work
  starts separately.`
- [x] Scale/cost: capacity is represented by one active monthly add-on per
  type per workspace instead of new infrastructure. Add-on prices are labelled
  PROPOSED / UNVERIFIED; R7 load and cost proof are `BLOCKED / UNVERIFIED`
  because no deployed saturation or measured incremental cost was run.
- [x] Tests: `pnpm gate` passed with 245 test files / 1294 tests passed (1
  skipped each), format, lint, typecheck, docs, deploy smoke and a 78s
  production build. Focused panel test covers the legacy payment/plan-price
  distinction. Exact evidence is in `docs/PHASES.md`.
- [x] Browser QA: `/pricing` desktop/mobile, `/checkout`, `/app` navigation and
  `/app/settings/billing` were exercised. Prices, add-on status, logout and
  upgrade destinations were verified with no page errors; screenshots are
  recorded in `docs/PHASES.md`. `N/A: live provider checkout is not part of
  local browser QA and stays BLOCKED.`
- [x] History: `docs/PHASES.md` has the dated proof, caveats and next step;
  `docs/PRODUCTION_READINESS.md` records the unresolved R4 gates.
- [ ] R4 live checkout, portal, webhook confirmation, cancellation and add-on
  purchase are BLOCKED on Dodo credentials, product IDs and the caller IP
  allowlist. Human action: supply test-mode credentials/IDs or allowlist this
  host, then run the real journey.
- [ ] Add-on prices remain PROPOSED / UNVERIFIED. Human action: record measured
  incremental infrastructure cost in `docs/PRICING_ECONOMICS.md` before any
  live sale.
- [ ] Human visual review of `/tmp/opencode/pricing-desktop.png` and
  `/tmp/opencode/pricing-mobile.png` is UNVERIFIED because this model could
  not inspect image content.
- [x] A scoped local commit follows this record; no push, pull request or CI run was made.

## 13. Feature gate record — 2026-11-30 pricing headline copy

- [x] Architecture: changes stay in `src/features/marketing/landing`. Shared
  copy is centralized in `pricingCopy.ts` and consumed by the landing band and
  `/pricing`. No route, handler, service, schema, dependency or new
  infrastructure changed. REST, OpenAPI and pagination are N/A because no
  endpoint was touched.
- [x] Validation/data and security/tenancy: N/A because this is static
  marketing copy with no request input, tenant-owned data, authentication,
  secret, provider credential or mutation. No plan limit or price is
  hardcoded; all figures still come from `src/lib/plans.ts`.
- [x] Reliability/operations and scale/cost: N/A because no network call,
  query, cache, worker, storage or ingestion path changed. The existing
  one-shot `ScrollFloat` animator is reused with no second observer or package.
  The 1M-RPS stages remain unchanged with the same measured triggers.
- [x] Accessibility: heading levels stay h2 in the band and h1 on `/pricing`;
  `ScrollFloat` retains one non-split screen-reader copy with the exact
  accessible name; explicit line breaks are present in that copy as well as in
  the visual text.
- [x] Tests: 3 pricing files / 31 tests passed in the targeted run; full
  `pnpm gate` exit 0 with 246 test files / 1299 passed / 1 skipped, format,
  lint, typecheck, docs, deploy smoke and a 111s production build. Exact output
  is in `docs/PHASES.md` and `/tmp/opencode/gate-pricing-headline.log`.
- [x] History: `docs/PHASES.md` has the dated proof, caveats and next step.
- [ ] Browser visual QA of the two headings at 390, 768 and 1440 px is
  **UNVERIFIED**: no browser session was opened in this slice. Human action:
  inspect `/#pricing` and `/pricing` and confirm the two intentional line
  breaks and no horizontal overflow.
- [ ] No commit, push or PR was made: the working tree holds extensive
  pre-existing work and the scoped files contain earlier uncommitted pricing
  edits. Human action: stage only this slice once the tree is clean.

## 14. Feature gate record — 2026-11-30 CI/CD removal

- [x] Architecture: no route, handler, service, schema, dependency or
  tenant-owned data path changed. Only GitHub workflow/config, VPS deploy
  automation, npm scripts and documentation were removed. REST, OpenAPI and
  pagination are N/A because no endpoint changed.
- [x] Validation/data and security/tenancy: N/A for application data; no query
  or mutation changed. Stored VPS deploy credentials and variables were deleted
  from GitHub; secret values were never read, printed or copied into the repo.
  Tenant isolation code and tests are untouched.
- [x] Reliability/operations: `pnpm gate` was re-run after the removals and
  exits 0; the retained backup script, branch-rules script and SQL helper still
  have syntax and unit checks. Deploy automation is intentionally gone: R1, R6
  and leak row L14 are reopened until the new production environment defines
  its own release and scanning path.
- [x] Scale/cost: N/A — no runtime, cache, queue or ingestion path changed.
  Removing hosted runners removes their compute cost. R7 stays UNVERIFIED
  because no load test was run.
- [x] Tests: 246 test files / 1299 passed / 1 skipped; format, lint, typecheck,
  docs, retained script checks and an 80s production build passed. Exact output
  is in `/tmp/opencode/gate-remove-cicd.log`.
- [x] History: `docs/PHASES.md` has the dated proof, caveats and next step;
  readiness and leak register record the reopened gates.
- [ ] The new production environment, its secrets, backup target and release
  gate are BLOCKED on an owner decision. No replacement pipeline was invented.
