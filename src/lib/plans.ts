/**
 * The single source of truth for lifetime plans, paid add-ons, and limits.
 *
 * Commercial model (owner decision, 2026-11-29): three one-time lifetime
 * plans, no free tier, no monthly plan fee, and no annual billing. Extra
 * monthly capacity is sold separately as add-ons. There is no trial.
 *
 * An unpaid workspace may finish onboarding (one website, one member) and
 * then sees the paywall. Ingestion requires confirmed lifetime payment.
 *
 * Any UI or API that needs a limit must read it from here. Do not hardcode
 * plan limits in components, routes, or webhook handlers.
 */

export const PLAN_IDS = ['solo', 'studio', 'agency'] as const;

export type PlanId = (typeof PLAN_IDS)[number];

export type PlanFeature =
  | 'revenue_attribution'
  | 'advanced_attribution'
  | 'consolidated_reporting'
  | 'funnels'
  | 'journeys'
  | 'session_replay'
  | 'client_reporting'
  | 'team_invitations'
  | 'priority_support'
  | 'api_access'
  | 'full_backup'
  | 'csv_export';

export interface Plan {
  id: PlanId;
  name: string;
  tagline: string;
  description: string;
  /** Integer cents paid once. Never use floats for money. */
  priceCents: number;
  currency: 'USD';
  websiteLimit: number;
  memberLimit: number;
  /** Billable, accepted, deduplicated, non-bot events per month. */
  eventsPerMonth: number;
  /** Analytics data retention in days. */
  retentionDays: number;
  /** Replay sessions per month. 0 means the feature is not included. */
  replaySessionsPerMonth: number;
  /** Replay payload retention in days. 0 when replay is not included. */
  replayRetentionDays: number;
  /** Payment provider connections. `null` means unlimited. */
  paymentConnectionLimit: number | null;
  features: readonly PlanFeature[];
  /** Shown first in the pricing UI. */
  highlight?: boolean;
}

export const ADD_ON_IDS = ['events_250k', 'events_500k', 'events_1m', 'replays_250'] as const;

/** Customer-facing status while incremental infrastructure cost is unproven. */
export const ADD_ON_PRICE_STATUS = 'PROPOSED / UNVERIFIED';

export type AddOnId = (typeof ADD_ON_IDS)[number];

export interface AddOn {
  id: AddOnId;
  name: string;
  description: string;
  /** Integer cents charged every month. */
  priceCents: number;
  eventsPerMonth: number;
  replaySessionsPerMonth: number;
}

/**
 * Proposed prices from the owner, not yet cost-validated. Live Dodo products
 * must not be created until docs/PRICING_ECONOMICS.md records measured
 * incremental infrastructure cost.
 */
export const ADD_ONS: readonly AddOn[] = [
  {
    id: 'events_250k',
    name: '+250k events / month',
    description: 'Aggregate event capacity shared across every website.',
    priceCents: 1900,
    eventsPerMonth: 250_000,
    replaySessionsPerMonth: 0,
  },
  {
    id: 'events_500k',
    name: '+500k events / month',
    description: 'Aggregate event capacity shared across every website.',
    priceCents: 2900,
    eventsPerMonth: 500_000,
    replaySessionsPerMonth: 0,
  },
  {
    id: 'events_1m',
    name: '+1M events / month',
    description: 'Aggregate event capacity shared across every website.',
    priceCents: 4900,
    eventsPerMonth: 1_000_000,
    replaySessionsPerMonth: 0,
  },
  {
    id: 'replays_250',
    name: '+250 replays / month',
    description: 'Requires a lifetime plan that includes session replay.',
    priceCents: 1500,
    eventsPerMonth: 0,
    replaySessionsPerMonth: 250,
  },
] as const;

/** One-time price to move between lifetime tiers. Never a downgrade credit. */
export interface PlanUpgrade {
  fromPlanId: PlanId;
  toPlanId: PlanId;
  priceCents: number;
}

export const PLAN_UPGRADES: readonly PlanUpgrade[] = [
  { fromPlanId: 'solo', toPlanId: 'studio', priceCents: 10_000 },
  { fromPlanId: 'solo', toPlanId: 'agency', priceCents: 30_000 },
  { fromPlanId: 'studio', toPlanId: 'agency', priceCents: 20_000 },
] as const;

/**
 * Allowances that let a new workspace finish onboarding before payment.
 * They are not a free plan: paid features and ingestion stay locked until a
 * lifetime payment is confirmed. There is no trial clock.
 */
export const SETUP_WEBSITES = 1;
export const SETUP_MEMBERS = 1;

