'use client';

import { BRAND } from '@/lib/brand';
import styles from '../Docs.module.css';
import {
  FIRST_PARTY_GUIDES,
  getInstallGuide,
  getInstallSnippet,
  INSTALL_TROUBLESHOOTING,
  type InstallContext,
  STANDARD_GUIDES,
} from '../install-guides';
import { docsHref } from '../registry';
import {
  Bullets,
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

const CONTEXT: InstallContext = {
  websiteId: 'YOUR_WEBSITE_ID',
  domain: 'example.com',
  hostUrl: BRAND.url,
};

const STATUS_LABEL = {
  tested: 'Tested at runtime',
  untested: 'Untested at runtime',
} as const;

export function InstallationOverview() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Installation</p>
      <h1 className={styles.title}>Install the tracker</h1>
      <Lead>
        Pick the framework or site builder you deploy. Every guide uses the same website ID and the
        same plain script; only the file path and the wrapper change.
      </Lead>

      <section id="choose" aria-labelledby="choose-title">
        <H2 id="choose-title">Choose your platform</H2>
        <CardGrid>
          {STANDARD_GUIDES.map(guide => (
            <DocCard
              key={guide.slug}
              href={docsHref(guide.slug)}
              title={guide.title}
              meta={STATUS_LABEL[guide.status]}
            >
              {guide.summary}
            </DocCard>
          ))}
        </CardGrid>
      </section>

      <section id="snippet" aria-labelledby="snippet-title">
        <H2 id="snippet-title">The tracker snippet</H2>
        <P>
          The standard install loads the hosted tracker. The only required attribute is the public
          website ID. A <code>data-host-url</code> attribute is only needed for a first-party proxy.
        </P>
        <CodeBlock
          code={getInstallSnippet('html', CONTEXT)}
          language="html"
          label="Standard install"
        />
        <Callout title="First-party installs">
          If a strict <code>Content-Security-Policy</code> blocks third-party scripts, use the{' '}
          <InternalLink href="/docs/first-party">first-party proxy</InternalLink>. The tracker is
          served from <code>/_tartly</code> on your own domain and needs no policy change.
        </Callout>
      </section>

      <section id="strict-security-policy" aria-labelledby="security-policy-title">
        <H2 id="security-policy-title">Strict security policy</H2>
        <P>
          A policy that only allows <code>&apos;self&apos;</code> will block the standard script. Do
          not weaken the policy. Deploy the first-party proxy instead: the tracker and its event
          endpoint are served from your own origin, and the proxy never forwards cookies or
          authorization headers.
        </P>
        <LinkList>
          <li>
            <InternalLink href="/docs/nextjs-proxy">Next.js App Router proxy</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/vercel-proxy">Vercel function and rewrite</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/netlify-proxy">Netlify edge function</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/cloudflare-proxy">Cloudflare Pages Function</InternalLink>
          </li>
        </LinkList>
      </section>

      <section id="troubleshooting" aria-labelledby="troubleshooting-title">
        <H2 id="troubleshooting-title">Troubleshooting</H2>
        <P>
          Most failed installs fall into one of a few buckets. Open the{' '}
          <InternalLink href="/docs/troubleshooting">troubleshooting guide</InternalLink> for the
          full list, or start with the usual suspects below.
        </P>
        <CardGrid>
          {INSTALL_TROUBLESHOOTING.slice(0, 4).map(item => (
            <div key={item.title} className={styles.guideCard}>
              <span className={styles.guideCardMeta}>Check</span>
              <h3>{item.title}</h3>
              <p>{item.detail}</p>
            </div>
          ))}
        </CardGrid>
      </section>
    </article>
  );
}

export function InstallGuideArticle({ slug }: { slug: string }) {
  const guide = getInstallGuide(slug);

  if (!guide) {
    return null;
  }

  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Installation guide</p>
      <h1 className={styles.title}>{guide.title}</h1>
      <Lead>{guide.summary}</Lead>
      <span className={styles.status} data-status={guide.status}>
        {STATUS_LABEL[guide.status]}
      </span>

      <Callout tone={guide.status === 'tested' ? 'success' : 'warning'} title="Runtime status">
        {guide.statusNote}
      </Callout>

      <section aria-labelledby="steps-title">
        <H2 id="steps-title">Add the tracker</H2>
        <P>
          Edit <code>{guide.filePath}</code>.
        </P>
        <Steps>
          {guide.steps.map(step => (
            <li key={step}>{step}</li>
          ))}
        </Steps>
        <CodeBlock
          code={getInstallSnippet(guide, CONTEXT)}
          language={guide.language}
          label={guide.filePath}
        />
      </section>

      {guide.notes && guide.notes.length > 0 ? (
        <section aria-labelledby="notes-title">
          <H2 id="notes-title">Notes</H2>
          <Bullets>
            {guide.notes.map(note => (
              <li key={note}>{note}</li>
            ))}
          </Bullets>
        </section>
      ) : null}

      <section aria-labelledby="verify-title">
        <H2 id="verify-title">Verify the install</H2>
        <P>
          Deploy the change, open the site in a normal browser profile, then press the live check in
          the app. The install is only complete when the server has stored a real event.
        </P>
        <LinkList>
          <li>
            <InternalLink href="/docs/troubleshooting">Troubleshooting</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/first-party">Strict security policy</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/api">Verify with the developer API</InternalLink>
          </li>
        </LinkList>
      </section>
    </article>
  );
}

