import { beforeEach, expect, test, vi } from 'vitest';
import { parseCollectorCacheToken } from '@/features/analytics/lib/collector-cache';
import { getClientInfo } from '@/features/analytics/lib/detect';
import {
  createSession,
  saveEvent,
  updateSessionDistinctId,
} from '@/features/analytics/server/queries/sql';
import {
  ensureVisitorContext,
  upsertCustomerIdentityLink,
  upsertVisitorContext,
} from '@/features/payments/server/queries/attribution';
import { getWorkspaceEntitlements } from '@/lib/entitlements';
import { fetchWebsite } from '@/lib/load';
import { parseRequest } from '@/lib/request';
import { releaseEventUsage, reserveEventUsage } from '@/lib/usage';
import { getWebsiteAttributionRuntimeConfig } from '@/queries/prisma/website';
import { POST } from './handler';

vi.mock('@/features/analytics/lib/collector-cache', () => ({
  createCollectorCacheToken: vi.fn(() => 'collector-cache'),
  parseCollectorCacheToken: vi.fn(),
}));

vi.mock('@/features/analytics/lib/cross-domain-linker', () => ({
  CROSS_DOMAIN_LINKER_TTL_MS: 300000,
  createCrossDomainLinker: vi.fn(() => 'cross-domain-linker'),
  parseCrossDomainLinker: vi.fn(),
}));

vi.mock('@/lib/crypto', () => ({
  getSalt: vi.fn(() => 'salt'),
  hash: vi.fn((...args: string[]) => args.join('|')),
  secret: vi.fn(() => 'secret'),
  uuid: vi.fn(() => '11111111-1111-4111-8111-111111111111'),
}));

vi.mock('@/features/analytics/lib/detect', () => ({
  getClientInfo: vi.fn(),
  hasBlockedIp: vi.fn(() => false),
}));

vi.mock('@/lib/load', () => ({
  fetchWebsite: vi.fn(),
}));

vi.mock('@/lib/entitlements', () => ({
  getWorkspaceEntitlements: vi.fn(),
}));

vi.mock('@/lib/usage', () => ({
  EVENT_GRACE: 1_000,
  isBillableEvent: (eventType: number) => eventType >= 1 && eventType <= 4,
  reserveEventUsage: vi.fn(),
  releaseEventUsage: vi.fn(),
}));

vi.mock('@/lib/request', () => ({
  parseRequest: vi.fn(),
}));

vi.mock('@/features/payments/server/queries/attribution', () => ({
  ensureVisitorContext: vi.fn(),
  savePaymentDetectionEvent: vi.fn(),
  upsertCustomerIdentityLink: vi.fn(),
  upsertVisitorContext: vi.fn(),
}));

vi.mock('@/queries/prisma/website', () => ({
  getWebsiteAttributionRuntimeConfig: vi.fn(),
}));

vi.mock('@/queries/prisma', () => ({
  getLink: vi.fn(),
  getPixel: vi.fn(),
}));

vi.mock('@/features/analytics/server/queries/sql', () => ({
  createSession: vi.fn(),
  saveEvent: vi.fn(),
  saveSessionData: vi.fn(),
  updateSessionDistinctId: vi.fn(),
}));

const websiteId = '5ca9c481-3222-48b6-8bfa-b13e9d8e9209';

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchWebsite).mockResolvedValue({ id: websiteId } as any);
  vi.mocked(getClientInfo).mockResolvedValue({
    ip: '203.0.113.1',
    userAgent: 'Mozilla/5.0 Chrome/126',
    device: 'desktop',
    browser: 'chrome',
    os: 'macos',
    country: 'TH',
    region: '10',
    city: 'Bangkok',
  } as any);
  vi.mocked(getWebsiteAttributionRuntimeConfig).mockResolvedValue(null);
  vi.mocked(upsertVisitorContext).mockImplementation(
    async input => ({ id: input.visitorId }) as any,
  );
  vi.mocked(saveEvent).mockResolvedValue('event-1');
});

