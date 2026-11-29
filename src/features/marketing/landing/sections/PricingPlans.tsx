'use client';

import Link from 'next/link';
import {
  ADD_ON_PRICE_STATUS,
  ADD_ONS,
  formatEvents,
  formatUsd,
  PLANS,
  type Plan,
} from '@/lib/plans';
import { Reveal } from '../motion/Reveal';

function planFeatures(plan: Plan) {
  const items = [
    `${formatEvents(plan.eventsPerMonth)} events / month`,
    `${plan.websiteLimit} website${plan.websiteLimit === 1 ? '' : 's'}`,
    `${plan.retentionDays}-day analytics retention`,
    `${plan.memberLimit} team member${plan.memberLimit === 1 ? '' : 's'}`,
    'First- and last-touch revenue attribution',
  ];

  if (plan.replaySessionsPerMonth > 0) {
    items.push(`${formatEvents(plan.replaySessionsPerMonth)} session replays / month`);
    items.push(`${plan.replayRetentionDays}-day replay retention`);
  }
  if (plan.features.includes('advanced_attribution')) {
    items.push('Advanced attribution and journeys');
  }
  if (plan.features.includes('consolidated_reporting')) {
    items.push('Consolidated client reporting');
  }
  if (plan.features.includes('client_reporting')) {
    items.push('Client-ready reporting');
  }
  if (plan.features.includes('team_invitations')) {
    items.push('Team invitations');
  }
  if (plan.features.includes('priority_support')) {
    items.push('Priority support');
  }
  if (plan.features.includes('full_backup')) {
    items.push('Full backup and CSV export');
  } else {
    items.push('CSV export');
  }

  items.push('One-time payment · no subscription');

  return items;
}

interface PricingPlansProps {
  /** Denser card, price, and feature grid so the route holds one screen. */
  compact?: boolean;
  /** Plan names follow the page's `h1`, so they are `h3` under a section `h2`. */
  headingAs?: 'h2' | 'h3';
}

/**
 * Three one-time lifetime plans plus optional monthly capacity add-ons. Shared
 * by the landing-page pricing band and the standalone /pricing route so the
 * two can never drift apart.
 */
