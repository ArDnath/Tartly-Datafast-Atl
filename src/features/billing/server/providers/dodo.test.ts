import { expect, test, vi } from 'vitest';
import type { BillingConfig } from '@/features/billing/server/provider';
import { createDodoBillingProvider } from './dodo';

const config: BillingConfig = {
  providerName: 'dodo',
  environment: 'test_mode',
  apiKey: 'test-key',
  webhookSecret: 'test-secret',
  products: [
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

function fakeClient() {
  return {
    checkoutSessions: {
      create: vi.fn().mockResolvedValue({
        checkout_url: 'https://checkout.example.com/session',
        session_id: 'cks_1',
      }),
    },
    customers: {
      customerPortal: {
        create: vi.fn().mockResolvedValue({ link: 'https://portal.example.com/session' }),
      },
    },
    subscriptions: {
      update: vi.fn().mockResolvedValue(undefined),
    },
  } as any;
}

const customer = { email: 'owner@example.com', name: 'Owner' };
const successUrl = 'https://tartly.test/app?checkout=success&returnUrl=%2Fapp%2Fsettings%2Fbilling';
const cancelUrl =
  'https://tartly.test/app?checkout=cancelled&returnUrl=%2Fapp%2Fsettings%2Fbilling';

test('creates a one-time lifetime checkout without a second provider-side trial', async () => {
  const client = fakeClient();
  const provider = createDodoBillingProvider(config, client);

  const session = await provider.createCheckout({
    workspaceId: 'workspace-1',
    purchase: { kind: 'plan', planId: 'studio' },
    productId: 'pdt_studio',
    customer,
    successUrl,
    cancelUrl,
  });

  expect(session).toEqual({ url: 'https://checkout.example.com/session', sessionId: 'cks_1' });
  expect(client.checkoutSessions.create).toHaveBeenCalledWith(
    expect.objectContaining({
      product_cart: [{ product_id: 'pdt_studio', quantity: 1 }],
      customer: { email: 'owner@example.com', name: 'Owner' },
      return_url: successUrl,
      cancel_url: cancelUrl,
      metadata: {
        workspaceId: 'workspace-1',
        purchaseKind: 'plan',
        planId: 'studio',
      },
      feature_flags: { redirect_immediately: true },
    }),
  );
  expect(client.checkoutSessions.create.mock.calls[0][0]).not.toHaveProperty('subscription_data');
});

test('tags a tier upgrade with its signed purchase metadata and exact product', async () => {
  const client = fakeClient();
  const provider = createDodoBillingProvider(config, client);

  await provider.createCheckout({
    workspaceId: 'workspace-1',
    purchase: { kind: 'upgrade', fromPlanId: 'solo', toPlanId: 'studio' },
    productId: 'pdt_solo_studio',
    customer,
    successUrl,
    cancelUrl,
  });

  expect(client.checkoutSessions.create).toHaveBeenCalledWith(
    expect.objectContaining({
      product_cart: [{ product_id: 'pdt_solo_studio', quantity: 1 }],
      metadata: {
        workspaceId: 'workspace-1',
        purchaseKind: 'upgrade',
        fromPlanId: 'solo',
        toPlanId: 'studio',
      },
    }),
  );
});

test('tags a capacity add-on checkout as a separate recurring purchase', async () => {
  const client = fakeClient();
  const provider = createDodoBillingProvider(config, client);

  await provider.createCheckout({
    workspaceId: 'workspace-1',
    purchase: { kind: 'addon', addOnId: 'events_250k' },
    productId: 'pdt_events_250k',
    customer,
    successUrl,
    cancelUrl,
  });

  expect(client.checkoutSessions.create).toHaveBeenCalledWith(
    expect.objectContaining({
      product_cart: [{ product_id: 'pdt_events_250k', quantity: 1 }],
      metadata: {
        workspaceId: 'workspace-1',
        purchaseKind: 'addon',
        addOnId: 'events_250k',
      },
    }),
  );
});

test('reuses an existing provider customer instead of sending an email', async () => {
  const client = fakeClient();
  const provider = createDodoBillingProvider(config, client);

  await provider.createCheckout({
    workspaceId: 'workspace-1',
    purchase: { kind: 'plan', planId: 'studio' },
    productId: 'pdt_studio',
    customer: { providerCustomerId: 'cus_1', email: 'owner@example.com' },
    successUrl,
    cancelUrl,
  });

  expect(client.checkoutSessions.create).toHaveBeenCalledWith(
    expect.objectContaining({ customer: { customer_id: 'cus_1' } }),
  );
});

test('rejects an empty resolved product id', async () => {
  const provider = createDodoBillingProvider(config, fakeClient());

  await expect(
    provider.createCheckout({
      workspaceId: 'workspace-1',
      purchase: { kind: 'plan', planId: 'studio' },
      productId: '',
      customer,
      successUrl,
      cancelUrl,
    }),
  ).rejects.toThrow('A resolved Dodo product is required');
});
