# Platform Billing — Dodo Payments (lifetime model, 2026-11-29)

Tartly has **two separate payment contexts**. They must never share code,
credentials, webhook routes, or models.

| Context                       | Who pays                                   | Where                                                                   |
| ----------------------------- | ------------------------------------------ | ----------------------------------------------------------------------- |
| **A. Platform billing**       | Workspace owners pay Tartly                | `src/features/billing`, `/api/billing/*`                                |
| **B. Analytics integrations** | The customer's own buyers pay the customer | `src/features/payments`, `/api/payments/<provider>/[websiteId]/webhook` |

The existing Dodo analytics integration is **context B**. It reads per-website
credentials from `payment_provider_connection` and measures the customer's own
revenue. Platform billing uses environment credentials and the
`billing_customer` / `platform_subscription` / `workspace_addon` /
`billing_invoice` tables. The two signing secrets are different and are
rejected across contexts.

## Commercial contract

Three one-time lifetime plans (Solo, Studio, Agency), no free tier, no trial,
and no monthly or annual plan fee. Prices, limits, add-ons, and tier-upgrade
differences are defined once in `src/lib/plans.ts` and documented in
`docs/PRICING_ECONOMICS.md`.

- `POST /api/billing/checkout` takes a **discriminated purchase**:
  `{kind:'plan',planId}`, `{kind:'upgrade',fromPlanId,toPlanId}`, or
  `{kind:'addon',addOnId}`. Plans and upgrades are one-time products; add-ons
  are separate monthly subscriptions.
- Add-on prices are **PROPOSED / UNVERIFIED** until measured infrastructure
  cost is recorded. Live launch is **BLOCKED** on cost proof plus Dodo product
  IDs, API key, webhook secret, and the caller IP allowlist.
- Upgrades are forward-only one-time difference products. There is no
  `/api/billing/change-plan` route and no prorated plan change or downgrade.
- `POST /api/billing/cancel` cancels a **monthly add-on only** at the end of its
  period. A lifetime plan has no cancellation period.

## Provider references

Fetched 2026-11-05; checkout fields re-verified against the installed
`dodopayments` SDK on 2026-11-12. The references describe Dodo's API; they do
not imply live verification in this checkout.

- Checkout sessions: <https://docs.dodopayments.com/api-reference/checkout-sessions/create>
- Subscription update (cancel at next billing date): <https://docs.dodopayments.com/api-reference/subscriptions/patch-subscriptions>
- Customer portal session: <https://docs.dodopayments.com/api-reference/customers/create-customer-portal-session>
- Webhooks and Standard Webhooks verification: <https://docs.dodopayments.com/developer-resources/webhooks>
- Subscription lifecycle and event list: <https://docs.dodopayments.com/developer-resources/subscription-integration-guide>

The implementation uses the installed `dodopayments` SDK for outbound calls.
Inbound signatures are verified locally in
`src/features/billing/lib/standard-webhook.ts` so a billing webhook cannot be
accepted from the analytics integration by mistake.

## Data model

| Table                         | Purpose                                                                                             |
| ----------------------------- | --------------------------------------------------------------------------------------------------- |
| `billing_customer`            | One provider customer per workspace.                                                                |
| `platform_subscription`       | One confirmed lifetime entitlement per workspace (`interval='lifetime'`, `LIFETIME` state).         |
| `workspace_addon`             | One row per active/cancelled monthly capacity add-on, keyed by `(workspace_id, add_on_id)`.         |
| `billing_event`               | Raw webhook bookkeeping keyed by the unique `webhook-id`.                                           |
| `billing_invoice`             | Only invoices the provider actually issued.                                                         |
| `billing_subscription_change` | Audit trail for one-time tier upgrades. Legacy rows were renamed to lifetime plan IDs by migration. |

Migration `20261129130000_lifetime_plans_and_addons` renames retired plan IDs
in place so no tenant loses a stored entitlement, converts confirmed recurring
rows to lifetime entitlements, and adds `workspace_addon` with workspace-scoped
indexes.

## Checkout handoff

1. A new workspace can finish onboarding and create its first website with the
   setup allowance (one website, one member); ingestion and paid features stay
   locked until payment is confirmed.
2. A pricing card or settings action posts a purchase descriptor to
   `/api/billing/checkout`. Signed-out visitors continue through sign-in first.
3. Only the workspace owner can start checkout. A missing exact product is a
   hard `400 billing-price-unavailable`, never a cheaper fallback.
4. The owner completes payment on the hosted Dodo page. The redirect returns to
   the app, but **nothing is activated by the redirect**: the signed webhook is
   the only writer of paid state.
5. `/api/billing/access` reports `requiresPayment:false` only after the provider
   confirms payment.
6. Plan and usage shows the lifetime entitlement, real provider invoices,
   active add-ons, and a customer-portal link for add-on billing.