test('a pageview still captures visitor context after identify established the cache', async () => {
  vi.mocked(parseRequest)
    .mockResolvedValueOnce({
      body: {
        type: 'identify',
        payload: {
          website: websiteId,
          visitorId: 'v_visitor',
          sessionId: 's_session',
        },
      },
    } as any)
    .mockResolvedValueOnce({
      body: {
        type: 'event',
        payload: {
          website: websiteId,
          visitorId: 'v_visitor',
          sessionId: 's_session',
          hostname: 'shop.example',
          url: 'https://shop.example/pricing?utm_source=launch',
          referrer: '',
        },
      },
    } as any);
  vi.mocked(parseCollectorCacheToken).mockReturnValue({
    purpose: 'collector-cache',
    websiteId,
    visitorId: '11111111-1111-4111-8111-111111111111',
    sessionId: '22222222-2222-4222-8222-222222222222',
  });

  await POST(new Request('https://collector.example/api/send', { method: 'POST' }));
  await POST(
    new Request('https://collector.example/api/send', {
      method: 'POST',
      headers: { 'x-talivia-cache': 'collector-cache' },
    }),
  );

  expect(createSession).toHaveBeenCalledTimes(1);
  expect(ensureVisitorContext).toHaveBeenCalledTimes(1);
  expect(vi.mocked(ensureVisitorContext).mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(createSession).mock.invocationCallOrder[0],
  );
  expect(upsertVisitorContext).toHaveBeenCalledTimes(2);
  expect(upsertVisitorContext).toHaveBeenLastCalledWith(
    expect.objectContaining({
      websiteId,
      sessionId: '22222222-2222-4222-8222-222222222222',
      source: 'launch',
      landingPath: '/pricing',
      captureFirstTouch: true,
    }),
  );
});

test('identify links and updates a session when called with only a user id', async () => {
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'identify',
      payload: {
        website: websiteId,
        visitorId: 'v_visitor',
        sessionId: 's_session',
        id: 'user-123',
      },
    },
  } as any);

  await POST(new Request('https://collector.example/api/send', { method: 'POST' }));

  expect(upsertCustomerIdentityLink).toHaveBeenCalledWith(
    expect.objectContaining({
      websiteId,
      externalCustomerId: 'user-123',
    }),
  );
  expect(updateSessionDistinctId).toHaveBeenCalledWith(
    websiteId,
    '11111111-1111-4111-8111-111111111111',
    'user-123',
  );
});

test.each([
  ['identify', { id: 'user-123' }],
  ['performance', { hostname: 'shop.example', url: 'https://shop.example/', lcp: 1200 }],
  ['linker', { linker: 'cross-domain-token' }],
] as const)(
  'does not reserve billable usage for a paid %s collection',
  async (type, extraPayload) => {
    const workspaceId = '6b7c2d44-8f25-4b50-8d4f-9f0f3b1f1b1b';

    vi.mocked(fetchWebsite).mockResolvedValue({ id: websiteId, workspaceId } as any);
    vi.mocked(getWorkspaceEntitlements).mockResolvedValue({
      active: true,
      plan: { eventsPerMonth: 50_000 },
    } as any);
    vi.mocked(reserveEventUsage).mockResolvedValue({
      allowed: true,
      used: 1,
      limit: 50_000,
      hardLimit: 51_000,
    });
    vi.mocked(parseRequest).mockResolvedValue({
      body: {
        type,
        payload: {
          website: websiteId,
          visitorId: 'v_visitor',
          sessionId: 's_session',
          ...extraPayload,
        },
      },
    } as any);

    const response = await POST(
      new Request('https://collector.example/api/send', { method: 'POST' }),
    );

    expect(response.status).toBe(200);
    expect(reserveEventUsage).not.toHaveBeenCalled();
    expect(releaseEventUsage).not.toHaveBeenCalled();
  },
);

test('allows non-billable collections while a workspace is unpaid', async () => {
  const workspaceId = '6b7c2d44-8f25-4b50-8d4f-9f0f3b1f1b1b';

  vi.mocked(fetchWebsite).mockResolvedValue({ id: websiteId, workspaceId } as any);
  vi.mocked(getWorkspaceEntitlements).mockResolvedValue({
    active: false,
    setup: true,
    plan: { eventsPerMonth: 50_000 },
  } as any);
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'identify',
      payload: {
        website: websiteId,
        visitorId: 'v_visitor',
        sessionId: 's_session',
        id: 'user-123',
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );

  expect(response.status).toBe(200);
  expect(updateSessionDistinctId).toHaveBeenCalled();
  expect(reserveEventUsage).not.toHaveBeenCalled();
});

test('applies the idempotency key to performance beacons and treats retries as duplicates', async () => {
  vi.mocked(saveEvent).mockRejectedValueOnce({ code: 'P2002' });
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'performance',
      payload: {
        website: websiteId,
        visitorId: 'v_visitor',
        sessionId: 's_session',
        hostname: 'shop.example',
        url: 'https://shop.example/',
        eventId: 'web-vital-123',
        lcp: 1200,
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body).toMatchObject({ ok: true, duplicate: true });
  expect(saveEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      eventId: '11111111-1111-4111-8111-111111111111',
      eventType: 5,
    }),
  );
  expect(releaseEventUsage).not.toHaveBeenCalled();
});

