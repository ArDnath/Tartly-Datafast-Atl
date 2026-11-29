import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  type BillingConfig,
  billingPurchaseMetadata,
  findBillingProduct,
  getBillingConfig,
  getProductEnvKeys,
  resolveBillingProduct,
} from './provider';

beforeEach(() => {
  vi.stubEnv('DODO_PAYMENTS_API_KEY', 'test-key');
  vi.stubEnv('DODO_PAYMENTS_WEBHOOK_SECRET', 'test-secret');
  vi.stubEnv('DODO_PAYMENTS_ENVIRONMENT', 'test_mode');
  vi.stubEnv('DODO_SOLO_PRODUCT_ID', 'pdt_solo');
  vi.stubEnv('DODO_STUDIO_PRODUCT_ID', 'pdt_studio');
  vi.stubEnv('DODO_AGENCY_PRODUCT_ID', 'pdt_agency');
  // Upgrades and add-ons are optional until their live products exist.
  vi.stubEnv('DODO_SOLO_TO_STUDIO_PRODUCT_ID', '');
  vi.stubEnv('DODO_ADDON_EVENTS_250K_PRODUCT_ID', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function requireConfig(): BillingConfig {
  const config = getBillingConfig();

  if (!config) {
    throw new Error('Expected billing config');
  }

  return config;
}

test('resolves all three lifetime plans without an interval or tier', () => {
  const config = requireConfig();

  expect(config.products).toEqual([
    { kind: 'plan', planId: 'solo', productId: 'pdt_solo' },
    { kind: 'plan', planId: 'studio', productId: 'pdt_studio' },
    { kind: 'plan', planId: 'agency', productId: 'pdt_agency' },
  ]);
  expect(findBillingProduct(config, { kind: 'plan', planId: 'solo' })?.productId).toBe('pdt_solo');
  expect(findBillingProduct(config, { kind: 'plan', planId: 'studio' })?.productId).toBe(
    'pdt_studio',
  );
  expect(findBillingProduct(config, { kind: 'plan', planId: 'agency' })?.productId).toBe(
    'pdt_agency',
  );
});

test('matches an exact upgrade pair and an exact add-on product', () => {
  vi.stubEnv('DODO_SOLO_TO_STUDIO_PRODUCT_ID', 'pdt_solo_studio');
  vi.stubEnv('DODO_ADDON_EVENTS_250K_PRODUCT_ID', 'pdt_events_250k');

  const config = requireConfig();

  expect(
    findBillingProduct(config, {
      kind: 'upgrade',
      fromPlanId: 'solo',
      toPlanId: 'studio',
    })?.productId,
  ).toBe('pdt_solo_studio');
  expect(findBillingProduct(config, { kind: 'addon', addOnId: 'events_250k' })?.productId).toBe(
    'pdt_events_250k',
  );
  expect(
    findBillingProduct(config, {
      kind: 'upgrade',
      fromPlanId: 'studio',
      toPlanId: 'agency',
    }),
  ).toBeNull();
  expect(findBillingProduct(config, { kind: 'addon', addOnId: 'events_500k' })).toBeNull();
});

test('reports not configured when any lifetime plan product is missing', () => {
  vi.stubEnv('DODO_STUDIO_PRODUCT_ID', '');

  expect(getBillingConfig()).toBeNull();
});

test('upgrade and add-on products are optional, not a prerequisite for config', () => {
  const config = requireConfig();

  expect(config.products).toHaveLength(3);
  expect(
    findBillingProduct(config, {
      kind: 'upgrade',
      fromPlanId: 'solo',
      toPlanId: 'studio',
    }),
  ).toBeNull();
  expect(findBillingProduct(config, { kind: 'addon', addOnId: 'events_250k' })).toBeNull();
});

test('uses the canonical lifetime product environment variable names', () => {
  expect(getProductEnvKeys()).toMatchObject({
    'plan:solo': 'DODO_SOLO_PRODUCT_ID',
    'plan:studio': 'DODO_STUDIO_PRODUCT_ID',
    'plan:agency': 'DODO_AGENCY_PRODUCT_ID',
    'upgrade:solo-to-studio': 'DODO_SOLO_TO_STUDIO_PRODUCT_ID',
    'addon:events_250k': 'DODO_ADDON_EVENTS_250K_PRODUCT_ID',
  });
});

test('builds signed metadata for each purchase kind', () => {
  expect(billingPurchaseMetadata({ kind: 'plan', planId: 'studio' })).toEqual({
    purchaseKind: 'plan',
    planId: 'studio',
  });
  expect(
    billingPurchaseMetadata({
      kind: 'upgrade',
      fromPlanId: 'solo',
      toPlanId: 'agency',
    }),
  ).toEqual({
    purchaseKind: 'upgrade',
    fromPlanId: 'solo',
    toPlanId: 'agency',
  });
  expect(billingPurchaseMetadata({ kind: 'addon', addOnId: 'events_250k' })).toEqual({
    purchaseKind: 'addon',
    addOnId: 'events_250k',
  });
});

test('resolves only an exact configured product id', () => {
  const config = requireConfig();

  expect(resolveBillingProduct(config, 'pdt_solo')).toEqual({
    kind: 'plan',
    planId: 'solo',
    productId: 'pdt_solo',
  });
  expect(resolveBillingProduct(config, 'pdt_unknown')).toBeNull();
  expect(resolveBillingProduct(config, null)).toBeNull();
});
