import crypto from 'node:crypto';
import { expect, test } from 'vitest';
import { verifyPolarSignature } from './polar-webhook';

function signedHeaders(payload: string, key: Buffer, timestamp: number) {
  const id = 'webhook-event-1';
  const signature = crypto
    .createHmac('sha256', key)
    .update(`${id}.${timestamp}.${payload}`)
    .digest('base64');

  return new Headers({
    'webhook-id': id,
    'webhook-timestamp': String(timestamp),
    'webhook-signature': `v1,${signature}`,
  });
}

test('verifies Standard Webhooks signatures from newly created Polar endpoints', () => {
  const payload = JSON.stringify({ type: 'order.paid', data: { id: 'order-1' } });
  const timestamp = Math.floor(Date.now() / 1000);
  const rawSecret = crypto.randomBytes(24);
  const secret = `whsec_${rawSecret.toString('base64')}`;

  expect(verifyPolarSignature(payload, signedHeaders(payload, rawSecret, timestamp), secret)).toBe(
    true,
  );
  expect(
    verifyPolarSignature(`${payload} `, signedHeaders(payload, rawSecret, timestamp), secret),
  ).toBe(false);
});

test('still verifies legacy Polar endpoints signed with the full secret', () => {
  const payload = JSON.stringify({ type: 'order.paid', data: { id: 'order-2' } });
  const timestamp = Math.floor(Date.now() / 1000);
  const secret = crypto.randomBytes(12).toString('base64');

  expect(
    verifyPolarSignature(
      payload,
      signedHeaders(payload, Buffer.from(secret, 'utf8'), timestamp),
      secret,
    ),
  ).toBe(true);
});

test('rejects expired Polar webhook signatures', () => {
  const payload = '{}';
  const timestamp = Math.floor(Date.now() / 1000) - 301;

  expect(
    verifyPolarSignature(
      payload,
      signedHeaders(payload, Buffer.from('secret', 'utf8'), timestamp),
      'secret',
    ),
  ).toBe(false);
});
