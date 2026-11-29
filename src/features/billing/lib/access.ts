import type { AddOnId, PlanId } from '@/lib/plans';
import type { BillingInterval, BillingLifecycleStatus } from '@/lib/billing-lifecycle';

/**
 * Client-safe shape for the app shell paywall. The server route adds the
 * caller's workspace role; no provider secret or raw webhook payload is ever
 * part of this contract.
 */

export type BillingPurchase =
  | { kind: 'plan'; planId: PlanId }
  | { kind: 'upgrade'; fromPlanId: PlanId; toPlanId: PlanId }
  | { kind: 'addon'; addOnId: AddOnId };

export type BillingProductAvailability = BillingPurchase;

export interface BillingAddOnAccess {
  addOnId: AddOnId;
  status: 'active' | 'cancelled';
  active: boolean;
  amountCents: number;
  currency: string;
  purchasedAt: string;
  cancelledAt: string | null;
}

export interface WorkspaceBillingAccess {
  workspaceId: string;
  planId: string | null;
  subscriptionStatus: string;
  configured: boolean;
  /** Provider-confirmed (or legacy-confirmed) paid access. */
  paid: boolean;
  /** True when the workspace has no confirmed lifetime purchase. */
  requiresPayment: boolean;
  subscription: {
    planId: PlanId;
    interval: BillingInterval;
    lifecycleStatus: BillingLifecycleStatus | string;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
  addOns: BillingAddOnAccess[];
  /** Non-secret purchase descriptors for products configured on the provider. */
  availableProducts: BillingProductAvailability[];
}

export interface WorkspaceBillingAccessResponse extends WorkspaceBillingAccess {
  role: string;
}

/** True only when the exact purchase has a configured provider product. */
export function isBillingPurchaseAvailable(
  products: readonly BillingProductAvailability[],
  purchase: BillingPurchase,
): boolean {
  return products.some(product => {
    if (product.kind !== purchase.kind) {
      return false;
    }

    if (purchase.kind === 'plan') {
      return product.kind === 'plan' && product.planId === purchase.planId;
    }

    if (purchase.kind === 'upgrade') {
      return (
        product.kind === 'upgrade' &&
        product.fromPlanId === purchase.fromPlanId &&
        product.toPlanId === purchase.toPlanId
      );
    }

    return product.kind === 'addon' && product.addOnId === purchase.addOnId;
  });
}
