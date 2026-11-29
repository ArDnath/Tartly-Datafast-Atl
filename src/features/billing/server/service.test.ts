import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { BillingConfig } from '@/features/billing/server/provider';
import { processDodoWebhook } from '@/features/billing/server/service';

const mocks = vi.hoisted(() => ({
  $transaction: vi.fn(),
  billingEvent: {
    create: vi.fn(),
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  },
  platformSubscription: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    upsert: vi.fn(),
    update: vi.fn(),
  },
  workspaceAddOn: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
  billingCustomer: {
    findFirst: vi.fn(),
    upsert: vi.fn(),
  },
  billingInvoice: {
    findFirst: vi.fn(),
    upsert: vi.fn(),
  },
  billingSubscriptionChange: {
    create: vi.fn(),
  },
  workspace: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('@/lib/prisma', () => ({
  default: {
    client: {
      $transaction: mocks.$transaction,
      billingEvent: mocks.billingEvent,
      platformSubscription: mocks.platformSubscription,
      workspaceAddOn: mocks.workspaceAddOn,
      billingCustomer: mocks.billingCustomer,
      billingInvoice: mocks.billingInvoice,
      billingSubscriptionChange: mocks.billingSubscriptionChange,
      workspace: mocks.workspace,
    },
  },
}));

const config: BillingConfig = {
  providerName: 'dodo',
  environment: 'test_mode',
  apiKey: 'test-key',
  webhookSecret: 'test-secret',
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

const configWithoutAddOn: BillingConfig = {
  ...config,
  products: config.products.filter(product => product.kind !== 'addon'),
};

const eventAt = new Date('2026-11-05T12:00:00.000Z');

function subscriptionData(overrides: Record<string, unknown> = {}) {
  return {
    subscription_id: 'sub_1',
    status: 'active',
    customer: { customer_id: 'cus_1', email: 'owner@example.com' },
    product_id: 'pdt_solo',
    currency: 'USD',
    recurring_pre_tax_amount: 9900,
    previous_billing_date: '2026-11-05T00:00:00Z',
    next_billing_date: '2026-12-05T00:00:00Z',
    created_at: '2026-11-05T00:00:00Z',
    cancel_at_next_billing_date: false,
    metadata: { workspaceId: 'workspace-1', purchaseKind: 'plan', planId: 'solo' },
    ...overrides,
  };
}

function subscriptionEvent(
  id: string,
  type = 'subscription.active',
  overrides: Record<string, unknown> = {},
) {
  return { id, type, timestamp: eventAt, payload: { type, data: subscriptionData(overrides) } };
}

function paymentData(overrides: Record<string, unknown> = {}) {
  return {
    payment_id: 'pay_1',
    subscription_id: 'sub_1',
    total_amount: 9900,
    currency: 'USD',
    created_at: eventAt.toISOString(),
    status: 'succeeded',
    invoice_id: 'inv_1',
    invoice_url: 'https://example.com/invoice.pdf',
    customer: { customer_id: 'cus_1', email: 'owner@example.com' },
    metadata: { workspaceId: 'workspace-1', purchaseKind: 'plan', planId: 'solo' },
    ...overrides,
  };
}

function paymentEvent(id: string, overrides: Record<string, unknown> = {}) {
  const type = 'payment.succeeded';

  return { id, type, timestamp: eventAt, payload: { type, data: paymentData(overrides) } };
}

const lifetimeSolo = {
  providerSubscriptionId: 'one_time_pay_0',
  providerCustomerId: 'cus_1',
  planId: 'solo',
  productId: 'pdt_solo',
  lifecycleStatus: 'LIFETIME',
  paymentConfirmedAt: new Date('2026-10-01T00:00:00.000Z'),
  lastEventAt: new Date('2026-10-01T00:00:00.000Z'),
  lastEventPriority: 0,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.$transaction.mockImplementation(async (operations: unknown[]) => Promise.all(operations));
  mocks.billingEvent.create.mockResolvedValue({});
  mocks.billingEvent.findUnique.mockResolvedValue(null);
  mocks.billingEvent.updateMany.mockResolvedValue({});
  mocks.platformSubscription.findUnique.mockResolvedValue(null);
  mocks.platformSubscription.findFirst.mockResolvedValue(null);
  mocks.platformSubscription.upsert.mockResolvedValue({});
  mocks.platformSubscription.update.mockResolvedValue({});
  mocks.workspaceAddOn.findFirst.mockResolvedValue(null);
  mocks.workspaceAddOn.findUnique.mockResolvedValue(null);
  mocks.workspaceAddOn.upsert.mockResolvedValue({});
  mocks.billingCustomer.findFirst.mockResolvedValue(null);
  mocks.billingCustomer.upsert.mockResolvedValue({});
  mocks.billingInvoice.findFirst.mockResolvedValue(null);
  mocks.billingInvoice.upsert.mockResolvedValue({});
  mocks.billingSubscriptionChange.create.mockResolvedValue({});
  mocks.workspace.findFirst.mockResolvedValue({ id: 'workspace-1' });
  mocks.workspace.findUnique.mockResolvedValue(null);
  mocks.workspace.update.mockResolvedValue({});
});

describe('platform billing webhook reducer', () => {
  test('stores a plan subscription as incomplete until payment succeeds', async () => {
    const result = await processDodoWebhook(subscriptionEvent('msg_1'), config);

    expect(result).toBe('processed');
    expect(mocks.platformSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId: 'workspace-1' },
        create: expect.objectContaining({
          planId: 'solo',
          lifecycleStatus: 'INCOMPLETE',
          paymentConfirmedAt: null,
          interval: 'lifetime',
          providerSubscriptionId: 'sub_1',
          trafficTierIndex: null,
        }),
      }),
    );
    expect(mocks.workspace.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { planId: 'solo', subscriptionStatus: 'INCOMPLETE' },
      }),
    );
  });

  test('ignores a replay of an already-processed webhook', async () => {
    mocks.billingEvent.create
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: 'P2002' }));
    mocks.billingEvent.findUnique.mockResolvedValue({ processingStatus: 'processed' });

    const event = subscriptionEvent('msg_1');

    expect(await processDodoWebhook(event, config)).toBe('processed');
    expect(await processDodoWebhook(event, config)).toBe('duplicate');
    expect(mocks.platformSubscription.upsert).toHaveBeenCalledTimes(1);
  });

  test('does not let an older snapshot overwrite newer state', async () => {
    mocks.platformSubscription.findUnique.mockResolvedValue({
      ...lifetimeSolo,
      lastEventAt: new Date('2026-11-06T00:00:00Z'),
      lastEventPriority: 80,
    });

    const result = await processDodoWebhook(
      subscriptionEvent('msg_2', 'subscription.updated'),
      config,
    );

    expect(result).toBe('ignored');
    expect(mocks.platformSubscription.upsert).not.toHaveBeenCalled();
    expect(mocks.workspace.update).not.toHaveBeenCalled();
  });

  test('records an unmatched event without guessing a tenant', async () => {
    mocks.workspace.findFirst.mockResolvedValue(null);

    const result = await processDodoWebhook(
      subscriptionEvent('msg_3', 'subscription.active', { metadata: {} }),
      config,
    );

    expect(result).toBe('unmatched');
    expect(mocks.platformSubscription.upsert).not.toHaveBeenCalled();
    expect(mocks.billingEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ processingStatus: 'unmatched' }),
      }),
    );
  });

  test('a replayed unmatched event can be applied once its workspace is known', async () => {
    mocks.workspace.findFirst.mockResolvedValueOnce(null).mockResolvedValue({ id: 'workspace-1' });
    mocks.billingEvent.create
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: 'P2002' }));
    mocks.billingEvent.findUnique.mockResolvedValue({
      processingStatus: 'unmatched',
      receivedAt: new Date(Date.now() - 1000),
    });

    const event = subscriptionEvent('msg_unmatched');

    expect(await processDodoWebhook(event, config)).toBe('unmatched');
    expect(await processDodoWebhook(event, config)).toBe('processed');
    expect(mocks.platformSubscription.upsert).toHaveBeenCalledTimes(1);
  });

  test('binds a payment to the workspace stored for the provider customer', async () => {
    mocks.billingCustomer.findFirst.mockResolvedValue({
      workspaceId: 'workspace-bound',
      workspace: { deletedAt: null },
    });

    const result = await processDodoWebhook(
      paymentEvent('msg_bind_customer', {
        total_amount: 19900,
        metadata: {
          workspaceId: 'workspace-attacker',
          purchaseKind: 'plan',
          planId: 'studio',
        },
      }),
      config,
    );

    expect(result).toBe('processed');
    expect(mocks.platformSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId: 'workspace-bound' },
        create: expect.objectContaining({ workspaceId: 'workspace-bound', planId: 'studio' }),
      }),
    );
  });

  test('binds a subscription to the provider subscription id over body metadata', async () => {
    mocks.platformSubscription.findFirst.mockResolvedValue({
      workspaceId: 'workspace-bound',
      workspace: { deletedAt: null },
    });

    await processDodoWebhook(
      subscriptionEvent('msg_bind_subscription', 'subscription.active', {
        metadata: {
          workspaceId: 'workspace-attacker',
          purchaseKind: 'plan',
          planId: 'solo',
        },
      }),
      config,
    );

    expect(mocks.platformSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { workspaceId: 'workspace-bound' } }),
    );
  });

  test('stores only provider-issued invoices', async () => {
    const result = await processDodoWebhook(
      paymentEvent('msg_invoice', { metadata: { workspaceId: 'workspace-1' } }),
      config,
    );

    expect(result).toBe('processed');
    expect(mocks.billingInvoice.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          providerName_providerInvoiceId: {
            providerName: 'dodo',
            providerInvoiceId: 'inv_1',
          },
        },
        create: expect.objectContaining({
          workspaceId: 'workspace-1',
          providerSubscriptionId: 'sub_1',
          status: 'paid',
          amountCents: 9900,
        }),
      }),
    );
  });

  test('refuses an underpaid plan payment', async () => {
    const result = await processDodoWebhook(
      paymentEvent('msg_underpaid', {
        total_amount: 19899,
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'plan', planId: 'studio' },
      }),
      config,
    );

    expect(result).toBe('processed');
    expect(mocks.platformSubscription.upsert).not.toHaveBeenCalled();
    expect(mocks.workspace.update).not.toHaveBeenCalled();
  });

  test('refuses a plan payment in the wrong currency', async () => {
    await processDodoWebhook(
      paymentEvent('msg_currency', {
        total_amount: 19900,
        currency: 'EUR',
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'plan', planId: 'studio' },
      }),
      config,
    );

    expect(mocks.platformSubscription.upsert).not.toHaveBeenCalled();
  });

  test('refuses an underpaid add-on payment', async () => {
    await processDodoWebhook(
      paymentEvent('msg_addon_underpaid', {
        total_amount: 1800,
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'addon', addOnId: 'events_250k' },
      }),
      config,
    );

    expect(mocks.workspaceAddOn.upsert).not.toHaveBeenCalled();
  });

  test('ignores unknown purchase metadata instead of granting a plan', async () => {
    await processDodoWebhook(
      paymentEvent('msg_unknown_metadata', {
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'plan', planId: 'bogus' },
      }),
      config,
    );

    expect(mocks.platformSubscription.upsert).not.toHaveBeenCalled();
    expect(mocks.workspaceAddOn.upsert).not.toHaveBeenCalled();
  });

  test('a legacy payment confirms an authorised subscription as lifetime', async () => {
    mocks.platformSubscription.findFirst.mockResolvedValue({
      workspaceId: 'workspace-1',
      workspace: { deletedAt: null },
      paymentConfirmedAt: null,
      lifecycleStatus: 'INCOMPLETE',
      lastEventAt: new Date(eventAt.getTime() - 60_000),
    });

    const paidAt = new Date(eventAt.getTime() + 120_000);
    const result = await processDodoWebhook(
      paymentEvent('msg_legacy', {
        created_at: paidAt.toISOString(),
        metadata: { workspaceId: 'workspace-1' },
      }),
      config,
    );

    expect(result).toBe('processed');
    expect(mocks.platformSubscription.update).toHaveBeenCalledWith({
      where: { workspaceId: 'workspace-1' },
      data: expect.objectContaining({
        lifecycleStatus: 'LIFETIME',
        paymentConfirmedAt: paidAt,
        interval: 'lifetime',
      }),
    });
    expect(mocks.workspace.update).toHaveBeenCalledWith({
      where: { id: 'workspace-1' },
      data: { subscriptionStatus: 'LIFETIME' },
    });
  });

  test('a paid one-time plan payment grants a lifetime plan', async () => {
    const result = await processDodoWebhook(
      paymentEvent('msg_plan_paid', {
        total_amount: 19900,
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'plan', planId: 'studio' },
      }),
      config,
    );

    expect(result).toBe('processed');
    expect(mocks.platformSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId: 'workspace-1' },
        create: expect.objectContaining({
          planId: 'studio',
          lifecycleStatus: 'LIFETIME',
          paymentConfirmedAt: eventAt,
          interval: 'lifetime',
        }),
      }),
    );
    expect(mocks.workspace.update).toHaveBeenCalledWith({
      where: { id: 'workspace-1' },
      data: { planId: 'studio', subscriptionStatus: 'LIFETIME' },
    });
  });

  test('a lower-tier payment cannot downgrade an existing lifetime plan', async () => {
    mocks.platformSubscription.findUnique.mockResolvedValue({
      ...lifetimeSolo,
      planId: 'agency',
    });

    await processDodoWebhook(
      paymentEvent('msg_downgrade', {
        total_amount: 19900,
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'plan', planId: 'studio' },
      }),
      config,
    );

    expect(mocks.platformSubscription.upsert).not.toHaveBeenCalled();
    expect(mocks.workspace.update).not.toHaveBeenCalled();
  });

  test('a paid upgrade grants the higher tier and records the change', async () => {
    mocks.platformSubscription.findUnique.mockResolvedValue(lifetimeSolo);

    const result = await processDodoWebhook(
      paymentEvent('msg_upgrade', {
        total_amount: 10000,
        metadata: {
          workspaceId: 'workspace-1',
          purchaseKind: 'upgrade',
          fromPlanId: 'solo',
          toPlanId: 'studio',
        },
      }),
      config,
    );

    expect(result).toBe('processed');
    expect(mocks.platformSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ planId: 'studio', lifecycleStatus: 'LIFETIME' }),
      }),
    );
    expect(mocks.billingSubscriptionChange.create).toHaveBeenCalledWith({
      data: {
        workspaceId: 'workspace-1',
        fromPlanId: 'solo',
        toPlanId: 'studio',
        changeType: 'lifetime-upgrade',
        effectiveAt: eventAt,
      },
    });
  });

  test('redeems an upgrade whose checkout metadata used the legacy planId key', async () => {
    mocks.platformSubscription.findUnique.mockResolvedValue(lifetimeSolo);

    const result = await processDodoWebhook(
      paymentEvent('msg_legacy_upgrade', {
        total_amount: 10000,
        metadata: {
          workspaceId: 'workspace-1',
          purchaseKind: 'upgrade',
          fromPlanId: 'solo',
          planId: 'studio',
        },
      }),
      config,
    );

    expect(result).toBe('processed');
    expect(mocks.platformSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ planId: 'studio', lifecycleStatus: 'LIFETIME' }),
      }),
    );
  });

  test('refuses an upgrade from a tier the workspace does not own', async () => {
    mocks.platformSubscription.findUnique.mockResolvedValue({
      ...lifetimeSolo,
      planId: 'studio',
    });

    await processDodoWebhook(
      paymentEvent('msg_bad_upgrade', {
        total_amount: 10000,
        metadata: {
          workspaceId: 'workspace-1',
          purchaseKind: 'upgrade',
          fromPlanId: 'solo',
          toPlanId: 'studio',
        },
      }),
      config,
    );

    expect(mocks.platformSubscription.upsert).not.toHaveBeenCalled();
    expect(mocks.billingSubscriptionChange.create).not.toHaveBeenCalled();
  });

  test('a paid add-on payment grants an active add-on for the exact product', async () => {
    const result = await processDodoWebhook(
      paymentEvent('msg_addon_paid', {
        total_amount: 1900,
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'addon', addOnId: 'events_250k' },
      }),
      config,
    );

    expect(result).toBe('processed');
    expect(mocks.workspaceAddOn.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId_addOnId: { workspaceId: 'workspace-1', addOnId: 'events_250k' } },
        create: expect.objectContaining({
          status: 'active',
          productId: 'pdt_events_250k',
          amountCents: 1900,
        }),
      }),
    );
  });

  test('an add-on without an exact configured product is refused', async () => {
    await processDodoWebhook(
      paymentEvent('msg_addon_unconfigured', {
        total_amount: 1900,
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'addon', addOnId: 'events_250k' },
      }),
      configWithoutAddOn,
    );

    expect(mocks.workspaceAddOn.upsert).not.toHaveBeenCalled();
  });

  test('an add-on subscription mandate alone does not grant capacity', async () => {
    mocks.platformSubscription.findUnique.mockResolvedValue({
      lifecycleStatus: 'LIFETIME',
      paymentConfirmedAt: lifetimeSolo.paymentConfirmedAt,
    });

    const result = await processDodoWebhook(
      subscriptionEvent('msg_addon_mandate', 'subscription.active', {
        product_id: 'pdt_events_250k',
        recurring_pre_tax_amount: 1900,
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'addon', addOnId: 'events_250k' },
      }),
      config,
    );

    expect(result).toBe('ignored');
    expect(mocks.workspaceAddOn.upsert).not.toHaveBeenCalled();
  });

  test('a paid invoice activates the add-on subscription', async () => {
    mocks.platformSubscription.findUnique.mockResolvedValue({
      lifecycleStatus: 'LIFETIME',
      paymentConfirmedAt: lifetimeSolo.paymentConfirmedAt,
    });
    mocks.billingInvoice.findFirst.mockResolvedValue({ paidAt: eventAt });

    const result = await processDodoWebhook(
      subscriptionEvent('msg_addon_invoice', 'subscription.active', {
        product_id: 'pdt_events_250k',
        recurring_pre_tax_amount: 1900,
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'addon', addOnId: 'events_250k' },
      }),
      config,
    );

    expect(result).toBe('processed');
    expect(mocks.workspaceAddOn.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ status: 'active', productId: 'pdt_events_250k' }),
      }),
    );
  });

  test('a renewal with add-on purchase metadata activates the add-on', async () => {
    mocks.platformSubscription.findUnique.mockResolvedValue({
      lifecycleStatus: 'LIFETIME',
      paymentConfirmedAt: lifetimeSolo.paymentConfirmedAt,
    });

    const result = await processDodoWebhook(
      subscriptionEvent('msg_addon_renewed', 'subscription.renewed', {
        product_id: 'pdt_events_250k',
        recurring_pre_tax_amount: 1900,
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'addon', addOnId: 'events_250k' },
      }),
      config,
    );

    expect(result).toBe('processed');
    expect(mocks.workspaceAddOn.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ status: 'active', productId: 'pdt_events_250k' }),
      }),
    );
  });

  test('add-on metadata that disagrees with the resolved product fails closed', async () => {
    const result = await processDodoWebhook(
      subscriptionEvent('msg_addon_mismatch', 'subscription.active', {
        product_id: 'pdt_events_250k',
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'addon', addOnId: 'events_500k' },
      }),
      config,
    );

    expect(result).toBe('unsupported');
    expect(mocks.workspaceAddOn.upsert).not.toHaveBeenCalled();
  });

  test('valid-looking metadata cannot override an unknown product id', async () => {
    const result = await processDodoWebhook(
      subscriptionEvent('msg_unknown_product', 'subscription.active', {
        product_id: 'pdt_unknown',
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'plan', planId: 'solo' },
      }),
      config,
    );

    expect(result).toBe('unsupported');
    expect(mocks.platformSubscription.upsert).not.toHaveBeenCalled();
  });

  test('a plan subscription snapshot stays incomplete without a confirmed payment', async () => {
    const result = await processDodoWebhook(
      subscriptionEvent('msg_out_of_order', 'subscription.active', {
        product_id: 'pdt_studio',
        recurring_pre_tax_amount: 19900,
        metadata: { workspaceId: 'workspace-1', purchaseKind: 'plan', planId: 'studio' },
      }),
      config,
    );

    expect(result).toBe('processed');
    expect(mocks.platformSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          lifecycleStatus: 'INCOMPLETE',
          paymentConfirmedAt: null,
          planId: 'studio',
        }),
      }),
    );
  });

  test('a renewal without a paid invoice does not unlock an incomplete plan', async () => {
    const result = await processDodoWebhook(
      subscriptionEvent('msg_renewed_no_charge', 'subscription.renewed'),
      config,
    );

    expect(result).toBe('processed');
    expect(mocks.platformSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          lifecycleStatus: 'INCOMPLETE',
          paymentConfirmedAt: null,
        }),
      }),
    );
  });
});
