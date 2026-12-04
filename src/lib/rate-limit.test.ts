import { beforeEach, expect, test, vi } from 'vitest';

const rawQuery = vi.fn();

vi.mock('@/lib/prisma', () => ({
  default: {
    rawQuery: rawQuery,
  },
}));

const { consumeRateLimit, hashRateLimitSubject, isAllowedByRateLimit, rateLimitKey } = await import(
  './rate-limit'
);

beforeEach(() => {
  vi.clearAllMocks();
});

test('allows requests up to the limit', async () => {
  rawQuery.mockResolvedValue([{ count: 5, expires_at: new Date(Date.now() + 60_000) }]);

  await expect(
    consumeRateLimit({ key: 'login:ip:one', limit: 5, windowSeconds: 60 }),
  ).resolves.toMatchObject({
    allowed: true,
    remaining: 0,
    limit: 5,
  });
});

test('blocks requests over the limit and returns a retry window', async () => {
  rawQuery.mockResolvedValue([{ count: 6, expires_at: new Date(Date.now() + 30_000) }]);

  await expect(
    consumeRateLimit({ key: 'login:ip:one', limit: 5, windowSeconds: 60 }),
  ).resolves.toMatchObject({
    allowed: false,
    remaining: 0,
  });
});

test('fails open if the counter store is unavailable', async () => {
  rawQuery.mockRejectedValue(new Error('database unavailable'));

  await expect(
    consumeRateLimit({ key: 'login:ip:one', limit: 5, windowSeconds: 60 }),
  ).resolves.toMatchObject({
    allowed: true,
  });
});

test('accepts a string timestamp from D1 as well as a Date from PostgreSQL', async () => {
  rawQuery.mockResolvedValue([
    { count: 1, expires_at: new Date(Date.now() + 60_000).toISOString() },
  ]);

  await expect(
    consumeRateLimit({ key: 'login:ip:one', limit: 5, windowSeconds: 60 }),
  ).resolves.toMatchObject({ allowed: true, remaining: 4, retryAfterSeconds: 60 });
});

test('builds scoped keys and hashes subjects', () => {
  expect(rateLimitKey('login:ip', 'one', undefined, 'two')).toBe('login:ip:one:two');
  expect(hashRateLimitSubject('203.0.113.9')).toHaveLength(32);
  expect(hashRateLimitSubject('203.0.113.9')).not.toContain('203.0.113.9');
});

test('allows the first request and rejects only above the limit', () => {
  expect(isAllowedByRateLimit(1, 1_200)).toBe(true);
  expect(isAllowedByRateLimit(1_200, 1_200)).toBe(true);
  expect(isAllowedByRateLimit(1_201, 1_200)).toBe(false);
});
