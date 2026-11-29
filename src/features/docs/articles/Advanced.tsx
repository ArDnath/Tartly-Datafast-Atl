'use client';

import { BRAND } from '@/lib/brand';
import { getPlan } from '@/lib/plans';
import styles from '../Docs.module.css';
import {
  Bullets,
  Callout,
  CardGrid,
  CodeBlock,
  DocCard,
  H2,
  H3,
  InternalLink,
  Lead,
  LinkList,
  P,
  Steps,
} from '../ui';

export function TrackerReference() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Advanced</p>
      <h1 className={styles.title}>Tracker reference</h1>
      <Lead>
        The complete script contract: privacy, attributes, custom events, and server-side events.
        The tracker sets no cookies and stores no persistent visitor identifier.
      </Lead>

      <section aria-labelledby="privacy-model">
        <H2 id="privacy-model">Privacy model</H2>
        <P>
          A random session token lives only in the current tab and expires after 30 minutes without
          activity. Visitor uniqueness is derived on the server from a keyed, rotating salted hash;
          raw IP addresses are not stored. The website ID is public by design: treat it as a routing
          key, not a secret.
        </P>
      </section>

      <section aria-labelledby="attributes">
        <H2 id="attributes">Script attributes</H2>
        <Bullets>
          <li>
            <code>data-website-id</code> — required; the public website ID from the app.
          </li>
          <li>
            <code>data-host-url</code> — optional; the origin that serves the tracker and collector.
          </li>
          <li>
            <code>data-auto-track=&quot;false&quot;</code> — disable automatic pageviews; call{' '}
            <code>window.talivia.track()</code> yourself.
          </li>
          <li>
            <code>data-domains</code> — comma-separated hostnames allowed to send events.
          </li>
          <li>
            <code>data-exclude-search=&quot;true&quot;</code> and{' '}
            <code>data-exclude-hash=&quot;true&quot;</code> — drop the query string or fragment from
            tracked URLs.
          </li>
          <li>
            <code>data-do-not-track=&quot;true&quot;</code> — respect the browser Do Not Track
            signal.
          </li>
          <li>
            <code>data-track-outbound=&quot;true&quot;</code> — record clicks on links to other
            domains as <code>outbound-link</code> events.
          </li>
          <li>
            <code>data-track-downloads=&quot;true&quot;</code> — record file downloads as{' '}
            <code>file-download</code> events.
          </li>
          <li>
            <code>data-cross-domain-domains</code> — comma-separated domains whose links receive a
            signed linker, so a journey across your own domains stays attributed.
          </li>
          <li>
            <code>data-consent=&quot;required&quot;</code> — send nothing until the host grants
            consent with <code>window.talivia.setConsent(true)</code> or a{' '}
            <code>talivia:consent</code> event.
          </li>
          <li>
            <code>data-tag</code> — a label attached to every event from that script.
          </li>
          <li>
            <code>data-performance=&quot;true&quot;</code> — collect Core Web Vitals.
          </li>
          <li>
            <code>data-before-send</code> — name of a global function that can inspect or reject a
            payload before it is sent.
          </li>
        </Bullets>
        <Callout title="Outbound and download events are opt-in">
          They count as billable custom events, so they are never enabled by default.
        </Callout>
      </section>

      <section aria-labelledby="server-events">
        <H2 id="server-events">Server-side events</H2>
        <P>
          Send events from your backend to the same collector. No visitor or session token is
          required: the server derives a rotating visitor key and a 30-minute session bucket.
          Include an <code>eventId</code> when your job may retry; repeating the same id is counted
          once.
        </P>
        <CodeBlock
          label="POST /api/send"
          language="shell"
          code={`curl -X POST ${BRAND.url}/api/send \\
  -H 'Content-Type: application/json' \\
  -d '{
    "type": "event",
    "payload": {
      "website": "YOUR_WEBSITE_ID",
      "name": "trial-started",
      "eventId": "order-4821-trial-started",
      "hostname": "app.example.com",
      "url": "https://app.example.com/welcome",
      "data": { "plan": "pro" }
    }
  }'`}
        />
        <P>
          Responses use <code>ok</code> plus a machine-readable <code>reason</code> when an event is
          rejected, for example <code>subscription_required</code> or{' '}
          <code>usage_limit_reached</code>. The collector is rate limited per source address and
          applies bot and origin checks.
        </P>
      </section>

      <section aria-labelledby="more">
        <H2 id="more">Related guides</H2>
        <CardGrid>
          <DocCard href="/docs/custom-events" title="Custom events & identity" meta="Advanced">
            Track named actions, identify users, and use declarative event attributes.
          </DocCard>
          <DocCard href="/docs/privacy" title="Privacy & consent" meta="Advanced">
            Consent gating, Do Not Track, and the data you should never send.
          </DocCard>
          <DocCard href="/docs/session-replay" title="Session replay" meta="Advanced">
            Load the recorder, sample sessions, and mask sensitive input.
          </DocCard>
        </CardGrid>
      </section>
    </article>
  );
}

