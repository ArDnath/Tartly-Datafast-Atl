import { expect, test } from 'vitest';
import { buildUniversalAgentPrompt } from './agent-prompt';

const websiteId = '50f07dc0-ea8f-4d75-9ddd-b074922b3681';
const hostUrl = 'https://analytics.example.com';

test('Next.js defaults to a first-party install and names the exact route file', () => {
  const prompt = buildUniversalAgentPrompt({
    websiteId,
    websiteUrl: 'https://example.com',
    domain: 'example.com',
    hostUrl,
    detectedHostId: 'nextjs',
    detectedHostLabel: 'Next.js',
  });

  expect(prompt).toContain('# Install Tartly analytics in this repository');
  expect(prompt).toContain(websiteId);
  expect(prompt).toContain('https://example.com');
  expect(prompt).toContain('first-party (same-origin proxy)');
  expect(prompt).toContain('app/%5Ftartly/[...path]/route.ts');
  expect(prompt).toContain('src="/_tartly/script.js"');
  expect(prompt).toContain('data-host-url="/_tartly"');
  expect(prompt).toContain('strategy="afterInteractive"');
  expect(prompt).toContain('history.pushState');
  expect(prompt).toContain('document.currentScript');
  expect(prompt).toContain('Do not remove, weaken, or disable any Content-Security-Policy');
  expect(prompt).toContain('Only the first pageview is counted');
  expect(prompt).toContain('Duplicate pageviews');
  expect(prompt).toContain('window.talivia');
  expect(prompt).toContain('Check now');
  expect(prompt).not.toContain('{{');
});

test('includes every framework recipe so an unknown stack is still covered', () => {
  const prompt = buildUniversalAgentPrompt({
    websiteId,
    websiteUrl: 'https://example.com',
    hostUrl,
    detectedHostLabel: 'Unknown',
  });

  expect(prompt).toContain('Next.js App Router');
  expect(prompt).toContain('Next.js Pages Router');
  expect(prompt).toContain('React (Vite, CRA, or a custom SPA)');
  expect(prompt).toContain('Vite (Vue, Svelte, vanilla)');
  expect(prompt).toContain('Astro');
  expect(prompt).toContain('Remix / React Router 7');
  expect(prompt).toContain('SvelteKit');
  expect(prompt).toContain('Nuxt');
  expect(prompt).toContain('Angular');
  expect(prompt).toContain('Static site generators');
  expect(prompt).toContain('Server-rendered templates');
  expect(prompt).toContain('Shopify');
  expect(prompt).toContain('WordPress');
  expect(prompt).toContain('Webflow, Framer, Wix, Squarespace');
  expect(prompt).toContain('Unknown framework or custom server');
  expect(prompt).toContain('src="https://analytics.example.com/script.js"');
  expect(prompt).not.toContain('## Step 3 - Host-level proxy');
  expect(prompt).not.toContain('"source": "/_tartly/:path*"');
  expect(prompt).not.toContain('netlify/edge-functions/tartly.ts');
  expect(prompt).not.toContain('functions/_tartly/[[path]].ts');
});

test('a Vercel app gets the function and rewrite', () => {
  const prompt = buildUniversalAgentPrompt({
    websiteId,
    websiteUrl: 'https://example.com',
    hostUrl,
    detectedHostId: 'vercel',
    detectedHostLabel: 'Vercel',
  });

  expect(prompt).toContain('api/tartly/[...path].ts');
  expect(prompt).toContain('"source": "/_tartly/:path*"');
  expect(prompt).toContain('"destination": "/api/tartly/:path*"');
  expect(prompt).toContain("const TARTLY_ORIGIN = 'https://analytics.example.com';");
  expect(prompt).toContain('first-party (same-origin proxy)');
});

test('a Netlify app gets the edge function', () => {
  const prompt = buildUniversalAgentPrompt({
    websiteId,
    websiteUrl: 'https://example.com',
    hostUrl,
    detectedHostId: 'netlify',
    detectedHostLabel: 'Netlify',
  });

  expect(prompt).toContain('netlify/edge-functions/tartly.ts');
  expect(prompt).toContain("export const config = { path: '/_tartly/*' };");
  expect(prompt).toContain("const TARTLY_ORIGIN = 'https://analytics.example.com';");
});

test('a Cloudflare Pages app gets the Pages Function', () => {
  const prompt = buildUniversalAgentPrompt({
    websiteId,
    websiteUrl: 'https://example.com',
    hostUrl,
    detectedHostId: 'cloudflare',
    detectedHostLabel: 'Cloudflare',
  });

  expect(prompt).toContain('functions/_tartly/[[path]].ts');
  expect(prompt).toContain('export async function onRequest');
  expect(prompt).toContain("const TARTLY_ORIGIN = 'https://analytics.example.com';");
});

test('a blocking CSP forces the first-party mode without endorsing a policy edit', () => {
  const prompt = buildUniversalAgentPrompt({
    websiteId,
    websiteUrl: 'https://example.com',
    hostUrl,
    detectedHostId: 'unknown',
    detectedHostLabel: 'Unknown host',
    policy: {
      scriptBlocked: true,
      connectBlocked: true,
      suggestedHeaders: ["script-src 'self' https://analytics.example.com"],
    },
  });

  expect(prompt).toContain('first-party (same-origin proxy)');
  expect(prompt).toContain('Do not apply it yourself');
  expect(prompt).not.toContain('Add https://analytics.example.com to Content-Security-Policy');
  expect(prompt).toContain('Do not remove, weaken, or disable any Content-Security-Policy');
});

test('cross-domain domains are carried into both snippets', () => {
  const prompt = buildUniversalAgentPrompt({
    websiteId,
    websiteUrl: 'https://example.com',
    hostUrl,
    detectedHostId: 'nextjs',
    detectedHostLabel: 'Next.js',
    crossDomainDomains: ['app.example.com', 'checkout.example.com'],
  });

  expect(prompt).toContain('data-cross-domain-domains="app.example.com,checkout.example.com"');
});

test('Shopify and WordPress use the standard hosted snippet', () => {
  for (const host of [
    { id: 'shopify' as const, label: 'Shopify' },
    { id: 'wordpress' as const, label: 'WordPress' },
  ]) {
    const prompt = buildUniversalAgentPrompt({
      websiteId,
      websiteUrl: 'https://example.com',
      hostUrl,
      detectedHostId: host.id,
      detectedHostLabel: host.label,
    });

    const active =
      prompt.split('Snippet to start from for this site:')[1]?.split('## Step 2')[0] ?? '';

    expect(prompt).toContain('standard hosted script');
    expect(active).toContain('src="https://analytics.example.com/script.js"');
    expect(active).not.toContain('src="/_tartly/script.js"');
  }
});
