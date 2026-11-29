'use client';

import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import styles from './Docs.module.css';

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className={styles.eyebrow}>{children}</p>;
}

export function Lead({ children }: { children: ReactNode }) {
  return <p className={styles.lead}>{children}</p>;
}

export function H2({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 id={id} className={styles.sectionTitle}>
      {children}
    </h2>
  );
}

export function H3({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h3 id={id} className={styles.subTitle}>
      {children}
    </h3>
  );
}

export function P({ children }: { children: ReactNode }) {
  return <p className={styles.body}>{children}</p>;
}

export function Steps({ children }: { children: ReactNode }) {
  return <ol className={styles.steps}>{children}</ol>;
}

export function Bullets({ children }: { children: ReactNode }) {
  return <ul className={styles.bullets}>{children}</ul>;
}

export function Callout({
  children,
  title,
  tone = 'note',
}: {
  children: ReactNode;
  title?: string;
  tone?: 'note' | 'warning' | 'success';
}) {
  return (
    <aside className={styles.callout} data-tone={tone}>
      {title ? <strong className={styles.calloutTitle}>{title}</strong> : null}
      <div className={styles.calloutBody}>{children}</div>
    </aside>
  );
}

export function CodeBlock({
  code,
  language,
  label,
}: {
  code: string;
  language?: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeout.current) {
        clearTimeout(timeout.current);
      }
    };
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);

      if (timeout.current) {
        clearTimeout(timeout.current);
      }

      timeout.current = setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className={styles.codeBlock}>
      <div className={styles.codeHeader}>
        <span className={styles.codeHeaderLabel}>
          {label ? <span className={styles.codeHeaderTitle}>{label}</span> : null}
          {language ? <span className={styles.codeLanguage}>{language}</span> : null}
        </span>
        <button
          type="button"
          className={styles.copyButton}
          onClick={copy}
          aria-label={copied ? 'Copied' : 'Copy code'}
        >
          <span className={styles.copyIcon} data-copied={copied}>
            <svg viewBox="0 0 24 24" aria-hidden="true" className={styles.copyGlyph}>
              <rect x="9" y="9" width="11" height="11" rx="2" />
              <path d="M5 15V5a2 2 0 0 1 2-2h10" />
            </svg>
            <svg viewBox="0 0 24 24" aria-hidden="true" className={styles.checkGlyph}>
              <path d="M4 12.5 9 17.5 20 6.5" />
            </svg>
          </span>
          <span className={styles.copyLabel}>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
      <span aria-live="polite" className={styles.srOnly}>
        {copied ? 'Copied to clipboard' : ''}
      </span>
    </div>
  );
}

export function CardGrid({ children }: { children: ReactNode }) {
  return <div className={styles.cardGrid}>{children}</div>;
}

export function DocCard({
  href,
  title,
  children,
  meta,
}: {
  href: string;
  title: string;
  children: ReactNode;
  meta?: string;
}) {
  return (
    <Link href={href} className={styles.guideCard}>
      <span className={styles.guideCardMeta}>{meta ?? 'Guide'}</span>
      <h3>{title}</h3>
      <p>{children}</p>
      <span className={styles.guideCardCta}>Read the guide</span>
    </Link>
  );
}

export function LinkList({ children }: { children: ReactNode }) {
  return <ul className={styles.links}>{children}</ul>;
}

export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  );
}

export function InternalLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href}>{children}</Link>;
}
