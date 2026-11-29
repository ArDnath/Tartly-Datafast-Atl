import { formatEvents, formatOneTimePrice, PLANS } from '@/lib/plans';
import { PRICING_HEADLINE, PRICING_SUBHEADLINE } from '../pricingCopy';
import { ScrollFloat } from '../motion/ScrollFloat';
import { PricingPlans } from './PricingPlans';

const pricingTeaser = PLANS.map(
  plan =>
    `${formatOneTimePrice(plan)} once · ${plan.websiteLimit} sites · ${formatEvents(plan.eventsPerMonth)} events`,
).join('   /   ');

export function PricingSection() {
  return (
    <section id="pricing" className="relative border-b border-lp-line overflow-hidden">
      {/* Background image band - wide, shorter height, behind the pricing cards */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-40 top-64 bottom-32 z-0 overflow-hidden rounded-3xl md:inset-x-48 md:top-72 md:bottom-40"
        style={{
          backgroundImage: 'url("/images/retro-halftone-mountain-sunset.png")',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
        <div className="absolute inset-0 bg-lp-canvas/40" />
      </div>
      <div className="relative z-10 mx-auto max-w-7xl px-6 py-16 md:py-20">
        <div className="mx-auto max-w-2xl text-center">
          <ScrollFloat
            as="h2"
            containerClassName="lp-display mt-3 text-4xl text-balance sm:text-5xl md:text-6xl"
            textClassName="whitespace-pre-line"
          >
            {PRICING_HEADLINE}
          </ScrollFloat>
          <ScrollFloat
            as="p"
            splitBy="words"
            containerClassName="mx-auto mt-5 max-w-xl text-sm/6 text-lp-fg-muted sm:text-base/7"
          >
            {PRICING_SUBHEADLINE}
          </ScrollFloat>
          <p className="mx-auto mt-3 max-w-2xl font-mono text-[10px] font-semibold tracking-[0.08em] text-lp-fg-muted uppercase">
            {pricingTeaser}
          </p>
        </div>

        <PricingPlans />
      </div>
    </section>
  );
}
