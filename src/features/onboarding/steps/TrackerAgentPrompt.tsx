'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Copy } from '@/components/icons';
import { buildAgentPrompt, getInstallGuide } from '@/features/docs/install-guides';
import { useInstallPreflight } from '@/features/websites/hooks/useInstallPreflight';
import { BRAND } from '@/lib/brand';
import styles from '../Onboarding.module.css';
import { AgentLogos } from './AgentLogos';

const FIRST_PARTY_HOSTS = new Set(['nextjs', 'vercel', 'netlify', 'cloudflare']);

/**
 * One prompt, any coding agent.
 *
 * The card deliberately has no tabs and no manual snippet: the agent brief is
 * the install surface. It is generated from the same preflight detection as
 * Settings, so a Next.js app gets the first-party proxy recipe and every other
 * stack gets its own exact file path and insertion point. The only chrome is a
 * bold instruction and the agent marks.
 */
export function TrackerAgentPrompt({
  websiteId,
  domain,
  hostUrl,
}: {
  websiteId: string;
  domain: string | null;
  hostUrl: string;
}) {
  const { data: preflight } = useInstallPreflight(websiteId);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  const detectedId = preflight?.host.id;
  const mode =
    (detectedId && FIRST_PARTY_HOSTS.has(detectedId)) ||
    preflight?.recommendedMode === 'first-party'
      ? 'first-party'
      : 'standard';

  const prompt = useMemo(() => {
    const guide = getInstallGuide('html');

    if (!guide) {
      throw new Error('Missing install guide');
    }

    return buildAgentPrompt({
      guide,
      context: {
        websiteId,
        domain: domain || undefined,
        hostUrl,
        mode,
      },
      websiteUrl: domain ? `https://${domain}` : undefined,
      detectedHost: preflight?.host.label || 'Unknown',
      detectedHostId: detectedId,
      policy: preflight?.csp,
    });
  }, [detectedId, domain, hostUrl, mode, preflight, websiteId]);

  async function handleCopy() {
    setCopyError(null);

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard is unavailable');
      }

      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
      setCopyError('Copy failed. Select the prompt text and copy it manually.');
    }
  }

  return (
    <>
      <div className={styles.agentCard}>
        <div className={styles.agentLead}>
          <p className={styles.agentLeadText}>Add this prompt to your agent</p>
          <AgentLogos />
        </div>

        <div className={styles.agentCodeBox}>
          <div className={styles.agentCodeHeader}>
            <span className={styles.agentCodeLabel}>Agent install prompt</span>
            <button
              type="button"
              className={styles.agentCopy}
              onClick={() => void handleCopy()}
              aria-label="Copy agent prompt"
            >
              <Copy aria-hidden="true" width={13} height={13} strokeWidth={1.7} />
              <span>{copied ? 'Copied' : 'Copy prompt'}</span>
            </button>
          </div>
          <pre className={styles.agentPrompt} aria-label={`${BRAND.name} agent install prompt`}>
            <code>{prompt}</code>
          </pre>
          <span className={styles.srOnly} aria-live="polite">
            {copied ? 'Prompt copied' : ''}
          </span>
        </div>

        {copyError && <p className={styles.error}>{copyError}</p>}
      </div>

      <p className={styles.agentFallback}>
        Prefer to add the script manually?{' '}
        <Link className={styles.installLink} href="/docs/install">
          Read the installation guide
        </Link>
        .
      </p>
    </>
  );
}
