import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const store = vi.hoisted(() => ({
  hasReplayObjectStore: vi.fn(),
  putReplayPayload: vi.fn(),
  getReplayPayload: vi.fn(),
}));

const prisma = vi.hoisted(() => ({
  client: {
    sessionReplay: {
      count: vi.fn(),
      upsert: vi.fn(),
    },
  },
  rawQuery: vi.fn(),
}));

vi.mock('@/lib/replay-storage', () => ({
  ...store,
  replayObjectKey: (websiteId: string, sessionId: string, chunkIndex: number) =>
    `replay/${websiteId}/${sessionId}/${chunkIndex}.json.gz`,
}));

vi.mock('@/lib/prisma', () => ({ default: prisma }));
vi.mock('@/lib/db', () => ({
  PRISMA: 'prisma',
  CLICKHOUSE: 'clickhouse',
  runQuery: (handlers: Record<string, () => unknown>) => handlers.prisma(),
}));
vi.mock('@/lib/clickhouse', () => ({ default: {} }));
vi.mock('@/lib/kafka', () => ({ default: { enabled: false } }));
vi.mock('@/lib/crypto', () => ({ uuid: () => 'generated-id' }));
vi.mock('@/lib/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { getReplayChunks } from './getReplayChunks';
import { saveRecording } from './saveRecording';

const args = {
  websiteId: 'w1',
  sessionId: 's1',
  chunkIndex: 2,
  events: [{ type: 4, data: { href: '/pricing' } }],
  eventCount: 1,
  startedAt: new Date('2026-12-04T10:00:00Z'),
  endedAt: new Date('2026-12-04T10:01:00Z'),
};

beforeEach(() => {
  vi.clearAllMocks();
  prisma.client.sessionReplay.count.mockResolvedValue(0);
  prisma.client.sessionReplay.upsert.mockImplementation(async input => input);
});

describe('saveRecording', () => {
  test('stores the gzip payload in R2 and an empty BLOB in the row', async () => {
    store.hasReplayObjectStore.mockReturnValue(true);
    store.putReplayPayload.mockResolvedValue(true);

    await saveRecording(args);

    const key = 'replay/w1/s1/2.json.gz';
    expect(store.putReplayPayload).toHaveBeenCalledTimes(1);
    const [storedKey, bytes] = store.putReplayPayload.mock.calls[0];
    expect(storedKey).toBe(key);
    expect(Buffer.from(bytes).subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]));

    const upsert = prisma.client.sessionReplay.upsert.mock.calls[0][0];
    expect(upsert.create.events).toBeInstanceOf(Uint8Array);
    expect(upsert.create.events.length).toBe(0);
    expect(upsert.update.events.length).toBe(0);
  });

  test('keeps the payload in the row when R2 is not bound', async () => {
    store.hasReplayObjectStore.mockReturnValue(false);

    await saveRecording(args);

    expect(store.putReplayPayload).not.toHaveBeenCalled();

    const upsert = prisma.client.sessionReplay.upsert.mock.calls[0][0];
    expect(upsert.create.events.length).toBeGreaterThan(0);
  });

  test('falls back to the row when the R2 write fails', async () => {
    store.hasReplayObjectStore.mockReturnValue(true);
    store.putReplayPayload.mockRejectedValue(new Error('r2 down'));

    await saveRecording(args);

    const upsert = prisma.client.sessionReplay.upsert.mock.calls[0][0];
    expect(upsert.create.events.length).toBeGreaterThan(0);
  });
});

describe('getReplayChunks', () => {
  test('fetches the payload from R2 when the row is empty', async () => {
    const payload = gzipSync(Buffer.from(JSON.stringify(args.events)));
    store.getReplayPayload.mockResolvedValue(new Uint8Array(payload));
    prisma.rawQuery.mockResolvedValue([
      {
        sessionId: 's1',
        events: new Uint8Array(0),
        chunkIndex: 2,
        eventCount: 1,
        startedAt: args.startedAt,
        endedAt: args.endedAt,
      },
    ]);

    const chunks = await getReplayChunks('w1', 's1');

    expect(store.getReplayPayload).toHaveBeenCalledWith('replay/w1/s1/2.json.gz');
    expect(chunks).toHaveLength(1);
    expect(chunks[0].events).toEqual(args.events);
  });

  test('reads the payload from the row when it is present', async () => {
    const payload = gzipSync(Buffer.from(JSON.stringify(args.events)));
    prisma.rawQuery.mockResolvedValue([
      {
        sessionId: 's1',
        events: payload,
        chunkIndex: 2,
        eventCount: 1,
        startedAt: args.startedAt,
        endedAt: args.endedAt,
      },
    ]);

    const chunks = await getReplayChunks('w1', 's1');

    expect(store.getReplayPayload).not.toHaveBeenCalled();
    expect(chunks[0].events).toEqual(args.events);
  });

  test('fails loudly when neither the row nor R2 has the payload', async () => {
    store.getReplayPayload.mockResolvedValue(null);
    prisma.rawQuery.mockResolvedValue([
      {
        sessionId: 's1',
        events: new Uint8Array(0),
        chunkIndex: 2,
        eventCount: 1,
        startedAt: args.startedAt,
        endedAt: args.endedAt,
      },
    ]);

    await expect(getReplayChunks('w1', 's1')).rejects.toThrow('replay_payload_missing');
  });
});
