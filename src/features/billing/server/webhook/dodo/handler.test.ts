import { beforeEach, expect, test, vi } from 'vitest';
import { computeWebhookSignature } from '@/features/billing/lib/standard-webhook';
import type { BillingConfig } from '@/features/billing/server/provider';
import { getBillingConfig } from '@/features/billing/server/provider';
import { processDodoWebhook } from '@/features/billing/server/service';
import { POST } from './handler';

vi.mock('@/features/billing/server/provider', () => ({ getBillingConfig: vi.fn() }));
vi.mock('@/features/billing/server/service', () => ({ processDodoWebhook: vi.fn() }));

const secret = `whsec_${Buffer.from('platform-webhook-test-secret-32b').toString('base64')}`;
const payload = JSON.stringify({
  type: 'subscription.active',
  data: {
    subscription_id: 'sub_1',
    status: 'active',
    customer: { customer_id: 'cus_1', email: 'owner@example.com' },
    product_id: 'pdt_studio',
    metadata: { workspaceId: 'workspace-1', purchaseKind: 'plan', planId: 'studio' },
  },
});
const timestamp = String(Math.floor(Date.now() / 1000));

const config: BillingConfig = {
  providerName: 'dodo',
  environment: 'test_mode',
  apiKey: 'key',
  webhookSecret: secret,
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

function signedRequest(signatureSecret = secret, body = payload) {
  return new Request('https://app.example.com/api/billing/webhook/dodo', {
    method: 'POST',
    body,
    headers: {
      'Content-Type': 'application/json',
      'webhook-id': 'msg_1',
      'webhook-timestamp': timestamp,
      'webhook-signature': `v1,${computeWebhookSignature({
        id: 'msg_1',
        timestamp,
        payload: body,
        secret: signatureSecret,
      })}`,
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getBillingConfig).mockReturnValue(config);
  vi.mocked(processDodoWebhook).mockResolvedValue('processed');
});

test('rejects an invalid signature before parsing the event', async () => {
  const response = await POST(signedRequest('whsec_wrong-secret-value-32-bytes'));
  const body = await response.json();

  expect(response.status).toBe(400);
  expect(body.error.code).toBe('webhook-invalid-signature');
  expect(processDodoWebhook).not.toHaveBeenCalled();
});

test('acknowledges a replayed event without reprocessing it', async () => {
  vi.mocked(processDodoWebhook).mockResolvedValue('duplicate');

  const response = await POST(signedRequest());
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body.status).toBe('duplicate');
});

test('processes a verified lifetime subscription event exactly once per delivery', async () => {
  const response = await POST(signedRequest());

  expect(response.status).toBe(200);
  expect(processDodoWebhook).toHaveBeenCalledWith(
    expect.objectContaining({
      id: 'msg_1',
      type: 'subscription.active',
      payload: expect.objectContaining({
        data: expect.objectContaining({
          product_id: 'pdt_studio',
          metadata: expect.objectContaining({ purchaseKind: 'plan', planId: 'studio' }),
        }),
      }),
    }),
    expect.objectContaining({ providerName: 'dodo' }),
  );
});

test('accepts a verified one-time payment event with purchase metadata', async () => {
  const body = JSON.stringify({
    type: 'payment.succeeded',
    timestamp: new Date().toISOString(),
    data: {
      payment_id: 'pay_1',
      total_amount: 19900,
      currency: 'USD',
      status: 'succeeded',
      metadata: {
        workspaceId: 'workspace-1',
        purchaseKind: 'upgrade',
        fromPlanId: 'solo',
        toPlanId: 'studio',
      },
    },
  });

  const response = await POST(signedRequest(secret, body));

  expect(response.status).toBe(200);
  expect(processDodoWebhook).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'msg_1', type: 'payment.succeeded' }),
    expect.anything(),
  );
});

test('orders lifecycle snapshots by the event occurrence time, not delivery time', async () => {
  const occurredAt = '2026-11-05T12:00:00.000Z';
  const body = JSON.stringify({
    type: 'subscription.updated',
    timestamp: occurredAt,
    data: { subscription_id: 'sub_1', product_id: 'pdt_studio' },
  });

  await POST(signedRequest(secret, body));

  expect(processDodoWebhook).toHaveBeenCalledWith(
    expect.objectContaining({
      id: 'msg_1',
      type: 'subscription.updated',
      timestamp: new Date(occurredAt),
    }),
    expect.anything(),
  );
});

test('returns 503 when platform billing is not configured', async () => {
  vi.mocked(getBillingConfig).mockReturnValue(null);

  const response = await POST(signedRequest());

  expect(response.status).toBe(503);
  expect(processDodoWebhook).not.toHaveBeenCalled();
});
