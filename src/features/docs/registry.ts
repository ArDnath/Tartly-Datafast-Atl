import { BRAND } from '@/lib/brand';

export type DocsSectionId =
  | 'start'
  | 'install'
  | 'proxy'
  | 'revenue'
  | 'advanced'
  | 'developers'
  | 'help';

export interface DocsTocItem {
  id: string;
  label: string;
}

export interface DocsPageMeta {
  /** Canonical path after /docs. Empty string is the documentation home. */
  slug: string;
  title: string;
  summary: string;
  section: DocsSectionId;
  toc?: DocsTocItem[];
}

export interface DocsSection {
  id: DocsSectionId;
  label: string;
  pages: DocsPageMeta[];
}

export const DOCS_SECTIONS: DocsSection[] = [
  {
    id: 'start',
    label: 'Get started',
    pages: [
      {
        slug: 'getting-started',
        title: 'Quickstart',
        summary: `Grow your business with ${BRAND.name} in four steps.`,
        section: 'start',
        toc: [
          { id: 'install-tracker', label: 'Install the tracker' },
          { id: 'link-revenue', label: 'Link revenue to traffic' },
          { id: 'custom-events', label: 'Track custom events' },
          { id: 'verify', label: 'Verify the install' },
          { id: 'next-steps', label: 'Next steps' },
        ],
      },
      {
        slug: 'connect-payment-provider',
        title: 'Connect payment providers',
        summary: 'Connect the provider that already handles your revenue.',
        section: 'start',
        toc: [
          { id: 'how-it-works', label: 'How it works' },
          { id: 'supported-providers', label: 'Supported providers' },
          { id: 'two-contexts', label: 'Two billing contexts' },
        ],
      },
    ],
  },
  {
    id: 'install',
    label: 'Installation',
    pages: [
      {
        slug: 'installation',
        title: 'All install guides',
        summary: 'Install the tracker in your framework or site builder.',
        section: 'install',
        toc: [
          { id: 'choose', label: 'Choose your platform' },
          { id: 'snippet', label: 'The tracker snippet' },
          { id: 'strict-security-policy', label: 'Strict security policy' },
          { id: 'troubleshooting', label: 'Troubleshooting' },
        ],
      },
      {
        slug: 'nextjs',
        title: 'Next.js',
        summary: 'Add the tracker to the App Router root layout.',
        section: 'install',
      },
      {
        slug: 'react',
        title: 'React',
        summary: 'Put the tracker in the HTML entry point before React mounts.',
        section: 'install',
      },
      {
        slug: 'vite',
        title: 'Vite',
        summary: 'Add the snippet to the Vite index.html entry point.',
        section: 'install',
      },
      {
        slug: 'html',
        title: 'Plain HTML',
        summary: 'Paste one script tag before the closing body tag.',
        section: 'install',
      },
      {
        slug: 'astro',
        title: 'Astro',
        summary: 'Use an inline script in the shared Astro layout.',
        section: 'install',
      },
      {
        slug: 'remix',
        title: 'Remix',
        summary: 'Render the tracker in the root route body.',
        section: 'install',
      },
      {
        slug: 'other',
        title: 'Other / no-code',
        summary: 'Use the custom-code or footer field in your site builder.',
        section: 'install',
      },
    ],
  },
  {
    id: 'proxy',
    label: 'First-party proxy',
    pages: [
      {
        slug: 'first-party',
        title: 'Proxy overview',
        summary: 'Serve the tracker from your own domain for strict security policies.',
        section: 'proxy',
        toc: [
          { id: 'why', label: 'Why proxy the tracker' },
          { id: 'how', label: 'How the proxy works' },
          { id: 'guides', label: 'Platform guides' },
        ],
      },
      {
        slug: 'nextjs-proxy',
        title: 'Next.js proxy',
        summary: 'Proxy /_tartly through a Next.js route handler.',
        section: 'proxy',
      },
      {
        slug: 'vercel-proxy',
        title: 'Vercel proxy',
        summary: 'Add a Vercel function and rewrite for /_tartly.',
        section: 'proxy',
      },
      {
        slug: 'netlify-proxy',
        title: 'Netlify proxy',
        summary: 'Add a Netlify edge function for /_tartly.',
        section: 'proxy',
      },
      {
        slug: 'cloudflare-proxy',
        title: 'Cloudflare proxy',
        summary: 'Add a Cloudflare Pages Function for /_tartly.',
        section: 'proxy',
      },
    ],
  },
  {
    id: 'revenue',
    label: 'Revenue attribution',
    pages: [
      {
        slug: 'revenue-attribution',
        title: 'Attribution overview',
        summary: 'Match payments to the visit that produced them.',
        section: 'revenue',
        toc: [
          { id: 'what', label: 'What attribution means' },
          { id: 'session-id', label: 'The session identifier' },
          { id: 'providers', label: 'Provider guides' },
        ],
      },
      {
        slug: 'stripe',
        title: 'Stripe',
        summary: 'Read-only reporting from Stripe checkout and subscriptions.',
        section: 'revenue',
      },
      {
        slug: 'dodopayments',
        title: 'Dodo Payments',
        summary: 'Payments, refunds, and subscriptions from Dodo Payments.',
        section: 'revenue',
      },
      {
        slug: 'lemonsqueezy',
        title: 'Lemon Squeezy',
        summary: 'Orders, subscriptions, and refunds from a store.',
        section: 'revenue',
      },
      {
        slug: 'polar',
        title: 'Polar',
        summary: 'Orders, subscriptions, and refunds from an organization.',
        section: 'revenue',
      },
      {
        slug: 'yolfi',
        title: 'Yolfi',
        summary: 'Payments and subscriptions from a Yolfi organization.',
        section: 'revenue',
      },
      {
        slug: 'manual-payments',
        title: 'Manual payment API',
        summary: 'Send confirmed revenue from any backend.',
        section: 'revenue',
      },
    ],
  },
  {
    id: 'advanced',
    label: 'Advanced',
    pages: [
      {
        slug: 'tracker-reference',
        title: 'Tracker reference',
        summary: 'Every script attribute and the privacy model.',
        section: 'advanced',
        toc: [
          { id: 'privacy-model', label: 'Privacy model' },
          { id: 'attributes', label: 'Script attributes' },
          { id: 'server-events', label: 'Server-side events' },
        ],
      },
      {
        slug: 'custom-events',
        title: 'Custom events & identity',
        summary: 'Track named events, identify users, and forward sessions.',
        section: 'advanced',
        toc: [
          { id: 'named-events', label: 'Named events' },
          { id: 'identity', label: 'Identify users' },
          { id: 'declarative', label: 'Declarative events' },
          { id: 'navigation', label: 'Client-side navigation' },
        ],
      },
      {
        slug: 'privacy',
        title: 'Privacy & consent',
        summary: 'Cookieless tracking, consent gating, and Do Not Track.',
        section: 'advanced',
        toc: [
          { id: 'cookieless', label: 'Cookieless by default' },
          { id: 'consent', label: 'Consent gating' },
          { id: 'data-hygiene', label: 'Data hygiene' },
        ],
      },
      {
        slug: 'cross-domain',
        title: 'Cross-domain tracking',
        summary: 'Keep one journey across your own domains.',
        section: 'advanced',
      },
      {
        slug: 'session-replay',
        title: 'Session replay',
        summary: 'Load the recorder and mask sensitive input by default.',
        section: 'advanced',
      },
      {
        slug: 'security-policy',
        title: 'Strict security policy',
        summary: 'Install without weakening Content-Security-Policy.',
        section: 'advanced',
      },
    ],
  },
  {
    id: 'developers',
    label: 'Developers',
    pages: [
      {
        slug: 'api',
        title: 'Developer API',
        summary: 'Verify installs, list events, and diagnose problems.',
        section: 'developers',
        toc: [
          { id: 'authentication', label: 'Authentication' },
          { id: 'endpoints', label: 'Endpoints' },
          { id: 'send-events', label: 'Sending events' },
        ],
      },
      {
        slug: 'cli',
        title: 'CLI',
        summary: `Run ${BRAND.name} checks from a terminal or agent.`,
        section: 'developers',
      },
      {
        slug: 'mcp',
        title: 'MCP server',
        summary: 'Expose install verification and diagnostics to agents.',
        section: 'developers',
      },
    ],
  },
  {
    id: 'help',
    label: 'Help',
    pages: [
      {
        slug: 'troubleshooting',
        title: 'Troubleshooting',
        summary: 'Fix the common reasons events do not arrive.',
        section: 'help',
      },
    ],
  },
];

