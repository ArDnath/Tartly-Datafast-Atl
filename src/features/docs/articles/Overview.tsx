'use client';

import { BRAND } from '@/lib/brand';
import styles from '../Docs.module.css';
import { DOCS_SECTIONS, docsHref, getDocsPage } from '../registry';
import { CardGrid, DocCard, H2, InternalLink, Lead, P } from '../ui';

const SECTION_COPY: Record<string, string> = {
  start: 'The fastest path from a new site to your first attributed payment.',
  install: 'Copy the tracker into the framework or builder you already deploy.',
  proxy: 'Serve the tracker from your own domain when a strict security policy blocks it.',
  revenue: 'Connect a payment provider and match revenue to the visit that produced it.',
  advanced: 'Tracker options, events, privacy, replay, and cross-domain journeys.',
  developers: 'Endpoints, CLI commands, and the MCP server for agents.',
  help: 'What to check when events, domains, or payments do not line up.',
};

export function DocsOverview() {
  return (
    <article className={styles.article}>
      <div className={styles.hero}>
        <p className={styles.eyebrow}>Documentation</p>
        <h1 className={styles.title}>Everything you need to run revenue-first analytics</h1>
        <Lead>
          Connect a site, install the tracker, and link the payment provider that already handles
          your revenue. {BRAND.name} shows which channels, campaigns, and pages turn into paying
          customers.
        </Lead>
        <div className={styles.heroActions}>
          <InternalLink href="/docs/getting-started">Start in four steps</InternalLink>
          <InternalLink href="/docs/installation">Install the tracker</InternalLink>
          <InternalLink href="/pricing">Plans and limits</InternalLink>
        </div>
      </div>

      <div className={styles.homeSections}>
        {DOCS_SECTIONS.map(section => (
          <section key={section.id} id={section.id} className={styles.homeSection}>
            <div className={styles.homeSectionHead}>
              <H2>{section.label}</H2>
              <P>{SECTION_COPY[section.id]}</P>
            </div>
            <CardGrid>
              {section.pages.map(page => (
                <DocCard
                  key={page.slug}
                  href={docsHref(page.slug)}
                  title={page.title}
                  meta={section.label}
                >
                  {page.summary}
                </DocCard>
              ))}
            </CardGrid>
          </section>
        ))}
      </div>

      <div className={styles.homeFooter}>
        <div>
          <H2>Read as markdown</H2>
          <P>
            Every guide is available to agents and LLMs. The machine-readable summary lives at{' '}
            <InternalLink href="/llms.txt">/llms.txt</InternalLink>.
          </P>
        </div>
        <div>
          <H2>Something missing?</H2>
          <P>
            Email{' '}
            <InternalLink href={`mailto:${BRAND.supportEmail}`}>{BRAND.supportEmail}</InternalLink>{' '}
            and include the page path and what you expected to happen.
          </P>
        </div>
      </div>

      <div className={styles.articleFooter}>
        <InternalLink href={docsHref(getDocsPage('getting-started')?.slug ?? 'getting-started')}>
          Next: Quickstart
        </InternalLink>
      </div>
    </article>
  );
}
