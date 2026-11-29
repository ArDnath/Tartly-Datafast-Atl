import {
  StatsReport as BarChart3Icon,
  CreditCard as CreditCardIcon,
  Filter as FilterIcon,
  MultiplePages as LayersIcon,
  CursorPointer as MousePointerClickIcon,
  MapsArrow as RouteIcon,
  Trophy as TargetIcon,
  Group as UsersIcon,
} from '@/components/icons';
import { Reveal } from '../motion/Reveal';
import { planAvailability } from './plan-availability';

interface Capability {
  question: string;
  answer: string;
  tag: string;
  availability: string;
  icon: typeof BarChart3Icon;
}

const CAPABILITIES: Capability[] = [
  {
    question: 'Which channel pays?',
    answer:
      'Open revenue by channel for any date range. Each row shows visitors, revenue, and the source that brought them.',
    tag: 'Attribution',
    availability: planAvailability('revenue_attribution'),
    icon: BarChart3Icon,
  },
  {
    question: 'What did a customer do first?',
    answer:
      'First-touch attribution keeps the visit that created the lead, including the referrer, campaign, and landing page.',
    tag: 'First touch',
    availability: planAvailability('revenue_attribution'),
    icon: MousePointerClickIcon,
  },
  {
    question: 'What closed the sale?',
    answer:
      'Last-touch attribution shows the visit closest to payment, so you can see what actually converted.',
    tag: 'Last touch',
    availability: planAvailability('revenue_attribution'),
    icon: CreditCardIcon,
  },
  {
    question: 'Where does the funnel leak?',
    answer:
      'Goals and funnels show the drop between visit, signup, checkout, and payment. Fix the step that loses the most.',
    tag: 'Funnels',
    availability: planAvailability('revenue_attribution'),
    icon: FilterIcon,
  },
  {
    question: 'What happened before checkout?',
    answer:
      'Open a session to see pageviews, events, and the payment in one ordered timeline, with the source attached.',
    tag: 'Journeys',
    availability: planAvailability('journeys'),
    icon: RouteIcon,
  },
  {
    question: 'Which page earns?',
    answer:
      'The landing-page report ranks pages by revenue, not only traffic, so a popular page that never pays is obvious.',
    tag: 'Pages',
    availability: planAvailability('revenue_attribution'),
    icon: LayersIcon,
  },
  {
    question: 'Which campaign pays?',
    answer:
      'Group every payment by UTM source, medium, and campaign. Stop paying for clicks that never become customers.',
    tag: 'Campaigns',
    availability: planAvailability('revenue_attribution'),
    icon: TargetIcon,
  },
  {
    question: 'Do customers come back?',
    answer:
      'Cohorts and retention show whether the customers you win keep paying, not just whether the first payment landed.',
    tag: 'Retention',
    availability: planAvailability('all'),
    icon: UsersIcon,
  },
];

/**
 * The report tour as a static ruled grid. Eight questions, each one a report
 * that exists in the workspace. No marquee: the cards are meant to be read at
 * the reader's pace, not chased across the viewport.
 */
export function CapabilitiesGrid() {
  return (
    <section aria-labelledby="capabilities-title" className="lp-capabilities lp-section">
      <div className="lp-container">
        <div className="mx-auto max-w-2xl text-center">
          <Reveal>
            <p className="lp-eyebrow">The report tour</p>
          </Reveal>
          <Reveal delay={60}>
            <h2 id="capabilities-title" className="lp-h2 mt-3">
              What you can answer
            </h2>
          </Reveal>
          <Reveal delay={100}>
            <p className="lp-body mt-4">
              Eight questions between the first click and the payment. Every card is a report in the
              workspace.
            </p>
          </Reveal>
        </div>

        <div className="lp-capability-grid">
          {CAPABILITIES.map((item, index) => {
            const Icon = item.icon;

            return (
              <Reveal key={item.question} delay={(index % 4) * 50} className="h-full">
                <article className="lp-capability">
                  <div className="lp-capability-top">
                    <span className="lp-capability-tag">
                      <Icon className="size-3" aria-hidden="true" />
                      {item.tag}
                    </span>
                    <span className="lp-capability-index">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                  </div>

                  <h3>{item.question}</h3>
                  <p>{item.answer}</p>

                  <span className="lp-capability-availability">{item.availability}</span>
                </article>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