export function FirstPartyOverview() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>First-party proxy</p>
      <h1 className={styles.title}>Serve the tracker from your own domain</h1>
      <Lead>
        When a strict security policy blocks third-party scripts, proxy the tracker through your own
        origin. The script and its events load from <code>/_tartly</code>, so the policy you already
        have allows them.
      </Lead>

      <section aria-labelledby="why">
        <H2 id="why">Why proxy the tracker</H2>
        <P>
          A <code>script-src &apos;self&apos;</code> policy rejects the hosted script. Adding an
          external origin to that policy widens it for every script on the page. The first-party
          proxy avoids the trade-off: nothing new is allowed, and the tracker looks like any other
          same-origin asset.
        </P>
      </section>

      <section aria-labelledby="how">
        <H2 id="how">How the proxy works</H2>
        <P>
          You deploy a small route that forwards only the tracker asset and its event paths. The
          proxy enforces an allowlist for both path and method, caps request bodies, and never
          forwards cookies or authorization headers to the analytics service.
        </P>
        <CodeBlock
          code={getInstallSnippet('html', { ...CONTEXT, mode: 'first-party' })}
          language="html"
          label="First-party snippet"
        />
        <Callout tone="success" title="No policy change needed">
          The script and its events stay on your own domain. You do not need to learn or edit your
          security policy.
        </Callout>
      </section>

      <section aria-labelledby="guides">
        <H2 id="guides">Platform guides</H2>
        <CardGrid>
          {FIRST_PARTY_GUIDES.map(guide => (
            <DocCard
              key={guide.slug}
              href={`/docs/${guide.slug.replace('-first-party', '-proxy')}`}
              title={guide.title.replace(' (first-party)', '')}
              meta={STATUS_LABEL[guide.status]}
            >
              {guide.summary}
            </DocCard>
          ))}
        </CardGrid>
      </section>
    </article>
  );
}

export function FirstPartyGuideArticle({ slug }: { slug: string }) {
  const guide = getInstallGuide(slug);

  if (!guide?.firstParty) {
    return null;
  }

  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>First-party proxy</p>
      <h1 className={styles.title}>{guide.title.replace(' (first-party)', '')}</h1>
      <Lead>{guide.summary}</Lead>
      <span className={styles.status} data-status={guide.status}>
        {STATUS_LABEL[guide.status]}
      </span>

      <Callout tone="warning" title="Runtime status">
        {guide.statusNote}
      </Callout>

      <section aria-labelledby="steps-title">
        <H2 id="steps-title">Set up the proxy</H2>
        <Steps>
          {guide.steps.map(step => (
            <li key={step}>{step}</li>
          ))}
        </Steps>
      </section>

      <section aria-labelledby="files-title">
        <H2 id="files-title">Files to add</H2>
        {guide.firstParty.files.map(file => (
          <CodeBlock key={file.path} code={file.code} language={file.language} label={file.path} />
        ))}
      </section>

      <section aria-labelledby="snippet-title">
        <H2 id="snippet-title">Tracker snippet</H2>
        <P>
          Edit <code>{guide.firstParty.snippetPath}</code> and load the tracker from your own
          domain.
        </P>
        <CodeBlock
          code={getInstallSnippet(guide, { ...CONTEXT, mode: 'first-party' })}
          language="html"
          label={guide.firstParty.snippetPath}
        />
      </section>

      <section aria-labelledby="safety-title">
        <H2 id="safety-title">Safety notes</H2>
        <Bullets>
          <li>{guide.firstParty.policyNote}</li>
          <li>{guide.firstParty.cookiesNote}</li>
          <li>
            The allowlist only forwards <code>script.js</code>, <code>recorder.js</code>, and the
            event endpoints. Everything else returns 404.
          </li>
        </Bullets>
      </section>

      <section aria-labelledby="verify-title">
        <H2 id="verify-title">Verify the install</H2>
        <P>
          Deploy, open the site in a normal browser profile, and confirm the tracker and{' '}
          <code>/_tartly/api/send</code> appear in the network panel. Then press the live check in
          the app.
        </P>
        <LinkList>
          <li>
            <InternalLink href="/docs/troubleshooting">Troubleshooting</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/first-party">All first-party guides</InternalLink>
          </li>
        </LinkList>
      </section>
    </article>
  );
}
