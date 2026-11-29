import type { BillingPurchase } from '@/features/billing/lib/access';
import { logger } from '@/lib/logger';
import { ADD_ON_IDS, PLAN_IDS, PLAN_UPGRADES, type PlanId } from '@/lib/plans';

/**
 * Platform billing provider contract (context A: we charge our customers).
 *
 * The analytics Dodo integration in `features/payments` is a different
 * context and must never be routed through this module. Plans and tier
 * upgrades are one-time charges; capacity add-ons are separate monthly
 * subscriptions. The webhook is the only writer of entitlement state.
 */

export type { BillingPurchase };

export type BillingProduct =
  | ({ kind: 'plan'; productId: string } & Extract<BillingPurchase, { kind: 'plan' }>)
  | ({ kind: 'upgrade'; productId: string } & Extract<BillingPurchase, { kind: 'upgrade' }>)
  | ({ kind: 'addon'; productId: string } & Extract<BillingPurchase, { kind: 'addon' }>);

export interface BillingConfig {
  providerName: 'dodo';
  environment: 'test_mode' | 'live_mode';
  apiKey: string;
  webhookSecret: string;
  products: BillingProduct[];
}

export interface BillingCheckoutCustomer {
  providerCustomerId?: string | null;
  email: string;
  name?: string | null;
}

export interface CreateBillingCheckoutInput {
  workspaceId: string;
  purchase: BillingPurchase;
  /** Resolved exact product. The handler owns purchase selection. */
  productId: string;
  customer: BillingCheckoutCustomer;
  successUrl: string;
  cancelUrl: string;
}

export interface BillingProvider {
  readonly name: string;
  createCheckout(input: CreateBillingCheckoutInput): Promise<{ url: string; sessionId: string }>;
  createPortalSession(providerCustomerId: string, returnUrl: string): Promise<{ url: string }>;
  cancelAtPeriodEnd(providerSubscriptionId: string): Promise<void>;
}

const PLAN_UPGRADE_KEY = (from: PlanId, to: PlanId) => `${from}-to-${to}`;

/** Environment variable names are config, never secrets in code. */
export function getProductEnvKeys(): Record<string, string> {
  const keys: Record<string, string> = {};

  for (const planId of PLAN_IDS) {
    keys[`plan:${planId}`] = `DODO_${planId.toUpperCase()}_PRODUCT_ID`;
  }

  for (const upgrade of PLAN_UPGRADES) {
    const name = PLAN_UPGRADE_KEY(upgrade.fromPlanId, upgrade.toPlanId);
    keys[`upgrade:${name}`] = `DODO_${name.toUpperCase().replace(/-/g, '_')}_PRODUCT_ID`;
  }

  for (const addOnId of ADD_ON_IDS) {
    keys[`addon:${addOnId}`] = `DODO_ADDON_${addOnId.toUpperCase()}_PRODUCT_ID`;
  }

  return keys;
}

function readProduct(key: string): string | null {
  const value = process.env[key]?.trim();

  return value || null;
}

/**
 * Missing values are not an error: the settings page shows an honest
 * "billing not configured" state and checkout returns 503. Add-on and
 * upgrade products are optional because their live launch is blocked on
 * measured infrastructure cost (see docs/PRICING_ECONOMICS.md).
 */
export function getBillingConfig(): BillingConfig | null {
  const apiKey = process.env.DODO_PAYMENTS_API_KEY?.trim();
  const webhookSecret = process.env.DODO_PAYMENTS_WEBHOOK_SECRET?.trim();

  if (!apiKey || !webhookSecret) {
    return null;
  }

  const envKeys = getProductEnvKeys();
  const products: BillingProduct[] = [];

  for (const planId of PLAN_IDS) {
    const productId = readProduct(envKeys[`plan:${planId}`]);
    if (productId) {
      products.push({ kind: 'plan', planId, productId });
    }
  }

  for (const upgrade of PLAN_UPGRADES) {
    const name = PLAN_UPGRADE_KEY(upgrade.fromPlanId, upgrade.toPlanId);
    const productId = readProduct(envKeys[`upgrade:${name}`]);
    if (productId) {
      products.push({
        kind: 'upgrade',
        fromPlanId: upgrade.fromPlanId,
        toPlanId: upgrade.toPlanId,
        productId,
      });
    }
  }

  for (const addOnId of ADD_ON_IDS) {
    const productId = readProduct(envKeys[`addon:${addOnId}`]);
    if (productId) {
      products.push({ kind: 'addon', addOnId, productId });
    }
  }

  const missingPlan = PLAN_IDS.some(
    planId => !products.some(product => product.kind === 'plan' && product.planId === planId),
  );

  if (missingPlan) {
    logger.error('billing.config.missing_lifetime_product');
    return null;
  }

  return {
    providerName: 'dodo',
    environment: process.env.DODO_PAYMENTS_ENVIRONMENT === 'live_mode' ? 'live_mode' : 'test_mode',
    apiKey,
    webhookSecret,
    products,
  };
}

/** Exact product lookup; a missing product must never fall back to another price. */
export function findBillingProduct(
  config: BillingConfig,
  purchase: BillingPurchase,
): BillingProduct | null {
  return (
    config.products.find(product => {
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
    }) ?? null
  );
}

export function resolveBillingProduct(
  config: BillingConfig,
  productId: string | null | undefined,
): BillingProduct | null {
  if (!productId) {
    return null;
  }

  return config.products.find(product => product.productId === productId) ?? null;
}

export function billingPurchaseMetadata(purchase: BillingPurchase): Record<string, string> {
  if (purchase.kind === 'plan') {
    return { purchaseKind: 'plan', planId: purchase.planId };
  }

  if (purchase.kind === 'upgrade') {
    return {
      purchaseKind: 'upgrade',
      fromPlanId: purchase.fromPlanId,
      toPlanId: purchase.toPlanId,
    };
  }

  return { purchaseKind: 'addon', addOnId: purchase.addOnId };
}
