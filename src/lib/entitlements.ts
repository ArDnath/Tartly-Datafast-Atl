import { billingSubscriptionHasAccess } from '@/lib/billing-lifecycle';
import {
  applyAddOnsToPlan,
  getPlan,
  getPlanOrNull,
  type Plan,
  type PlanFeature,
  planHasFeature,
  SETUP_MEMBERS,
  SETUP_WEBSITES,
} from '@/lib/plans';
import prisma from '@/lib/prisma';

/**
 * Plan entitlements are derived from backend billing records, never from the
 * UI and never from a checkout redirect.
 *
 * A workspace without a confirmed lifetime purchase may finish onboarding
 * (one website, one member) but has no ingestion or paid features. There is no
 * trial clock: the app shell shows the paywall until payment is confirmed.
 */

export interface WorkspaceEntitlements {
  workspaceId: string;
  plan: Plan | null;
  planId: string | null;
  /** Active monthly capacity add-on IDs; they extend the lifetime plan. */
  addOnIds: string[];
  subscriptionStatus: string;
  /** True only when the provider has confirmed paid access. */
  active: boolean;
  /** True when `active` is false; only the onboarding setup allowances apply. */
  setup: boolean;
}

export async function getWorkspaceEntitlements(
  workspaceId: string,
  now: Date = new Date(),
): Promise<WorkspaceEntitlements | null> {
  const workspace = await prisma.client.workspace.findFirst({
    where: { id: workspaceId, deletedAt: null, suspendedAt: null },
    select: {
      id: true,
      planId: true,
      subscriptionStatus: true,
      platformSubscription: {
        select: {
          planId: true,
          lifecycleStatus: true,
          cancelAtPeriodEnd: true,
          currentPeriodEnd: true,
          paymentConfirmedAt: true,
          pastDueEndsAt: true,
        },
      },
      addOns: {
        where: { status: 'active' },
        select: { addOnId: true },
      },
    },
  });

  if (!workspace) {
    return null;
  }

  const subscription = workspace.platformSubscription;
  // The workspace status column is display/legacy data. Paid entitlement is
  // derived only from a provider-confirmed platform subscription.
  const active = subscription
    ? billingSubscriptionHasAccess(
        {
          lifecycleStatus: subscription.lifecycleStatus,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          currentPeriodEnd: subscription.currentPeriodEnd,
          paymentConfirmedAt: subscription.paymentConfirmedAt,
          pastDueEndsAt: subscription.pastDueEndsAt,
        },
        now,
      )
    : false;

  const planId = subscription?.planId ?? workspace.planId;
  const basePlan = getPlanOrNull(planId) || getPlan('solo');
  const addOnIds = active ? workspace.addOns.map(addOn => addOn.addOnId) : [];
  const plan = applyAddOnsToPlan(basePlan, addOnIds);

  return {
    workspaceId: workspace.id,
    plan,
    planId,
    addOnIds,
    subscriptionStatus: subscription?.lifecycleStatus ?? workspace.subscriptionStatus,
    active,
    setup: !active,
  };
}

export function entitlementsHaveFeature(
  entitlements: WorkspaceEntitlements | null,
  feature: PlanFeature,
): boolean {
  if (!entitlements?.plan || !entitlements.active) {
    return false;
  }

  return planHasFeature(entitlements.plan, feature);
}

export function getWebsiteLimit(entitlements: WorkspaceEntitlements | null): number {
  if (!entitlements) {
    return 0;
  }

  if (entitlements.active) {
    return entitlements.plan?.websiteLimit ?? 0;
  }

  return SETUP_WEBSITES;
}

export function getMemberLimit(entitlements: WorkspaceEntitlements | null): number {
  if (!entitlements) {
    return 0;
  }

  if (entitlements.active) {
    return entitlements.plan?.memberLimit ?? 0;
  }

  return SETUP_MEMBERS;
}
