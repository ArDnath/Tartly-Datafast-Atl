import { PLANS, planHasFeature, type PlanFeature } from '@/lib/plans';

/**
 * Marketing availability labels derived from the plan config. The landing page
 * must never restate a retired tier name or a plan limit by hand.
 */
export function planAvailability(feature: PlanFeature | 'all'): string {
  if (feature === 'all') {
    return 'All lifetime plans';
  }

  const names = PLANS.filter(plan => planHasFeature(plan, feature)).map(plan => plan.name);

  if (names.length === PLANS.length) {
    return 'All lifetime plans';
  }

  return names.join(' or ');
}
