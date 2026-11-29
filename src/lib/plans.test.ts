import { describe, expect, test } from 'vitest';
import {
  ADD_ON_IDS,
  ADD_ON_PRICE_STATUS,
  ADD_ONS,
  applyAddOnsToPlan,
  describePlansWithFeature,
  findPlanUpgrade,
  formatEvents,
  formatOneTimePrice,
  formatUsd,
  getAddOn,
  getAddOnOrNull,
  getPlan,
  getPlanOrNull,
  isAddOnId,
  isPlanId,
  PLAN_IDS,
  PLAN_UPGRADES,
  PLANS,
  planHasFeature,
  planRank,
  SETUP_MEMBERS,
  SETUP_WEBSITES,
} from './plans';

describe('lifetime plans', () => {
  test('ships exactly three one-time plans and no free tier', () => {
    expect(PLANS.map(plan => plan.id)).toEqual(PLAN_IDS);
    expect(PLAN_IDS).toEqual(['solo', 'studio', 'agency']);
    expect(PLANS).toHaveLength(3);
    expect(PLANS.every(plan => plan.priceCents > 0)).toBe(true);
    expect(PLANS.every(plan => plan.currency === 'USD')).toBe(true);

    // Setup allowances let onboarding finish; they are not a plan or a trial.
    expect(SETUP_WEBSITES).toBe(1);
    expect(SETUP_MEMBERS).toBe(1);
  });

  test('keeps the owner-fixed lifetime prices and limits', () => {
    const solo = getPlan('solo');
    const studio = getPlan('studio');
    const agency = getPlan('agency');

    expect(solo.priceCents).toBe(9900);
    expect(solo.websiteLimit).toBe(3);
    expect(solo.eventsPerMonth).toBe(100_000);
    expect(solo.retentionDays).toBe(90);
    expect(solo.replaySessionsPerMonth).toBe(0);
    expect(solo.replayRetentionDays).toBe(0);
    expect(solo.memberLimit).toBe(1);

    expect(studio.priceCents).toBe(19_900);
    expect(studio.websiteLimit).toBe(10);
    expect(studio.eventsPerMonth).toBe(250_000);
    expect(studio.retentionDays).toBe(180);
    expect(studio.replaySessionsPerMonth).toBe(100);
    expect(studio.replayRetentionDays).toBe(30);

    expect(agency.priceCents).toBe(39_900);
    expect(agency.websiteLimit).toBe(30);
    expect(agency.eventsPerMonth).toBe(500_000);
    expect(agency.retentionDays).toBe(180);
    expect(agency.replaySessionsPerMonth).toBe(250);
    expect(agency.replayRetentionDays).toBe(30);
  });

  test('has no monthly price, annual price, or traffic tier', () => {
    for (const plan of PLANS) {
      expect('monthlyPriceCents' in plan).toBe(false);
      expect('annualPriceCents' in plan).toBe(false);
      expect('trafficTierIndex' in plan).toBe(false);
    }
  });

  test('gates replay and advanced reporting by tier features', () => {
    expect(planHasFeature('solo', 'session_replay')).toBe(false);
    expect(planHasFeature('studio', 'session_replay')).toBe(true);
    expect(planHasFeature('agency', 'session_replay')).toBe(true);
    expect(planHasFeature('solo', 'advanced_attribution')).toBe(false);
    expect(planHasFeature('studio', 'advanced_attribution')).toBe(true);
    expect(planHasFeature('agency', 'consolidated_reporting')).toBe(true);
    expect(planHasFeature('agency', 'team_invitations')).toBe(true);
    expect(getPlan('solo').replaySessionsPerMonth).toBe(0);
    expect(getPlan('studio').replaySessionsPerMonth).toBeGreaterThan(0);
    expect(describePlansWithFeature('session_replay')).toBe(
      `${getPlan('studio').name} or ${getPlan('agency').name}`,
    );
    expect(describePlansWithFeature('api_access')).toBe(getPlan('agency').name);
  });

  test('validates plan ids without inventing a free plan id', () => {
    expect(isPlanId('solo')).toBe(true);
    expect(isPlanId('studio')).toBe(true);
    expect(isPlanId('agency')).toBe(true);
    expect(isPlanId('free')).toBe(false);
    expect(isPlanId('starter')).toBe(false);
    expect(getPlanOrNull('pro')).toBeNull();
    expect(() => getPlan('free' as never)).toThrow();
    expect(planRank('solo')).toBeLessThan(planRank('studio'));
    expect(planRank('studio')).toBeLessThan(planRank('agency'));
  });
});

