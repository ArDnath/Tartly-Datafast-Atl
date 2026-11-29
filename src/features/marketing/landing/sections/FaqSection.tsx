import Link from 'next/link';
import { ArrowUpRight as ArrowUpRightIcon, Plus as PlusIcon } from '@/components/icons';
import { BRAND } from '@/lib/brand';
import { formatUsd, getPlan, PLANS, PLAN_UPGRADES } from '@/lib/plans';
import { Reveal } from '../motion/Reveal';
import { ScrollFloat } from '../motion/ScrollFloat';
import { CapacityAddOns } from './CapacityAddOns';

const planPrices = PLANS.map(plan => `${plan.name} is ${formatUsd(plan.priceCents)} once`).join(
  '. ',
);
const upgradeOptions = PLAN_UPGRADES.map(
  upgrade =>
    `${getPlan(upgrade.fromPlanId).name} → ${getPlan(upgrade.toPlanId).name} (${formatUsd(
      upgrade.priceCents,
    )} once)`,
).join('; ');

const FAQS = [
  {
    question: `How does ${BRAND.name} match revenue to traffic?`,
    answer:
      'The tracker assigns each visitor a session ID. When a payment fires, that ID is attached to it, so every payment carries its full visit history: source, campaign, landing page, and pages seen before checkout. First- and last-touch are both included.',
  },
  {
    question: 'What do I actually install?',
    answer:
      'One <script> tag in your <head>. The install guide covers WordPress, Shopify, Webflow, Framer, Wix, Squarespace, Ghost, Google Tag Manager, Next.js, React, Vite, Astro, Remix, and plain HTML. If your platform lets you add custom code, it works.',
  },
  {
    question: 'Which payment providers can I connect?',
    answer:
      'Stripe, Dodo Payments, Lemon Squeezy, Polar, and Yolfi measure your own revenue through separate analytics integrations. Our lifetime plans are charged by Dodo Payments in a separate platform billing context. Credentials are encrypted at rest.',
  },
  {
    question: 'Is there a free plan?',
    answer: `No. There are ${PLANS.length} one-time lifetime plans and no free tier or trial. Add your site before checkout so the workspace is ready when payment confirms.`,
  },
  {
    question: 'What does it cost?',
    answer: `${planPrices}. Allowances reset monthly; capacity add-ons are billed monthly and are proposed/UNVERIFIED until measured infrastructure cost is recorded.`,
  },
  {
    question: 'Can I change plans later?',
    answer: `Yes. Upgrade to a higher lifetime tier for the one-time difference: ${upgradeOptions}. No downgrades or prorated monthly plan changes.`,
  },
  {
    question: 'Can I cancel anytime?',
    answer:
      'Lifetime plans are one-time purchases with no cancellation period. Monthly capacity add-ons can be cancelled at the end of their period.',
  },
] as const;

const SIDE_LINKS = [
  { label: 'Compare plans', href: '/pricing' },
  { label: 'Read the install guide', href: '/docs/install' },
];

/**
 * Objection handling at the point of decision. Native details keep the answers
 * keyboard accessible and work without JavaScript; the only motion is the
 * toggle rotate and a short answer fade on the shared curve. The numbered
 * ledger on the right is the reading order, so the list stays scannable at a
 * glance instead of reading as a wall of rows.
 */
export function FaqSection() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="border-b border-lp-line bg-lp-canvas">
      <div className="mx-auto max-w-6xl px-6 py-16 md:py-20">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-16">
          <div className="lg:sticky lg:top-24 lg:self-start">
            <Reveal>
              <p className="lp-eyebrow">FAQ</p>
            </Reveal>
            <ScrollFloat
              as="h2"
              id="faq-title"
              containerClassName="lp-display mt-3 text-3xl sm:text-4xl"
            >
              Questions before you start
            </ScrollFloat>
            <ScrollFloat
              as="p"
              splitBy="words"
              containerClassName="mt-4 max-w-xs text-sm/6 text-lp-fg-muted text-pretty"
            >
              If something's not here, the docs are.
            </ScrollFloat>

            <Reveal delay={200}>
              <div className="mt-6 border-y border-lp-line">
                {SIDE_LINKS.map(link => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="group flex items-center justify-between gap-3 border-b border-lp-line py-3 text-sm font-semibold text-lp-ink last:border-b-0"
                  >
                    {link.label}
                    <ArrowUpRightIcon
                      className="size-4 text-lp-fg-muted transition-[color,translate] duration-200 ease-out group-hover:text-lp-primary motion-safe:group-hover:translate-x-0.5"
                      strokeWidth={2.2}
                      aria-hidden="true"
                    />
                  </Link>
                ))}
              </div>
            </Reveal>
          </div>

          <div className="flex flex-col gap-3">
            {FAQS.map((item, index) => (
              <Reveal key={item.question} delay={index * 50}>
                <details className="lp-faq-item group">
                  <summary className="flex cursor-pointer list-none items-start gap-4 p-5 text-left [&::-webkit-details-marker]:hidden">
                    <span aria-hidden="true" className="lp-faq-index w-5 shrink-0 pt-0.5">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="flex-1 text-base font-black tracking-tight text-lp-ink sm:text-lg">
                      {item.question}
                    </span>
                    <span aria-hidden="true" className="lp-faq-toggle shrink-0">
                      <PlusIcon className="lp-faq-icon size-3.5" strokeWidth={2.4} />
                    </span>
                  </summary>
                  <p className="lp-faq-answer max-w-2xl px-5 pb-5 text-sm/6 text-lp-fg-muted sm:pl-[3.5rem]">
                    {item.answer}
                  </p>
                </details>
              </Reveal>
            ))}
            <CapacityAddOns />
          </div>
        </div>
      </div>
    </section>
  );
}
