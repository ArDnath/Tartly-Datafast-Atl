import { describe, expect, test, vi } from 'vitest';
import { runUsageNoticeJob } from './usage-notices';

const NOW = new Date('2026-11-15T04:00:00.000Z');
const PERIOD_START = new Date('2026-11-01T00:00:00.000Z');
const PERIOD_END = new Date('2026-12-01T00:00:00.000Z');

function createClient(periods: any[]) {
  return {
    usagePeriod: {
      findMany: vi.fn(async () => periods),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
  };
}

function confirmedSubscription(overrides: Record<string, unknown> = {}) {
  return {
    planId: 'solo',
    lifecycleStatus: 'LIFETIME',
    cancelAtPeriodEnd: false,
    currentPeriodEnd: PERIOD_END,
    paymentConfirmedAt: new Date('2026-11-01T00:00:00.000Z'),
    pastDueEndsAt: null,
    ...overrides,
  };
}

function period(overrides: Record<string, unknown> = {}) {
  return {
    workspaceId: 'workspace-1',
    periodStart: PERIOD_START,
    periodEnd: PERIOD_END,
    eventsCount: 80_000,
    warningNotifiedAt: null,
    limitNotifiedAt: null,
    workspace: {
      name: 'Acme',
      planId: 'solo',
      subscriptionStatus: 'incomplete',
      platformSubscription: confirmedSubscription(),
      addOns: [],
      owner: { username: 'owner@example.com', deletedAt: null, suspendedAt: null },
    },
    ...overrides,
  };
}

const options = {
  now: NOW,
  origin: 'https://app.test',
};

describe('usage notices job', () => {
  test('sends one warning at 80% and marks the period', async () => {
    const client = createClient([period()]);
    const send = vi.fn(async (_message: any) => {});

    const result = await runUsageNoticeJob({ ...options, client, send });

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({
      to: 'owner@example.com',
      level: 'warning',
      used: 80_000,
      limit: 100_000,
      billingUrl: 'https://app.test/app/settings/billing',
    });
    expect(client.usagePeriod.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { workspaceId: 'workspace-1', periodStart: PERIOD_START, warningNotifiedAt: null },
        data: { warningNotifiedAt: NOW },
      }),
    );
    expect(result.sent).toBe(1);
  });

  test('does not resend a warning that was already sent', async () => {
    const client = createClient([period({ warningNotifiedAt: new Date() })]);
    const send = vi.fn(async (_message: any) => {});

    const result = await runUsageNoticeJob({ ...options, client, send });

    expect(send).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
  });

  test('sends the limit notice once the allowance is exhausted', async () => {
    const client = createClient([period({ eventsCount: 100_000 })]);
    const send = vi.fn(async (_message: any) => {});

    await runUsageNoticeJob({ ...options, client, send });

    expect(send.mock.calls[0][0]).toMatchObject({ level: 'limit', percentage: 100 });
    expect(client.usagePeriod.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { limitNotifiedAt: NOW } }),
    );
  });

  test('skips suspended workspaces and suspended owners', async () => {
    const client = createClient([
      period({
        workspace: {
          name: 'Suspended',
          planId: 'solo',
          subscriptionStatus: 'incomplete',
          platformSubscription: confirmedSubscription(),
          addOns: [],
          owner: { username: 'owner@example.com', deletedAt: null, suspendedAt: null },
        },
      }),
      period({
        workspaceId: 'workspace-2',
        workspace: {
          name: 'Owner suspended',
          planId: 'solo',
          subscriptionStatus: 'incomplete',
          platformSubscription: null,
          addOns: [],
          owner: { username: 'owner@example.com', deletedAt: null, suspendedAt: new Date() },
        },
      }),
    ]);
    const send = vi.fn(async (_message: any) => {});

    const result = await runUsageNoticeJob({ ...options, client, send });

    // The job query filters workspace suspension in SQL; the owner check is in code.
    expect(send).toHaveBeenCalledTimes(1);
    expect(result.scanned).toBe(2);
  });

  test('skips an authorised subscription with no confirmed payment', async () => {
    const client = createClient([
      period({
        workspace: {
          name: 'Unconfirmed',
          planId: 'solo',
          subscriptionStatus: 'active',
          platformSubscription: confirmedSubscription({
            lifecycleStatus: 'INCOMPLETE',
            paymentConfirmedAt: null,
          }),
          addOns: [],
          owner: { username: 'owner@example.com', deletedAt: null, suspendedAt: null },
        },
      }),
    ]);
    const send = vi.fn(async (_message: any) => {});

    const result = await runUsageNoticeJob({ ...options, client, send });

    expect(send).not.toHaveBeenCalled();
    expect(result.sent).toBe(0);
  });

  test('leaves the timestamp unset when the email provider fails', async () => {
    const client = createClient([period()]);
    const send = vi.fn(async () => {
      throw new Error('provider down');
    });

    const result = await runUsageNoticeJob({ ...options, client, send });

    expect(client.usagePeriod.updateMany).not.toHaveBeenCalled();
    expect(result.failed).toBe(1);
    expect(result.results[0].error).toContain('provider down');
  });

  test('uses active add-on capacity instead of the base plan allowance', async () => {
    const client = createClient([
      period({
        eventsCount: 280_000,
        workspace: {
          name: 'Acme',
          planId: 'solo',
          subscriptionStatus: 'incomplete',
          platformSubscription: confirmedSubscription({ planId: 'solo' }),
          // Solo 100k + one +250k events add-on = 350k.
          addOns: [{ addOnId: 'events_250k' }],
          owner: { username: 'owner@example.com', deletedAt: null, suspendedAt: null },
        },
      }),
    ]);
    const send = vi.fn(async (_message: any) => {});

    await runUsageNoticeJob({ ...options, client, send });

    expect(send.mock.calls[0][0]).toMatchObject({
      level: 'warning',
      used: 280_000,
      limit: 350_000,
    });
  });

  test('uses the provider plan when a lifetime purchase is confirmed', async () => {
    const client = createClient([
      period({
        eventsCount: 800_000,
        workspace: {
          name: 'Acme',
          planId: 'solo',
          subscriptionStatus: 'incomplete',
          platformSubscription: confirmedSubscription({ planId: 'agency' }),
          // Agency 500k + one +500k events add-on = 1M.
          addOns: [{ addOnId: 'events_500k' }],
          owner: { username: 'owner@example.com', deletedAt: null, suspendedAt: null },
        },
      }),
    ]);
    const send = vi.fn(async (_message: any) => {});

    await runUsageNoticeJob({ ...options, client, send });

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ level: 'warning', limit: 1_000_000 });
  });
});
