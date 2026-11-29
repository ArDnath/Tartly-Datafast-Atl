'use client';

import styles from '../Docs.module.css';
import { INSTALL_TROUBLESHOOTING } from '../install-guides';
import { Callout, CodeBlock, H2, InternalLink, Lead, LinkList, P } from '../ui';

export function Troubleshooting() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Help</p>
      <h1 className={styles.title}>Troubleshooting</h1>
      <Lead>
        When events do not arrive, the cause is usually one of these. Start with the live check in
        the app: it reads the event store, not a client-side flag.
      </Lead>

      <Callout title="Check the install first">
        Open the website in the app and press the live check. It keeps polling until the server
        stores a real event. If it still says waiting, work through the list below.
      </Callout>

      <section aria-labelledby="symptoms">
        <H2 id="symptoms">Common symptoms</H2>
        <div className={styles.symptomList}>
          {INSTALL_TROUBLESHOOTING.map(item => (
            <div key={item.title} className={styles.symptom}>
              <h3>{item.title}</h3>
              <p>{item.detail}</p>
              {item.href ? (
                <InternalLink href={item.href}>Read the first-party guide</InternalLink>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="diagnose">
        <H2 id="diagnose">Run diagnostics</H2>
        <P>
          The developer API and CLI run the same checks with explicit fixes. They are read-only and
          use the website-scoped key.
        </P>
        <CodeBlock
          label="Diagnose an install"
          language="shell"
          code={`GET /api/developer/diagnose

# or from a terminal
npx tartly diagnose --api-key "$REVENUELENS_API_KEY"`}
        />
        <LinkList>
          <li>
            <InternalLink href="/docs/api">Developer API</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/cli">CLI</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/installation">All install guides</InternalLink>
          </li>
        </LinkList>
      </section>
    </article>
  );
}
