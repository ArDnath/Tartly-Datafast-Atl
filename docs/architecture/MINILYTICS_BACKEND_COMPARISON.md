# Minilytics vs. this product — backend comparison

Status: read-only analysis, 2026-11-25. No reference file was modified and no
build, test, dev server or database was run. Evidence is from direct reads of
`/home/ariyaman/Dev/fight/efforts/References/minilytics` (MIT, class A) and
this repository. Numeric values are code constants, not benchmarks; anything not
executed is marked **UNVERIFIED**.

Scope: backend end to end — collector, validation, identity, persistence,
aggregation, query API, payment attribution, tenant isolation, billing/usage,
and security. Frontend is mentioned only where it changes the backend contract.

## 1. Shape of the two products

| Axis                                     | Minilytics                                                          | This product (Tartly)                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Runtime                                  | Cloudflare Workers (Hono)                                           | Next.js App Router on Node (Vercel/Neon)                                                   |
| Database                                 | D1 (SQLite) per account; one DB shared by all sites in that account | Neon PostgreSQL (control + analytics), optional ClickHouse                                 |
| Multi-tenancy                            | Single-user password **or** hosted SaaS via Google + one Dodo plan  | Workspaces + memberships + websites, role-based, centralised (`src/lib/workspace-auth.ts`) |
| Tracker                                  | `public/js/script.js`, 222 lines, 9 KB                              | `src/tracker/index.js`, cookieless, consent/GPC/DNT, cross-domain linker                   |
| Payment providers (analytics, context B) | Dodo + Stripe + generic API                                         | Dodo, Stripe, Lemon Squeezy, Polar, Yolfi, manual                                          |
| Platform billing (context A)             | Dodo plan checkout + webhook                                        | Dodo Payments platform billing (`src/lib/billing-lifecycle.ts`, separate)                  |
| Usage metering                           | Hosted-plan gating only (`siteOwnerActive`)                         | Per-workspace event allowance + grace + reservation/release (`src/lib/usage.ts`)           |
| Session replay                           | None                                                                | Yes (PG metadata, replay payloads not in tenant tables)                                    |
| Tests                                    | 2 test files                                                        | Large suite (gate: format, lint, typecheck, tests, build)                                  |

Minilytics is a deliberately small, single-account analytics tool that can be
run as a SaaS. This product is a multi-tenant SaaS with a heavier data model,
replay, and finer billing. The comparison below is therefore "what does the
smaller tool do that we should or should not copy".

## 2. End-to-end hop map

| Hop                | Minilytics (file:line)                                                                               | This product (file:line)                                                                    | Delta                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Client payload     | `public/js/script.js` (cookies `ml_vid`/`ml_sid`, 30-min session, SPA, goals, outbound, `ml_ignore`) | `src/tracker/index.js` (cookieless tab token, consent, GPC, cross-domain linker)            | Product is cookieless and consent-aware; minilytics uses first-party cookies |
| Collector endpoint | `src/worker/collect.ts:49` `handleEvent`                                                             | `src/app/api/send/route.ts` → `src/features/analytics/server/send/handler.ts:93` `POST`     | Product validates with Zod and resolves website/cache/entitlements           |
| Validation         | `collect.ts:52-60` (8 KB, type/UUID checks)                                                          | `handler.ts:48-91` Zod schema + body cap; `src/lib/schema.ts`                               | Product stricter (bounds, timestamp window)                                  |
| Site/origin        | `collect.ts:76` `belongsTo(hostname, site.domain)`                                                   | `handler.ts:142-168,180-193` `isTrackerOriginAllowed` (optional enforcement)                | Product domain binding is opt-in; minilytics always enforces                 |
| Bot filter         | `collect.ts:62` `isBot(ua)`                                                                          | `handler.ts:196` `isbot(userAgent)`                                                         | Equivalent                                                                   |
| Normalization      | `collect.ts:130-220` (`normalizePath`, UTM, `classify`)                                              | `handler.ts:374-493` (UTM, click IDs, attribution config, filtered query)                   | Product richer (click IDs, ignored params, owned domains)                    |
| Dedup/idempotency  | `INSERT OR IGNORE` visitors/sessions; no event id                                                    | `idempotentEventId` + unique constraint on `(source, client key)` (`handler.ts:240-250`)    | Product has event-level idempotency; minilytics does not                     |
| Queue/buffer       | await D1 write, 202                                                                                  | direct PG (+ optional CH/Kafka); usage reservation before write                             | Product has metering; minilytics has none                                    |
| Persistence        | D1 (SQLite): `sites/visitors/sessions/events/payments`                                               | PG: `Session/WebsiteEvent/EventData/SessionData/Visitor/CustomerIdentity/...` + optional CH | Product far richer schema                                                    |
| Aggregation        | `src/worker/stats.ts` (overview/breakdown/customers/visitors)                                        | `src/features/analytics/server/queries/*`, `queries/prisma/revenueAttribution.ts`           | Product: first/last-touch revenue attribution, journeys, diagnostics         |
| Query API          | Hono routes under `/api/sites/:id/*`                                                                 | `src/app/api` + `canViewWebsite` guards                                                     | Product: centralised tenant checks                                           |

