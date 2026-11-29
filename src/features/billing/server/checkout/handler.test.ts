import { beforeEach, expect, test, vi } from 'vitest';
import type { BillingConfig, BillingProduct } from '@/features/billing/server/provider';
import { findBillingProduct, getBillingConfig } from '@/features/billing/server/provider';
import { getDodoBillingProvider } from '@/features/billing/server/providers/dodo';
import { consumeRateLimit } from '@/lib/rate-limit';
import { parseRequest } from '@/lib/request';
import { requireWorkspaceAccess } from '@/lib/workspace-auth';
import { recordAuditEvent } from '@/queries/prisma';
import { POST } from './handler';

vi.mock('@/lib/request', () => ({ parseRequest: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({
  consumeRateLimit: vi.fn(),
  rateLimitKey: (...parts: string[]) => parts.join(':'),
}));
vi.mock('@/lib/workspace-auth', () => ({ requireWorkspaceAccess: vi.fn() }));
vi.mock('@/queries/prisma', () => ({ recordAuditEvent: vi.fn() }));
vi.mock('@/features/billing/server/provider', () => ({
  getBillingConfig: vi.fn(),
  findBillingProduct: vi.fn(),
}));
vi.mock('@/features/billing/server/providers/dodo', () => ({
  getDodoBillingProvider: vi.fn(),
}));

const mocks = vi.hoisted(() => ({
  platformSubscription: { findUnique: vi.fn(), upsert: vi.fn() },
  workspaceAddOn: { findUnique: vi.fn() },
  billingCustomer: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
}));

vi.mock('@/lib/prisma', () => ({
  default: {
    client: {
      platformSubscription: mocks.platformSubscription,
      workspaceAddOn: mocks.workspaceAddOn,
      billingCustomer: mocks.billingCustomer,
      user: mocks.user,
    },
  },
}));

const config: BillingConfig = {
  providerName: 'dodo',
  environment: 'test_mode',
  apiKey: 'key',
  webhookSecret: 'secret',
  products: [
    { kind: 'plan', planId: 'solo', productId: 'pdt_solo' },
    { kind: 'plan', planId: 'studio', productId: 'pdt_studio' },
    {
      kind: 'upgrade',
      fromPlanId: 'solo',
      toPlanId: 'studio',
      productId: 'pdt_solo_studio',
    },
    { kind: 'addon', addOnId: 'events_250k', productId: 'pdt_events_250k' },
  ],
};

const createCheckout = vi.fn();
const request = () =>
  new Request('https://app.example.com/api/billing/checkout', { method: 'POST' });

function setBody(body: unknown) {
  vi.mocked(parseRequest).mockResolvedValue({
    auth: { user: { id: 'user-1' } },
    body,
  } as any);
}

function setProduct(product: BillingProduct | null) {
  vi.mocked(findBillingProduct).mockReturnValue(product);
}

const paidSubscription = {
  lifecycleStatus: 'LIFETIME',
  planId: 'solo',
  paymentConfirmedAt: new Date('2026-11-01T00:00:00.000Z'),
};

beforeEach(() => {
  vi.resetAllMocks();
  setBody({ workspaceId: 'workspace-1', purchase: { kind: 'plan', planId: 'solo' } });
  vi.mocked(consumeRateLimit).mockResolvedValue({
    allowed: true,
    limit: 20,
    remaining: 19,
    retryAfterSeconds: 0,
  });
  vi.mocked(requireWorkspaceAccess).mockResolvedValue({ role: 'OWNER' } as any);
  vi.mocked(getBillingConfig).mockReturnValue(config);
  setProduct({ kind: 'plan', planId: 'solo', productId: 'pdt_solo' });
  vi.mocked(getDodoBillingProvider).mockReturnValue({ createCheckout } as any);
  createCheckout.mockResolvedValue({ url: 'https://checkout.example.com', sessionId: 'cs_1' });
  mocks.platformSubscription.findUnique.mockResolvedValue(null);
  mocks.workspaceAddOn.findUnique.mockResolvedValue(null);
  mocks.billingCustomer.findUnique.mockResolvedValue(null);
  mocks.user.findUnique.mockResolvedValue({
    username: 'owner@example.com',
    displayName: 'Owner',
  });
});

test('rejects a non-owner before contacting the provider', async () => {
  vi.mocked(requireWorkspaceAccess).mockResolvedValue(null);

  const response = await POST(request());

  expect(response.status).toBe(403);
  expect(createCheckout).not.toHaveBeenCalled();
});

test('returns a checkout URL for a lifetime plan without activating it', async () => {
  const response = await POST(request());
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body).toEqual({ url: 'https://checkout.example.com', sessionId: 'cs_1' });
  expect(createCheckout).toHaveBeenCalledWith({
    workspaceId: 'workspace-1',
    purchase: { kind: 'plan', planId: 'solo' },
    productId: 'pdt_solo',
    customer: { providerCustomerId: undefined, email: 'owner@example.com', name: 'Owner' },
    successUrl:
      'https://app.example.com/app?checkout=success&returnUrl=%2Fapp%2Fsettings%2Fbilling',
    cancelUrl:
      'https://app.example.com/app?checkout=cancelled&returnUrl=%2Fapp%2Fsettings%2Fbilling',
  });
  expect(mocks.platformSubscription.upsert).not.toHaveBeenCalled();
  expect(recordAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      eventType: 'billing.checkout.created',
      metadata: expect.objectContaining({ purchaseKind: 'plan', purchase: 'solo' }),
    }),
  );
});

