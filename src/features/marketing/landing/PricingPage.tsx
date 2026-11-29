'use client';

import Link from 'next/link';
import { BRAND } from '@/lib/brand';
import { formatEvents, formatOneTimePrice, PLANS } from '@/lib/plans';
import { Navbar } from './Navbar';
import { PRICING_HEADLINE, PRICING_SUBHEADLINE } from './pricingCopy';
import { CapacityAddOns } from './sections/CapacityAddOns';
import { PricingPlans } from './sections/PricingPlans';

const pricingTeaser = PLANS.map(
  plan =>
    `${formatOneTimePrice(plan)} once · ${plan.websiteLimit} sites · ${formatEvents(plan.eventsPerMonth)} events`,
).join('   /   ');

/**
 * The pricing route is the landing page's pricing band, promoted to a page:
 * same nav, same card system, one screen from heading to footnote.
 */
export function PricingPage() {
  return (
    <div className="landing-root flex min-h-dvh flex-col">
      <Navbar onLandingPage={false} />

      <main className="flex flex-1 items-center px-6 pt-20 pb-8">
        <div className="mx-auto w-full max-w-7xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className="lp-eyebrow">Pricing</p>
            <h1 className="lp-display mt-3 text-4xl whitespace-pre-line text-balance sm:text-5xl md:text-6xl">
              {PRICING_HEADLINE}
            </h1>
            <p className="mx-auto mt-3 max-w-xl text-sm/6 text-lp-fg-muted">
              {PRICING_SUBHEADLINE}
            </p>
            <p className="mx-auto mt-2 font-mono text-[10px] font-semibold tracking-[0.08em] text-lp-fg-muted uppercase">
              {pricingTeaser}
            </p>
          </div>

          <PricingPlans compact headingAs="h2" />
          <CapacityAddOns className="mx-auto mt-4 max-w-7xl" />

          <p className="mt-6 text-center font-mono text-[10px] font-semibold tracking-[0.12em] text-lp-fg-muted uppercase">
            One-time payment · no subscription · add-ons billed monthly ·{' '}
            <Link
              href="/docs"
              className="text-lp-ink underline decoration-lp-primary/40 underline-offset-4 transition-[text-decoration-color] hover:decoration-lp-primary"
            >
              read the docs
            </Link>
          </p>
        </div>
      </main>

      <footer className="border-t border-lp-line px-6 py-4">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 font-mono text-[10px] tracking-[0.1em] text-lp-fg-muted uppercase sm:flex-row">
          <span>
            © {new Date().getFullYear()} {BRAND.legalEntity}
          </span>
          <nav aria-label="Footer" className="flex items-center gap-4">
            <Link href="/alternatives" className="transition-colors hover:text-lp-ink">
              Compare
            </Link>
            <Link href="/legal" className="transition-colors hover:text-lp-ink">
              Legal
            </Link>
            <Link href="/login" className="transition-colors hover:text-lp-ink">
              Log in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
