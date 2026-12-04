import { createHash } from 'node:crypto';
import { startOfDay, startOfMonth, startOfWeek } from 'date-fns';
import { v5 } from 'uuid';
import { describe, expect, it } from 'vitest';
import { getClientEventId } from '@/features/analytics/lib/event-id';
import {
  getTrackingSessionId,
  getTrackingVisitorId,
} from '@/features/analytics/lib/tracking-identity';
import { getSalt, hash, secret } from '@/lib/crypto';
import {
  clientEventId,
  deriveSessionToken,
  deriveVisitorToken,
  hashHex,
  periodStartUtc,
  secretFrom,
  trackingSessionId,
  trackingVisitorId,
  truncateToken,
  uuidFromParts,
  uuidV5,
  visitorSalt,
} from './identity';

/**
 * These tests compare the Workers implementation against the REAL Node
 * helpers, not against hand-written fixtures. If either side changes the id
 * derivation, the dual-run window in CF-2 would silently split visitors — this
 * suite is the guard.
 *
 * APP_SECRET is provided by vitest.config.ts (`TZ=UTC` as well).
 */
const APP_SECRET = process.env.APP_SECRET as string;
const WEBSITE_ID = '11111111-1111-4111-8111-111111111111';

describe('hash primitives', () => {
  it('hashHex equals node:crypto sha512 over the concatenated parts', () => {
    const parts = ['alpha', '', 'beta', '42'];
    const expected = createHash('sha512').update(parts.join('')).digest('hex');
    return expect(hashHex(...parts)).resolves.toBe(expected);
  });

  it('hashHex matches src/lib/crypto.ts hash()', async () => {
    await expect(hashHex('a', 'b', 'c')).resolves.toBe(hash('a', 'b', 'c'));
  });

  it('secretFrom matches secret()', async () => {
    await expect(secretFrom(APP_SECRET)).resolves.toBe(secret());
  });
});

describe('uuid derivation parity', () => {
  it('uuidV5 matches the uuid package for the DNS namespace', async () => {
    const name = 'parity-check-name';
    await expect(uuidV5(name)).resolves.toBe(v5(name, v5.DNS));
    await expect(uuidV5(name)).resolves.toBe(v5(name, v5.DNS));
  });

  it('uuidFromParts matches src/lib/crypto uuid(...args)', async () => {
    const parts = [WEBSITE_ID, 'visitor', 'token-xyz'];
    const expected = v5(hash(...parts, secret()), v5.DNS);
    await expect(uuidFromParts(parts, APP_SECRET)).resolves.toBe(expected);
  });

  it('derives the same visitor id as getTrackingVisitorId', async () => {
    const token = 'v_token_123';
    await expect(trackingVisitorId(WEBSITE_ID, token, APP_SECRET)).resolves.toBe(
      getTrackingVisitorId(WEBSITE_ID, token),
    );
  });

  it('derives the same session id as getTrackingSessionId', async () => {
    const token = 's_token_123';
    await expect(trackingSessionId(WEBSITE_ID, token, APP_SECRET)).resolves.toBe(
      getTrackingSessionId(WEBSITE_ID, token),
    );
  });

  it('derives the same event id as getClientEventId', async () => {
    const clientKey = 'e_8f0d5c0e-1d3a-4d2b-9a1f-1234567890ab';
    await expect(clientEventId(WEBSITE_ID, clientKey, APP_SECRET)).resolves.toBe(
      getClientEventId(WEBSITE_ID, clientKey),
    );
  });

  it('produces a v5 UUID shape', async () => {
    const id = await trackingVisitorId(WEBSITE_ID, 'token', APP_SECRET);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('salt periods', () => {
  const sample = Date.UTC(2026, 11, 2, 13, 45, 12);

  it('month salt matches getSalt("month")', async () => {
    const expected = getSalt('month', new Date(sample));
    await expect(visitorSalt('month', sample)).resolves.toBe(expected);
  });

  it('day salt matches getSalt("day")', async () => {
    const expected = getSalt('day', new Date(sample));
    await expect(visitorSalt('day', sample)).resolves.toBe(expected);
  });

  it('week salt matches getSalt("week")', async () => {
    const expected = getSalt('week', new Date(sample));
    await expect(visitorSalt('week', sample)).resolves.toBe(expected);
  });

  it('period starts match date-fns when the process is UTC', () => {
    const date = new Date(sample);
    expect(periodStartUtc('day', sample)).toBe(startOfDay(date).toUTCString());
    expect(periodStartUtc('week', sample)).toBe(startOfWeek(date).toUTCString());
    expect(periodStartUtc('month', sample)).toBe(startOfMonth(date).toUTCString());
  });
});

describe('cookieless token derivation', () => {
  const occurredAt = Date.UTC(2026, 11, 2, 10, 0, 0);

  it('matches the handler.ts formula for a visitor token', async () => {
    const args = {
      websiteId: WEBSITE_ID,
      ip: '203.0.113.7',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      saltRotation: 'month',
      occurredAt,
      appSecret: APP_SECRET,
    };
    const expected = hash(
      WEBSITE_ID,
      args.ip,
      args.userAgent,
      getSalt('month', new Date(occurredAt)),
      secret(),
    );

    await expect(deriveVisitorToken(args)).resolves.toBe(expected.slice(0, 100));
  });

  it('substitutes "unknown" for a missing IP, like the Node collector', async () => {
    const expected = hash(
      WEBSITE_ID,
      'unknown',
      'ua',
      getSalt('month', new Date(occurredAt)),
      secret(),
    );
    await expect(
      deriveVisitorToken({
        websiteId: WEBSITE_ID,
        ip: '',
        userAgent: 'ua',
        saltRotation: 'month',
        occurredAt,
        appSecret: APP_SECRET,
      }),
    ).resolves.toBe(expected.slice(0, 100));
  });

  it('is stable inside a month and changes across months', async () => {
    const base = {
      websiteId: WEBSITE_ID,
      ip: '203.0.113.7',
      userAgent: 'ua',
      saltRotation: 'month',
      appSecret: APP_SECRET,
    };
    const first = await deriveVisitorToken({ ...base, occurredAt });
    const sameMonth = await deriveVisitorToken({
      ...base,
      occurredAt: occurredAt + 24 * 60 * 60 * 1000,
    });
    const nextMonth = await deriveVisitorToken({
      ...base,
      occurredAt: Date.UTC(2027, 0, 2),
    });

    expect(first).toBe(sameMonth);
    expect(first).not.toBe(nextMonth);
  });

  it('30-minute session bucket matches the handler formula', async () => {
    const visitorToken = 'visitor-token';
    const expected = hash(visitorToken, String(Math.floor(occurredAt / (30 * 60 * 1000))));
    await expect(deriveSessionToken(visitorToken, occurredAt)).resolves.toBe(
      expected.slice(0, 100),
    );

    const sameBucket = await deriveSessionToken(visitorToken, occurredAt + 29 * 60 * 1000);
    const nextBucket = await deriveSessionToken(visitorToken, occurredAt + 30 * 60 * 1000);
    expect(sameBucket).toBe(expected.slice(0, 100));
    expect(nextBucket).not.toBe(expected);
  });

  it('truncates tokens to the stored width', () => {
    const long = 'x'.repeat(500);
    expect(truncateToken(long)).toHaveLength(100);
    expect(truncateToken('short')).toBe('short');
  });
});
