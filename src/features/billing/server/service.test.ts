import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { BillingConfig } from '@/features/billing/server/provider';
import { processDodoWebhook } from '@/features/billing/server/service';

const mocks = vi.hoisted(() => ({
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
  billingCustomer: {
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
  billingInvoice: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    upsert: vi.fn(),
  },
  workspace: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('@/lib/prisma', () => ({
  default: {
    client: {
      $transaction: vi.fn(async (operations: Array<Promise<unknown>>) => Promise.all(operations)),
      billingEvent: mocks.billingEvent,
      platformSubscription: mocks.platformSubscription,
      billingCustomer: mocks.billingCustomer,
      billingInvoice: mocks.billingInvoice,
      billingSubscriptionChange: { create: vi.fn() },
      workspace: mocks.workspace,
    },
  },
}));

const { billingEvent, platformSubscription, billingCustomer, billingInvoice, workspace } = mocks;

const config: BillingConfig = {
  providerName: 'dodo',
  environment: 'test_mode',
  apiKey: 'test-key',
  webhookSecret: 'test-secret',
  products: [{ planId: 'pro', interval: 'monthly', productId: 'pdt_pro' }],
};

const eventAt = new Date('2026-11-05T12:00:00.000Z');

function subscriptionPayload(overrides: Record<string, unknown> = {}) {
  return {
    type: 'subscription.active',
    data: {
      subscription_id: 'sub_1',
      status: 'active',
      customer: { customer_id: 'cus_1', email: 'owner@example.com' },
      product_id: 'pdt_pro',
      currency: 'USD',
      recurring_pre_tax_amount: 1499,
      previous_billing_date: '2026-11-05T00:00:00Z',
      next_billing_date: '2026-12-05T00:00:00Z',
      created_at: '2026-11-05T00:00:00Z',
      cancel_at_next_billing_date: false,
      metadata: {
        workspaceId: 'workspace-1',
        planId: 'pro',
        interval: 'monthly',
        tierIndex: 6,
      },
      ...overrides,
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  billingEvent.create.mockResolvedValue({});
  billingEvent.updateMany.mockResolvedValue({});
  workspace.findFirst.mockResolvedValue({ id: 'workspace-1' });
  workspace.update.mockResolvedValue({});
  platformSubscription.upsert.mockResolvedValue({});
  platformSubscription.findUnique.mockResolvedValue(null);
  platformSubscription.findFirst.mockResolvedValue(null);
  billingCustomer.upsert.mockResolvedValue({});
  billingCustomer.findFirst.mockResolvedValue(null);
  billingInvoice.findFirst.mockResolvedValue(null);
  billingInvoice.upsert.mockResolvedValue({});
  platformSubscription.update.mockResolvedValue({});
});

describe('platform billing webhook reducer', () => {
  test('stores an authorised subscription as incomplete until payment succeeds', async () => {
    const result = await processDodoWebhook(
      {
        id: 'msg_1',
        type: 'subscription.active',
        timestamp: eventAt,
        payload: subscriptionPayload(),
      },
      config,
    );

    expect(result).toBe('processed');
    expect(platformSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId: 'workspace-1' },
        create: expect.objectContaining({
          planId: 'pro',
          trafficTierIndex: 6,
          lifecycleStatus: 'INCOMPLETE',
          paymentConfirmedAt: null,
          providerSubscriptionId: 'sub_1',
        }),
      }),
    );
    expect(workspace.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { planId: 'pro', subscriptionStatus: 'INCOMPLETE' },
      }),
    );
  });

  test('ignores a replay of an already-processed webhook', async () => {
    billingEvent.create
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: 'P2002' }));
    billingEvent.findUnique.mockResolvedValue({ processingStatus: 'processed' });

    const event = {
      id: 'msg_1',
      type: 'subscription.active',
      timestamp: eventAt,
      payload: subscriptionPayload(),
    };

    expect(await processDodoWebhook(event, config)).toBe('processed');
    expect(await processDodoWebhook(event, config)).toBe('duplicate');
    expect(platformSubscription.upsert).toHaveBeenCalledTimes(1);
  });

  test('does not let an older snapshot overwrite newer state', async () => {
    platformSubscription.findUnique.mockResolvedValue({
      lastEventAt: new Date('2026-11-06T00:00:00Z'),
      lastEventPriority: 80,
      planId: 'pro',
    });

    const result = await processDodoWebhook(
      {
        id: 'msg_2',
        type: 'subscription.updated',
        timestamp: eventAt,
        payload: subscriptionPayload({ type: 'subscription.updated' }),
      },
      config,
    );

    expect(result).toBe('ignored');
    expect(platformSubscription.upsert).not.toHaveBeenCalled();
    expect(workspace.update).not.toHaveBeenCalled();
  });

  test('records an unmatched event without guessing a tenant', async () => {
    workspace.findFirst.mockResolvedValue(null);

    const result = await processDodoWebhook(
      {
        id: 'msg_3',
        type: 'subscription.active',
        timestamp: eventAt,
        payload: subscriptionPayload({ metadata: {} }),
      },
      config,
    );

    expect(result).toBe('unmatched');
    expect(platformSubscription.upsert).not.toHaveBeenCalled();
    expect(billingEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ processingStatus: 'unmatched' }),
      }),
    );
  });

  test('a replayed unmatched event can be applied once its workspace is known', async () => {
    workspace.findFirst.mockResolvedValueOnce(null).mockResolvedValue({ id: 'workspace-1' });
    billingEvent.create
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: 'P2002' }));
    billingEvent.findUnique.mockResolvedValue({
      processingStatus: 'unmatched',
      receivedAt: new Date(Date.now() - 1000),
    });

    const event = {
      id: 'msg_unmatched',
      type: 'subscription.active',
      timestamp: eventAt,
      payload: subscriptionPayload({ metadata: { workspaceId: 'workspace-1' } }),
    };

    expect(await processDodoWebhook(event, config)).toBe('unmatched');
    expect(await processDodoWebhook(event, config)).toBe('processed');
    expect(platformSubscription.upsert).toHaveBeenCalledTimes(1);
  });

  test('stores only provider-issued invoices', async () => {
    const result = await processDodoWebhook(
      {
        id: 'msg_4',
        type: 'payment.succeeded',
        timestamp: eventAt,
        payload: {
          type: 'payment.succeeded',
          data: {
            payment_id: 'pay_1',
            subscription_id: 'sub_1',
            total_amount: 1499,
            currency: 'USD',
            created_at: '2026-11-05T12:00:00Z',
            status: 'succeeded',
            invoice_id: 'inv_1',
            invoice_url: 'https://example.com/invoice.pdf',
            metadata: { workspaceId: 'workspace-1' },
          },
        },
      },
      config,
    );

    expect(result).toBe('processed');
    expect(billingInvoice.upsert).toHaveBeenCalledWith(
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
          amountCents: 1499,
        }),
      }),
    );
  });

  test('rejects a plan it cannot resolve instead of defaulting to Starter', async () => {
    const result = await processDodoWebhook(
      {
        id: 'msg_5',
        type: 'subscription.active',
        timestamp: eventAt,
        payload: subscriptionPayload({
          product_id: 'pdt_unknown',
          metadata: { workspaceId: 'workspace-1' },
        }),
      },
      config,
    );

    expect(result).toBe('unsupported');
    expect(platformSubscription.upsert).not.toHaveBeenCalled();
  });

  test('does not let valid-looking metadata override an unknown product ID', async () => {
    const result = await processDodoWebhook(
      {
        id: 'msg_6',
        type: 'subscription.active',
        timestamp: eventAt,
        payload: subscriptionPayload({
          product_id: 'pdt_unknown',
          metadata: { workspaceId: 'workspace-1', planId: 'pro', interval: 'monthly' },
        }),
      },
      config,
    );

    expect(result).toBe('unsupported');
    expect(platformSubscription.upsert).not.toHaveBeenCalled();
  });

  test('a successful payment confirms and unlocks an authorised subscription', async () => {
    const paymentAt = new Date(eventAt.getTime() + 2 * 60_000);

    await processDodoWebhook(
      {
        id: 'msg_auth',
        type: 'subscription.active',
        timestamp: eventAt,
        payload: subscriptionPayload(),
      },
      config,
    );

    platformSubscription.findFirst.mockResolvedValue({
      workspaceId: 'workspace-1',
      workspace: { deletedAt: null },
      currentPeriodStart: new Date('2026-11-05T00:00:00Z'),
      currentPeriodEnd: new Date('2026-12-05T00:00:00Z'),
      paymentConfirmedAt: null,
      lifecycleStatus: 'INCOMPLETE',
      lastEventAt: eventAt,
      trialEnd: null,
    });

    const result = await processDodoWebhook(
      {
        id: 'msg_paid',
        type: 'payment.succeeded',
        timestamp: paymentAt,
        payload: {
          type: 'payment.succeeded',
          data: {
            payment_id: 'pay_1',
            subscription_id: 'sub_1',
            total_amount: 1499,
            currency: 'USD',
            created_at: paymentAt.toISOString(),
            status: 'succeeded',
            invoice_id: 'inv_1',
            metadata: { workspaceId: 'workspace-1' },
          },
        },
      },
      config,
    );

    expect(result).toBe('processed');
    expect(platformSubscription.update).toHaveBeenCalledWith({
      where: { workspaceId: 'workspace-1' },
      data: expect.objectContaining({
        lifecycleStatus: 'ACTIVE',
        paymentConfirmedAt: paymentAt,
      }),
    });
    expect(workspace.update).toHaveBeenCalledWith({
      where: { id: 'workspace-1' },
      data: { subscriptionStatus: 'ACTIVE' },
    });
  });

  test('a paid invoice that arrived first confirms a later subscription snapshot', async () => {
    billingInvoice.findFirst.mockResolvedValueOnce({ paidAt: eventAt });

    const result = await processDodoWebhook(
      {
        id: 'msg_out_of_order',
        type: 'subscription.active',
        timestamp: eventAt,
        payload: subscriptionPayload(),
      },
      config,
    );

    expect(result).toBe('processed');
    expect(billingInvoice.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workspaceId: 'workspace-1',
          providerSubscriptionId: 'sub_1',
          status: 'paid',
        }),
      }),
    );
    expect(platformSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          lifecycleStatus: 'ACTIVE',
          paymentConfirmedAt: eventAt,
        }),
      }),
    );
  });

  test('a renewal confirms the subscription without a separate payment event', async () => {
    const result = await processDodoWebhook(
      {
        id: 'msg_renewed',
        type: 'subscription.renewed',
        timestamp: eventAt,
        payload: subscriptionPayload({ type: 'subscription.renewed' }),
      },
      config,
    );

    expect(result).toBe('processed');
    expect(platformSubscription.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          lifecycleStatus: 'ACTIVE',
          paymentConfirmedAt: eventAt,
        }),
      }),
    );
  });
});