## 3. Hop-by-hop detail

### 3.1 Client payload and cookies

- Minilytics (`public/js/script.js`): first-party cookies `ml_vid`/`ml_sid`,
  30-minute session, SPA pageviews via History API, goals
  (`data-ml-goal` or `window.minilytics('goal', ...)`), outbound links,
  `ml_ignore` opt-out, localhost guard, subdomain sharing via root-domain
  cookie. 222 lines.
- Product: cookieless by design. Tab-scoped session token, rolling 30-min
  idle, consent gate (`data-consent`), GPC + DNT, outbound/download opt-in,
  SPA pushState/replaceState/popstate/hashchange/bfcache, cross-domain linker.
  Tracker 28 tests.

Lesson: minilytics' cookie approach is simpler and recovers returning visitors
across tabs/browsers, but is blocked by Safari's 7-day JS-cookie cap and ad
blockers; the product's cookieless hash is more privacy-friendly but loses
cross-device identity unless `identify()` is used. Both are valid; no change
required.

### 3.2 Collector endpoint and validation

- Minilytics: `handleEvent` parses raw text, 8 KB cap, JSON parse, type set
  `{pageview, goal, outbound, ping, identify}`, UUID-ish id check
  `/^[\w-]{8,64}$/`, bot filter, site lookup, hostname ownership, owner-visit
  suppression, then `ingest()`. Returns 202 for accepted, 202 for bot/owner,
  403 for wrong host, 404 for unknown site.
- Product: Zod schema with strict bounds (URL max 2000, screen max 11, etc.),
  exactly-one-of website/link/pixel, timestamp window ±7d/+5m, event age
  check, rate limit (Redis, 1200/60s per IP), bot check (`isbot`), blocked IP,
  origin binding. Returns typed errors.

Product is stricter and richer; minilytics is more compact. No change needed,
but minilytics' `belongsTo` hostname check is always-on, whereas the product's
origin binding is opt-in via `ENFORCE_TRACKER_ORIGIN`. Consider making origin
binding default-on for new websites (security improvement, low risk).

### 3.3 Identity

- Minilytics: `vid`/`sid` come from client cookies; server trusts them (with
  format check). Visitor row upserted on first event. `identify()` fills
  `user_id/email/name` with COALESCE.
- Product: cookieless hash of IP+UA+rotating salt (raw values never stored);
  visitor/session context upserts; customer identity links
  (`CustomerIdentity`, `VisitorIdentityLink`); cross-domain linker token.

Product's identity model is substantially more advanced (first/last touch,
customer identity). Minilytics' `identify()` pattern is already present via
`upsertCustomerIdentityLink`. No gap.

