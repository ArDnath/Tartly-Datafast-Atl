'use client';

import Link from 'next/link';
import { formatEvents, formatUsd, PLANS, type Plan } from '@/lib/plans';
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
    <div
      data-pricing-row
      className={`mx-auto flex max-w-7xl flex-col gap-4 relative z-10 ${
        compact ? 'lg:flex-row' : 'md:flex-row'
      } ${compact ? 'mt-5' : 'mt-10'}`}
    >
      {PLANS.map((plan, index) => {
        return (
          <Reveal key={plan.id} delay={220 + index * 100} className="min-w-0 flex-1 self-stretch">
            <article
              data-plan={plan.id}
              className={`relative flex h-full flex-col rounded-lg border ${
                compact ? 'p-5' : 'p-6'
              } ${
                plan.highlight
                  ? 'border-lp-ink bg-lp-secondary shadow-[6px_6px_0_0_rgba(23,23,23,0.08)]'
                  : 'border-lp-line bg-lp-secondary'
              }`}
            >
              {plan.highlight && (
                <span className="absolute top-0 right-6 -translate-y-1/2 rounded-sm border border-lp-ink bg-lp-ink px-3 py-1 font-mono text-[9px] font-bold tracking-[0.16em] text-lp-canvas uppercase">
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
                    compact ? 'mt-1' : 'mt-2 min-h-10'
                  }`}
                >
                  {plan.tagline}
                </p>

                <div className={`border-y border-lp-line ${compact ? 'mt-3 py-3' : 'mt-6 py-6'}`}>
                  <p
                    className={`font-black tracking-tighter text-lp-ink tabular-nums whitespace-nowrap ${
                      compact
                        ? 'text-4xl'
                        : 'text-5xl sm:text-6xl md:text-4xl lg:text-5xl xl:text-6xl'
                    }`}
                  >
                    {formatUsd(plan.priceCents)}
                    <span className="ml-2 align-middle text-sm font-bold tracking-normal text-lp-fg-muted">
                      once
                    </span>
                  </p>
                  <p className="mt-2 font-mono text-[10px] font-semibold tracking-[0.08em] text-lp-fg-muted uppercase">
                    One-time · yours for life
                  </p>
                </div>

                <Link
                  href={`/checkout?plan=${plan.id}&planId=${plan.id}`}
                  className={`flex w-full items-center justify-center rounded-md font-black uppercase transition-[translate,box-shadow,border-color,background-color,color] duration-150 ease-out motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-lp-ink ${
                    compact
                      ? 'mt-4 h-10 text-xs tracking-[0.14em]'
                      : 'mt-6 h-12 text-[11px] tracking-[0.1em] md:text-[10px] md:tracking-[0.08em] xl:text-xs xl:tracking-[0.14em]'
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
                    ? 'mt-4 grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-1'
                    : 'mt-6 flex flex-col lg:grid lg:grid-cols-2 lg:gap-x-6 lg:gap-y-1'
                }
                aria-label={`${plan.name} features`}
              >
                {planFeatures(plan).map(feature => (
                  <li
                    key={feature}
                    className={
                      compact
                        ? 'flex items-start gap-2'
                        : 'flex items-center gap-2 border-b border-lp-line/70 py-2 last:border-b-0 lg:border-b-0 lg:py-0'
                    }
                  >
                    <span
                      className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-sm border border-lp-ink/35"
                      aria-hidden="true"
                    >
                      <span className="size-2 bg-lp-ink/70" />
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
  );
}
