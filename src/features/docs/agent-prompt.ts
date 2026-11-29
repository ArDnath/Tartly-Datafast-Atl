import type { InstallHostId } from '@/features/analytics/lib/install-host';
import { BRAND } from '@/lib/brand';
import {
  CLOUDFLARE_FIRST_PARTY_PROXY,
  NETLIFY_FIRST_PARTY_PROXY,
  NEXTJS_FIRST_PARTY_PROXY,
  VERCEL_FIRST_PARTY_PROXY,
  VERCEL_FIRST_PARTY_REWRITE,
} from './first-party-proxies';

export type AgentInstallMode = 'standard' | 'first-party';

export interface AgentPromptPolicy {
  scriptBlocked?: boolean;
  connectBlocked?: boolean;
  strictDynamic?: boolean;
  suggestedHeaders?: string[];
}

export interface UniversalAgentPromptOptions {
  websiteId: string;
  websiteUrl?: string;
  domain?: string | null;
  hostUrl?: string | null;
  detectedHostId?: InstallHostId | null;
  detectedHostLabel?: string | null;
  mode?: AgentInstallMode;
  policy?: AgentPromptPolicy;
  crossDomainDomains?: string[];
}

const FIRST_PARTY_PATH = '/_tartly';

function normalizeOrigin(value?: string | null) {
  return (value || BRAND.url).replace(/\/$/, '');
}

function inferHostId(label?: string | null): InstallHostId | null {
  const value = (label || '').toLowerCase();

  if (value.includes('next')) return 'nextjs';
  if (value.includes('vercel')) return 'vercel';
  if (value.includes('netlify')) return 'netlify';
  if (value.includes('cloudflare')) return 'cloudflare';
  if (value.includes('shopify')) return 'shopify';
  if (value.includes('wordpress')) return 'wordpress';

  return null;
}

function crossDomainAttribute(crossDomainDomains?: string[]) {
  return crossDomainDomains?.length
    ? ` data-cross-domain-domains="${crossDomainDomains.join(',')}"`
    : '';
}

function standardAttributes(origin: string, websiteId: string, crossDomainDomains?: string[]) {
  return `defer src="${origin}/script.js" data-website-id="${websiteId}"${crossDomainAttribute(
    crossDomainDomains,
  )}`;
}

function firstPartyAttributes(websiteId: string, crossDomainDomains?: string[]) {
  return `defer src="${FIRST_PARTY_PATH}/script.js" data-host-url="${FIRST_PARTY_PATH}" data-website-id="${websiteId}"${crossDomainAttribute(
    crossDomainDomains,
  )}`;
}

function hostProxySection(hostId: InstallHostId | null, origin: string) {
  if (hostId === 'vercel') {
    const proxy = VERCEL_FIRST_PARTY_PROXY.replaceAll('https://tartly.in', origin);

    return {
      title: '### Vercel (non-Next.js)',
      steps: [
        '1. Create `api/tartly/[...path].ts` and paste the function below.',
        '2. Merge the rewrite into `vercel.json`:',
      ],
      code: proxy,
      extra:
        '3. Add the first-party snippet to the shared HTML entry point or layout, then deploy.',
      extraCode: VERCEL_FIRST_PARTY_REWRITE,
    };
  }

  if (hostId === 'netlify') {
    return {
      title: '### Netlify',
      steps: [
        '1. Create `netlify/edge-functions/tartly.ts` and paste the edge function below.',
        '2. Netlify picks up the `/_tartly/*` path config on deploy.',
      ],
      code: NETLIFY_FIRST_PARTY_PROXY.replaceAll('https://tartly.in', origin),
      extra:
        '3. Add the first-party snippet to the shared HTML entry point or layout, then deploy.',
      extraCode: null,
    };
  }

  if (hostId === 'cloudflare') {
    return {
      title: '### Cloudflare Pages',
      steps: [
        '1. Create `functions/_tartly/[[path]].ts` and paste the Pages Function below.',
        '2. Cloudflare Pages serves the function at `/_tartly/*` on the next deploy.',
      ],
      code: CLOUDFLARE_FIRST_PARTY_PROXY.replaceAll('https://tartly.in', origin),
      extra:
        '3. Add the first-party snippet to the shared HTML entry point or layout, then deploy.',
      extraCode: null,
    };
  }

  return null;
}