### 3.4 Dedup and idempotency

- Minilytics: `INSERT OR IGNORE` for visitors/sessions; no event-level dedup.
  Payment retries handled by `ON CONFLICT (id) DO UPDATE` with "better match"
  logic.
- Product: client `eventId` → `getClientEventId(sourceId, payloadEventId)` →
  primary key on event row; unique constraint violation returns
  `{ duplicate: true }` and releases usage reservation. Usage reservation
  (`reserveEventUsage`) is released on failure.

Product is ahead on event idempotency (listed as deferred in PORT_PLAN). No
change needed; minilytics offers nothing here.

### 3.5 Queue and backpressure

- Minilytics: await D1 write, 202 response, no queue. Ping updates session
  duration in place.
- Product: direct PG write (+ optional CH), usage reservation before write,
  release on failure, Redis rate limit. No Kafka buffering in the collector
  path despite `src/lib/kafka.ts` existing.

Neither uses a durable queue in the hot path. Plausible's WriteBuffer concept
is the reference; both are "await write" designs. No change needed for parity
with minilytics.

### 3.6 Persistence and schema

Minilytics schema (D1/SQLite): `sites, visitors, sessions, events, payments,
funnels, payment_claims, pending_payments, dodo_products, users,
owner_devices`. Compact, ~10 tables. Indexes: `sessions_site_time,
sessions_visitor, events_site_time, events_session, payments_site_time,
payments_customer`.

Product schema (PG): ~40 models including `Session, WebsiteEvent, EventData,
SessionData, Visitor, CustomerIdentity, VisitorIdentityLink,
PaymentProviderConnection, ProviderEvent, Payment, Subscription, Refund,
PaymentDispute, PaymentMatch, PaymentAttribution, AttributionJob, SessionReplay,
...`. 27+ indexes on hot tables.

The product carries far more analytical power (revenue attribution,
subscriptions, disputes, replay) at the cost of write amplification. Minilytics
is the "small and cheap" reference; the product's PORT_PLAN already flags the
index/retention gap (DataGoat concept). No schema change required for
minilytics parity.

### 3.7 Aggregation and query API

- Minilytics: `src/worker/stats.ts` — overview (visitors, revenue, conversion,
  revenue/visitor, bounce, session time, % change vs previous period), breakdown
  by dimension (source, referrer, campaign, keyword, country, region, city,
  browser, OS, device, pages, entry, exit links, goals), customers list,
  visitors list, visitor profile, realtime, sparklines, funnels.
- Product: overview + breakdown + retention + cohorts + funnels + journeys +
  revenue attribution (first/last touch) + revenue diagnostics + revenue journey
  - replays + UTM + goals + events + sessions + attribution. Centralised
    `canViewWebsite` / `requireWorkspaceAccess`.

Product exceeds minilytics on analytics depth. Minilytics' "click any row to
filter the whole dashboard" and "Journey list with full visitor timeline" are UX
patterns; backend already supports filtering via breakdown dimensions. No
backend gap.

### 3.8 Payment attribution (minilytics' strongest area)

Minilytics `payments.ts` implements a five-step match:

