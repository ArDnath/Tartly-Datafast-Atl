import {
  ADD_ONS,
  formatUsd,
  getPlan,
  PLAN_UPGRADES,
  type Plan,
  planHasFeature,
  SETUP_MEMBERS,
  SETUP_WEBSITES,
} from './plans';

/**
 * Renders the plan-facts table that appears in `docs/PRICING_ECONOMICS.md`.
 *
 * The point is to make plan numbers unable to drift: the document renders this
 * block, and `pnpm docs:check` fails when the block and `src/lib/plans.ts`
 * disagree. Commentary may surround the block; it must not restate the numbers.
 *
 * The same block covers lifetime plans, monthly capacity add-ons, and one-time
 * tier upgrades. Prices are one-time unless a row says per month.
 */

export const PLAN_FACTS_START = '<!-- BEGIN GENERATED: plan-facts -->';
export const PLAN_FACTS_END = '<!-- END GENERATED: plan-facts -->';

type PlanFactRow = readonly [label: string, value: (plan: Plan) => string];

const int = (value: number) => new Intl.NumberFormat('en-US').format(value);
const yesNo = (value: boolean) => (value ? 'yes' : 'no');

const ROWS: readonly PlanFactRow[] = [
  ['One-time price', plan => formatUsd(plan.priceCents)],
  ['Free trial', () => 'none'],
  ['Setup allowance', () => `${int(SETUP_WEBSITES)} website, ${int(SETUP_MEMBERS)} member`],
  ['Websites', plan => int(plan.websiteLimit)],
  ['Members', plan => int(plan.memberLimit)],
  ['Billable events / month', plan => int(plan.eventsPerMonth)],
  ['Analytics retention', plan => `${plan.retentionDays} days`],
  [
    'Session replay',
    plan =>
      plan.replaySessionsPerMonth > 0
        ? `${int(plan.replaySessionsPerMonth)} sessions/mo, ${plan.replayRetentionDays}-day retention`
        : 'not included',
  ],
  [
    'Payment connections',
    plan => (plan.paymentConnectionLimit === null ? 'unlimited' : int(plan.paymentConnectionLimit)),
  ],
  ['Advanced attribution', plan => yesNo(planHasFeature(plan, 'advanced_attribution'))],
  [
    'Consolidated multi-site reporting',
    plan => yesNo(planHasFeature(plan, 'consolidated_reporting')),
  ],
  ['Team invitations', plan => yesNo(planHasFeature(plan, 'team_invitations'))],
];

function renderTable(header: readonly string[], rows: readonly (readonly string[])[]): string {
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map(row => `| ${row.join(' | ')} |`),
  ].join('\n');
}

export function renderPlanFacts(plans: readonly Plan[]): string {
  const planHeader = ['', ...plans.map(plan => `**${plan.name}**`)];
  const planRows = ROWS.map(([label, value]) => [label, ...plans.map(value)]);

  const addOnRows = ADD_ONS.map(addOn => {
    const capacity = [
      addOn.eventsPerMonth > 0 ? `+${int(addOn.eventsPerMonth)} events/mo` : null,
      addOn.replaySessionsPerMonth > 0 ? `+${int(addOn.replaySessionsPerMonth)} replays/mo` : null,
    ].filter((value): value is string => value !== null);

    return [addOn.name, `${formatUsd(addOn.priceCents)}/mo`, capacity.join(', ')];
  });

  const upgradeRows = PLAN_UPGRADES.map(upgrade => [
    `${getPlan(upgrade.fromPlanId).name} → ${getPlan(upgrade.toPlanId).name}`,
    formatUsd(upgrade.priceCents),
  ]);

  return [
    PLAN_FACTS_START,
    renderTable(planHeader, planRows),
    '',
    '### Capacity add-ons (monthly; PROPOSED / UNVERIFIED)',
    '',
    renderTable(['Add-on', 'Proposed price', 'Added capacity'], addOnRows),
    '',
    'Do not create live Dodo products for these prices until measured incremental',
    'infrastructure cost is recorded in `docs/PRICING_ECONOMICS.md`.',
    '',
    '### Lifetime tier upgrades (one-time difference)',
    '',
    renderTable(['Upgrade', 'One-time price'], upgradeRows),
    PLAN_FACTS_END,
  ].join('\n');
}

function normalizeLine(line: string): string {
  const trimmed = line.trim();

  if (!trimmed.startsWith('|')) {
    return trimmed;
  }

  const cells = trimmed
    .split('|')
    .slice(1, -1)
    .map(cell => {
      const value = cell.trim();

      // Biome pads separator rows with extra dashes; the shape is what matters.
      return /^:?-{3,}:?$/.test(value) ? '---' : value;
    });

  return `| ${cells.join(' | ')} |`;
}

/**
 * Whitespace-insensitive comparison. Markdown formatters align table pipes, so
 * the checked-in block will not match the renderer byte for byte.
 */
export function normalizePlanFactsBlock(block: string): string {
  return block.split('\n').map(normalizeLine).join('\n');
}

export function extractPlanFactsBlock(markdown: string): string | null {
  const start = markdown.indexOf(PLAN_FACTS_START);

  if (start === -1) {
    return null;
  }

  const end = markdown.indexOf(PLAN_FACTS_END, start);

  if (end === -1) {
    return null;
  }

  return markdown.slice(start, end + PLAN_FACTS_END.length);
}

export function countPlanFactsBlocks(markdown: string): number {
  return markdown.split(PLAN_FACTS_START).length - 1;
}