test('reports an unconfigured provider as 503', async () => {
  vi.mocked(getBillingConfig).mockReturnValue(null);

  const response = await POST(request());

  expect(response.status).toBe(503);
  expect(createCheckout).not.toHaveBeenCalled();
});

test('refuses a purchase with no exact configured product', async () => {
  setBody({ workspaceId: 'workspace-1', purchase: { kind: 'addon', addOnId: 'events_500k' } });
  setProduct(null);

  const response = await POST(request());
  const body = await response.json();

  expect(response.status).toBe(400);
  expect(body.error.code).toBe('billing-price-unavailable');
  expect(createCheckout).not.toHaveBeenCalled();
});

test('rejects an unknown add-on id before product lookup', async () => {
  setBody({ workspaceId: 'workspace-1', purchase: { kind: 'addon', addOnId: 'unknown' } });

  const response = await POST(request());
  const body = await response.json();

  expect(response.status).toBe(400);
  expect(body.error.code).toBe('billing-purchase-invalid');
  expect(findBillingProduct).not.toHaveBeenCalled();
});

test('rate limits repeated checkout session creation', async () => {
  vi.mocked(consumeRateLimit).mockResolvedValue({
    allowed: false,
    limit: 20,
    remaining: 0,
    retryAfterSeconds: 60,
  });

  const response = await POST(request());

  expect(response.status).toBe(429);
  expect(response.headers.get('retry-after')).toBe('60');
  expect(createCheckout).not.toHaveBeenCalled();
});

test('refuses a second lifetime plan purchase on a paid workspace', async () => {
  mocks.platformSubscription.findUnique.mockResolvedValue(paidSubscription);

  const response = await POST(request());
  const body = await response.json();

  expect(response.status).toBe(400);
  expect(body.error.code).toBe('subscription-exists');
  expect(createCheckout).not.toHaveBeenCalled();
});

test('requires a paid lifetime plan before an upgrade', async () => {
  setBody({
    workspaceId: 'workspace-1',
    purchase: { kind: 'upgrade', fromPlanId: 'solo', toPlanId: 'studio' },
  });
  setProduct({
    kind: 'upgrade',
    fromPlanId: 'solo',
    toPlanId: 'studio',
    productId: 'pdt_solo_studio',
  });

  const response = await POST(request());
  const body = await response.json();

  expect(response.status).toBe(400);
  expect(body.error.code).toBe('subscription-missing');
  expect(createCheckout).not.toHaveBeenCalled();
});

