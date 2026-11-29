import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  countPlanFactsBlocks,
  extractPlanFactsBlock,
  normalizePlanFactsBlock,
  renderPlanFacts,
} from '@/lib/plan-facts';
import { PLANS } from '@/lib/plans';

const docsRoot = join(process.cwd(), 'docs');
const pricingDoc = join(docsRoot, 'PRICING_ECONOMICS.md');

// Point-in-time audits and competitor research quote old claims on purpose.
const HISTORICAL_DIRS = new Set(['product-audit', 'market-intelligence', 'autonomous-engineering']);

function listDocs(dir: string): string[] {
  return readdirSync(dir).flatMap(entry => {
    const path = join(dir, entry);

    if (statSync(path).isDirectory()) {
      return HISTORICAL_DIRS.has(entry) ? [] : listDocs(path);
    }

    return path.endsWith('.md') ? [path] : [];
  });
}

describe('generated plan facts', () => {
  const block = renderPlanFacts(PLANS);

  test('renders lifetime prices and limits from the plan config', () => {
    expect(block).toContain('| **Solo Lifetime** | **Studio Lifetime** | **Agency Lifetime** |');
    expect(block).toContain('| One-time price | $99.00 | $199.00 | $399.00 |');
    expect(block).toContain('| Websites | 3 | 10 | 30 |');
    expect(block).toContain('| Billable events / month | 100,000 | 250,000 | 500,000 |');
    expect(block).toContain('| Analytics retention | 90 days | 180 days | 180 days |');
    expect(block).toContain(
      '| Session replay | not included | 100 sessions/mo, 30-day retention | 250 sessions/mo, 30-day retention |',
    );
    expect(block).toContain(
      '| Setup allowance | 1 website, 1 member | 1 website, 1 member | 1 website, 1 member |',
    );
    expect(block).toContain('| Team invitations | no | no | yes |');
  });

  test('renders proposed add-ons and one-time tier upgrades from config', () => {
    expect(block).toContain('### Capacity add-ons (monthly; PROPOSED / UNVERIFIED)');
    expect(block).toContain('| +250k events / month | $19.00/mo | +250,000 events/mo |');
    expect(block).toContain('| +500k events / month | $29.00/mo | +500,000 events/mo |');
    expect(block).toContain('| +1M events / month | $49.00/mo | +1,000,000 events/mo |');
    expect(block).toContain('| +250 replays / month | $15.00/mo | +250 replays/mo |');
    expect(block).toContain('### Lifetime tier upgrades (one-time difference)');
    expect(block).toContain('| Solo Lifetime → Studio Lifetime | $100.00 |');
    expect(block).toContain('| Solo Lifetime → Agency Lifetime | $300.00 |');
    expect(block).toContain('| Studio Lifetime → Agency Lifetime | $200.00 |');
  });

  test('does not restate retired monthly or annual plan prices', () => {
    expect(block).not.toContain('| Monthly |');
    expect(block).not.toContain('Annual (two months free)');
    expect(block).not.toContain('$7.99');
    expect(block).not.toContain('$14.99');
    expect(block).not.toContain('Traffic tier');
  });

  test('PRICING_ECONOMICS renders exactly the config block', () => {
    const markdown = readFileSync(pricingDoc, 'utf8');

    expect(countPlanFactsBlocks(markdown)).toBe(1);

    const current = extractPlanFactsBlock(markdown);

    expect(current).not.toBeNull();
    expect(normalizePlanFactsBlock(current ?? '')).toBe(normalizePlanFactsBlock(block));
  });

  test('no current document claims more websites than the largest configured plan', () => {
    const maxWebsites = Math.max(...PLANS.map(plan => plan.websiteLimit));
    const offenders: string[] = [];

    for (const path of listDocs(docsRoot)) {
      const text = readFileSync(path, 'utf8');

      for (const match of text.matchAll(/up to (\d+) websites/gi)) {
        if (Number(match[1]) > maxWebsites) {
          offenders.push(`${relative(process.cwd(), path)}: "${match[0]}"`);
        }
      }
    }

    expect(offenders, `Largest lifetime plan allows ${maxWebsites} websites`).toEqual([]);
  });
});
