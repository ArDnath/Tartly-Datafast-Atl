'use client';

import { BRAND } from '@/lib/brand';
import { type DocsGuide, getRevenueGuide, REVENUE_GUIDES } from '../content';
import styles from '../Docs.module.css';
import { docsHref } from '../registry';
import {
  Bullets,
  Callout,
  CardGrid,
  CodeBlock,
  DocCard,
  ExternalLink,
  H2,
  InternalLink,
  Lead,
  LinkList,
  P,
  Steps,
} from '../ui';

const REVENUE_SLUGS: Record<string, string> = {
  stripe: 'stripe',
  dodopayments: 'dodo-payments',
  lemonsqueezy: 'lemonsqueezy',
  polar: 'polar',
  yolfi: 'yolfi',
  'manual-payments': 'manual',
};

export function ConnectProviders() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Get started</p>
      <h1 className={styles.title}>Connect payment providers</h1>
      <Lead>
        Connect the provider that already handles your revenue so {BRAND.name} can match payments to
        the visits that produced them. Nothing here charges your {BRAND.name} subscription.
      </Lead>

      <section aria-labelledby="how-it-works">
        <H2 id="how-it-works">How it works</H2>
        <Steps>
          <li>Open the website settings and choose a provider.</li>
          <li>
            Create the scoped key or token the provider requires, then paste it into {BRAND.name}.
            The credential is validated and stored encrypted.
          </li>
          <li>
            {BRAND.name} creates the signed webhook and imports recent history for that website.
          </li>
        </Steps>
        <Callout title="Keep the connection active">
          Refunds and disputes are reconciled from later webhook events. If the connection is
          revoked, new payments stop matching.
        </Callout>
      </section>

      <section aria-labelledby="supported-providers">
        <H2 id="supported-providers">Supported providers</H2>
        <CardGrid>
          {REVENUE_GUIDES.map(guide => {
            const registrySlug = Object.keys(REVENUE_SLUGS).find(
              key => REVENUE_SLUGS[key] === guide.slug,
            );

            return (
              <DocCard
                key={guide.slug}
                href={docsHref(registrySlug ?? guide.slug)}
                title={guide.title}
                meta="Revenue guide"
              >
                {guide.summary}
              </DocCard>
            );
          })}
        </CardGrid>
      </section>

      <section aria-labelledby="two-contexts">
        <H2 id="two-contexts">Two billing contexts</H2>
        <P>
          The providers you connect here are analytics integrations: they let {BRAND.name} measure
          the revenue your customers generate. Platform billing is separate and appears under Plan
          and usage.
        </P>
        <Bullets>
          <li>Platform billing: what you pay {BRAND.name}.</li>
          <li>Analytics integrations: your customers&apos; revenue, measured here.</li>
        </Bullets>
      </section>

      <section aria-labelledby="next">
        <H2 id="next">Next</H2>
        <LinkList>
          <li>
            <InternalLink href="/docs/revenue-attribution">Attribution overview</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/manual-payments">
              Send revenue from a custom backend
            </InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/custom-events">Track custom events</InternalLink>
          </li>
        </LinkList>
      </section>
    </article>
  );
}

export function RevenueOverview() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Revenue attribution</p>
      <h1 className={styles.title}>See which channels make money</h1>
      <Lead>
        Traffic is only half the story. Attribution links a payment from the provider you already
        use to the visit, channel, and campaign that produced it.
      </Lead>

      <section aria-labelledby="what">
        <H2 id="what">What attribution means</H2>
        <P>
          When a visitor starts a checkout, the tracker exposes a session identifier. Your backend
          passes that identifier into the payment provider as metadata or custom data. When the
          payment lands, {BRAND.name} matches it back to the original visit. Subscriptions inherit
          the metadata from the first checkout, so renewals stay attributed.
        </P>
        <Steps>
          <li>Connect a payment provider on the website settings page.</li>
          <li>
            Include the {BRAND.name} session identifier when you create a checkout or payment.
          </li>
          <li>Send a test payment and confirm it appears against the right session.</li>
        </Steps>
      </section>

      <section aria-labelledby="session-id">
        <H2 id="session-id">The session identifier</H2>
        <P>
          Read the current session on your checkout page and forward it to your provider. Send an
          opaque identifier only; never include an email address or other personal data.
        </P>
        <CodeBlock
          code={`const sessionId = window.talivia.getSessionId();

await fetch('/api/create-checkout', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ sessionId }),
});`}
          language="javascript"
          label="Forward the session"
        />
        <Callout title="Same identifier, every provider">
          Provider metadata keys use a compatibility identifier so existing integrations keep
          working. Treat it as an opaque value, not branding.
        </Callout>
      </section>

      <section aria-labelledby="providers">
        <H2 id="providers">Provider guides</H2>
        <CardGrid>
          {REVENUE_GUIDES.map(guide => {
            const registrySlug = Object.keys(REVENUE_SLUGS).find(
              key => REVENUE_SLUGS[key] === guide.slug,
            );

            return (
              <DocCard
                key={guide.slug}
                href={docsHref(registrySlug ?? guide.slug)}
                title={guide.title}
                meta="Revenue guide"
              >
                {guide.summary}
              </DocCard>
            );
          })}
        </CardGrid>
      </section>

      <section aria-labelledby="two-contexts">
        <H2 id="two-contexts">Two billing contexts</H2>
        <P>
          Payment providers connected here are <strong>analytics integrations</strong>: they let{' '}
          {BRAND.name} measure the revenue your customers generate. They are not used to charge your
          subscription. Platform billing is separate and appears under Plan and usage.
        </P>
        <Bullets>
          <li>Platform billing: what you pay {BRAND.name} for your plan.</li>
          <li>Analytics integrations: your customers&apos; revenue, which you measure here.</li>
        </Bullets>
      </section>
    </article>
  );
}

export function RevenueGuideArticle({ slug }: { slug: string }) {
  const guideSlug = REVENUE_SLUGS[slug] ?? slug;
  const guide: DocsGuide | undefined = getRevenueGuide(guideSlug);

  if (!guide) {
    return null;
  }

  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Revenue guide</p>
      <h1 className={styles.title}>{guide.title}</h1>
      <Lead>{guide.summary}</Lead>
      <Callout title="Recommended for">{guide.recommendedFor}</Callout>

      <section aria-labelledby="connect-title">
        <H2 id="connect-title">Connect</H2>
        <Steps>
          {guide.connectSteps.map(step => (
            <li key={step}>{step}</li>
          ))}
        </Steps>
      </section>

      <section aria-labelledby="attribution-title">
        <H2 id="attribution-title">Attribution</H2>
        <P>{guide.attribution}</P>
      </section>

      {guide.warning ? (
        <Callout tone="warning" title="Compatibility note">
          {guide.warning}
        </Callout>
      ) : null}

      {guide.officialLinks.length > 0 ? (
        <section aria-labelledby="official-title">
          <H2 id="official-title">Official provider links</H2>
          <LinkList>
            {guide.officialLinks.map(link => (
              <li key={link.url}>
                <ExternalLink href={link.url}>{link.label}</ExternalLink>
              </li>
            ))}
          </LinkList>
        </section>
      ) : null}

      <section aria-labelledby="next-title">
        <H2 id="next-title">Keep going</H2>
        <LinkList>
          <li>
            <InternalLink href="/docs/revenue-attribution">Attribution overview</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/custom-events">
              Track custom events before checkout
            </InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/troubleshooting">Revenue does not appear</InternalLink>
          </li>
        </LinkList>
      </section>
    </article>
  );
}
