'use client';

import Link from 'next/link';
import { BRAND } from '@/lib/brand';
import styles from '../Docs.module.css';
import {
  Callout,
  CardGrid,
  CodeBlock,
  DocCard,
  H2,
  InternalLink,
  Lead,
  LinkList,
  P,
  Steps,
} from '../ui';

const SCRIPT_SNIPPET = `<script
  defer
  data-website-id="YOUR_WEBSITE_ID"
  src="${BRAND.url}/script.js"
></script>`;

export function Quickstart() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Get started</p>
      <h1 className={styles.title}>Grow your business in four steps</h1>
      <Lead>
        Set up {BRAND.name} on a website in minutes to find your best marketing channels and grow
        your business. Here is the whole setup in four steps.
      </Lead>

      <section aria-labelledby="install-tracker">
        <H2 id="install-tracker">1/ Install the tracking script</H2>
        <P>
          Create a website in the app, then add the tracking script to the <code>&lt;head&gt;</code>{' '}
          or the end of the <code>&lt;body&gt;</code> on every page you want to measure.
        </P>
        <CodeBlock code={SCRIPT_SNIPPET} language="html" label="Tracking script" />
        <P>
          The website ID is a public routing identifier, not a secret. Do not move it into an
          environment variable or a server-only file.
        </P>
        <Callout title="Using a framework?">
          Every framework guide generates the same plain script with the correct file path.{' '}
          <InternalLink href="/docs/installation">Open the install guides</InternalLink> for
          Next.js, React, Vite, Astro, Remix, plain HTML, and no-code builders.
        </Callout>
      </section>

      <section aria-labelledby="link-revenue">
        <H2 id="link-revenue">2/ Link revenue to traffic</H2>
        <Steps>
          <li>
            <InternalLink href="/docs/connect-payment-provider">
              Connect your payment provider
            </InternalLink>{' '}
            on the same website settings page.
          </li>
          <li>
            <InternalLink href="/docs/revenue-attribution">Attribute revenue</InternalLink> to the
            visit, channel, and campaign that produced it.
          </li>
        </Steps>
        <P>
          Payments stay read-only unless a provider requires webhook management. {BRAND.name} never
          needs your full secret key when a scoped or restricted key exists.
        </P>
      </section>

      <section aria-labelledby="custom-events">
        <H2 id="custom-events">3/ Set up custom events (optional)</H2>
        <P>
          Track any other action on your site: signups, clicks, newsletter subscriptions, trials.
          The more useful events you send, the more of your funnel becomes visible.
        </P>
        <CodeBlock
          code={`window.talivia.track('signup-completed', { plan: 'pro' });`}
          language="javascript"
          label="Browser API"
        />
        <P>
          <InternalLink href="/docs/custom-events">Read the custom events guide</InternalLink> for
          identity, declarative events, and pageview handling.
        </P>
      </section>

      <section aria-labelledby="verify">
        <H2 id="verify">4/ Verify the install</H2>
        <P>
          An install is complete only when the server has stored a real event. Open the website in
          the app and use the live check; it reads the event store instead of trusting a client-side
          flag. The check keeps polling until the first event arrives.
        </P>
        <Callout tone="success" title="No fake success">
          If the check still says waiting, no event has reached the server. Use the{' '}
          <InternalLink href="/docs/troubleshooting">troubleshooting guide</InternalLink> rather
          than re-copying the snippet repeatedly.
        </Callout>
      </section>

      <section aria-labelledby="next-steps">
        <H2 id="next-steps">Next steps</H2>
        <CardGrid>
          <DocCard href="/docs/first-party" title="Proxy the script" meta="Advanced">
            Serve the tracker from your own domain when a strict security policy blocks third-party
            scripts.
          </DocCard>
          <DocCard href="/docs/tracker-reference" title="Tracker reference" meta="Advanced">
            Every script attribute, the privacy model, and server-side events.
          </DocCard>
          <DocCard href="/docs/api" title="Developer API" meta="Developers">
            Verify installs, list recent events, and diagnose common failures.
          </DocCard>
          <DocCard href="/docs/cli" title="CLI" meta="Developers">
            Run verification and diagnostics from a terminal or an AI agent.
          </DocCard>
        </CardGrid>
        <LinkList>
          <li>
            <Link href="/docs/getting-started#install-tracker">Back to the tracker snippet</Link>
          </li>
          <li>
            <Link href="/pricing">See plans and limits</Link>
          </li>
        </LinkList>
      </section>
    </article>
  );
}