export function CustomEvents() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Advanced</p>
      <h1 className={styles.title}>Custom events & identity</h1>
      <Lead>
        Track any action that matters to your funnel, attach your own user ID, and let the tracker
        handle pageviews on client-side navigation.
      </Lead>

      <section aria-labelledby="named-events">
        <H2 id="named-events">Named events</H2>
        <P>
          Send a named event with optional properties. Event names are limited to 50 characters.
        </P>
        <CodeBlock
          label="Browser API"
          language="javascript"
          code={`window.talivia.track('signup-completed', { plan: 'pro' });`}
        />
      </section>

      <section aria-labelledby="identity">
        <H2 id="identity">Identify users</H2>
        <P>
          Attach an opaque user ID to the current visitor. Never send an email address or other
          personal data.
        </P>
        <CodeBlock
          label="Browser API"
          language="javascript"
          code={`window.talivia.identify('user_123');

// Read the session id when forwarding a checkout to a payment provider.
const sessionId = window.talivia.getSessionId();`}
        />
      </section>

      <section aria-labelledby="declarative">
        <H2 id="declarative">Declarative events</H2>
        <P>
          Events also work without JavaScript. Add <code>data-talivia-event=&quot;name&quot;</code>{' '}
          to a button or link, and any <code>data-talivia-event-&lt;key&gt;=&quot;value&quot;</code>{' '}
          attribute becomes an event property.
        </P>
        <CodeBlock
          label="HTML"
          language="html"
          code={`<button
  data-talivia-event="newsletter-signup"
  data-talivia-event-source="footer"
>
  Subscribe
</button>`}
        />
        <P>
          Add <code>data-talivia-visible=&quot;name&quot;</code> to record an element once it is
          actually seen. Tune it with <code>data-talivia-visible-threshold</code> and{' '}
          <code>data-talivia-visible-delay</code>.
        </P>
      </section>

      <section aria-labelledby="navigation">
        <H2 id="navigation">Client-side navigation</H2>
        <P>
          Pageviews follow <code>pushState</code> and <code>replaceState</code>, so navigation in
          React, Next.js, Vue, Nuxt, Svelte, Astro, and similar frameworks is tracked without extra
          code. If your router bypasses all of them, send a manual pageview on navigation.
        </P>
        <Callout title="Automatic tracking can be disabled">
          Add <code>data-auto-track=&quot;false&quot;</code> and call{' '}
          <code>window.talivia.track()</code> yourself when you need full control over which routes
          count.
        </Callout>
      </section>

      <section aria-labelledby="related">
        <H2 id="related">Related guides</H2>
        <LinkList>
          <li>
            <InternalLink href="/docs/revenue-attribution">
              Forward the session to a payment provider
            </InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/tracker-reference">Full tracker reference</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/privacy">Privacy and consent</InternalLink>
          </li>
        </LinkList>
      </section>
    </article>
  );
}

