'use client';

import {
  CrossDomain,
  CustomEvents,
  Privacy,
  SecurityPolicy,
  SessionReplay,
  TrackerReference,
} from './Advanced';
import { DeveloperApi, DeveloperCli, DeveloperMcp } from './Developer';
import {
  FirstPartyGuideArticle,
  FirstPartyOverview,
  InstallationOverview,
  InstallGuideArticle,
} from './Installation';
import { Quickstart } from './Quickstart';
import { ConnectProviders, RevenueGuideArticle, RevenueOverview } from './Revenue';
import { Troubleshooting } from './Troubleshooting';

const STANDARD_INSTALL_SLUGS = new Set([
  'nextjs',
  'react',
  'vite',
  'html',
  'astro',
  'remix',
  'other',
]);

const REVENUE_SLUGS = new Set([
  'stripe',
  'dodopayments',
  'lemonsqueezy',
  'polar',
  'yolfi',
  'manual-payments',
]);

const PROXY_GUIDE_SLUGS: Record<string, string> = {
  'nextjs-proxy': 'nextjs-first-party',
  'vercel-proxy': 'vercel-first-party',
  'netlify-proxy': 'netlify-first-party',
  'cloudflare-proxy': 'cloudflare-first-party',
};

export function DocsArticle({ slug }: { slug: string }) {
  switch (slug) {
    case 'getting-started':
      return <Quickstart />;
    case 'connect-payment-provider':
      return <ConnectProviders />;
    case 'installation':
      return <InstallationOverview />;
    case 'first-party':
      return <FirstPartyOverview />;
    case 'revenue-attribution':
      return <RevenueOverview />;
    case 'tracker-reference':
      return <TrackerReference />;
    case 'custom-events':
      return <CustomEvents />;
    case 'privacy':
      return <Privacy />;
    case 'cross-domain':
      return <CrossDomain />;
    case 'session-replay':
      return <SessionReplay />;
    case 'security-policy':
      return <SecurityPolicy />;
    case 'api':
      return <DeveloperApi />;
    case 'cli':
      return <DeveloperCli />;
    case 'mcp':
      return <DeveloperMcp />;
    case 'troubleshooting':
      return <Troubleshooting />;
    default:
      break;
  }

  if (STANDARD_INSTALL_SLUGS.has(slug)) {
    return <InstallGuideArticle slug={slug} />;
  }

  if (PROXY_GUIDE_SLUGS[slug]) {
    return <FirstPartyGuideArticle slug={PROXY_GUIDE_SLUGS[slug]} />;
  }

  if (REVENUE_SLUGS.has(slug)) {
    return <RevenueGuideArticle slug={slug} />;
  }

  return null;
}