test('pauses billable ingestion when the workspace hard limit is reached', async () => {
  const workspaceId = '6b7c2d44-8f25-4b50-8d4f-9f0f3b1f1b1b';

  vi.mocked(fetchWebsite).mockResolvedValue({ id: websiteId, workspaceId } as any);
  vi.mocked(getWorkspaceEntitlements).mockResolvedValue({
    active: true,
    plan: { eventsPerMonth: 50_000 },
  } as any);
  vi.mocked(reserveEventUsage).mockResolvedValue({
    allowed: false,
    used: 51_000,
    limit: 50_000,
    hardLimit: 51_000,
  });
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'event',
      payload: {
        website: websiteId,
        visitorId: 'v_visitor',
        sessionId: 's_session',
        hostname: 'shop.example',
        url: 'https://shop.example/pricing',
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );
  const body = await response.json();

  expect(body).toMatchObject({ ok: false, reason: 'usage_limit_reached' });
  expect(saveEvent).not.toHaveBeenCalled();
  expect(releaseEventUsage).not.toHaveBeenCalled();
});

test('rejects a website whose workspace is unavailable before creating a session', async () => {
  const workspaceId = '6b7c2d44-8f25-4b50-8d4f-9f0f3b1f1b1b';

  vi.mocked(fetchWebsite).mockResolvedValue({ id: websiteId, workspaceId } as any);
  vi.mocked(getWorkspaceEntitlements).mockResolvedValue(null);
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'event',
      payload: {
        website: websiteId,
        visitorId: 'v_visitor',
        sessionId: 's_session',
        hostname: 'shop.example',
        url: 'https://shop.example/pricing',
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );

  expect(response.status).toBe(403);
  expect(createSession).not.toHaveBeenCalled();
  expect(saveEvent).not.toHaveBeenCalled();
  expect(reserveEventUsage).not.toHaveBeenCalled();
});

test('rejects an unpaid workspace before creating a session', async () => {
  const workspaceId = '6b7c2d44-8f25-4b50-8d4f-9f0f3b1f1b1b';

  vi.mocked(fetchWebsite).mockResolvedValue({ id: websiteId, workspaceId } as any);
  vi.mocked(getWorkspaceEntitlements).mockResolvedValue({
    active: false,
    setup: true,
    plan: { eventsPerMonth: 50_000 },
  } as any);
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'event',
      payload: {
        website: websiteId,
        visitorId: 'v_visitor',
        sessionId: 's_session',
        hostname: 'shop.example',
        url: 'https://shop.example/pricing',
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );
  const body = await response.json();

  expect(body).toMatchObject({ ok: false, reason: 'subscription_required', limit: 0 });
  expect(reserveEventUsage).not.toHaveBeenCalled();
  expect(createSession).not.toHaveBeenCalled();
});

test('releases the reservation when the event write fails', async () => {
  const workspaceId = '6b7c2d44-8f25-4b50-8d4f-9f0f3b1f1b1b';
  const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});

  vi.mocked(fetchWebsite).mockResolvedValue({ id: websiteId, workspaceId } as any);
  vi.mocked(getWorkspaceEntitlements).mockResolvedValue({
    active: true,
    plan: { eventsPerMonth: 50_000 },
  } as any);
  vi.mocked(reserveEventUsage).mockResolvedValue({
    allowed: true,
    used: 1,
    limit: 50_000,
    hardLimit: 51_000,
  });
  vi.mocked(saveEvent).mockRejectedValueOnce(new Error('write failed'));
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'event',
      payload: {
        website: websiteId,
        visitorId: 'v_visitor',
        sessionId: 's_session',
        hostname: 'shop.example',
        url: 'https://shop.example/pricing',
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );

  expect(response.status).toBe(500);
  expect(releaseEventUsage).toHaveBeenCalledWith(workspaceId);

  consoleLog.mockRestore();
});