export function Privacy() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Advanced</p>
      <h1 className={styles.title}>Privacy & consent</h1>
      <Lead>
        {BRAND.name} is cookieless by default. This page explains what the tracker stores, how to
        gate it behind consent, and what you should never send.
      </Lead>

      <section aria-labelledby="cookieless">
        <H2 id="cookieless">Cookieless by default</H2>
        <P>
          The tracker sets no cookies and stores no persistent visitor identifier. A random session
          token lives only in the current tab and expires after 30 minutes without activity. Visitor
          uniqueness is derived on the server from a keyed, rotating salted hash; raw IP addresses
          are not stored.
        </P>
      </section>

      <section aria-labelledby="consent">
        <H2 id="consent">Consent gating</H2>
        <P>
          Add <code>data-consent=&quot;required&quot;</code> and the tracker sends nothing until
          your site grants consent. Grant it with the browser API or by dispatching a consent event.
        </P>
        <Steps>
          <li>
            Add <code>data-consent=&quot;required&quot;</code> to the script tag.
          </li>
          <li>
            After your consent banner accepts, call <code>window.talivia.setConsent(true)</code> or
            dispatch a <code>talivia:consent</code> event.
          </li>
          <li>
            Revoke consent with <code>window.talivia.setConsent(false)</code>.
          </li>
        </Steps>
        <CodeBlock
          label="Consent API"
          language="javascript"
          code={`// Grant consent after the banner is accepted.
window.talivia.setConsent(true);

// Or dispatch an event from your consent manager.
window.dispatchEvent(new CustomEvent('talivia:consent', { detail: true }));`}
        />
        <Callout tone="warning" title="Session replay waits for consent too">
          With consent required, the recorder waits for the same signal before it records anything.
        </Callout>
      </section>

      <section aria-labelledby="data-hygiene">
        <H2 id="data-hygiene">Do Not Track and data hygiene</H2>
        <Bullets>
          <li>
            Add <code>data-do-not-track=&quot;true&quot;</code> to respect the browser Do Not Track
            signal.
          </li>
          <li>Send opaque user IDs only. Never send emails, names, or free-form personal data.</li>
          <li>
            Include an <code>eventId</code> on server-side events when a job may retry; repeats are
            counted once.
          </li>
          <li>
            Keep provider credentials on the server. They are encrypted at rest and never appear in
            API responses or logs.
          </li>
        </Bullets>
      </section>

      <section aria-labelledby="related">
        <H2 id="related">Related guides</H2>
        <LinkList>
          <li>
            <InternalLink href="/docs/tracker-reference">Full tracker reference</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/session-replay">Session replay masking</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/custom-events">Custom events and identity</InternalLink>
          </li>
        </LinkList>
      </section>
    </article>
  );
}

export function CrossDomain() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Advanced</p>
      <h1 className={styles.title}>Cross-domain tracking</h1>
      <Lead>
        Keep one journey when visitors move between your own domains, such as marketing site to app
        or checkout on a separate subdomain.
      </Lead>

      <section aria-labelledby="setup">
        <H2 id="setup">Link your domains</H2>
        <P>
          Add the domains whose links should carry the signed linker. Links to those domains receive
          an attribution handoff, so the visit continues as one journey.
        </P>
        <CodeBlock
          label="Cross-domain attribute"
          language="html"
          code={`<script
  defer
  data-website-id="YOUR_WEBSITE_ID"
  data-cross-domain-domains="app.example.com,checkout.example.com"
  src="${BRAND.url}/script.js"
></script>`}
        />
        <Callout title="Own domains only">
          Only use this for domains you control. The linker is signed, and it never forwards cookies
          or authorization headers.
        </Callout>
      </section>

      <section aria-labelledby="subdomains">
        <H2 id="subdomains">Subdomains and hostnames</H2>
        <P>
          A website must know every production hostname visitors use. Add each hostname to the
          website, or list the allowed hosts in <code>data-domains</code>. A mismatch is reported in
          the live verification step, not silently ignored.
        </P>
      </section>

      <section aria-labelledby="related">
        <H2 id="related">Related guides</H2>
        <LinkList>
          <li>
            <InternalLink href="/docs/tracker-reference">Tracker reference</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/troubleshooting">
              Domain mismatch troubleshooting
            </InternalLink>
          </li>
        </LinkList>
      </section>
    </article>
  );
}

