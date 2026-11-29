import type { BillingPurchase } from '@/features/billing/lib/access';
import { getAddOnOrNull, getPlanOrNull, isPlanId, type PlanId, planRank } from '@/lib/plans';

export interface CheckoutIntent {
  planId: PlanId;
  /** Present only for upgrade/add-on descriptors; plan intents stay minimal. */
  purchase?: Extract<BillingPurchase, { kind: 'upgrade' | 'addon' }>;
}

export type CheckoutSearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Validate the checkout handoff. The query string is not an authorization
 * boundary — checkout re-checks workspace ownership — but it must never make
 * the UI display a purchase the app cannot resolve. Lifetime plans have no
 * interval or traffic tier.
 */
export function parseCheckoutIntent(params: CheckoutSearchParams = {}): CheckoutIntent {
  const kind = first(params.kind);
  const addOnId = getAddOnOrNull(first(params.addOnId) ?? first(params.addon));
  const from = getPlanOrNull(first(params.fromPlanId));
  const to = getPlanOrNull(first(params.toPlanId) ?? first(params.planId) ?? first(params.plan));
  const planValue = first(params.planId) ?? first(params.plan);

  if (kind === 'addon' && addOnId) {
    return { planId: 'solo', purchase: { kind: 'addon', addOnId: addOnId.id } };
  }

  if (kind === 'upgrade' && from && to && planRank(to.id) > planRank(from.id)) {
    return {
      planId: to.id,
      purchase: { kind: 'upgrade', fromPlanId: from.id, toPlanId: to.id },
    };
  }

  return { planId: isPlanId(planValue) ? planValue : 'solo' };
}

export function buildCheckoutPath(intent: CheckoutIntent): string {
  const purchase = intent.purchase;

  if (purchase?.kind === 'addon') {
    const params = new URLSearchParams({ kind: 'addon', addOnId: purchase.addOnId });

    return `/checkout?${params.toString()}`;
  }

  if (purchase?.kind === 'upgrade') {
    const params = new URLSearchParams({
      kind: 'upgrade',
      fromPlanId: purchase.fromPlanId,
      toPlanId: purchase.toPlanId,
      plan: purchase.toPlanId,
    });

    return `/checkout?${params.toString()}`;
  }

  return `/checkout?${new URLSearchParams({ plan: intent.planId }).toString()}`;
}
