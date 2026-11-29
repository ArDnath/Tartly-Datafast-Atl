import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { TrackerStep } from './TrackerStep';

const apiGet = vi.hoisted(() => vi.fn());

vi.mock('@/components/hooks', () => ({
  useApi: () => ({ get: apiGet }),
}));

const verifyState = { installed: false, eventCount: 0, lastEventAt: null };

const nextjsPreflight = {
  reachable: true,
  checkedUrl: 'https://acme.com/',
  reason: 'ok',
  csp: {
    present: false,
    reportOnly: false,
    scriptBlocked: false,
    connectBlocked: false,
    strictDynamic: false,
    currentHeaders: [],
    suggestedHeaders: [],
  },
  host: { id: 'nextjs', label: 'Next.js', confidence: 'high' },
  firstParty: {
    basePath: '/_tartly',
    scriptUrl: 'https://acme.com/_tartly/script.js',
    installed: null,
  },
  recommendedMode: 'standard',
};

function mockApi({
  preflight = nextjsPreflight,
  verify = verifyState,
}: {
  preflight?: unknown;
  verify?: unknown;
} = {}) {
  apiGet.mockImplementation((url: string) => {
    if (String(url).endsWith('/onboarding/preflight')) {
      return Promise.resolve(preflight);
    }

    if (String(url).endsWith('/onboarding/verify')) {
      return Promise.resolve(verify);
    }

    return Promise.resolve({});
  });
}

beforeEach(() => {
  apiGet.mockReset();
  mockApi();
});

function renderStep(onContinue: () => void = () => {}) {
  return render(
    <TrackerStep website={{ id: 'website-1', domain: 'acme.com' }} onContinue={onContinue} />,
  );
}

function promptText() {
  return screen.getByLabelText('Tartly agent install prompt').textContent || '';
}

test('shows one agent prompt instead of tabs and a manual snippet', async () => {
  renderStep();

  expect(screen.getByRole('heading', { name: 'Install the tracker' })).toBeInTheDocument();
  expect(screen.getByText('Add this prompt to your agent')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Copy agent prompt' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Read the installation guide' })).toHaveAttribute(
    'href',
    '/docs/install',
  );

  for (const agent of [
    'Codex',
    'Claude Code',
    'OpenCode',
    'Cursor',
    'Windsurf',
    'GitHub Copilot',
  ]) {
    expect(screen.getByRole('img', { name: agent })).toBeInTheDocument();
  }

  expect(screen.queryByText('One prompt')).not.toBeInTheDocument();
  expect(screen.queryByText('Any framework')).not.toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: 'Script' })).not.toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: 'npm' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy snippet' })).not.toBeInTheDocument();

  await waitFor(() => {
    const text = promptText();

    expect(text).toContain('data-website-id="website-1"');
    expect(text).toContain('app/%5Ftartly/[...path]/route.ts');
    expect(text).toContain('src="/_tartly/script.js"');
    expect(text).toContain('Content-Security-Policy');
    expect(text).toContain('window.talivia');
  });
});

test('the prompt is framework-agnostic and covers the Next.js failure modes', async () => {
  renderStep();

  await waitFor(() => {
    const text = promptText();

    expect(text).toContain('Next.js Pages Router');
    expect(text).toContain('React (Vite, CRA, or a custom SPA)');
    expect(text).toContain('Astro');
    expect(text).toContain('Remix / React Router 7');
    expect(text).toContain('SvelteKit');
    expect(text).toContain('Nuxt');
    expect(text).toContain('Angular');
    expect(text).toContain('Shopify');
    expect(text).toContain('WordPress');
    expect(text).toContain('Only the first pageview is counted');
    expect(text).toContain('Duplicate pageviews');
  });
});

test('copies the agent prompt', async () => {
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, 'writeText');
  renderStep();

  await waitFor(() => expect(promptText()).toContain('app/%5Ftartly/[...path]/route.ts'));

  await user.click(screen.getByRole('button', { name: 'Copy agent prompt' }));

  expect(writeText).toHaveBeenCalledWith(expect.stringContaining('data-website-id="website-1"'));
  expect(writeText).toHaveBeenCalledWith(
    expect.stringContaining('app/%5Ftartly/[...path]/route.ts'),
  );
  expect(screen.getByText('Copied')).toBeInTheDocument();
});

test('continues after the prompt is installed, even before an event', async () => {
  const user = userEvent.setup();
  const onContinue = vi.fn();
  renderStep(onContinue);

  await user.click(screen.getByRole('button', { name: /installed the script/i }));

  expect(onContinue).toHaveBeenCalled();
});

test('polls verification and shows a quiet waiting state', async () => {
  renderStep();

  expect(screen.getByText(/Waiting for your first event/)).toBeInTheDocument();
  await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/websites/website-1/onboarding/verify'));
  await waitFor(() =>
    expect(apiGet).toHaveBeenCalledWith('/websites/website-1/onboarding/preflight'),
  );
});

test('reports a connected tracker after the first event', async () => {
  mockApi({
    verify: {
      installed: true,
      eventCount: 3,
      lastEventAt: '2026-11-26T00:00:00.000Z',
    },
  });

  renderStep();

  expect(await screen.findByText(/Ready to go/)).toBeInTheDocument();
  expect(screen.getByText(/3 events received/)).toBeInTheDocument();
});

test('falls back to the standard prompt when no host is detected', async () => {
  mockApi({
    preflight: {
      ...nextjsPreflight,
      host: { id: 'unknown', label: 'Unknown host', confidence: 'low' },
      recommendedMode: 'standard',
    },
  });

  renderStep();

  await waitFor(() => {
    expect(screen.getByText('Add this prompt to your agent')).toBeInTheDocument();
    expect(promptText()).toContain('src="http://localhost:3000/script.js"');
  });
});