export function SessionReplay() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Advanced</p>
      <h1 className={styles.title}>Session replay</h1>
      <Lead>
        Watch real sessions next to the numbers. The recorder is a separate script that loads after
        the tracker and masks sensitive input by default.
      </Lead>

      <section aria-labelledby="enable">
        <H2 id="enable">Enable the recorder</H2>
        <Steps>
          <li>Turn on Session replay in the website settings.</li>
          <li>Load the recorder after the tracker on the same page.</li>
          <li>Deploy and confirm recorded sessions appear in the app.</li>
        </Steps>
        <P>
          The recorder waits for the tracker&apos;s collector context, so the tracker must be
          present on the same page. Session replay is included with the {getPlan('studio').name} and{' '}
          {getPlan('agency').name} lifetime plans, with a monthly replay allowance.
        </P>
        <CodeBlock
          label="Recorder"
          language="html"
          code={`<script defer src="${BRAND.url}/recorder.js"
  data-website-id="YOUR_WEBSITE_ID"
  data-sample-rate="0.15"
  data-mask-level="moderate"></script>`}
        />
      </section>

      <section aria-labelledby="masking">
        <H2 id="masking">Masking and consent</H2>
        <Bullets>
          <li>Inputs are masked by default.</li>
          <li>Strict masking is available for highly sensitive products.</li>
          <li>
            With <code>data-consent=&quot;required&quot;</code>, recording waits for{' '}
            <code>window.__taliviaSetConsent(true)</code> or a <code>talivia:consent</code> event.
          </li>
          <li>
            Tune the share of recorded sessions with <code>data-sample-rate</code>.
          </li>
        </Bullets>
      </section>

      <section aria-labelledby="related">
        <H2 id="related">Related guides</H2>
        <LinkList>
          <li>
            <InternalLink href="/docs/privacy">Privacy and consent</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/tracker-reference">Tracker reference</InternalLink>
          </li>
        </LinkList>
      </section>
    </article>
  );
}

export function SecurityPolicy() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Advanced</p>
      <h1 className={styles.title}>Strict security policy</h1>
      <Lead>
        If your site blocks third-party scripts, install the tracker from your own domain instead of
        weakening your Content-Security-Policy.
      </Lead>

      <section aria-labelledby="options">
        <H2 id="options">Two safe options</H2>
        <Steps>
          <li>
            Keep the standard install if the policy already allows the {BRAND.name} script origin.
          </li>
          <li>
            Deploy a first-party proxy so the tracker and its events load from <code>/_tartly</code>{' '}
            on your own domain.
          </li>
        </Steps>
        <Callout tone="success" title="No policy change">
          The proxy route serves only the tracker and its event endpoints. Your existing policy
          keeps working, and the proxy never forwards cookies or authorization headers.
        </Callout>
      </section>

      <section aria-labelledby="guides">
        <H2 id="guides">Proxy guides</H2>
        <CardGrid>
          <DocCard href="/docs/nextjs-proxy" title="Next.js" meta="First-party">
            App Router route handler at /_tartly.
          </DocCard>
          <DocCard href="/docs/vercel-proxy" title="Vercel" meta="First-party">
            Vercel function plus a rewrite.
          </DocCard>
          <DocCard href="/docs/netlify-proxy" title="Netlify" meta="First-party">
            Netlify edge function at /_tartly.
          </DocCard>
          <DocCard href="/docs/cloudflare-proxy" title="Cloudflare" meta="First-party">
            Cloudflare Pages Function at /_tartly.
          </DocCard>
        </CardGrid>
      </section>

      <section aria-labelledby="rules">
        <H2 id="rules">Rules for agents and developers</H2>
        <Bullets>
          <li>Do not remove, weaken, or disable a security header to make the tracker load.</li>
          <li>Do not self-host or modify the {BRAND.name} tracker script.</li>
          <li>Keep the website ID public; it is not a secret.</li>
        </Bullets>
        <H3 id="api-brief">Copy a brief for your coding agent</H3>
        <P>
          The onboarding flow can generate an agent brief with the exact files and guardrails for
          your detected framework.
        </P>
      </section>
    </article>
  );
}