The checkout carries `purchaseKind` plus the plan, upgrade, or add-on IDs in
provider metadata. Webhook resolution uses stored provider IDs first and
metadata only when no binding exists; it never guesses a workspace.

## Idempotency and ordering

- `billing_event.provider_event_id` is unique. A replayed `webhook-id` returns
  `200 {status:"duplicate"}` without applying the event twice.
- `workspace_addon` has a unique `(workspace_id, add_on_id)` index, so repeated
  add-on deliveries cannot double-count capacity.
- Subscription/funding snapshots are ordered by event timestamp; older events
  are recorded as `ignored` and never overwrite newer state.
- An event whose tenant cannot be resolved is recorded as `unmatched` and
  acknowledged. An unknown product ID is `unsupported`, never a default plan.

## Configuration

Required for checkout (all environment variables; never commit values):

```
DODO_PAYMENTS_API_KEY=
DODO_PAYMENTS_WEBHOOK_SECRET=
DODO_PAYMENTS_ENVIRONMENT=test_mode
DODO_SOLO_PRODUCT_ID=
DODO_STUDIO_PRODUCT_ID=
DODO_AGENCY_PRODUCT_ID=
```

One-time tier-upgrade and monthly add-on products are separate optional IDs,
computed from `src/lib/plans.ts` by `getProductEnvKeys()`:

```
DODO_SOLO_TO_STUDIO_PRODUCT_ID=
DODO_SOLO_TO_AGENCY_PRODUCT_ID=
DODO_STUDIO_TO_AGENCY_PRODUCT_ID=
DODO_ADDON_EVENTS_250K_PRODUCT_ID=
DODO_ADDON_EVENTS_500K_PRODUCT_ID=
DODO_ADDON_EVENTS_1M_PRODUCT_ID=
DODO_ADDON_REPLAYS_250_PRODUCT_ID=
```

Do not enable the add-on products in live mode until
`docs/PRICING_ECONOMICS.md` records measured incremental cost. If API key,
webhook secret, or any plan product is missing, billing reports "not connected"
and checkout returns `503`; no charge is attempted.

The existing `pnpm billing:setup-dodo` tooling has **not been verified** against
lifetime products; do not run it with `--apply` in live mode until updated.

## Setting up Dodo from zero

**UNVERIFIED in this environment:** no Dodo credentials or product IDs exist in
this checkout, and earlier attempts were rejected with
`IP_ADDRESS_NOT_ALLOWED`. The code and local harness are not live-provider
proof. The owner must:

1. Create a Dodo business in **test mode** and an API key whose allowlist
   includes the deployment/caller IP (or provide an unrestricted test key).
2. Register `https://<host>/api/billing/webhook/dodo` and subscribe it to
   subscription, one-time payment, and add-on events. Copy the signing secret
   into `DODO_PAYMENTS_WEBHOOK_SECRET`.
3. Create exact one-time products from `src/lib/plans.ts`, then add and activate
   the environment variables above. Keep every value out of the repository.
4. Complete a test-mode checkout for each lifetime plan and forward upgrade;
   confirm entitlement only after the signed webhook lands.
5. Replay one webhook and confirm `billing_event` does not grow and no row
   changes.
6. Buy and then cancel a monthly add-on; confirm capacity remains until the
   add-on period ends.
7. Confirm the analytics revenue webhook
   `/api/payments/dodo/<websiteId>/webhook` rejects the platform secret and vice
   versa.
8. Record the measured cost proof in `docs/PRICING_ECONOMICS.md` before
   enabling add-ons or live-mode products.

No browser/live-provider verification is claimed here.

## API

| Route                                  | Role        | Behaviour                                                                                                |
| -------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------- |
| `GET /api/billing?workspaceId=`        | VIEWER      | Lifetime entitlement, invoices, add-ons, and available purchase descriptors. No secrets or raw payloads. |
| `GET /api/billing/access?workspaceId=` | VIEWER      | Compact paid state plus `availableProducts` purchase descriptors for the UI.                             |
| `POST /api/billing/checkout`           | OWNER       | Creates a hosted checkout for a plan, tier upgrade, or add-on; returns `{url, sessionId}`.               |
| `POST /api/billing/portal`             | OWNER       | Creates a provider customer-portal link (add-on invoices).                                               |
| `POST /api/billing/cancel`             | OWNER       | Cancels an active monthly add-on at period end; body `{workspaceId, addOnId}`.                           |
| `POST /api/billing/webhook/dodo`       | signed only | Verifies and processes Dodo platform-billing events.                                                     |

Full request and response schemas are in `openapi.yaml`.

## Deliberate non-goals

- No invoice is invented before the provider issues one.
- No plan activation from a success redirect or client-side state.
- No reuse of the customer's analytics payment connections for charging them.
- No monthly or annual plan fee, no plan trial, no prorated plan changes, and
  no fabricated cancellation of a lifetime purchase.
- No hardcoded plan limit in the UI; all values come from `src/lib/plans.ts`.
