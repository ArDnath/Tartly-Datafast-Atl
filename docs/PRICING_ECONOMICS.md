# Pricing Economics

- **Date:** 2026-11-29 (supersedes the 2026-11-12 two-plan + trial sheet).
- **Owner decision (2026-11-29):** three **one-time lifetime** plans, no free
  tier, no trial, and no monthly or annual plan fee. Extra monthly capacity is
  sold separately as add-ons.
- **Add-on prices are PROPOSED / UNVERIFIED** until measured incremental
  infrastructure cost is recorded below. Live launch is **BLOCKED** without Dodo
  product IDs/credentials and that cost proof.
- Every plan, add-on, and upgrade number is generated from `src/lib/plans.ts`.
  `pnpm docs:check` fails if the block and the config disagree; commentary does
  not restate the numbers.

> Competitor prices below were fetched from the vendors' own pages on
> 2026-11-04 and re-checked on 2026-11-07. Where a page would not render a
> value, it is marked **UNVERIFIED**. These are historical snapshots, not a
> quote and not a basis for an unqualified "cheaper than" claim.

---

## 1. Competitor pricing (fetched 2026-11-04)

| Vendor               | Entry price                   | What the entry tier includes                                                                                                                                                                                                         | Source                                                                                |
| -------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| **DataFast**         | **$9/mo** Starter             | 10k monthly events, 1 website, 1 team member, 3-year retention; Growth **$19/mo** adds 30 websites/members, 5+ years, social mentions, link attribution. 14-day trial, 2 months free yearly.                                         | <https://datafa.st/> (pricing markup; values rendered by the page's number component) |
| **Talivia Cloud**    | **$9.99/mo** founding offer   | 14-day trial, then $9.99/mo for the first 100 paying accounts, **unlimited websites and events for the first 12 months**. Standard event-based pricing applies after month 12; the standard rates are **not published on the page**. | <https://talivia.com/> (`#pricing`, JSON-LD offer)                                    |
| **Plausible**        | **$9/mo** Starter             | 10k monthly pageviews, 1 site; Growth **$14** (3 sites, 3 members); Business **$19** (10 sites, 10 members, funnels, ecommerce revenue attribution). 30-day trial, 2 months free yearly.                                             | <https://plausible.io/#pricing>                                                       |
| **Fathom**           | **$15/mo**                    | Up to 100k monthly pageviews, 50 sites included; 7-day trial; 2 months free yearly. Price rises with pageviews ($25/200k, $45/500k, $60/1M, …).                                                                                      | <https://usefathom.com/pricing>                                                       |
| **Umami Cloud**      | **$0** Hobby / **$20/mo** Pro | Hobby: 100k events, 1 website, 6-month retention. Pro: 1M events included, $0.00003/extra event, 20 websites, 10 members, 2-year retention, API/MCP. Business $200 (10M events, unlimited sites, replay/heatmaps).                   | <https://umami.is/pricing>                                                            |
| **Simple Analytics** | **$20/mo**                    | 100k monthly pageviews, 1 user; +$20/mo per extra user; free hobby plan (1 user, 5 sites, 1 month history, badge required); 2 months free yearly.                                                                                    | <https://www.simpleanalytics.com/pricing>                                             |

**Takeaway:** the published entry tiers above are monthly subscriptions. A
one-time lifetime purchase is not directly comparable; compare on a stated
time window with a same-day fetch before publishing any "cheaper than" claim.
The generated plan block below is the only source of truth for our prices.

**Talivia-specific caution:** Talivia Cloud's founding offer is temporarily
$9.99 with _unlimited_ sites/events for 12 months. We cannot match "unlimited"
on a shared PostgreSQL event store. Limits are monthly; overage pauses rather
than surprises.

---

## 2. Our plan proposal

The numeric facts are generated from `src/lib/plans.ts`. Do not edit the block
by hand; run `pnpm docs:check --write` after an intentional config change.

