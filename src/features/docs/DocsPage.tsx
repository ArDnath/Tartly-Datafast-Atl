'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BrandWordmark } from '@/components/brand/BrandMark';
import { BRAND } from '@/lib/brand';
import { DocsArticle } from './articles';
import { DocsOverview } from './articles/Overview';
import styles from './Docs.module.css';
import {
  DOCS_PAGES,
  DOCS_SECTIONS,
  type DocsPageMeta,
  docsHref,
  getDocsNeighbors,
  getSection,
} from './registry';

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={styles.searchGlyph}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function DocsSearch() {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement | null>(null);

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();

    if (!needle) {
      return [];
    }

    return DOCS_PAGES.filter(page => {
      const section = getSection(page.section)?.label ?? '';
      return `${page.title} ${page.summary} ${section}`.toLowerCase().includes(needle);
    }).slice(0, 8);
  }, [query]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }

    function onClickOutside(event: MouseEvent) {
      if (container.current && !container.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onClickOutside);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, []);

  const showPanel = open && query.trim().length > 0;

  return (
    <div className={styles.search} ref={container}>
      <label className={styles.searchField}>
        <SearchIcon />
        <span className={styles.srOnly}>Search documentation</span>
        <input
          type="search"
          placeholder="Search documentation"
          value={query}
          onChange={event => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          autoComplete="off"
          spellCheck={false}
          aria-expanded={showPanel}
          aria-controls="docs-search-results"
        />
      </label>
      {showPanel ? (
        <div
          className={styles.searchPanel}
          id="docs-search-results"
          role="region"
          aria-label="Search results"
        >
          {results.length === 0 ? (
            <p className={styles.searchEmpty}>No guides match “{query.trim()}”.</p>
          ) : (
            results.map(page => (
              <Link
                key={page.slug}
                href={docsHref(page.slug)}
                className={styles.searchResult}
                onClick={() => {
                  setOpen(false);
                  setQuery('');
                }}
              >
                <span className={styles.searchResultTitle}>{page.title}</span>
                <span className={styles.searchResultMeta}>{getSection(page.section)?.label}</span>
                <span className={styles.searchResultSummary}>{page.summary}</span>
              </Link>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

function Sidebar({ activeSlug, onNavigate }: { activeSlug: string; onNavigate?: () => void }) {
  return (
    <nav className={styles.sidebar} aria-label="Documentation">
      <Link
        href="/docs"
        className={activeSlug === '' ? styles.sidebarLinkActive : styles.sidebarLink}
        aria-current={activeSlug === '' ? 'page' : undefined}
        onClick={onNavigate}
      >
        <span className={styles.sidebarHome}>Documentation home</span>
      </Link>
      {DOCS_SECTIONS.map(section => (
        <div key={section.id} className={styles.sidebarGroup}>
          <span className={styles.sidebarLabel}>{section.label}</span>
          {section.pages.map(page => (
            <Link
              key={page.slug}
              href={docsHref(page.slug)}
              className={activeSlug === page.slug ? styles.sidebarLinkActive : styles.sidebarLink}
              aria-current={activeSlug === page.slug ? 'page' : undefined}
              onClick={onNavigate}
            >
              {page.title}
            </Link>
          ))}
        </div>
      ))}
      <div className={styles.sidebarGroup}>
        <span className={styles.sidebarLabel}>Product</span>
        <Link href="/pricing" className={styles.sidebarLink} onClick={onNavigate}>
          Plans and limits
        </Link>
        <Link href="/llms.txt" className={styles.sidebarLink} onClick={onNavigate}>
          llms.txt
        </Link>
      </div>
    </nav>
  );
}

function Toc({ page }: { page: DocsPageMeta }) {
  if (!page.toc || page.toc.length === 0) {
    return null;
  }

  return (
    <aside className={styles.toc} aria-label="On this page">
      <span className={styles.tocLabel}>On this page</span>
      <ul className={styles.tocList}>
        {page.toc.map(item => (
          <li key={item.id}>
            <a href={`#${item.id}`}>{item.label}</a>
          </li>
        ))}
      </ul>
    </aside>
  );
}

function Breadcrumb({ page }: { page: DocsPageMeta }) {
  const section = getSection(page.section);

  return (
    <nav className={styles.breadcrumb} aria-label="Breadcrumb">
      <Link href="/docs">Docs</Link>
      <span aria-hidden="true">/</span>
      {section ? <span>{section.label}</span> : <span>Overview</span>}
      {page.slug ? (
        <>
          <span aria-hidden="true">/</span>
          <span className={styles.breadcrumbCurrent}>{page.title}</span>
        </>
      ) : null}
    </nav>
  );
}

function Pager({ page }: { page: DocsPageMeta }) {
  if (page.slug === '') {
    return null;
  }

  const { previous, next } = getDocsNeighbors(page.slug);

  return (
    <nav className={styles.pager} aria-label="Guide pagination">
      {previous ? (
        <Link href={docsHref(previous.slug)} className={styles.pagerLink}>
          <span className={styles.pagerDirection}>Previous</span>
          <span className={styles.pagerTitle}>{previous.title}</span>
        </Link>
      ) : (
        <span />
      )}
      {next ? (
        <Link href={docsHref(next.slug)} className={`${styles.pagerLink} ${styles.pagerNext}`}>
          <span className={styles.pagerDirection}>Next</span>
          <span className={styles.pagerTitle}>{next.title}</span>
        </Link>
      ) : null}
    </nav>
  );
}

function DocsFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.footerBrand}>
        <span>
          © {new Date().getFullYear()} {BRAND.legalEntity}
        </span>
        <span className={styles.footerDot} aria-hidden="true">
          ·
        </span>
        <span>{BRAND.promise}</span>
      </div>
      <nav className={styles.footerLinks} aria-label="Footer">
        <Link href="/pricing">Pricing</Link>
        <Link href="/docs/getting-started">Quickstart</Link>
        <Link href="/llms.txt">llms.txt</Link>
        <Link href="/login">Sign in</Link>
      </nav>
    </footer>
  );
}

export function DocsPage({ page }: { page: DocsPageMeta }) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const isHome = page.slug === '';
  const hasToc = !isHome && Boolean(page.toc?.length);

  return (
    <div className={styles.page}>
      <header className={styles.nav}>
        <div className={styles.navInner}>
          <Link href="/" className={styles.brandLink} aria-label={`${BRAND.name} home`}>
            <BrandWordmark gradient={false} />
          </Link>
          <span className={styles.navBadge}>Documentation</span>
          <div className={styles.navSpacer} />
          <div className={styles.navSearch}>
            <DocsSearch />
          </div>
          <nav className={styles.navLinks} aria-label="Main">
            <Link href="/pricing">Pricing</Link>
            <Link href="/login" className={styles.navCta}>
              Sign in
            </Link>
          </nav>
          <button
            type="button"
            className={styles.navToggle}
            aria-expanded={mobileNavOpen}
            aria-controls="docs-mobile-nav"
            onClick={() => setMobileNavOpen(value => !value)}
          >
            <span className={styles.navToggleBar} data-open={mobileNavOpen} />
            <span className={styles.srOnly}>Browse documentation</span>
          </button>
        </div>
      </header>

      <div className={styles.mobileNav} data-open={mobileNavOpen} id="docs-mobile-nav">
        <Sidebar activeSlug={page.slug} onNavigate={() => setMobileNavOpen(false)} />
      </div>

      <main className={styles.main} data-has-toc={hasToc} data-home={isHome}>
        <div className={styles.sidebarColumn}>
          <Sidebar activeSlug={page.slug} />
        </div>

        <div className={styles.contentColumn}>
          <Breadcrumb page={page} />
          {isHome ? <DocsOverview /> : <DocsArticle slug={page.slug} />}
          {!isHome ? <Pager page={page} /> : null}
        </div>

        {hasToc ? (
          <div className={styles.tocColumn}>
            <Toc page={page} />
          </div>
        ) : null}
      </main>

      <DocsFooter />
    </div>
  );
}