export const DOCS_HOME_PAGE: DocsPageMeta = {
  slug: '',
  title: 'Documentation',
  summary: `Connect a site, install the tracker, and connect the payment provider that already handles your revenue. These guides describe what ${BRAND.name} actually ships.`,
  section: 'start',
};

export const DOCS_PAGES: DocsPageMeta[] = DOCS_SECTIONS.flatMap(section => section.pages);

export const ALL_DOCS_PAGES: DocsPageMeta[] = [DOCS_HOME_PAGE, ...DOCS_PAGES];

const LEGACY_SLUGS: Record<string, string> = {
  install: 'installation',
};

const LEGACY_REVENUE_SLUGS: Record<string, string> = {
  stripe: 'stripe',
  'dodo-payments': 'dodopayments',
  lemonsqueezy: 'lemonsqueezy',
  polar: 'polar',
  yolfi: 'yolfi',
  manual: 'manual-payments',
};

/**
 * Turns a URL segment array into the canonical registry slug.
 *
 * The old public routes (/docs/install and /docs/revenue-guides/[slug]) stay
 * working so existing bookmarks, the sitemap, and the generated llms.txt keep
 * resolving while the docs use the new flat information architecture.
 */
export function resolveDocsSlug(segments: string[] | undefined): string {
  const parts = (segments ?? []).filter(Boolean);

  if (parts.length === 0) {
    return '';
  }

  if (parts[0] === 'revenue-guides' && parts[1]) {
    return LEGACY_REVENUE_SLUGS[parts[1]] ?? parts[1];
  }

  if (parts.length === 1) {
    return LEGACY_SLUGS[parts[0]] ?? parts[0];
  }

  return parts.join('/');
}

export function getDocsPage(slug: string): DocsPageMeta | undefined {
  return ALL_DOCS_PAGES.find(page => page.slug === slug);
}

export function getDocsNeighbors(slug: string): {
  previous?: DocsPageMeta;
  next?: DocsPageMeta;
} {
  const index = DOCS_PAGES.findIndex(page => page.slug === slug);

  if (index === -1) {
    return {};
  }

  return {
    previous: index > 0 ? DOCS_PAGES[index - 1] : undefined,
    next: index < DOCS_PAGES.length - 1 ? DOCS_PAGES[index + 1] : undefined,
  };
}

export function getSection(sectionId: DocsSectionId) {
  return DOCS_SECTIONS.find(section => section.id === sectionId);
}

export function docsHref(slug: string) {
  return slug ? `/docs/${slug}` : '/docs';
}

export function getStaticDocsParams() {
  return [
    { slug: [] as string[] },
    ...DOCS_PAGES.map(page => ({ slug: page.slug.split('/') })),
    { slug: ['install'] },
    ...Object.keys(LEGACY_REVENUE_SLUGS).map(slug => ({
      slug: ['revenue-guides', slug],
    })),
  ];
}