<!-- BEGIN GENERATED: plan-facts -->
|                                   | **Solo Lifetime**   | **Studio Lifetime**               | **Agency Lifetime**               |
| --------------------------------- | ------------------- | --------------------------------- | --------------------------------- |
| One-time price                    | $99.00              | $199.00                           | $399.00                           |
| Free trial                        | none                | none                              | none                              |
| Setup allowance                   | 1 website, 1 member | 1 website, 1 member               | 1 website, 1 member               |
| Websites                          | 3                   | 10                                | 30                                |
| Members                           | 1                   | 1                                 | 10                                |
| Billable events / month           | 100,000             | 250,000                           | 500,000                           |
| Analytics retention               | 90 days             | 180 days                          | 180 days                          |
| Session replay                    | not included        | 100 sessions/mo, 30-day retention | 250 sessions/mo, 30-day retention |
| Payment connections               | 1                   | unlimited                         | unlimited                         |
| Advanced attribution              | no                  | yes                               | yes                               |
| Consolidated multi-site reporting | no                  | no                                | yes                               |
| Team invitations                  | no                  | no                                | yes                               |

### Capacity add-ons (monthly; PROPOSED / UNVERIFIED)

| Add-on               | Proposed price | Added capacity       |
| -------------------- | -------------- | -------------------- |
| +250k events / month | $19.00/mo      | +250,000 events/mo   |
| +500k events / month | $29.00/mo      | +500,000 events/mo   |
| +1M events / month   | $49.00/mo      | +1,000,000 events/mo |
| +250 replays / month | $15.00/mo      | +250 replays/mo      |

Do not create live Dodo products for these prices until measured incremental
infrastructure cost is recorded in `docs/PRICING_ECONOMICS.md`.

### Lifetime tier upgrades (one-time difference)

| Upgrade                           | One-time price |
| --------------------------------- | -------------- |
| Solo Lifetime → Studio Lifetime   | $100.00        |
| Solo Lifetime → Agency Lifetime   | $300.00        |
| Studio Lifetime → Agency Lifetime | $200.00        |
<!-- END GENERATED: plan-facts -->

Qualitative differences (not limits):

- Revenue attribution (first and last touch) and funnels are included on every
  tier; advanced attribution and journeys start at Studio.
- Consolidated multi-site reporting, team invitations, priority support, API
  access, and full backup are Agency features in the config.
- Session replay is available only where the generated block lists a monthly
  replay allowance. Replay add-ons require such a plan.

Why these limits:

- **One-time purchase, monthly allowances.** Event and replay allowances reset
  on UTC calendar-month boundaries, not on a billing anniversary. There is no
  recurring plan fee to fund recurring storage; the cost proof in §3 is
  therefore required before live sale.
- **Replay is bounded and excluded from the entry tier.** rrweb payloads are
  10–100× an event row (engineering assumption from 2026-11-12, **UNVERIFIED**
  until measured), so replay is the reason to move up a tier and must not
  silently consume the entry price.
- **Retention is enforced by the retention job.** The generated retention
  values are only credible while that job runs; disk growth must be measured
  before selling beyond the launch cohort.
- **Upgrades are separate one-time difference products**, not prorated monthly
  changes. There are no downgrades or downgrade credits.
- **Add-ons are monthly** because capacity is a recurring cost. Their displayed
  prices are proposals, not validated prices; see §3.

---

## 3. Cost assumptions and required proof

> **Architecture note (2026-11-12).** Production runs a self-hosted Docker
> stack on one VPS (2 vCPU / 8 GB RAM / 100 GB disk). The Neon lines below are
> retained as a **managed-Postgres alternative**, not the current bill. The
> deployed fixed cost is the VPS invoice plus Resend/domain; there is no
> per-GB database invoice. The hard constraint is the 100 GB disk. The earlier
> 100-customer model needed ~411 GB under the retired monthly plans, so
> self-hosting at that scale needs a larger attached volume, tiering, and a
> tested retention window. That number is historical and is **not** proof for
> the lifetime model.

| Cost             | Assumption                                                                       | Source                                          |
| ---------------- | -------------------------------------------------------------------------------- | ----------------------------------------------- |
| App hosting      | Vercel Pro **$20/mo** including $20 usage credit; overage possible               | <https://vercel.com/pricing> (2026-11-04)       |
| Database compute | Neon Launch **$0.106/CU-hour**, 0.25 CU average ≈ **$19.35/mo** base             | <https://neon.com/pricing> (2026-11-04)         |
| Database storage | Neon **$0.35/GB-month**                                                          | same                                            |
| Event row size   | **1 KB/event** including indexes                                                 | engineering assumption; **UNVERIFIED**          |
| Replay payload   | **0.5 MB/session** (rrweb gzip, mixed session lengths)                           | engineering assumption; **UNVERIFIED**          |
| Email            | Resend Free **3,000 emails/mo** at launch; Pro **$20/mo** at 50k                 | <https://resend.com/pricing> (2026-11-04)       |
| Payment fees     | Dodo **4% + $0.40** per transaction (US cards); +3% international/APMs; +3% BNPL | <https://dodopayments.com/pricing> (2026-11-04) |
| Domain           | ~$1.50/mo amortized                                                              | assumption (registrar-dependent)                |
| Support          | Founder time at launch; no salary cost modelled                                  | assumption                                      |

