import { expect, test, vi } from 'vitest';
import { render, screen } from '@/test/render';
import { BillingSubscriptionPanel } from './BillingSubscriptionPanel';

const state = vi.hoisted(() => ({
  get: vi.fn(() => new Promise(() => {})),
}));

vi.mock('@/components/hooks', async () => {
  const actual = await vi.importActual<typeof import('@/components/hooks')>('@/components/hooks');

  return { ...actual, useApi: () => ({ get: state.get, post: vi.fn() }) };
});

test('shows the authoritative plan price and keeps a legacy payment factual', async () => {
  state.get.mockResolvedValue({
    configured: false,
    subscription: {
      planId: 'solo',
      status: 'LIFETIME',
      active: true,
      amountCents: 799,
      currency: 'USD',
      purchasedAt: '2026-11-29T10:00:00.000Z',
    },
    addOns: [],
    invoices: [],
    availableProducts: [],
  });

  render(<BillingSubscriptionPanel workspaceId="workspace-1" role="OWNER" currentPlanId="solo" />);

  expect(await screen.findByText('Current lifetime plan')).toBeTruthy();
  expect(screen.getByText('$99.00')).toBeTruthy();
  expect(screen.getByText(/one-time plan price/)).toBeTruthy();
  expect(screen.getByText(/Your confirmed payment: \$7\.99/)).toBeTruthy();
});
