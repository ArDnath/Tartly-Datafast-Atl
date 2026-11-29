import { expect, test } from 'vitest';
import { buildCheckoutPath, parseCheckoutIntent } from './checkout-intent';

test('parses and rebuilds a lifetime pricing-card checkout intent', () => {
  const intent = parseCheckoutIntent({ plan: 'agency' });

  expect(intent).toEqual({ planId: 'agency' });
  expect(buildCheckoutPath(intent)).toBe('/checkout?plan=agency');
});

test('falls back to Solo for an invalid plan and ignores legacy tier parameters', () => {
  expect(parseCheckoutIntent({ plan: 'pro', interval: 'annual', tier: '99' })).toEqual({
    planId: 'solo',
  });
  expect(parseCheckoutIntent()).toEqual({ planId: 'solo' });
});

test('preserves a paid tier upgrade through login and onboarding redirects', () => {
  const intent = parseCheckoutIntent({
    kind: 'upgrade',
    fromPlanId: 'solo',
    toPlanId: 'agency',
    plan: 'agency',
  });

  expect(intent).toEqual({
    planId: 'agency',
    purchase: { kind: 'upgrade', fromPlanId: 'solo', toPlanId: 'agency' },
  });
  expect(buildCheckoutPath(intent)).toBe(
    '/checkout?kind=upgrade&fromPlanId=solo&toPlanId=agency&plan=agency',
  );
});

test('preserves an add-on purchase through login and onboarding redirects', () => {
  const intent = parseCheckoutIntent({ kind: 'addon', addOnId: 'replays_250' });

  expect(intent).toEqual({
    planId: 'solo',
    purchase: { kind: 'addon', addOnId: 'replays_250' },
  });
  expect(buildCheckoutPath(intent)).toBe('/checkout?kind=addon&addOnId=replays_250');
});

test('refuses a downgrade encoded as an upgrade', () => {
  expect(parseCheckoutIntent({ kind: 'upgrade', fromPlanId: 'agency', toPlanId: 'solo' })).toEqual({
    planId: 'solo',
  });
});