export const PLANS: readonly Plan[] = [
  {
    id: 'solo',
    name: 'Solo Lifetime',
    tagline: 'Your first revenue signal, forever',
    description:
      'One workspace, up to three sites, and the basic attribution signal a solo founder needs.',
    priceCents: 9900,
    currency: 'USD',
    websiteLimit: 3,
    memberLimit: 1,
    eventsPerMonth: 100_000,
    retentionDays: 90,
    replaySessionsPerMonth: 0,
    replayRetentionDays: 0,
    paymentConnectionLimit: 1,
    features: ['revenue_attribution', 'funnels', 'csv_export'],
  },
  {
    id: 'studio',
    name: 'Studio Lifetime',
    tagline: 'For indie SaaS and small teams',
    description:
      'Ten sites, advanced attribution, and session replay for products that already have traction.',
    priceCents: 19_900,
    currency: 'USD',
    websiteLimit: 10,
    memberLimit: 1,
    eventsPerMonth: 250_000,
    retentionDays: 180,
    replaySessionsPerMonth: 100,
    replayRetentionDays: 30,
    paymentConnectionLimit: null,
    features: [
      'revenue_attribution',
      'advanced_attribution',
      'funnels',
      'journeys',
      'session_replay',
      'client_reporting',
      'csv_export',
    ],
    highlight: true,
  },
  {
    id: 'agency',
    name: 'Agency Lifetime',
    tagline: 'For multi-site agencies',
    description:
      'Thirty sites, consolidated reporting, and team invitations for client work at scale.',
    priceCents: 39_900,
    currency: 'USD',
    websiteLimit: 30,
    memberLimit: 10,
    eventsPerMonth: 500_000,
    retentionDays: 180,
    replaySessionsPerMonth: 250,
    replayRetentionDays: 30,
    paymentConnectionLimit: null,
    features: [
      'revenue_attribution',
      'advanced_attribution',
      'consolidated_reporting',
      'funnels',
      'journeys',
      'session_replay',
      'client_reporting',
      'team_invitations',
      'priority_support',
      'api_access',
      'full_backup',
      'csv_export',
    ],
  },
] as const;

const PLAN_MAP = new Map<PlanId, Plan>(PLANS.map(plan => [plan.id, plan]));
const ADD_ON_MAP = new Map<AddOnId, AddOn>(ADD_ONS.map(addOn => [addOn.id, addOn]));

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && (PLAN_IDS as readonly string[]).includes(value);
}

export function getPlan(id: PlanId): Plan {
  const plan = PLAN_MAP.get(id);

  if (!plan) {
    throw new Error(`Unknown plan: ${id}`);
  }

  return plan;
}

export function getPlanOrNull(id: unknown): Plan | null {
  return isPlanId(id) ? getPlan(id) : null;
}

export function isAddOnId(value: unknown): value is AddOnId {
  return typeof value === 'string' && (ADD_ON_IDS as readonly string[]).includes(value);
}

export function getAddOn(id: AddOnId): AddOn {
  const addOn = ADD_ON_MAP.get(id);

  if (!addOn) {
    throw new Error(`Unknown add-on: ${id}`);
  }

  return addOn;
}

export function getAddOnOrNull(id: unknown): AddOn | null {
  return isAddOnId(id) ? getAddOn(id) : null;
}

/** Add paid capacity to a lifetime plan. Unknown add-on ids are ignored. */
export function applyAddOnsToPlan(
  plan: Plan,
  addOnIds: readonly string[] | null | undefined,
): Plan {
  let eventsPerMonth = plan.eventsPerMonth;
  let replaySessionsPerMonth = plan.replaySessionsPerMonth;

  for (const id of addOnIds ?? []) {
    if (!isAddOnId(id)) {
      continue;
    }

    const addOn = getAddOn(id);
    eventsPerMonth += addOn.eventsPerMonth;
    if (plan.replaySessionsPerMonth > 0) {
      replaySessionsPerMonth += addOn.replaySessionsPerMonth;
    }
  }

  return { ...plan, eventsPerMonth, replaySessionsPerMonth };
}

export function findPlanUpgrade(fromPlanId: PlanId, toPlanId: PlanId): PlanUpgrade | null {
  return (
    PLAN_UPGRADES.find(
      upgrade => upgrade.fromPlanId === fromPlanId && upgrade.toPlanId === toPlanId,
    ) ?? null
  );
}

export function planRank(id: PlanId): number {
  return PLAN_IDS.indexOf(id);
}

export function planHasFeature(plan: Plan | PlanId, feature: PlanFeature): boolean {
  const resolved = typeof plan === 'string' ? getPlan(plan) : plan;

  return resolved.features.includes(feature);
}

/** Human-readable plan names for feature-gate messages; never hardcode tiers in handlers. */
export function describePlansWithFeature(feature: PlanFeature): string {
  return PLANS.filter(plan => planHasFeature(plan, feature))
    .map(plan => plan.name)
    .join(' or ');
}

export function formatUsd(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatOneTimePrice(plan: Plan): string {
  return formatUsd(plan.priceCents);
}

export function formatEvents(events: number): string {
  if (events >= 1_000_000) {
    const millions = events / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1).replace(/\.0$/, '')}M`;
  }

  if (events >= 1_000) {
    return `${Math.round(events / 1_000)}k`;
  }

  return String(events);
}