test('treats a retried client event id as one event and releases the second reservation', async () => {
  const workspaceId = '6b7c2d44-8f25-4b50-8d4f-9f0f3b1f1b1b';

  vi.mocked(fetchWebsite).mockResolvedValue({ id: websiteId, workspaceId } as any);
  vi.mocked(getWorkspaceEntitlements).mockResolvedValue({
    active: true,
    plan: { eventsPerMonth: 50_000 },
  } as any);
  vi.mocked(reserveEventUsage).mockResolvedValue({
    allowed: true,
    used: 2,
    limit: 50_000,
    hardLimit: 51_000,
  });
  vi.mocked(saveEvent).mockRejectedValueOnce({ code: 'P2002' });
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'event',
      payload: {
        website: websiteId,
        visitorId: 'v_visitor',
        sessionId: 's_session',
        hostname: 'shop.example',
        url: 'https://shop.example/pricing',
        eventId: 'client-event-123',
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body).toMatchObject({ ok: true, duplicate: true });
  expect(saveEvent).toHaveBeenCalledWith(
    expect.objectContaining({ eventId: '11111111-1111-4111-8111-111111111111' }),
  );
  expect(releaseEventUsage).toHaveBeenCalledWith(workspaceId);
});

test('applies the idempotency key to link events too', async () => {
  const { getLink } = await import('@/queries/prisma');
  const linkId = '7ca9c481-3222-48b6-8bfa-b13e9d8e9210';

  vi.mocked(getLink).mockResolvedValue({ id: linkId, deletedAt: null } as any);
  vi.mocked(saveEvent).mockRejectedValueOnce({ code: 'P2002' });
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'event',
      payload: {
        link: linkId,
        url: 'https://shop.example/link',
        eventId: 'link-click-123',
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );
  const body = await response.json();

  expect(response.status).toBe(200);
  expect(body).toMatchObject({ ok: true, duplicate: true });
  expect(saveEvent).toHaveBeenCalledWith(
    expect.objectContaining({ eventId: '11111111-1111-4111-8111-111111111111' }),
  );
});

test('rejects a legacy pixel id that is actually another website id', async () => {
  const { getPixel } = await import('@/queries/prisma');
  vi.mocked(getPixel).mockResolvedValue(null);
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'event',
      payload: {
        pixel: websiteId,
        url: 'https://evil.example/',
        name: 'refund',
        data: { revenue: 100000, currency: 'USD' },
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );

  expect(response.status).toBe(400);
  expect(createSession).not.toHaveBeenCalled();
  expect(saveEvent).not.toHaveBeenCalled();
});

test('accepts a cookieless event and derives a salted visitor identity server-side', async () => {
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'event',
      payload: {
        website: websiteId,
        sessionId: 's_tab',
        hostname: 'shop.example',
        url: 'https://shop.example/pricing',
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );

  expect(response.status).toBe(200);
  expect(createSession).toHaveBeenCalledWith(
    expect.objectContaining({
      websiteId,
      visitorId: expect.any(String),
    }),
  );
});

test('derives both identities when a server-side caller sends no tokens', async () => {
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'event',
      payload: {
        website: websiteId,
        hostname: 'shop.example',
        url: 'https://shop.example/',
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );

  expect(response.status).toBe(200);
  expect(createSession).toHaveBeenCalledWith(
    expect.objectContaining({
      websiteId,
      id: expect.any(String),
      visitorId: expect.any(String),
    }),
  );
});

test('rejects an event backdated beyond the accepted window', async () => {
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'event',
      payload: {
        website: websiteId,
        sessionId: 's_tab',
        timestamp: Math.floor(Date.now() / 1000) - 8 * 24 * 60 * 60,
        hostname: 'shop.example',
        url: 'https://shop.example/',
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );

  expect(response.status).toBe(400);
  expect(reserveEventUsage).not.toHaveBeenCalled();
  expect(createSession).not.toHaveBeenCalled();
});

test('accepts a recently delayed event inside the window', async () => {
  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'event',
      payload: {
        website: websiteId,
        sessionId: 's_tab',
        timestamp: Math.floor(Date.now() / 1000) - 60 * 60,
        hostname: 'shop.example',
        url: 'https://shop.example/',
      },
    },
  } as any);

  const response = await POST(
    new Request('https://collector.example/api/send', { method: 'POST' }),
  );

  expect(response.status).toBe(200);
  expect(createSession).toHaveBeenCalled();
});

test('stores and derives identity from the same 100-character token width', async () => {
  const longVisitor = 'v'.repeat(128);
  const longSession = 's'.repeat(128);

  vi.mocked(parseRequest).mockResolvedValue({
    body: {
      type: 'event',
      payload: {
        website: websiteId,
        visitorId: longVisitor,
        sessionId: longSession,
        hostname: 'shop.example',
        url: 'https://shop.example/',
      },
    },
  } as any);

  await POST(new Request('https://collector.example/api/send', { method: 'POST' }));

  expect(ensureVisitorContext).toHaveBeenCalledWith(
    expect.objectContaining({
      visitorToken: longVisitor.slice(0, 100),
    }),
  );
});
