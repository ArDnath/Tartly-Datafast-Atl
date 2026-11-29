import { beforeEach, expect, test, vi } from 'vitest';
import type { BillingConfig } from '@/features/billing/server/provider';
import { getBillingConfig } from '@/features/billing/server/provider';
import prisma from '@/lib/prisma';
import { getWorkspaceBillingAccess } from './service';

vi.mock('@/lib/prisma', () => ({
  default: {
    client: {
      workspace: { findFirst: vi.fn() },
    },
  },
}));

vi.mock('@/features/billing/server/provider', () => ({
  getBillingConfig: vi.fn(),
}));

const now = new Date('2026-11-12T12:00:00.000Z');

const config: BillingConfig = {
  providerName: 'dodo',
  environment: 'test_mode',
  apiKey: 'key',
  webhookSecret: 'secret',
  products: [
    { kind: 'plan', planId: 'solo', productId: 'pdt_solo' },
    { kind: 'plan', planId: 'studio', productId: 'pdt_studio' },
    { kind: 'plan', planId: 'agency', productId: 'pdt_agency' },
    {
      kind: 'upgrade',
      fromPlanId: 'solo',
      toPlanId: 'studio',
      productId: 'pdt_solo_studio',
    },
    { kind: 'addon', addOnId: 'events_250k', productId: 'pdt_events_250k' },
  ],
};

const addOn = {
  addOnId: 'events_250k',
  status: 'active',
  amountCents: 1900,
  currency: 'USD',
  purchasedAt: new Date('2026-11-06T00:00:00.000Z'),
  cancelledAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getBillingConfig).mockReturnValue(config);
});

test('a confirmed lifetime subscription is paid and carries active add-ons', async () => {
  vi.mocked(prisma.client.workspace.findFirst as any).mockResolvedValue({
    id: 'workspace-1',
    planId: 'studio',
    subscriptionStatus: 'LIFETIME',
    platformSubscription: {
      planId: 'studio',
      interval: 'lifetime',
      lifecycleStatus: 'LIFETIME',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
      paymentConfirmedAt: new Date('2026-11-01T00:00:00.000Z'),
      pastDueEndsAt: null,
    },
    addOns: [addOn],
  });

  const access = await getWorkspaceBillingAccess('workspace-1', now);

  expect(access).toMatchObject({
    workspaceId: 'workspace-1',
    planId: 'studio',
    subscriptionStatus: 'LIFETIME',
    configured: true,
    paid: true,
    requiresPayment: false,
    subscription: {
      planId: 'studio',
      interval: 'lifetime',
      lifecycleStatus: 'LIFETIME',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
    },
    addOns: [
      {
        addOnId: 'events_250k',
        status: 'active',
        active: true,
        amountCents: 1900,
        currency: 'USD',
        purchasedAt: '2026-11-06T00:00:00.000Z',
        cancelledAt: null,
      },
    ],
  });
  expect(access?.subscription).not.toHaveProperty('trafficTierIndex');
  expect(access?.availableProducts).toEqual([
    { kind: 'plan', planId: 'solo' },
    { kind: 'plan', planId: 'studio' },
    { kind: 'plan', planId: 'agency' },
    { kind: 'upgrade', fromPlanId: 'solo', toPlanId: 'studio' },
    { kind: 'addon', addOnId: 'events_250k' },
  ]);
});

test('an unpaid workspace requires payment and advertises the configured purchases', async () => {
  vi.mocked(prisma.client.workspace.findFirst as any).mockResolvedValue({
    id: 'workspace-1',
    planId: 'solo',
    subscriptionStatus: 'incomplete',
    platformSubscription: null,
    addOns: [],
  });

  const access = await getWorkspaceBillingAccess('workspace-1', now);

  expect(access).toMatchObject({
    workspaceId: 'workspace-1',
    paid: false,
    requiresPayment: true,
    configured: true,
    subscription: null,
    addOns: [],
  });
  expect(access?.availableProducts).toEqual([
    { kind: 'plan', planId: 'solo' },
    { kind: 'plan', planId: 'studio' },
    { kind: 'plan', planId: 'agency' },
    { kind: 'upgrade', fromPlanId: 'solo', toPlanId: 'studio' },
    { kind: 'addon', addOnId: 'events_250k' },
  ]);
});

test('an unconfirmed subscription does not grant paid access', async () => {
  vi.mocked(prisma.client.workspace.findFirst as any).mockResolvedValue({
    id: 'workspace-1',
    planId: 'studio',
    subscriptionStatus: 'active',
    platformSubscription: {
      planId: 'studio',
      interval: 'lifetime',
      lifecycleStatus: 'INCOMPLETE',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
      paymentConfirmedAt: null,
      pastDueEndsAt: null,
    },
    addOns: [],
  });

  const access = await getWorkspaceBillingAccess('workspace-1', now);

  expect(access).toMatchObject({ paid: false, requiresPayment: true });
  expect(access?.subscription).toMatchObject({ lifecycleStatus: 'INCOMPLETE' });
});

test('unknown add-on ids never reach the client access shape', async () => {
  vi.mocked(prisma.client.workspace.findFirst as any).mockResolvedValue({
    id: 'workspace-1',
    planId: 'studio',
    subscriptionStatus: 'LIFETIME',
    platformSubscription: {
      planId: 'studio',
      interval: 'lifetime',
      lifecycleStatus: 'LIFETIME',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
      paymentConfirmedAt: new Date('2026-11-01T00:00:00.000Z'),
      pastDueEndsAt: null,
    },
    addOns: [{ ...addOn, addOnId: 'legacy_tier' }],
  });

  const access = await getWorkspaceBillingAccess('workspace-1', now);

  expect(access?.addOns).toEqual([]);
});

test('a missing or suspended workspace has no access record', async () => {
  vi.mocked(prisma.client.workspace.findFirst as any).mockResolvedValue(null);

  await expect(getWorkspaceBillingAccess('workspace-1', now)).resolves.toBeNull();
});
