import { describe, expect, test } from 'vitest';
import { formatUsd, PLANS } from '@/lib/plans';
import { buildLlmsTxt } from './llms';

describe('buildLlmsTxt', () => {
  const text = buildLlmsTxt('https://revenuelens.test');

  test('contains the three lifetime plan prices from the config', () => {
    for (const plan of PLANS) {
      expect(text).toContain(`${plan.name}: ${formatUsd(plan.priceCents)} one-time`);
    }

    expect(text).not.toContain('$7.99');
    expect(text).not.toContain('$14.99');
    expect(text).not.toContain('Starter:');
    expect(text).not.toContain('Pro:');
  });

  test('uses the supplied origin for docs, install, and developer endpoints', () => {
    expect(text).toContain('https://revenuelens.test');
    expect(text).toContain('/script.js');
    expect(text).toContain('/api/developer/verify');
  });

  test('states that there is no free tier or trial', () => {
    expect(text).toContain('There is no free tier and no free trial');
  });

  test('marks proposed add-on prices as unverified', () => {
    expect(text).toContain('PROPOSED / UNVERIFIED');
  });

  test('does not claim fake usage', () => {
    expect(text).toContain('never fakes');
  });
});