1. metadata (`ml_visitor_id` passed to checkout)
2. return_page (`?payment_id=` / `?session_id=` on thank-you URL → `payment_claims`)
3. customer (same customer paid before → renewal)
4. email (matches an `identify()`'d visitor)
5. timing (exactly one checkout click in 3h window)

Credit goes to the last **non-direct** visit (`creditedSessionSql()`:
`ORDER BY (channel != 'Direct') DESC, started_at DESC`). Supports Dodo +
Stripe + generic API + refunds + subscription renewals + multi-site ownership
disambiguation (`ownsDodoPayment`, `stripePaymentIsElsewhere`, pending payments,
product learning).

Product payment model: `Payment` with provider/transaction/amount/currency/
status/visitor/session/customerIdentity, `Subscription` lifecycle, `Refund`,
`PaymentDispute`, `PaymentMatch`, `PaymentAttribution` (per-model touch
snapshots), `AttributionJob`. Revenue attribution by first/last touch with
configurable model per website. Webhooks for 6 providers.

Comparison:

| Capability              | Minilytics                                             | Product                                                                             | Verdict                                                                                           |
| ----------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Providers               | Dodo, Stripe, generic API                              | Dodo, Stripe, LS, Polar, Yolfi, manual                                              | Product broader                                                                                   |
| Match methods           | metadata, return_page, customer, email, timing         | visitor/session context, identity links, payment detection events, attribution jobs | Product deeper but more complex                                                                   |
| Attribution model       | last non-direct only                                   | first_touch / last_touch configurable per website                                   | Product ahead; minilytics' last-non-direct is a third model not yet offered (PORT_PLAN: deferred) |
| Renewals                | credited to first visitor                              | subscription lifecycle with MRR                                                     | Product ahead                                                                                     |
| Refunds                 | subtracted                                             | `Refund`, `isRefunded`, dispute tracking                                            | Product ahead                                                                                     |
| Multi-site same account | product learning + pending payments + ownership checks | per-website connections, `providerAccountId` unique                                 | Both handle; minilytics' pending-payments queue is a nice pattern                                 |
| Return-page detection   | `payment_claims` table + `?payment_id`/`?session_id`   | `PaymentDetectionEvent` + `getPaymentReturnDetection`                               | Equivalent                                                                                        |
| Rematch                 | `rematchPayments` re-runs attribute() for unmatched    | attribution jobs                                                                    | Product ahead                                                                                     |

Gaps worth considering:

- **Last-non-direct attribution model**: minilytics and DataGoat both credit the
  last non-direct touch (so "tweet → direct return → pay" credits the tweet).
  Product offers first_touch/last_touch but not last-non-direct. PORT_PLAN lists
  this as deferred (P1). Adopting it is a small addition to
  `getRevenueConfig`/`PaymentAttribution` and the report queries.
- **Pending payments queue**: minilytics' `pending_payments` holds payments for
  unknown products until the product is linked, then replays them. Product has
  no equivalent for analytics integrations (it records or drops). Could be
  useful when one provider account feeds several sites. Low priority.
- **Timing fallback**: minilytics' `matchByTiming` is the only implementation of
  a "single checkout click in 3h" fallback in the reference set. Product has no
  equivalent fallback for payments lacking metadata/identity. Consider adding as
  a last-resort matcher in `src/features/payments/server/queries/*`.

### 3.9 Tenant isolation

- Minilytics: single password (self-hosted) or hosted mode with Google OAuth +
  `owner_id` on sites + `siteAccessSql` joining `sites` to `users` by
  `owner_id` or admin emails. Simple, flat. `forgetSite` cache invalidation.
- Product: workspaces + memberships + roles + websites with `workspaceId`;
  centralised `requireWorkspaceAccess`/`requireWebsiteAccess`; website-level
  members; leak register L1-L5 verified; cross-workspace probe verified (R2).

Product is far ahead on tenant isolation. Minilytics is adequate for its
single-user/hosted-plan model but would not pass the product's isolation gate.
No change needed.

### 3.10 Billing and usage

- Minilytics: hosted mode reads `PLAN_CHECKOUT_URL`, `PLAN_PRODUCT_ID`,
  `BILLING_WEBHOOK_SECRET`, `PLAN_PRICE/INTERVAL/SPOTS/TIERS`, `MONTHLY_*`;
  `plan_status`/`plan_until` on `users`; `siteOwnerActive` gates recording;
  tracking stops quietly when plan lapses. No event counting.
- Product: full platform billing subsystem — `BillingCustomer`,
  `PlatformSubscription`, `BillingEvent` (idempotent by `provider_event_id`),
  `BillingInvoice`, `BillingSubscriptionChange`, `UsagePeriod`, `UsageReplaySession`,
  entitlements, lifecycle, dunning emails, plan config in `src/lib/plans.ts`.

Product is far ahead. Minilytics' hosted-mode env-var plan config is a useful
"minimum viable billing" reference only.

### 3.11 Security

- Minilytics: security headers (`X-Content-Type-Options`, `Referrer-Policy`,
  `X-Frame-Options`, CSP), login lockout (10 failures/15 min, atomic batch
  before password check), `passwordsMatch`, webhook signature verification
  (Standard Webhooks for Dodo, Stripe signature), site scoping for multi-site
  accounts, masking secrets in API (`mask` → `••••••••`), full site deletion
  purging all tables.
- Product: CSRF, auth tokens, rate limiting, password hashing, webhook
  verification per provider, secret handling via `credentialsRef` (not raw),
  tenant isolation, audit events, security review doc. Secrets never in
  responses.

Both are solid. Minilytics' atomic login-lockout batch (record attempt before
checking password) is a good pattern worth verifying the product's auth uses
(`src/lib/auth.ts`/`rate-limit.ts`). Product's secret indirection
(`credentialsRef`, `webhookSecretRef`) is stronger than minilytics' column
storage.