The Dodo fee applies **once** to a lifetime plan or tier upgrade and **each
month** to a capacity add-on. The effective fee for our country/card mix is
**UNVERIFIED**; use settlement reports after the first month.

**Required before live sale (all BLOCKED):**

1. Measured infrastructure cost per million accepted billable events on the
   deployed stack, from the R7 load window.
2. Measured cost per 1,000 replay sessions and per GB-month of replay retention,
   including backup growth.
3. A recorded Dodo settlement fee for the actual one-time products.
4. An explicit assumption, labelled as one, for how many months a lifetime
   purchase must fund (support and fixed costs included).

Until those rows are recorded, every add-on price is **PROPOSED / UNVERIFIED**
and must not be created as a live Dodo product.

---

## 4. Margin status

**UNVERIFIED for the lifetime model.** The 78–83% monthly margin range in the
retired two-plan sheet does not apply to one-time revenue and is withdrawn; it
must not be quoted.

The model to fill in once §3 is measured:

- net one-time revenue = one-time price − provider transaction fee;
- monthly gross contribution = net one-time revenue ÷ assumed paid months −
  measured monthly infrastructure cost;
- add-on gross contribution = monthly add-on price − provider fee − measured
  incremental capacity cost.

A positive number on this formula is required before launch. No margin
percentage is claimed here today.

---

## 5. Limit policy (public)

- **80% of allowance:** in-app banner + email. No throttling.
- **100%:** in-app banner + email; a **5% grace allowance** keeps ingestion
  running while the customer decides.
- **After grace:** billable ingestion pauses. The dashboard, reports, exports
  and billing remain accessible. Events are **not silently deleted**.
- **No automatic overage billing.** Add-ons are opt-in, with a clear proposed
  price before enabling; their prices stay labelled UNVERIFIED until §3 is
  complete.
- Allowances reset at the start of each UTC calendar month. Usage counts
  accepted, validated, deduplicated, non-bot events; replays count separately.
- A lifetime tier upgrade takes effect after its one-time payment is confirmed.
  A cancelled monthly add-on keeps its capacity until the add-on period ends;
  lifetime plans have no cancellation period.

---

## 6. Open questions and blockers

- **BLOCKED:** Dodo API key, webhook secret, product IDs, and the caller IP
  allowlist. Without them no checkout can be verified (`docs/PLATFORM_BILLING.md`).
- **BLOCKED:** measured infrastructure cost for add-on prices (§3).
- **UNVERIFIED:** whether the existing `billing:setup-dodo` tooling still
  targets the retired traffic-tier products; do not run `--apply` in live mode
  until it is updated and re-checked.
- **UNVERIFIED:** DataFast's exact price at 100k/500k events (the animated
  counter did not render; the $9/$19 entry values are from official markup).
- **UNVERIFIED:** Talivia Cloud's post-founding standard pricing.
- **UNVERIFIED:** real replay bytes/session, events/customer, and disk growth.
- **UNVERIFIED:** Resend free-tier adequacy once verification + usage emails
  are enabled; 3,000/mo may be tight at 1,000 customers.

---

## 7. Sources

All fetched **2026-11-04**; DataFast entry prices re-checked **2026-11-07**:

1. DataFast — <https://datafa.st/> (pricing section, official markup).
2. Talivia Cloud — <https://talivia.com/> (`#pricing`, JSON-LD).
3. Plausible — <https://plausible.io/#pricing>.
4. Fathom — <https://usefathom.com/pricing>.
5. Umami — <https://umami.is/pricing>.
6. Simple Analytics — <https://www.simpleanalytics.com/pricing>.
7. Vercel — <https://vercel.com/pricing>.
8. Neon — <https://neon.com/pricing>.
9. ClickHouse Cloud — <https://clickhouse.com/pricing>.
10. Dodo Payments — <https://dodopayments.com/pricing>.
11. Resend — <https://resend.com/pricing>.