test('rejects an upgrade from a tier the workspace does not own', async () => {
  setBody({
    workspaceId: 'workspace-1',
    purchase: { kind: 'upgrade', fromPlanId: 'studio', toPlanId: 'agency' },
  });
  mocks.platformSubscription.findUnique.mockResolvedValue({
    ...paidSubscription,
    planId: 'solo',
  });

  const response = await POST(request());
  const body = await response.json();

  expect(response.status).toBe(400);
  expect(body.error.code).toBe('upgrade-invalid');
  expect(createCheckout).not.toHaveBeenCalled();
});

test('creates a valid tier upgrade checkout with the exact product', async () => {
  const purchase = { kind: 'upgrade', fromPlanId: 'solo', toPlanId: 'studio' } as const;
  setBody({ workspaceId: 'workspace-1', purchase });
  setProduct({
    kind: 'upgrade',
    fromPlanId: 'solo',
    toPlanId: 'studio',
    productId: 'pdt_solo_studio',
  });
  mocks.platformSubscription.findUnique.mockResolvedValue(paidSubscription);

  const response = await POST(request());

  expect(response.status).toBe(200);
  expect(createCheckout).toHaveBeenCalledWith(
    expect.objectContaining({ purchase, productId: 'pdt_solo_studio' }),
  );
});

test('requires a paid lifetime plan before buying an add-on', async () => {
  setBody({ workspaceId: 'workspace-1', purchase: { kind: 'addon', addOnId: 'events_250k' } });
  setProduct({ kind: 'addon', addOnId: 'events_250k', productId: 'pdt_events_250k' });

  const response = await POST(request());
  const body = await response.json();

  expect(response.status).toBe(400);
  expect(body.error.code).toBe('subscription-missing');
  expect(createCheckout).not.toHaveBeenCalled();
});

test('refuses an add-on that is already active', async () => {
  setBody({ workspaceId: 'workspace-1', purchase: { kind: 'addon', addOnId: 'events_250k' } });
  setProduct({ kind: 'addon', addOnId: 'events_250k', productId: 'pdt_events_250k' });
  mocks.platformSubscription.findUnique.mockResolvedValue(paidSubscription);
  mocks.workspaceAddOn.findUnique.mockResolvedValue({ status: 'active' });

  const response = await POST(request());
  const body = await response.json();

  expect(response.status).toBe(400);
  expect(body.error.code).toBe('addon-already-active');
  expect(createCheckout).not.toHaveBeenCalled();
});

test('creates an add-on checkout scoped to the workspace and exact product', async () => {
  const purchase = { kind: 'addon', addOnId: 'events_250k' } as const;
  setBody({ workspaceId: 'workspace-1', purchase });
  setProduct({ kind: 'addon', addOnId: 'events_250k', productId: 'pdt_events_250k' });
  mocks.platformSubscription.findUnique.mockResolvedValue(paidSubscription);
  mocks.billingCustomer.findUnique.mockResolvedValue({ providerCustomerId: 'cus_1' });

  const response = await POST(request());

  expect(response.status).toBe(200);
  expect(mocks.workspaceAddOn.findUnique).toHaveBeenCalledWith({
    where: { workspaceId_addOnId: { workspaceId: 'workspace-1', addOnId: 'events_250k' } },
    select: { status: true },
  });
  expect(createCheckout).toHaveBeenCalledWith(
    expect.objectContaining({
      purchase,
      productId: 'pdt_events_250k',
      customer: expect.objectContaining({ providerCustomerId: 'cus_1' }),
    }),
  );
});

test('requires an account email before checkout', async () => {
  mocks.user.findUnique.mockResolvedValue({ username: null, displayName: null });

  const response = await POST(request());
  const body = await response.json();

  expect(response.status).toBe(400);
  expect(body.error.code).toBe('billing-email-required');
  expect(createCheckout).not.toHaveBeenCalled();
});