## 4. Storage comparison (selected tables)

| Minilytics (D1)                                                                                                                                                                                          | Product (PG)                                                                                     | Notes                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `sites` (id, name, domain, tz, currency, api_key, dodo_webhook_secret, created_at, owner_id, dodo_product_ids, stripe_webhook_secret)                                                                    | `Website` + `Workspace` + `PaymentProviderConnection`                                            | Product separates tenant (workspace) from site and connection |
| `visitors` (site_id, id, first_seen, user_id, name, email)                                                                                                                                               | `Visitor`, `CustomerIdentity`, `VisitorIdentityLink`                                             | Product richer identity model                                 |
| `sessions` (site_id, id, visitor_id, started_at, last_seen_at, duration, pageviews, goals, hostname, entry/exit_page, referrer*, source, channel, utm*, country/region/city, browser/os/device, lat/lon) | `Session` + `WebsiteEvent` + `EventData` + `SessionData`                                         | Product splits events out of sessions                         |
| `events` (id, site_id, session_id, visitor_id, ts, type, name, path, props)                                                                                                                              | `WebsiteEvent` + `EventData`                                                                     | Equivalent                                                    |
| `payments` (id, site_id, provider, ts, amount, kind, currency, visitor_id, session_id, customer_id, email, name, renewal, matched_by, subscription_id, checkout_id, product_id)                          | `Payment` + `Subscription` + `Refund` + `PaymentDispute` + `PaymentAttribution` + `PaymentMatch` | Product far richer                                            |
| `funnels`                                                                                                                                                                                                | `Segment`/reports                                                                                | Equivalent                                                    |
| `payment_claims`                                                                                                                                                                                         | `PaymentDetectionEvent`                                                                          | Equivalent                                                    |
| `pending_payments`, `dodo_products`                                                                                                                                                                      | none (per-website connections)                                                                   | Minilytics pattern for multi-site same account                |
| `users`, `owner_devices`                                                                                                                                                                                 | `User`, `WorkspaceMembership`, `WorkspaceInvitation`                                             | Product multi-tenant                                          |

## 5. Decision table

