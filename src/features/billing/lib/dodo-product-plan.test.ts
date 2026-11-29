import { expect, test } from 'vitest';
import { ADD_ONS, PLANS, PLAN_UPGRADES } from '@/lib/plans';
import { buildDodoBillingProductPlan, getProductEnv } from './dodo-product-plan';

test('builds one exact Dodo product per lifetime plan, upgrade, and add-on', () => {
  const items = buildDodoBillingProductPlan();

  expect(items).toHaveLength(PLANS.length + PLAN_UPGRADES.length + ADD_ONS.length);
  expect(new Set(items.map(item => item.key)).size).toBe(items.length);
  expect(items.every(item => item.amountCents > 0)).toBe(true);
  expect(items.filter(item => item.priceKind === 'one_time')).toHaveLength(
    PLANS.length + PLAN_UPGRADES.length,
  );
  expect(items.filter(item => item.priceKind === 'recurring')).toHaveLength(ADD_ONS.length);
});

test('uses the authoritative one-time prices', () => {
  const items = buildDodoBillingProductPlan();

  expect(items.find(item => item.key === 'plan:solo')?.amountCents).toBe(9_900);
  expect(items.find(item => item.key === 'upgrade:solo-to-studio')?.amountCents).toBe(10_000);
  expect(items.find(item => item.key === 'addon:events_250k')?.amountCents).toBe(1_900);
});

test('maps product keys to the exact runtime env vars', () => {
  const products = new Map([
    ['plan:solo', 'pdt_solo'],
    ['upgrade:solo-to-studio', 'pdt_solo_studio'],
    ['addon:events_250k', 'pdt_events_250k'],
  ]);

  expect(getProductEnv(products)).toEqual({
    DODO_SOLO_PRODUCT_ID: 'pdt_solo',
    DODO_SOLO_TO_STUDIO_PRODUCT_ID: 'pdt_solo_studio',
    DODO_ADDON_EVENTS_250K_PRODUCT_ID: 'pdt_events_250k',
  });
});