describe('capacity add-ons', () => {
  test('exposes the proposed monthly capacity products', () => {
    expect(ADD_ON_IDS).toEqual(['events_250k', 'events_500k', 'events_1m', 'replays_250']);
    expect(ADD_ONS.map(addOn => addOn.id)).toEqual(ADD_ON_IDS);
    expect(getAddOn('events_250k').priceCents).toBe(1900);
    expect(getAddOn('events_250k').eventsPerMonth).toBe(250_000);
    expect(getAddOn('events_500k').priceCents).toBe(2900);
    expect(getAddOn('events_500k').eventsPerMonth).toBe(500_000);
    expect(getAddOn('events_1m').priceCents).toBe(4900);
    expect(getAddOn('events_1m').eventsPerMonth).toBe(1_000_000);
    expect(getAddOn('replays_250').priceCents).toBe(1500);
    expect(getAddOn('replays_250').replaySessionsPerMonth).toBe(250);
    expect(ADD_ON_PRICE_STATUS).toBe('PROPOSED / UNVERIFIED');
  });

  test('validates add-on ids', () => {
    expect(isAddOnId('events_1m')).toBe(true);
    expect(isAddOnId('replays_250')).toBe(true);
    expect(isAddOnId('events_2m')).toBe(false);
    expect(getAddOnOrNull('events_2m')).toBeNull();
    expect(() => getAddOn('events_2m' as never)).toThrow();
  });

  test('applyAddOnsToPlan adds capacity only where the base plan has it', () => {
    const solo = applyAddOnsToPlan(getPlan('solo'), ['events_250k', 'replays_250']);
    expect(solo.eventsPerMonth).toBe(350_000);
    expect(solo.replaySessionsPerMonth).toBe(0);

    const studio = applyAddOnsToPlan(getPlan('studio'), ['events_500k', 'replays_250', 'bogus']);
    expect(studio.eventsPerMonth).toBe(750_000);
    expect(studio.replaySessionsPerMonth).toBe(350);

    expect(applyAddOnsToPlan(getPlan('agency'), null)).toEqual(getPlan('agency'));
  });
});

describe('lifetime tier upgrades', () => {
  test('prices the three forward upgrades as one-time differences', () => {
    expect(PLAN_UPGRADES).toEqual([
      { fromPlanId: 'solo', toPlanId: 'studio', priceCents: 10_000 },
      { fromPlanId: 'solo', toPlanId: 'agency', priceCents: 30_000 },
      { fromPlanId: 'studio', toPlanId: 'agency', priceCents: 20_000 },
    ]);

    for (const upgrade of PLAN_UPGRADES) {
      expect(upgrade.priceCents).toBe(
        getPlan(upgrade.toPlanId).priceCents - getPlan(upgrade.fromPlanId).priceCents,
      );
      expect(planRank(upgrade.toPlanId)).toBeGreaterThan(planRank(upgrade.fromPlanId));
    }
  });

  test('findPlanUpgrade refuses downgrades and no-op changes', () => {
    expect(findPlanUpgrade('solo', 'studio')?.priceCents).toBe(10_000);
    expect(findPlanUpgrade('studio', 'agency')?.priceCents).toBe(20_000);
    expect(findPlanUpgrade('agency', 'solo')).toBeNull();
    expect(findPlanUpgrade('solo', 'solo')).toBeNull();
  });
});

describe('formatting', () => {
  test('formats one-time USD prices and compact event counts', () => {
    expect(formatUsd(9900)).toBe('$99.00');
    expect(formatOneTimePrice(getPlan('agency'))).toBe('$399.00');
    expect(formatUsd(getAddOn('replays_250').priceCents)).toBe('$15.00');
    expect(formatEvents(250_000)).toBe('250k');
    expect(formatEvents(1_000_000)).toBe('1M');
    expect(formatEvents(500)).toBe('500');
  });
});