/**
 * A stack-agnostic install brief for a coding agent.
 *
 * The brief is deliberately self-contained: it carries the website ID, both
 * snippet modes, the host-specific proxy code, the framework decision table,
 * the Next.js failure modes, and the verification checklist. An agent with no
 * network access can still complete the install and prove it worked.
 */
export function buildUniversalAgentPrompt(options: UniversalAgentPromptOptions) {
  const origin = normalizeOrigin(options.hostUrl);
  const hostId = options.detectedHostId ?? inferHostId(options.detectedHostLabel);
  const hostLabel = options.detectedHostLabel || 'Unknown - detect it from the repository';
  const site = options.websiteUrl || (options.domain ? `https://${options.domain}` : 'the site');
  const policyBlocked = Boolean(
    options.policy?.scriptBlocked ||
      options.policy?.connectBlocked ||
      options.policy?.strictDynamic,
  );
  const hostProxy = hostProxySection(hostId, origin);
  const preferredMode: AgentInstallMode =
    options.mode ??
    (hostId === 'nextjs' || hostProxy || policyBlocked ? 'first-party' : 'standard');
  const canProxy = hostId === 'nextjs' || Boolean(hostProxy);
  const standard = standardAttributes(origin, options.websiteId, options.crossDomainDomains);
  const firstParty = firstPartyAttributes(options.websiteId, options.crossDomainDomains);
  const activeAttributes = preferredMode === 'first-party' && canProxy ? firstParty : standard;
  const activeSnippet = `<script ${activeAttributes}></script>`;
  const policyNote = options.policy?.suggestedHeaders?.length
    ? options.policy.suggestedHeaders.join(' | ')
    : '';

  const lines: string[] = [];
  const push = (...values: string[]) => {
    lines.push(...values);
  };

  push(
    `# Install ${BRAND.name} analytics in this repository`,
    '',
    `You are a senior full-stack engineer and web-analytics tracking specialist. Install the ${BRAND.name} tracker in this application so visitor analytics and revenue attribution work in production, on every page, including client-side route changes, without being blocked by ad blockers or a Content-Security-Policy.`,
    '',
    `Do not stop at adding a script tag. Detect the stack, install the tracker once in the shared document shell, harden it against blockers and CSP, and verify that real events reach ${BRAND.name}.`,
    '',
    '## Facts',
    '',
    `- ${BRAND.name} website ID: \`${options.websiteId}\` (public routing identifier, never a secret)`,
    `- Website: ${site}`,
    `- Tracker upstream: ${origin}`,
    `- Detected stack: ${hostLabel}`,
    `- Recommended install mode: ${
      preferredMode === 'first-party' ? 'first-party (same-origin proxy)' : 'standard hosted script'
    }`,
    `- Public docs: ${origin}/docs/install`,
    `- The proxy upstream must be the production origin (\`${BRAND.url}\`). Never use \`http://localhost:3000\` or any dev URL in a deployment; it makes every proxied request return 502.`,
    '',
    '## Non-negotiable rules',
    '',
    '1. Load the tracker exactly once per document, from the shared root layout, app shell, or HTML template that wraps every page.',
    '2. Use a classic external `<script>` tag (or the framework component that emits a real classic script). Never import the tracker into the application bundle. The tracker reads its own `data-*` attributes through `document.currentScript`; a bundled or inlined copy exits silently.',
    '3. Keep the website ID public. Do not move it into `.env`, a secret store, or server-only config.',
    `4. Do not modify, self-host, rename, inline, or wrap the ${BRAND.name} tracker. Do not reimplement its pageview logic.`,
    '5. Only one tracker tag. Do not add it per page, per route, or inside a component that remounts.',
    '6. Do not remove, weaken, or disable any Content-Security-Policy or security header.',
    '7. Do not call `window.talivia.track()` for pageviews while automatic tracking is on. The tracker already sends the initial pageview and follows `pushState`, `replaceState`, `popstate`, `hashchange`, and bfcache restores.',
    '8. Do not send a fake or test event to force the install check to pass. A real pageview is the only proof.',
    '9. Preserve the app. Do not change routing, styling, build tooling, package manager, or unrelated code.',
    '10. Do not add a dependency. The tracker is a standalone script.',
    '11. If a step is impossible, use the documented fallback and report the exact limitation. Do not silently skip it.',
    '',
    '## Step 0 - Detect the stack before editing',
    '',
    'Read the repository and record what you find:',
    '',
    '- `package.json`, the lockfile, and the framework config (`next.config.*`, `vite.config.*`, `astro.config.*`, `svelte.config.*`, `nuxt.config.*`, `angular.json`, `remix.config.*` / `react-router.config.*`, `gatsby-config.*`).',
    '- The shared document shell: `app/layout.tsx`, `src/app/layout.tsx`, `pages/_app.tsx`, `pages/_document.tsx`, `index.html`, `src/app.html`, `app/root.tsx`, `nuxt.config.*`, `src/index.html`.',
    '- Hosting and proxy config: `vercel.json`, `netlify.toml`, `wrangler.toml`, `functions/`, `output: "export"`, `basePath`, `trailingSlash`.',
    '- Existing analytics or script tags, and any Content-Security-Policy header or middleware.',
    '',
    'Use the repository package manager (read the lockfile; do not switch package managers). If the repository contains multiple apps, install in the app whose domain matches the website above and report the other apps.',
    '',
    '## Step 1 - Choose the install mode',
    '',
    'Prefer the first-party (same-origin) install whenever the app can serve a small proxy route:',
    '',
    '- It serves the tracker and its events from your own domain, so third-party script blockers generally cannot block it.',
    "- It works with `script-src 'self'` and `connect-src 'self'` without widening the policy.",
    '- It removes the two most common install failures: blocked requests and CSP errors.',
    '',
    'Use the standard hosted install only when the app has no server runtime and the host has no function or rewrite support (for example a static export on GitHub Pages or S3).',
    '',
    'The two snippets are:',
    '',
    '```html',
    '<!-- Standard -->',
    `<script ${standard}></script>`,
    '',
    '<!-- First-party -->',
    `<script ${firstParty}></script>`,
    '```',
    '',
    'Snippet to start from for this site:',
    '',
    '```html',
    activeSnippet,
    '```',
    '',
    '## Step 2 - Install using the matching recipe',
    '',
    'Pick the single recipe that matches the repository you detected. Ignore the other recipes; they are included only so this brief works for any stack. Do not apply several installs to the same page.',
    '',
    '### Next.js App Router (default: first-party)',
    '',
    "Why this exact setup: the App Router soft-navigates with `history.pushState`, which the tracker already follows. Loading it once from the root layout gives one tracker instance, one pageview per route, and no duplicate calls. The first-party route keeps the script same-origin so blockers and a strict `script-src 'self'` cannot stop it.",
    '',
    '1. Create `app/%5Ftartly/[...path]/route.ts` (or `src/app/%5Ftartly/[...path]/route.ts`). The `%5F` prefix is the URL-encoded underscore because Next.js treats `_`-prefixed folders as private and excludes them from routing.',
    '',
    '```ts',
    NEXTJS_FIRST_PARTY_PROXY.replaceAll('https://tartly.in', origin),
    '```',
    '',
    '2. Add the tracker once in the root layout (`app/layout.tsx` or `src/app/layout.tsx`):',
    '',
    '```tsx',
    "import Script from 'next/script';",
    '',
    'export default function RootLayout({ children }: { children: React.ReactNode }) {',
    '  return (',
    '    <html lang="en">',
    '      <body>',
    '        {children}',
    '        <Script',
    '          id="tartly-tracker"',
    `          src="${FIRST_PARTY_PATH}/script.js"`,
    `          data-website-id="${options.websiteId}"`,
    `          data-host-url="${FIRST_PARTY_PATH}"`,
    '          strategy="afterInteractive"',
    '        />',
    '      </body>',
    '    </html>',
    '  );',
    '}',
    '```',
    '',
    '3. `afterInteractive` is the correct strategy for analytics. Do not use `beforeInteractive` (it blocks parsing) or `lazyOnload` (it misses early exits).',
    '4. Keep the `<Script>` in the root layout only. Do not add it to a nested layout, a page, a client component that remounts, or a route group that is not always mounted.',
    '5. Do not add a `usePathname` effect that calls `window.talivia.track()`. Next.js route changes use `history.pushState`, which the tracker already follows. Adding one causes duplicate pageviews.',
    '6. If the app uses `output: "export"` or otherwise has no server runtime, do not add the route handler. Use the host-level proxy below when the host supports it; otherwise use the standard snippet and report the blocker/CSP caveat.',
    '7. If a `basePath` is configured, use the same prefixed path in the proxy route and the snippet. Do not mix `/basePath/_tartly` with `/_tartly`.',
    '',
    '### Next.js Pages Router',
    '',
    '1. Create `pages/api/tartly/[...path].ts` and paste the Node proxy below. Add `export const config = { api: { bodyParser: false } };` so the handler can read the raw stream.',
    '',
    '```ts',
    VERCEL_FIRST_PARTY_PROXY.replaceAll('https://tartly.in', origin),
    '',
    'export const config = { api: { bodyParser: false } };',
    '```',
    '',
    '2. Add the rewrite to `next.config.js` / `next.config.ts`. Merge it with any existing rewrites:',
    '',
    '```js',
    'async rewrites() {',
    "  return [{ source: '/_tartly/:path*', destination: '/api/tartly/:path*' }];",
    '}',
    '```',
    '',
    '3. Add the tracker once in `pages/_app.tsx` after `<Component {...pageProps} />` using `next/script`, or add the first-party script tag to `pages/_document.tsx` inside `<Head>`.',
    '4. Do not add the tracker per page. `_app.tsx` wraps every page.',
    '',
    '### React (Vite, CRA, or a custom SPA)',
    '',
    '1. Open `index.html` in the project root (or the HTML entry point your build uses).',
    '2. Add the snippet inside `<head>`, before the module script that mounts React.',
    '3. Do not import the tracker in `main.tsx` or a component. Do not add it per route.',
    '4. React Router and similar routers use the History API, so pageviews are tracked automatically.',
    '',
    '### Vite (Vue, Svelte, vanilla)',
    '',
    '1. Open `index.html` in the project root.',
    '2. Add the snippet inside `<head>`. Vite leaves an external script tag in place.',
    '3. Do not import it from a module.',
    '',
    '### Astro',
    '',
    '1. Open the shared layout (`src/layouts/Layout.astro` or equivalent).',
    '2. Add the snippet to `<head>` with the `is:inline` directive. Without `is:inline`, Astro may process or bundle the script and `document.currentScript` becomes null.',
    '',
    '```astro',
    '<html lang="en">',
    '  <head>',
    `    <script is:inline ${activeAttributes}></script>`,
    '  </head>',
    '  <body>',
    '    <slot />',
    '  </body>',
    '</html>',
    '```',
    '',
    '### Remix / React Router 7 (framework mode)',
    '',
    '1. Open `app/root.tsx`.',
    '2. Add the snippet after `<Outlet />` inside `<body>`. The root route is the shared document shell.',
    '',
    '```tsx',
    'export default function App() {',
    '  return (',
    '    <html lang="en">',
    '      <body>',
    '        <Outlet />',
    `        ${activeSnippet}`,
    '      </body>',
    '    </html>',
    '  );',
    '}',
    '```',
    '',
    '### SvelteKit',
    '',
    '1. Open `src/app.html`.',
    '2. Add the snippet inside `<head>`, before or after `%sveltekit.head%`. Do not add it to `+layout.svelte`, which can remount.',
    '',
    '### Nuxt',
    '',
    '1. Open `nuxt.config.ts`.',
    '2. Add the script to `app.head.script` so it is injected once into the shared head:',
    '',
    '```ts',
    'export default defineNuxtConfig({',
    '  app: {',
    '    head: {',
    '      script: [',
    '        {',
    `          src: '${
      preferredMode === 'first-party' && canProxy
        ? `${FIRST_PARTY_PATH}/script.js`
        : `${origin}/script.js`
    }',`,
    '          defer: true,',
    `          'data-website-id': '${options.websiteId}',`,
    ...(preferredMode === 'first-party' && canProxy
      ? [`          'data-host-url': '${FIRST_PARTY_PATH}',`]
      : []),
    '        },',
    '      ],',
    '    },',
    '  },',
    '});',
    '```',
    '',
    '### Angular',
    '',
    '1. Open `src/index.html`.',
    '2. Add the snippet inside `<head>`.',
    '',
    '### Static site generators (Hugo, Jekyll, Eleventy, Gatsby)',
    '',
    '1. Find the base layout or shared head partial (`layouts/_default/baseof.html`, `_layouts/default.html`, `_includes/base.njk`, `src/components/Seo.tsx`, and so on).',
    '2. Add the snippet inside `<head>`.',
    '3. If each page has its own template, add it to the shared include, not to every page.',
    '',
    '### Server-rendered templates (Django, Flask, Rails, Laravel, PHP)',
    '',
    '1. Find the shared base template (`templates/base.html`, `app/views/layouts/application.html.erb`, `resources/views/layouts/app.blade.php`, or the common header include).',
    '2. Add the snippet inside `<head>`.',
    '3. Do not add it to individual views.',
    '',
    '### Shopify',
    '',
    '1. Open `layout/theme.liquid`.',
    '2. Add the snippet before `</head>` (or before `</body>`).',
    '3. Shopify checkout runs on a separate domain. The storefront tracker measures storefront visits; do not add it to checkout templates unless the plan supports that.',
    '',
    '### WordPress',
    '',
    '1. Prefer a small mu-plugin so the tag survives theme updates. Create `wp-content/mu-plugins/tartly.php`:',
    '',
    '```php',
    '<?php',
    "add_action('wp_head', function () {",
    '  ?>',
    `  ${activeSnippet}`,
    '  <?php',
    '}, 5);',
    '```',
    '',
    '2. If the site uses a child theme, you may instead add the snippet to `header.php` before `</head>`. Do not edit the parent theme directly.',
    '',
    '### Website builders (Webflow, Framer, Wix, Squarespace)',
    '',
    '1. Use the global custom-code setting, not a per-page block:',
    '   - Webflow: Project Settings -> Custom Code -> Head Code.',
    '   - Framer: Site Settings -> General -> Custom Code -> Head.',
    '   - Wix: Settings -> Custom Code -> Add Code -> Head.',
    '   - Squarespace: Settings -> Advanced -> Code Injection -> Header.',
    '2. Publish the site and open it in a normal browser profile.',
    '',
    '### Unknown framework or custom server',
    '',
    '1. Find the single shared HTML shell that wraps every page.',
    '2. Add the snippet inside `<head>` or before `</body>`.',
    '3. If there are separate shells for marketing and the app, add the tag to each shell.',
    '4. If there is no shared shell, add it to the most common layout and report the pages that are not covered.',
    '',
  );

  if (hostProxy) {
    push(
      `## Step 3 - Host-level proxy for ${hostProxy.title.replace('### ', '')}`,
      '',
      ...hostProxy.steps,
      '',
      '```ts',
      hostProxy.code,
      '```',
      '',
      ...(hostProxy.extraCode ? ['```json', hostProxy.extraCode, '```', ''] : []),
      hostProxy.extra,
      '',
    );
  }

  push(
    `## Step ${hostProxy ? 4 : 3} - Next.js failure modes and the exact fix`,
    '',
    '| Symptom | Cause | Fix |',
    '| --- | --- | --- |',
    '| `window.talivia` is undefined | The tracker was imported or bundled, so `document.currentScript` is null | Use an external classic script tag or `next/script` in the root layout; never `import` it |',
    '| Only the first pageview is counted | The tag was added per page, or a custom router bypasses the History API | Keep one tag in the root layout; if the router truly bypasses history, use the fallback below |',
    '| Duplicate pageviews | A manual `window.talivia.track()` runs on navigation | Remove it; automatic tracking is already on |',
    '| CSP error in the console | `script-src` or `connect-src` does not allow the tracker origin | Use the first-party route; add a nonce only if the policy requires one |',
    '| Request blocked | A browser extension blocks third-party analytics | Use the first-party route |',
    '| `/_tartly/script.js` returns 404 | The route file path is wrong | Use `app/%5Ftartly/[...path]/route.ts` (note the `%5F`) |',
    '| Build fails after adding the route | The app is a static export | Remove the route handler; use the host proxy or the standard snippet |',
    '| Events go to the wrong origin | `data-host-url` is missing or wrong | Set `data-host-url="/_tartly"` in first-party mode |',
    '| Events are rejected | Wrong website ID or blocked hostname | Compare the ID; check `data-domains` and the website domain |',
    '| `/_tartly/script.js` returns 502 ("Upstream unavailable") | The proxy upstream is unreachable, most often because `TARTLY_ORIGIN` is still `http://localhost:3000` (a dev value) in a production deployment | Set `TARTLY_ORIGIN` to the production origin in the deployment environment and redeploy; never ship a localhost upstream |',
    '| `POST /_tartly/api/send` returns 400 "Website not found." | The website ID is not registered on this instance (for example it was created only in local dev) | Register the site, copy the production website ID into the snippet, redeploy; do not reuse a local-only ID in production |',
    '',
    '### Fallback for a router that bypasses the History API',
    '',
    'Only use this for a custom router that does not call `pushState` or `replaceState`. Do not use it with Next.js, React Router, Vue Router, SvelteKit, Nuxt, or Angular, because they already use the History API and this would double-count pageviews.',
    '',
    '1. Add `data-auto-track="false"` to the tracker tag.',
    '2. Call `window.talivia.track()` exactly once per committed pathname change, for example in a `usePathname` effect:',
    '',
    '```tsx',
    "'use client';",
    '',
    "import { usePathname } from 'next/navigation';",
    "import { useEffect } from 'react';",
    '',
    `export function ${BRAND.name}RouteTracker() {`,
    '  const pathname = usePathname();',
    '',
    '  useEffect(() => {',
    '    window.talivia?.track();',
    '  }, [pathname]);',
    '',
    '  return null;',
    '}',
    '```',
    '',
    '3. The initial pageview must still be sent once. Do not call `track()` twice for the first render.',
    '',
  );

  push(
    `## Step ${hostProxy ? 5 : 4} - Content-Security-Policy and blockers`,
    '',
    `- A policy that allows only \`'self'\` blocks the standard hosted script. Do not add the ${BRAND.name} origin to the policy and do not weaken it. Use the first-party route.`,
    "- If `script-src` uses a nonce or `'strict-dynamic'`, the external tracker tag still needs the request nonce. Pass the exact request nonce to the tag (for example `nonce={nonce}` on `next/script`). Do not hardcode a nonce and do not add `'unsafe-inline'`.",
    '- `connect-src` must allow the event endpoint. In first-party mode it is same-origin; in standard mode it must include the tracker origin.',
    '- Ad blockers may suppress analytics requests. The first-party route removes the third-party origin and is the supported fix. Do not rename the script path to evade blockers.',
    policyNote
      ? `- The preflight check suggested this header, for reference only: ${policyNote}. Do not apply it yourself.`
      : '- If the browser console shows a CSP error, switch to the first-party route instead of editing the policy.',
    '',
  );

  push(
    `## Step ${hostProxy ? 6 : 5} - Revenue handoff`,
    '',
    'The tracker already decorates hosted payment links with the analytics session so revenue can be attributed:',
    '',
    '- Stripe Payment Links on `buy.stripe.com` get `client_reference_id`.',
    `- Dodo checkout links on \`checkout.dodopayments.com/buy/*\` get the ${BRAND.name} session metadata.`,
    `- Lemon Squeezy checkout links get the ${BRAND.name} session metadata.`,
    '',
    'Keep those links as real `<a href="...">` anchors. The tracker decorates them on click and pointer-down. If checkout is created programmatically instead, read `window.talivia.getSessionId()` and pass it as the provider field the tracker documents (`client_reference_id` for Stripe, the provider metadata field for Dodo and Lemon Squeezy). Do not invent a field name; check the provider adapter in the repository.',
    '',
    'If the app already has a real success boundary (signup completed, checkout success, trial started), you may add one named event there:',
    '',
    '```js',
    "window.talivia?.track('signup-completed', { plan: 'pro' });",
    '```',
    '',
    'Add it once per success, never in a render loop or a polling effect. Do not send emails, names, or other personal data.',
    '',
  );

  push(
    `## Step ${hostProxy ? 7 : 6} - Verify, do not assume`,
    '',
    '1. Run the production build with the repository package manager.',
    '2. Start the production server (`next start`, `vite preview`, `astro preview`, or the repository equivalent).',
    '3. Open the site in a normal browser profile. Disable extensions for the first check, then repeat with extensions enabled.',
    '4. In the browser network panel, confirm:',
    `   - the tracker request (\`GET ${FIRST_PARTY_PATH}/script.js\` or \`GET ${origin}/script.js\`) returns 200 with JavaScript content (not 502 or HTML);`,
    `   - the collector request (\`POST ${FIRST_PARTY_PATH}/api/send\` or \`POST ${origin}/api/send\`) returns 200 with a JSON body (not 400 "Website not found.");`,
    '   - the response is the tracker, not an HTML 404 page.',
    '5. In the browser console, confirm:',
    '',
    '```js',
    "typeof window.talivia;        // 'object'",
    "typeof window.talivia.track;  // 'function'",
    '```',
    '',
    '6. Navigate with a client-side link (not a full reload) and confirm another `POST .../api/send`. The document must not reload.',
    '7. If the app is Next.js, confirm the route handler is hit in the server logs and the proxied response is the tracker.',
    '8. Report the exact requests, status codes, and console output. If anything fails, use the failure table above and report the exact error.',
    '',
    `The human then presses "Check now" in ${BRAND.name} onboarding or Settings. The agent cannot mark the install as complete, and a build passing is not proof. Do not fake an event.`,
    '',
  );

  push(
    `## Step ${hostProxy ? 8 : 7} - Report`,
    '',
    'Return a short report with:',
    '',
    '- The detected stack and the shared file you edited.',
    '- The install mode and why.',
    '- The files changed.',
    '- The requests you observed and their status codes.',
    '- Whether client-side navigation produced a second event.',
    '- Any CSP, blocker, base-path, or static-export limitation, with the exact fallback used.',
    `- What the human must do next: open the site, press "Check now" in ${BRAND.name}, then connect the payment provider for revenue attribution.`,
    '',
  );

  return lines.join('\n');
}

export { FIRST_PARTY_PATH };