export function PricingPlans({ compact = false, headingAs = 'h3' }: PricingPlansProps) {
  const Heading = headingAs;

  return (
    <>
      <div
        className={`mx-auto grid max-w-5xl grid-cols-1 gap-4 relative z-10 ${
          compact ? 'lg:grid-cols-2' : 'md:grid-cols-2'
        } ${compact ? 'mt-5' : 'mt-10'}`}
      >
        {PLANS.map((plan, index) => {
          return (
            <Reveal key={plan.id} delay={220 + index * 100} className="h-full">
              <article
                data-plan={plan.id}
                className={`relative flex h-full flex-col rounded-lg border ${
                  compact ? 'p-5' : 'p-6 md:p-7'
                } ${
                  plan.highlight
                    ? 'border-lp-ink bg-lp-secondary shadow-[6px_6px_0_0_rgba(23,23,23,0.08)]'
                    : 'border-lp-line bg-lp-secondary'
                }`}
              >
                {plan.highlight && (
                  <span className="absolute top-0 right-5 -translate-y-1/2 rounded-sm border border-lp-ink bg-lp-ink px-2.5 py-1 font-mono text-[9px] font-bold tracking-[0.16em] text-lp-canvas uppercase">
                    Recommended
                  </span>
                )}

                <div className="flex flex-col">
                  <Heading
                    className={`font-black tracking-tight text-lp-ink ${
                      compact ? 'text-xl' : 'text-2xl'
                    }`}
                  >
                    {plan.name}
                  </Heading>
                  <p
                    className={`text-xs/5 font-medium text-lp-fg-muted ${
                      compact ? 'mt-0.5' : 'mt-1 min-h-10'
                    }`}
                  >
                    {plan.tagline}
                  </p>

                  <div
                    className={`border-y border-lp-line ${compact ? 'mt-2.5 py-2.5' : 'mt-5 py-5'}`}
                  >
                    <p
                      className={`font-black tracking-tighter text-lp-ink tabular-nums ${
                        compact ? 'text-4xl' : 'text-5xl sm:text-6xl'
                      }`}
                    >
                      {formatUsd(plan.priceCents)}
                      <span className="ml-1.5 align-middle text-sm font-bold tracking-normal text-lp-fg-muted">
                        once
                      </span>
                    </p>
                    <p className="mt-1.5 font-mono text-[10px] font-semibold tracking-[0.08em] text-lp-fg-muted uppercase">
                      One-time · yours for life
                    </p>
                  </div>

                  <Link
                    href={`/checkout?plan=${plan.id}&planId=${plan.id}`}
                    className={`flex w-full items-center justify-center rounded-md text-xs font-black tracking-[0.14em] uppercase transition-[translate,box-shadow,border-color,background-color,color] duration-150 ease-out motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-lp-ink ${
                      compact ? 'mt-4 h-10' : 'mt-5 h-12'
                    } ${
                      plan.highlight
                        ? 'bg-lp-ink text-lp-canvas shadow-[4px_4px_0_0_rgba(23,23,23,0.16)] hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-[2px_2px_0_0_rgba(23,23,23,0.16)] active:translate-x-1 active:translate-y-1 active:shadow-none'
                        : 'border-2 border-lp-line bg-lp-canvas text-lp-ink shadow-[4px_4px_0_0_rgba(23,23,23,0.08)] hover:border-lp-ink hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-[2px_2px_0_0_rgba(23,23,23,0.08)] active:translate-x-1 active:translate-y-1 active:shadow-none'
                    }`}
                  >
                    Choose {plan.name}
                  </Link>
                </div>

                <ul
                  className={
                    compact
                      ? 'mt-3 grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2'
                      : 'mt-5 flex flex-col'
                  }
                  aria-label={`${plan.name} features`}
                >
                  {planFeatures(plan).map(feature => (
                    <li
                      key={feature}
                      className={
                        compact
                          ? 'flex items-start gap-2'
                          : 'flex items-center gap-2.5 border-b border-lp-line/70 py-2.5 last:border-b-0'
                      }
                    >
                      <span
                        className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-sm border border-lp-ink/35"
                        aria-hidden="true"
                      >
                        <span className="size-1.5 bg-lp-ink/70" />
                      </span>
                      <span
                        className={`font-medium text-lp-ink ${
                          compact ? 'text-[12px] leading-snug' : 'text-[13px]'
                        }`}
                      >
                        {feature}
                      </span>
                    </li>
                  ))}
                </ul>
              </article>
            </Reveal>
          );
        })}
      </div>

      <Reveal
        delay={560}
        className={`mx-auto max-w-5xl relative z-10 ${compact ? 'mt-4' : 'mt-8'}`}
      >
        <div className="rounded-lg border border-lp-line bg-lp-secondary/70 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-mono text-[10px] font-bold tracking-[0.14em] text-lp-ink uppercase">
              Need more room?
            </p>
            <p className="text-[11px] text-lp-fg-muted">
              {ADD_ON_PRICE_STATUS}: optional add-ons are billed monthly and can be bought in
              billing settings.
            </p>
          </div>
          <ul
            className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4"
            aria-label="Capacity add-ons"
          >
            {ADD_ONS.map(addOn => (
              <li key={addOn.id} className="border-t border-lp-line pt-2" title={addOn.description}>
                <p className="text-[12px] font-semibold text-lp-ink">{addOn.name}</p>
                <p className="font-mono text-[10px] font-bold text-lp-fg-muted tabular-nums">
                  {formatUsd(addOn.priceCents)}/mo
                </p>
              </li>
            ))}
          </ul>
        </div>
      </Reveal>
    </>
  );
}
