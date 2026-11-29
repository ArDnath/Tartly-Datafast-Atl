import { beforeEach, expect, test, vi } from 'vitest';
import { getTestRouter } from '@/test/navigation';
import { render, screen, waitFor } from '@/test/render';
import { CheckoutHandoff } from './CheckoutHandoff';

const state = vi.hoisted(() => ({
  user: { id: 'user-1', onboardingRequired: false } as Record<string, unknown> | null,
  access: null as Record<string, unknown> | null,
  post: vi.fn(() => new Promise(() => {})),
}));

vi.mock('@/features/auth/hooks/useLoginQuery', () => ({
  useLoginQuery: () => ({ user: state.user, isLoading: false }),
}));

vi.mock('@/features/workspaces/hooks/useActiveWorkspace', () => ({
  useActiveWorkspace: () => ({
    workspaces: [{ id: 'workspace-1', role: 'OWNER' }],
    workspaceId: 'workspace-1',
    isLoading: false,
    save: vi.fn(),
  }),
}));

vi.mock('@/features/billing/hooks/useBillingAccessQuery', () => ({
  useBillingAccessQuery: () => ({
    data: state.access,
    isLoading: false,
    isError: false,
  }),
}));

vi.mock('@/components/hooks', async () => {
  const actual = await vi.importActual<typeof import('@/components/hooks')>('@/components/hooks');

  return { ...actual, useApi: () => ({ post: state.post }) };
});

beforeEach(() => {
  state.post.mockClear();
});

function access(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    workspaceId: 'workspace-1',
    role: 'OWNER',
    planId: null,
    configured: true,
    paid: false,
    requiresPayment: true,
    subscription: null,
    availableProducts: [{ kind: 'plan', planId: 'studio' }],
    ...overrides,
  };
}

test('sends a workspace that already owns the plan straight to the app', async () => {
  state.user = { id: 'user-1', onboardingRequired: false };
  state.access = access({
    paid: true,
    requiresPayment: false,
    subscription: { planId: 'studio', active: true, status: 'LIFETIME' },
  });

  render(<CheckoutHandoff intent={{ purchase: { kind: 'plan', planId: 'studio' } }} />, {
    route: '/checkout?plan=studio',
  });

  await waitFor(() => expect(getTestRouter().replace).toHaveBeenCalledWith('/app'));
});

test('sends a paid workspace buying a higher tier to billing settings', async () => {
  state.user = { id: 'user-1', onboardingRequired: false };
  state.access = access({
    paid: true,
    requiresPayment: false,
    subscription: { planId: 'solo', active: true, status: 'LIFETIME' },
  });

  render(
    <CheckoutHandoff
      intent={{ purchase: { kind: 'upgrade', fromPlanId: 'solo', toPlanId: 'agency' } }}
    />,
    { route: '/checkout?kind=upgrade&fromPlanId=solo&toPlanId=agency' },
  );

  await waitFor(() =>
    expect(getTestRouter().replace).toHaveBeenCalledWith('/app/settings/billing'),
  );
});

test('shows lifetime semantics for a legacy checkout link', () => {
  state.user = { id: 'user-1', onboardingRequired: false };
  state.access = access();

  render(<CheckoutHandoff intent={{ planId: 'studio', interval: 'monthly', tierIndex: 3 }} />, {
    route: '/checkout?plan=studio&interval=monthly&tier=3',
  });

  expect(screen.getByText('Studio Lifetime · Lifetime')).toBeInTheDocument();
  expect(screen.getByText('$199.00')).toBeInTheDocument();
  expect(screen.getByText(/250k events/)).toBeInTheDocument();
  expect(screen.getByText(/one-time payment/i)).toBeInTheDocument();
  expect(screen.queryByText(/yearly/i)).not.toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(state.post).toHaveBeenCalledWith('/billing/checkout', {
    workspaceId: 'workspace-1',
    purchase: { kind: 'plan', planId: 'studio' },
  });
});

test('checks out an add-on even when the lifetime plan is already paid', () => {
  state.user = { id: 'user-1', onboardingRequired: false };
  state.access = access({
    paid: true,
    requiresPayment: false,
    subscription: { planId: 'studio', active: true, status: 'LIFETIME' },
    availableProducts: [{ kind: 'addon', addOnId: 'replays_250' }],
  });

  render(<CheckoutHandoff intent={{ purchase: { kind: 'addon', addOnId: 'replays_250' } }} />, {
    route: '/checkout?kind=addon&addOnId=replays_250',
  });

  expect(screen.getByText('+250 replays / month · Add-on')).toBeInTheDocument();
  expect(screen.getByText('$15.00')).toBeInTheDocument();
  expect(screen.getByText(/billed monthly as an add-on/i)).toBeInTheDocument();
  expect(state.post).toHaveBeenCalledWith('/billing/checkout', {
    workspaceId: 'workspace-1',
    purchase: { kind: 'addon', addOnId: 'replays_250' },
  });
});
