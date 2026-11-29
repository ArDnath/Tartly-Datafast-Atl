import { beforeEach, expect, test, vi } from 'vitest';
import { getPlan, SETUP_MEMBERS, SETUP_WEBSITES } from '@/lib/plans';
import prisma from '@/lib/prisma';
import {
  entitlementsHaveFeature,
  getMemberLimit,
  getWebsiteLimit,
  getWorkspaceEntitlements,
} from './entitlements';

vi.mock('@/lib/prisma', () => ({
  default: {
    client: {
      workspace: { findFirst: vi.fn() },
    },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

test('a suspended workspace has no entitlements', async () => {
  // The query itself filters suspended_at; a suspended row therefore resolves
  // to null and the collector rejects before any write.
  vi.mocked(prisma.client.workspace.findFirst as any).mockResolvedValue(null);

  await expect(getWorkspaceEntitlements('workspace-1')).resolves.toBeNull();
  expect(prisma.client.workspace.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: 'workspace-1', deletedAt: null, suspendedAt: null },
    }),
  );
});

test('a confirmed lifetime subscription is paid and includes active add-ons', async () => {
  vi.mocked(prisma.client.workspace.findFirst as any).mockResolvedValue({
    id: 'workspace-1',
    planId: 'solo',
    subscriptionStatus: 'INCOMPLETE',
    platformSubscription: {
      planId: 'studio',
      lifecycleStatus: 'LIFETIME',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
      paymentConfirmedAt: new Date('2026-11-01T00:00:00.000Z'),
      pastDueEndsAt: null,
    },
    addOns: [{ addOnId: 'events_250k' }],
  } as any);

  const entitlements = await getWorkspaceEntitlements('workspace-1');

  expect(entitlements).toMatchObject({
    workspaceId: 'workspace-1',
    planId: 'studio',
    addOnIds: ['events_250k'],
    subscriptionStatus: 'LIFETIME',
    active: true,
    setup: false,
  });
  // Studio's 250k allowance plus the purchased +250k events add-on.
  expect(entitlements?.plan?.eventsPerMonth).toBe(500_000);
  expect(entitlementsHaveFeature(entitlements, 'session_replay')).toBe(true);
});

test('an authorised but unconfirmed subscription has no paid access', async () => {
  vi.mocked(prisma.client.workspace.findFirst as any).mockResolvedValue({
    id: 'workspace-1',
    planId: 'solo',
    subscriptionStatus: 'active',
    platformSubscription: {
      planId: 'solo',
      lifecycleStatus: 'INCOMPLETE',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
      paymentConfirmedAt: null,
      pastDueEndsAt: null,
    },
    addOns: [],
  } as any);

  const entitlements = await getWorkspaceEntitlements('workspace-1');

  expect(entitlements).toMatchObject({
    active: false,
    setup: true,
    subscriptionStatus: 'INCOMPLETE',
    addOnIds: [],
  });
});

test('an unpaid workspace gets onboarding allowances and ignores add-ons', async () => {
  vi.mocked(prisma.client.workspace.findFirst as any).mockResolvedValue({
    id: 'workspace-1',
    planId: 'solo',
    subscriptionStatus: 'incomplete',
    platformSubscription: null,
    addOns: [{ addOnId: 'events_1m' }],
  } as any);

  const entitlements = await getWorkspaceEntitlements('workspace-1');

  expect(entitlements).toMatchObject({ active: false, setup: true, addOnIds: [] });
  expect(entitlements?.plan?.eventsPerMonth).toBe(getPlan('solo').eventsPerMonth);
  expect(getWebsiteLimit(entitlements)).toBe(SETUP_WEBSITES);
  expect(getMemberLimit(entitlements)).toBe(SETUP_MEMBERS);
  expect(entitlementsHaveFeature(entitlements, 'revenue_attribution')).toBe(false);
});

test('a confirmed lifetime subscription overrides the workspace plan mirror', async () => {
  vi.mocked(prisma.client.workspace.findFirst as any).mockResolvedValue({
    id: 'workspace-1',
    planId: 'solo',
    subscriptionStatus: 'incomplete',
    platformSubscription: {
      planId: 'agency',
      lifecycleStatus: 'LIFETIME',
      cancelAtPeriodEnd: false,
      currentPeriodEnd: null,
      paymentConfirmedAt: new Date('2026-11-01T00:00:00.000Z'),
      pastDueEndsAt: null,
    },
    addOns: [],
  } as any);

  const entitlements = await getWorkspaceEntitlements('workspace-1');

  expect(entitlements).toMatchObject({ active: true, setup: false, planId: 'agency' });
  expect(getWebsiteLimit(entitlements)).toBe(getPlan('agency').websiteLimit);
  expect(entitlementsHaveFeature(entitlements, 'team_invitations')).toBe(true);
});
