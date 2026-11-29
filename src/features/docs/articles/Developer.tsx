'use client';

import { BRAND } from '@/lib/brand';
import styles from '../Docs.module.css';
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
} from '../ui';

const ENDPOINTS = [
  {
    method: 'GET',
    path: '/api/developer/verify',
    description: 'Returns installed status and event count for the website.',
  },
  {
    method: 'GET',
    path: '/api/developer/events?limit=20',
    description: 'Returns recent pageviews, newest first.',
  },
  {
    method: 'GET',
    path: '/api/developer/diagnose',
    description: 'Runs checks with fixes for common failures.',
  },
];

export function DeveloperApi() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Developers</p>
      <h1 className={styles.title}>Developer API</h1>
      <Lead>
        Verify an install, read recent events, and diagnose problems from your own tooling. Every
        endpoint is scoped to one website and never exposes provider secrets.
      </Lead>

      <section aria-labelledby="authentication">
        <H2 id="authentication">Authentication</H2>
        <P>
          Create a website-scoped API key in the website settings. Send it as a bearer token, or use
          the compatibility header. Keep the key on the server; it is never safe in browser code.
        </P>
        <CodeBlock
          label="Request header"
          language="http"
          code={`Authorization: Bearer YOUR_WEBSITE_API_KEY

# Compatibility header
x-talivia-api-key: YOUR_WEBSITE_API_KEY`}
        />
        <Callout title="Scoped to one website">
          A key can only read the website it was created for. It cannot read another tenant&apos;s
          traffic, and it cannot be used for platform billing.
        </Callout>
      </section>

      <section aria-labelledby="endpoints">
        <H2 id="endpoints">Endpoints</H2>
        <div className={styles.endpointList}>
          {ENDPOINTS.map(endpoint => (
            <div key={endpoint.path} className={styles.endpoint}>
              <span className={styles.endpointMethod}>{endpoint.method}</span>
              <code className={styles.endpointPath}>{endpoint.path}</code>
              <p>{endpoint.description}</p>
            </div>
          ))}
        </div>
        <CodeBlock
          label="Verify an install"
          language="shell"
          code={`curl ${BRAND.url}/api/developer/verify \\
  -H "Authorization: Bearer $WEBSITE_API_KEY"`}
        />
      </section>

      <section aria-labelledby="send-events">
        <H2 id="send-events">Sending events</H2>
        <P>
          Send server-side events to <code>/api/send</code>. Include an <code>eventId</code> when
          the job may retry; repeating the same id is counted once and does not consume a second
          event.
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
      </section>

      <section aria-labelledby="more">
        <H2 id="more">More developer tools</H2>
        <CardGrid>
          <DocCard href="/docs/cli" title="CLI" meta="Developers">
            Verify, list events, and diagnose from a terminal.
          </DocCard>
          <DocCard href="/docs/mcp" title="MCP server" meta="Developers">
            Expose verification and diagnostics to AI agents.
          </DocCard>
          <DocCard href="/docs/tracker-reference" title="Tracker reference" meta="Advanced">
            The full script contract and server-side events.
          </DocCard>
        </CardGrid>
        <LinkList>
          <li>
            <InternalLink href="/llms.txt">Machine-readable summary at /llms.txt</InternalLink>
          </li>
        </LinkList>
      </section>
    </article>
  );
}

export function DeveloperCli() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Developers</p>
      <h1 className={styles.title}>CLI</h1>
      <Lead>
        Run install verification, recent-event checks, and diagnostics from a terminal or an AI
        agent. The CLI talks to the same website-scoped API as the app.
      </Lead>

      <section aria-labelledby="commands">
        <H2 id="commands">Commands</H2>
        <CodeBlock
          label="Verify and inspect"
          language="shell"
          code={`npx tartly verify --api-key "$REVENUELENS_API_KEY"
npx tartly events --api-key "$REVENUELENS_API_KEY" --limit 10
npx tartly diagnose --api-key "$REVENUELENS_API_KEY"`}
        />
        <P>
          Keep the key in an environment variable or your shell keychain. Do not paste it into a
          command that is recorded in shared history.
        </P>
      </section>

      <section aria-labelledby="when">
        <H2 id="when">When to use it</H2>
        <Bullets>
          <li>Confirm a deploy actually sends events before you close the ticket.</li>
          <li>Give an AI agent a safe, read-only way to check an install.</li>
          <li>Reproduce a failed verification outside the browser.</li>
        </Bullets>
        <Callout title="Read-only by design">
          The verification commands do not change website settings, provider credentials, or
          billing.
        </Callout>
      </section>

      <section aria-labelledby="related">
        <H2 id="related">Related guides</H2>
        <LinkList>
          <li>
            <InternalLink href="/docs/api">Developer API</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/mcp">MCP server</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/troubleshooting">Troubleshooting</InternalLink>
          </li>
        </LinkList>
      </section>
    </article>
  );
}

export function DeveloperMcp() {
  return (
    <article className={styles.article}>
      <p className={styles.eyebrow}>Developers</p>
      <h1 className={styles.title}>MCP server</h1>
      <Lead>
        Expose install verification and diagnostics to an AI agent through a stdio MCP server. The
        tools are read-only and scoped to one website API key.
      </Lead>

      <section aria-labelledby="tools">
        <H2 id="tools">Tools</H2>
        <div className={styles.endpointList}>
          <div className={styles.endpoint}>
            <code className={styles.endpointPath}>verify_installation</code>
            <p>Returns whether the tracker has stored a real event.</p>
          </div>
          <div className={styles.endpoint}>
            <code className={styles.endpointPath}>list_recent_events</code>
            <p>Returns recent pageviews for the website.</p>
          </div>
          <div className={styles.endpoint}>
            <code className={styles.endpointPath}>diagnose_installation</code>
            <p>Runs checks with fixes for common failures.</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="run">
        <H2 id="run">Run the server</H2>
        <CodeBlock label="stdio MCP server" language="shell" code={`pnpm mcp`} />
        <P>
          Point your MCP client at the process and provide the same website-scoped API key the CLI
          uses. The server never writes settings or reads another tenant&apos;s data.
        </P>
        <Callout title="No fabricated success">
          The tools read the event store. An agent must not claim an install is complete without a
          stored event.
        </Callout>
      </section>

      <section aria-labelledby="related">
        <H2 id="related">Related guides</H2>
        <LinkList>
          <li>
            <InternalLink href="/docs/api">Developer API</InternalLink>
          </li>
          <li>
            <InternalLink href="/docs/cli">CLI</InternalLink>
          </li>
          <li>
            <InternalLink href="/llms.txt">Machine-readable summary</InternalLink>
          </li>
        </LinkList>
      </section>
    </article>
  );
}
