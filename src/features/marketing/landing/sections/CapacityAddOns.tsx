'use client';

import { ADD_ON_PRICE_STATUS, ADD_ONS, formatUsd } from '@/lib/plans';
import { Reveal } from '../motion/Reveal';

interface CapacityAddOnsProps {
  /** Outer spacing belongs to the surface that hosts the block. */
  className?: string;
}

/**
 * Optional monthly capacity. Lives beside the FAQ answers on the landing page
 * and at the foot of the standalone pricing page; both use the same plan config.
 */
export function CapacityAddOns({ className = '' }: CapacityAddOnsProps) {
  return (
    <Reveal delay={560} className={`relative z-10 ${className}`}>
      <div className="rounded-lg border border-lp-line bg-lp-secondary/70 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-mono text-[10px] font-bold tracking-[0.14em] text-lp-ink uppercase">
            Need more room?
          </p>
          <p className="text-[11px] text-lp-fg-muted">
            {ADD_ON_PRICE_STATUS}: optional add-ons are billed monthly and can be bought in billing
            settings.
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
  );
}
