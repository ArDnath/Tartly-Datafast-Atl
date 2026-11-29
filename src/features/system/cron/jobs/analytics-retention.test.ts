import { beforeEach, describe, expect, test, vi } from 'vitest';
import { getPlan } from '@/lib/plans';
import { runAnalyticsRetentionJob } from './analytics-retention';

const NOW = new Date('2026-11-05T12:00:00.000Z');

const MODELS = [
  'sessionReplay',
  'sessionReplaySaved',
  'eventData',
  'sessionData',
  'paymentDetectionEvent',
  'paymentAttribution',
  'websiteEvent',
  'revenue',
  'payment',
  'subscription',
  'paymentMatch',
  'visitorIdentityLink',
  'visitor',
  'session',
] as const;

function createClient(websites: any[]) {
  const client: any = {
    website: {
      findMany: vi.fn(async () => websites),
    },
    session: {
      deleteMany: vi.fn(async () => ({ count: 1 })),
      count: vi.fn(async () => 1),
    },
  };

  for (const model of MODELS) {
    client[model] ??= {};
    client[model].deleteMany = vi.fn(async () => ({ count: 1 }));
    client[model].updateMany = vi.fn(async () => ({ count: 1 }));
    client[model].count = vi.fn(async () => 1);
  }

  return client;
}

const soloWebsite = {
  id: 'site-solo',
  workspace: { planId: 'solo', platformSubscription: null },
};

const studioWebsite = {
  id: 'site-studio',
  // The confirmed lifetime subscription overrides the workspace mirror.
  workspace: { planId: 'solo', platformSubscription: { planId: 'studio' } },
};

describe('analytics retention job', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('uses the plan retention window and scopes every mutation to one website', async () => {
    const client = createClient([soloWebsite, studioWebsite]);
    const transaction = vi.fn(async <T>(fn: (tx: any) => Promise<T>) => fn(client));

    await runAnalyticsRetentionJob({
      client,
      transaction: transaction as any,
      now: NOW,
      dryRun: false,
    });

    expect(transaction).toHaveBeenCalledTimes(2);

    const days = (count: number) => count * 24 * 60 * 60 * 1000;
    const soloCutoff = new Date(NOW.getTime() - days(getPlan('solo').retentionDays));
    const studioCutoff = new Date(NOW.getTime() - days(getPlan('studio').retentionDays));
    const studioReplayCutoff = new Date(
      NOW.getTime() - days(getPlan('studio').replayRetentionDays),
    );

    expect(client.websiteEvent.deleteMany).toHaveBeenCalledWith({
      where: { websiteId: 'site-solo', createdAt: { lt: soloCutoff } },
    });
    expect(client.websiteEvent.deleteMany).toHaveBeenCalledWith({
      where: { websiteId: 'site-studio', createdAt: { lt: studioCutoff } },
    });
    expect(client.sessionReplay.deleteMany).toHaveBeenCalledWith({
      where: { websiteId: 'site-studio', createdAt: { lt: studioReplayCutoff } },
    });
    expect(client.session.deleteMany).toHaveBeenCalledWith({
      where: { websiteId: 'site-solo', createdAt: { lt: soloCutoff } },
    });
  });

  test('a plan without replay entitlement purges every replay row for that website', async () => {
    const client = createClient([soloWebsite]);

    await runAnalyticsRetentionJob({
      client,
      transaction: async fn => fn(client),
      now: NOW,
      dryRun: false,
    });

    expect(client.sessionReplay.deleteMany).toHaveBeenCalledWith({
      where: { websiteId: 'site-solo' },
    });
    expect(client.sessionReplaySaved.deleteMany).toHaveBeenCalledWith({
      where: { websiteId: 'site-solo' },
    });
  });

  test('a deleted website or workspace purges every analytics payload immediately', async () => {
    const closedWebsite = {
      id: 'site-closed',
      deletedAt: NOW,
      workspace: {
        planId: 'agency',
        deletedAt: NOW,
        platformSubscription: { planId: 'agency' },
      },
    };
    const client = createClient([closedWebsite]);

    const result = await runAnalyticsRetentionJob({
      client,
      transaction: async fn => fn(client),
      now: NOW,
      dryRun: false,
    });

    expect(result.results[0].closed).toBe(true);
    expect(client.websiteEvent.deleteMany).toHaveBeenCalledWith({
      where: { websiteId: 'site-closed', createdAt: { lt: NOW } },
    });
    expect(client.session.deleteMany).toHaveBeenCalledWith({
      where: { websiteId: 'site-closed', createdAt: { lt: NOW } },
    });
    expect(client.sessionReplay.deleteMany).toHaveBeenCalledWith({
      where: { websiteId: 'site-closed' },
    });
  });

  test('dry run counts payload rows without deleting or detaching anything', async () => {
    const client = createClient([soloWebsite, studioWebsite, { id: 'site-null', workspace: null }]);

    const result = await runAnalyticsRetentionJob({
      client,
      transaction: vi.fn(),
      now: NOW,
      dryRun: true,
    });

    expect(result.dryRun).toBe(true);
    expect(result.websites).toBe(3);
    expect(result.results.every(row => row.dryRun)).toBe(true);
    expect(client.sessionReplay.deleteMany).not.toHaveBeenCalled();
    expect(client.websiteEvent.deleteMany).not.toHaveBeenCalled();
    expect(client.payment.updateMany).not.toHaveBeenCalled();
    expect(client.websiteEvent.count).toHaveBeenCalledTimes(3);
  });

  test('only runs for the requested website ids and is idempotent on a second pass', async () => {
    const client = createClient([soloWebsite]);

    await runAnalyticsRetentionJob({
      client,
      transaction: async fn => fn(client),
      now: NOW,
      dryRun: false,
      websiteIds: ['site-solo'],
    });
    await runAnalyticsRetentionJob({
      client,
      transaction: async fn => fn(client),
      now: NOW,
      dryRun: false,
      websiteIds: ['site-solo'],
    });

    expect(client.website.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['site-solo'] } }),
      }),
    );
    expect(client.websiteEvent.deleteMany).toHaveBeenCalledTimes(2);
    expect(client.websiteEvent.deleteMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ websiteId: 'site-solo' }),
      }),
    );
    expect(client.websiteEvent.deleteMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({ websiteId: 'site-solo' }),
      }),
    );
  });

  test('never mutates a row without a website boundary', async () => {
    const client = createClient([soloWebsite]);

    await runAnalyticsRetentionJob({
      client,
      transaction: async fn => fn(client),
      now: NOW,
      dryRun: false,
    });

    for (const model of MODELS) {
      for (const call of client[model].deleteMany.mock.calls) {
        expect(call[0]?.where?.websiteId).toBe('site-solo');
      }
      for (const call of client[model].updateMany.mock.calls) {
        expect(call[0]?.where?.websiteId).toBe('site-solo');
      }
    }
  });
});