| Capability                                 | Best source         | Class | Adopt / reimplement / reject | Why                                                                                                          | Target                                        | Acceptance test                      |
| ------------------------------------------ | ------------------- | ----- | ---------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | ------------------------------------ |
| Cookieless identity + consent              | Product (already)   | A     | Keep                         | Already implemented and tested                                                                               | `src/tracker/index.js`                        | tracker 28 tests                     |
| Event-level idempotency                    | Product (already)   | A     | Keep                         | `eventId` → unique key                                                                                       | `handler.ts`                                  | handler tests                        |
| Last-non-direct attribution model          | Minilytics/DataGoat | A     | Reimplement (deferred P1)    | Credits tweet→direct→pay to tweet                                                                            | `revenueAttribution.ts`, `PaymentAttribution` | new model test + report test         |
| Timing-based payment fallback              | Minilytics          | A     | Reimplement (P2)             | Recovers payments with no metadata                                                                           | `src/features/payments/server/queries/*`      | matcher unit tests                   |
| Pending payments queue for shared accounts | Minilytics          | A     | Reimplement (P2)             | Avoids dropping payments for multi-site accounts                                                             | payments queries                              | queue replay test                    |
| Always-on origin binding                   | Minilytics          | A     | Adopt (security)             | Prevents cross-site injection by default                                                                     | `handler.ts` / website settings               | origin mismatch test                 |
| Atomic login lockout                       | Minilytics          | A     | Verify/adopt                 | Record attempt before password check                                                                         | `src/lib/auth.ts` or `rate-limit.ts`          | lockout race test                    |
| Secret masking in API                      | Minilytics          | A     | Already present              | `••••••••` pattern                                                                                           | API responses                                 | response tests                       |
| Full site deletion purging all tables      | Minilytics          | A     | Verify                       | Minilytics deletes 9 tables                                                                                  | delete website handler                        | deletion purge test                  |
| Hosted plan env-var config                 | Minilytics          | A     | Reject                       | Product has full billing subsystem                                                                           | —                                             | N/A                                  |
| Single-user password auth                  | Minilytics          | A     | Reject                       | Product is multi-tenant SaaS                                                                                 | —                                             | N/A                                  |
| D1/SQLite storage                          | Minilytics          | A     | Adopt (2026-12-02)           | Owner moved the data layer to D1; this table's "Reject" was written when the product standardised on Neon PG | `cf/migrations/*.sql`                         | local wrangler dev slice, 2026-12-02 |
| No usage metering                          | Minilytics          | A     | Reject                       | Product meters events per workspace                                                                          | —                                             | N/A                                  |

## 6. Top backend changes still missing, ranked by revenue/cost/security

1. **Security — make tracker origin binding default-on** (revenue/security
   impact: prevents cross-tenant event injection on shared/public website IDs).
   Current behaviour is opt-in. Minilytics enforces `belongsTo` always.
   Effort: small (default the flag, keep override).
2. **Revenue accuracy — add last-non-direct attribution model** (revenue
   impact: more correct credit for "saw tweet, came back directly, paid").
   Deferred in PORT_PLAN P1. Effort: medium (new model value + attribution
   write + report grouping).
3. **Revenue recovery — timing-based payment fallback + pending payments queue**
   (revenue impact: recovers otherwise-unattributed payments for customers
   using payment links without metadata). Effort: medium.
4. **Cost — retention/rollup job** (cost impact: 27 indexes on hot tables, no
   rollup). DataGoat/minilytics concepts already documented; implement on PG.
   Effort: medium-large.
5. **Correctness — payment fallback audit** (security/revenue: verify product's
   auth lockout is atomic like minilytics' batch). Effort: small audit.

## 7. Verdict

On the backend, this product already exceeds minilytics on every dimension that
matters for a multi-tenant SaaS: identity, attribution depth, provider breadth,
tenant isolation, billing, usage metering, and security indirection. Minilytics'
genuine contributions are (a) a compact, readable five-step payment matcher
with a timing fallback, (b) a pending-payments queue for shared provider
accounts, (c) always-on origin binding, and (d) an atomic login-lockout
sequence. None requires new infrastructure; all are adoptable as small,
tenant-scoped changes. No minilytics code should be copied verbatim; reimplement
the three patterns above behind the existing interfaces, with tests, per the
engineering standards gate.

Anything labelled UNVERIFIED above must be proven (run, not assumed) before it
is marked done.
