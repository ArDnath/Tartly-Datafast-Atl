import { gzipSync } from 'node:zlib';

const MAX_REPLAY_CHUNKS_PER_SESSION = 500;
const MAX_REPLAY_SERIALIZED_BYTES = 10 * 1024 * 1024;

import clickhouse from '@/lib/clickhouse';
import { uuid } from '@/lib/crypto';
import { CLICKHOUSE, PRISMA, runQuery } from '@/lib/db';
import kafka from '@/lib/kafka';
import { logger } from '@/lib/logger';
import prisma from '@/lib/prisma';
import { hasReplayObjectStore, putReplayPayload, replayObjectKey } from '@/lib/replay-storage';

export interface SaveRecordingArgs {
  websiteId: string;
  sessionId: string;
  chunkIndex: number;
  events: any[];
  eventCount: number;
  startedAt: Date;
  endedAt: Date;
}

export async function countReplayChunks(websiteId: string, sessionId: string) {
  return runQuery({
    [PRISMA]: async () =>
      prisma.client.sessionReplay.count({
        where: { websiteId, sessionId },
      }),
    [CLICKHOUSE]: async () => {
      const rows = await clickhouse.rawQuery<Array<{ count: number }>>(
        `select count() as count from session_replay where website_id = {{websiteId::uuid}} and session_id = {{sessionId::uuid}}`,
        { websiteId, sessionId },
      );

      return Number(rows[0]?.count ?? 0);
    },
  }) as Promise<number>;
}

export async function saveRecording(args: SaveRecordingArgs) {
  return runQuery({
    [PRISMA]: () => relationalQuery(args),
    [CLICKHOUSE]: () => clickhouseQuery(args),
  });
}

async function relationalQuery({
  websiteId,
  sessionId,
  chunkIndex,
  events,
  eventCount,
  startedAt,
  endedAt,
}: SaveRecordingArgs) {
  const serialized = JSON.stringify(events);

  if (Buffer.byteLength(serialized, 'utf-8') > MAX_REPLAY_SERIALIZED_BYTES) {
    throw new Error('replay_chunk_too_large');
  }

  const existingChunks = await prisma.client.sessionReplay.count({
    where: { websiteId, sessionId },
  });

  if (existingChunks >= MAX_REPLAY_CHUNKS_PER_SESSION) {
    throw new Error('replay_chunk_limit');
  }

  const compressed = gzipSync(Buffer.from(serialized, 'utf-8'));

  // D1's 2 MB value cap cannot hold a 10 MB chunk. With the REPLAY bucket bound
  // the payload goes to R2 and the row stores an empty BLOB; the reader checks
  // the row length and fetches from R2 when it is empty. If the R2 write fails
  // we fall back to the row so a smaller chunk still lands.
  const storedEvents = (await storeReplayPayload(
    replayObjectKey(websiteId, sessionId, chunkIndex),
    compressed,
  ))
    ? new Uint8Array(0)
    : (compressed as any);

  return prisma.client.sessionReplay.upsert({
    where: {
      sessionId_chunkIndex: {
        sessionId,
        chunkIndex,
      },
    },
    create: {
      id: uuid(),
      websiteId,
      sessionId,
      chunkIndex,
      events: storedEvents,
      eventCount,
      startedAt,
      endedAt,
    },
    update: {
      events: storedEvents,
      eventCount,
      startedAt,
      endedAt,
    },
  });
}

async function storeReplayPayload(key: string, bytes: Uint8Array): Promise<boolean> {
  if (!hasReplayObjectStore()) return false;

  try {
    return await putReplayPayload(key, bytes);
  } catch (error) {
    logger.warn('replay.r2_write_failed', {
      key,
      error: error instanceof Error ? error.message : String(error),
    });

    return false;
  }
}

async function clickhouseQuery({
  websiteId,
  sessionId,
  chunkIndex,
  events,
  eventCount,
  startedAt,
  endedAt,
}: SaveRecordingArgs) {
  const { insert, getUTCString } = clickhouse;

  if (Buffer.byteLength(JSON.stringify(events), 'utf-8') > MAX_REPLAY_SERIALIZED_BYTES) {
    throw new Error('replay_chunk_too_large');
  }

  const chunks = await countReplayChunks(websiteId, sessionId);

  if (chunks >= MAX_REPLAY_CHUNKS_PER_SESSION) {
    throw new Error('replay_chunk_limit');
  }
  const { sendMessage } = kafka;

  const message = {
    replay_id: uuid(),
    website_id: websiteId,
    session_id: sessionId,
    chunk_index: chunkIndex,
    events: JSON.stringify(events),
    event_count: eventCount,
    started_at: getUTCString(startedAt),
    ended_at: getUTCString(endedAt),
  };

  if (kafka.enabled) {
    const sent = await sendMessage('session_replay', message);

    if (sent) return sent;
  }

  return insert('session_replay', [message]);
}
