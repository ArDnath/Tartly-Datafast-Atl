import type {
  BillingAddOnAccess,
  BillingProductAvailability,
  WorkspaceBillingAccess,
} from '@/features/billing/lib/access';
import { getBillingConfig, type BillingProduct } from '@/features/billing/server/provider';
import { billingSubscriptionHasAccess } from '@/lib/billing-lifecycle';
import { isAddOnId, isPlanId } from '@/lib/plans';
import prisma from '@/lib/prisma';

/**
 * One query for the app-shell guard. This is a read-only view: it never
 * activates a plan and never trusts a redirect. The provider webhook remains
 * the only writer of paid state.
 */

function toAvailability(product: BillingProduct): BillingProductAvailability {
  if (product.kind === 'plan') {
    return { kind: 'plan', planId: product.planId };
  }

  if (product.kind === 'upgrade') {
    return {
      kind: 'upgrade',
      fromPlanId: product.fromPlanId,
      toPlanId: product.toPlanId,
    };
  }

  return { kind: 'addon', addOnId: product.addOnId };
}

function toAddOnAccess(addOn: {
  addOnId: string;
  status: string;
  amountCents: number;
  currency: string;
  purchasedAt: Date;
  cancelledAt: Date | null;
}): BillingAddOnAccess | null {
  if (!isAddOnId(addOn.addOnId)) {
    return null;
  }

  return {
    addOnId: addOn.addOnId,
    status: addOn.status === 'cancelled' ? 'cancelled' : 'active',
    active: addOn.status === 'active',
    amountCents: addOn.amountCents,
    currency: addOn.currency,
    purchasedAt: addOn.purchasedAt.toISOString(),
    cancelledAt: addOn.cancelledAt?.toISOString() ?? null,
  };
}

export async function getWorkspaceBillingAccess(
  workspaceId: string,
  now: Date = new Date(),
): Promise<WorkspaceBillingAccess | null> {
  const workspace = await prisma.client.workspace.findFirst({
    where: { id: workspaceId, deletedAt: null, suspendedAt: null },
    select: {
      id: true,
      planId: true,
      subscriptionStatus: true,
      platformSubscription: {
        select: {
          planId: true,
          interval: true,
          lifecycleStatus: true,
          cancelAtPeriodEnd: true,
          currentPeriodEnd: true,
          paymentConfirmedAt: true,
          pastDueEndsAt: true,
        },
      },
      addOns: {
        where: { status: 'active' },
        orderBy: { purchasedAt: 'desc' },
        select: {
          addOnId: true,
          status: true,
          amountCents: true,
          currency: true,
          purchasedAt: true,
          cancelledAt: true,
        },
      },
    },
  });

  if (!workspace) {
    return null;
  }

  const subscription = workspace.platformSubscription;
  // A legacy `workspace.subscriptionStatus` string is display data, not payment
  // proof. Only a provider-confirmed platform subscription grants paid access.
  const paid = subscription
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
  const config = getBillingConfig();

  return {
    workspaceId: workspace.id,
    planId: subscription?.planId ?? workspace.planId,
    subscriptionStatus: subscription?.lifecycleStatus ?? workspace.subscriptionStatus,
    configured: Boolean(config),
    paid,
    requiresPayment: !paid,
    subscription:
      subscription && isPlanId(subscription.planId)
        ? {
            planId: subscription.planId,
            interval: subscription.interval === 'monthly' ? 'monthly' : 'lifetime',
            lifecycleStatus: subscription.lifecycleStatus,
            currentPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
            cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          }
        : null,
    addOns: workspace.addOns
      .map(toAddOnAccess)
      .filter((addOn): addOn is BillingAddOnAccess => addOn !== null),
    availableProducts: config?.products.map(toAvailability) ?? [],
  };
}
