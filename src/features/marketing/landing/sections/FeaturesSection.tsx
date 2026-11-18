import {
  GraphUp as ChartSplineIcon,
  ViewStructureUp as LayoutPanelTopIcon,
  PageEdit as NotebookPenIcon,
} from '@/components/icons';
import { BRAND } from '@/lib/brand';
import { Reveal } from '../motion/Reveal';

interface Feature {
  icon: React.FC<React.SVGProps<SVGSVGElement>>;
  title: string;
  description: string;
}

const FEATURES: Feature[] = [
  {
    icon: LayoutPanelTopIcon,
    title: 'Traffic and revenue together',
    description:
      'Visitors, pageviews, revenue, and conversion rate share one date range. No exports to stitch together.',
  },
  {
    icon: ChartSplineIcon,
    title: 'First- and last-touch attribution',
    description:
      'Every payment is matched to the visit, referrer, campaign, and landing page that produced it.',
  },
  {
    icon: NotebookPenIcon,
    title: 'Funnels, goals, and journeys',
    description:
      'Track signups, trials, and purchases as goals. Follow the path from first click to paid, then fix the step that leaks.',
  },
];

export function FeaturesSection() {
  return (
    <section
      id="features"
      aria-labelledby="features-title"
      className="border-b border-lp-line bg-lp-canvas"
    >
      <div className="mx-auto max-w-7xl px-6 py-16 md:py-20">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl lg:max-w-3xl">
            <Reveal>
              <p className="lp-eyebrow">Why {BRAND.name}</p>
            </Reveal>
            <Reveal delay={100}>
              <h2 id="features-title" className="lp-display mt-3 text-3xl sm:text-4xl md:text-5xl">
                Traffic tells you who came.
                <br />
                <span className="text-lp-primary">Revenue tells you who paid.</span>
              </h2>
            </Reveal>
          </div>
          <Reveal delay={200}>
            <p className="max-w-sm text-sm/6 text-lp-fg-muted text-pretty md:text-right">
              Every report answers the same question: which source, campaign, or page produced a
              paying customer — and which one only produced a visit.
            </p>
          </Reveal>
        </div>

        <div className="mt-12 grid grid-cols-1 divide-y divide-lp-line md:grid-cols-3 md:divide-x md:divide-y-0">
          {FEATURES.map((item, index) => (
            <Reveal key={item.title} delay={index * 100} className="h-full">
              <article className="flex h-full flex-col px-0 py-6 md:px-7 md:py-3">
                <div className="flex items-center gap-3">
                  <item.icon
                    className="size-5 shrink-0 text-lp-fg-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <h3 className="text-base font-bold tracking-tight text-lp-ink">{item.title}</h3>
                </div>

                <p className="mt-3 max-w-[34ch] text-sm/6 text-lp-fg-muted">{item.description}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
