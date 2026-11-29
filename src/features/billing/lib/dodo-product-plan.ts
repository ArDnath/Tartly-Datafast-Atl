import { getProductEnvKeys } from '@/features/billing/server/provider';
import { BRAND } from '@/lib/brand';
import { ADD_ONS, formatEvents, formatUsd, PLANS, PLAN_UPGRADES, type PlanId } from '@/lib/plans';

export type DodoBillingPriceKind = 'one_time' | 'recurring';

export interface DodoBillingProductPlanItem {
  /** Stable key used by the Dodo setup script and product env mapping. */
  key: string;
  kind: 'plan' | 'upgrade' | 'addon';
  planId?: PlanId;
  fromPlanId?: PlanId;
  toPlanId?: PlanId;
  addOnId?: string;
  name: string;
  description: string;
  amountCents: number;
  priceKind: DodoBillingPriceKind;
  metadata: Record<string, string>;
}

/**
 * Deterministic Dodo catalogue for the lifetime model. Plans and tier upgrades
 * are one-time products; capacity add-ons are monthly subscriptions. Product IDs
 * live only in environment variables after the setup script creates them.
 *
 * Add-on prices are proposed and UNVERIFIED until docs/PRICING_ECONOMICS.md
 * records measured infrastructure cost. A dry run never charges anyone.
 */
export function buildDodoBillingProductPlan(): DodoBillingProductPlanItem[] {
  const items: DodoBillingProductPlanItem[] = [];

  for (const plan of PLANS) {
    items.push({
      key: `plan:${plan.id}`,
      kind: 'plan',
      planId: plan.id,
      name: `${BRAND.name} ${plan.name}`,
      description: `${plan.description} One-time payment; no recurring plan fee.`,
      amountCents: plan.priceCents,
      priceKind: 'one_time',
      metadata: {
        tartlyPurchaseKind: 'plan',
        tartlyPlanId: plan.id,
      },
    });
  }

  for (const upgrade of PLAN_UPGRADES) {
    items.push({
      key: `upgrade:${upgrade.fromPlanId}-to-${upgrade.toPlanId}`,
      kind: 'upgrade',
      fromPlanId: upgrade.fromPlanId,
      toPlanId: upgrade.toPlanId,
      name: `${BRAND.name} ${upgrade.fromPlanId} to ${upgrade.toPlanId} upgrade`,
      description: `One-time difference between the ${upgrade.fromPlanId} and ${upgrade.toPlanId} lifetime tiers.`,
      amountCents: upgrade.priceCents,
      priceKind: 'one_time',
      metadata: {
        tartlyPurchaseKind: 'upgrade',
        tartlyFromPlanId: upgrade.fromPlanId,
        tartlyToPlanId: upgrade.toPlanId,
      },
    });
  }

  for (const addOn of ADD_ONS) {
    items.push({
      key: `addon:${addOn.id}`,
      kind: 'addon',
      addOnId: addOn.id,
      name: `${BRAND.name} ${addOn.name}`,
      description: `${addOn.description} Billed monthly.`,
      amountCents: addOn.priceCents,
      priceKind: 'recurring',
      metadata: {
        tartlyPurchaseKind: 'addon',
        tartlyAddOnId: addOn.id,
      },
    });
  }

  return items;
}

export function summarizeBillingProductPlan(items: readonly DodoBillingProductPlanItem[]): string {
  return items
    .map(item => {
      const cadence = item.priceKind === 'one_time' ? 'once' : 'per month';
      const capacity =
        item.kind === 'addon'
          ? ` (${formatEvents(
              ADD_ONS.find(addOn => addOn.id === item.addOnId)?.eventsPerMonth ?? 0,
            )} events or replays)`
          : '';

      return `${item.key.padEnd(32)} ${formatUsd(item.amountCents).padStart(9)} ${cadence}${capacity}  ${item.name}`;
    })
    .join('\n');
}

/** Map created product IDs to the exact env vars read by the billing config. */
export function getProductEnv(productIds: ReadonlyMap<string, string>): Record<string, string> {
  const result: Record<string, string> = {};

  for (const [key, envName] of Object.entries(getProductEnvKeys())) {
    const productId = productIds.get(key);

    if (productId) {
      result[envName] = productId;
    }
  }

  return result;
}
