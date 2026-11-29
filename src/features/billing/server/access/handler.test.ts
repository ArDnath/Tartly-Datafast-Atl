import { beforeEach, expect, test, vi } from 'vitest';
import type { WorkspaceBillingAccess } from '@/features/billing/lib/access';
import { getWorkspaceBillingAccess } from '@/features/billing/server/access/service';
import { parseRequest } from '@/lib/request';
import { requireWorkspaceAccess } from '@/lib/workspace-auth';
import { GET } from './handler';

vi.mock('@/lib/request', () => ({ parseRequest: vi.fn() }));
vi.mock('@/lib/workspace-auth', () => ({ requireWorkspaceAccess: vi.fn() }));
vi.mock('@/features/billing/server/access/service', () => ({
  getWorkspaceBillingAccess: vi.fn(),
}));

const state: WorkspaceBillingAccess = {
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
  addOns: [],
  availableProducts: [
    { kind: 'plan', planId: 'solo' },
    { kind: 'plan', planId: 'studio' },
    { kind: 'plan', planId: 'agency' },
    { kind: 'upgrade', fromPlanId: 'studio', toPlanId: 'agency' },
    { kind: 'addon', addOnId: 'events_250k' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(parseRequest).mockResolvedValue({
    auth: { user: { id: 'user-1' } },
    query: { workspaceId: 'workspace-1' },
  } as any);
  vi.mocked(requireWorkspaceAccess).mockResolvedValue({ role: 'VIEWER' } as any);
  vi.mocked(getWorkspaceBillingAccess).mockResolvedValue(state);
});

test('returns the lifetime access state with the caller role', async () => {
  const response = await GET(
    new Request('https://app.example.com/api/billing/access?workspaceId=workspace-1'),
  );
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body).toMatchObject({ ...state, role: 'VIEWER' });
  expect(requireWorkspaceAccess).toHaveBeenCalledWith({ id: 'user-1' }, 'workspace-1', 'VIEWER');
});

test('does not leak a workspace the caller cannot access', async () => {
  vi.mocked(requireWorkspaceAccess).mockResolvedValue(null);

  const response = await GET(
    new Request('https://app.example.com/api/billing/access?workspaceId=workspace-1'),
  );

  expect(response.status).toBe(404);
  expect(getWorkspaceBillingAccess).not.toHaveBeenCalled();
});

test('returns 404 when the workspace has no billing access record', async () => {
  vi.mocked(getWorkspaceBillingAccess).mockResolvedValue(null);

  const response = await GET(
    new Request('https://app.example.com/api/billing/access?workspaceId=workspace-1'),
  );

  expect(response.status).toBe(404);
});
