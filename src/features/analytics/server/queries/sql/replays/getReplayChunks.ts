import { gunzipSync } from 'node:zlib';
import clickhouse from '@/lib/clickhouse';
import { CLICKHOUSE, PRISMA, runQuery } from '@/lib/db';
import prisma from '@/lib/prisma';
import { getReplayPayload, replayObjectKey } from '@/lib/replay-storage';

const FUNCTION_NAME = 'getReplayChunks';

export interface ReplayChunk {
  sessionId: string;
  events: any[];
  chunkIndex: number;
  eventCount: number;
  startedAt: Date;
  endedAt: Date;
}

export async function getReplayChunks(
  websiteId: string,
  sessionId: string,
): Promise<ReplayChunk[]> {
  return runQuery({
    [PRISMA]: () => relationalQuery(websiteId, sessionId),
    [CLICKHOUSE]: () => clickhouseQuery(websiteId, sessionId),
  });
}

async function relationalQuery(websiteId: string, sessionId: string): Promise<ReplayChunk[]> {
  const { rawQuery } = prisma;

  const chunks: {
    sessionId: string;
    events: Buffer;
    chunkIndex: number;
    eventCount: number;
    startedAt: Date;
    endedAt: Date;
  }[] = await rawQuery(
    `
    select
      session_id as "sessionId",
      events,
      chunk_index as "chunkIndex",
      event_count as "eventCount",
      started_at as "startedAt",
      ended_at as "endedAt"
    from session_replay
    where website_id = {{websiteId::uuid}}
      and session_id = {{sessionId::uuid}}
    order by chunk_index asc
    `,
    { websiteId, sessionId },
    FUNCTION_NAME,
  );

  return Promise.all(
    chunks.map(async chunk => {
      const stored = chunk.events ? Buffer.from(chunk.events) : null;
      // An empty payload means the gzip bytes live in R2 (see saveRecording).
      const payload =
        stored && stored.length > 0
          ? stored
          : await getReplayPayload(replayObjectKey(websiteId, sessionId, chunk.chunkIndex));

      if (!payload) {
        throw new Error('replay_payload_missing');
      }

      return {
        ...chunk,
        events: JSON.parse(
          gunzipSync(payload, { maxOutputLength: 20 * 1024 * 1024 }).toString('utf-8'),
        ),
      };
    }),
  );
}

async function clickhouseQuery(websiteId: string, sessionId: string): Promise<ReplayChunk[]> {
  const { rawQuery } = clickhouse;

  const results = await rawQuery<
    {
      sessionId: string;
      events: string;
      chunk_index: number;
      event_count: number;
      started_at: string;
      ended_at: string;
    }[]
  >(
    `
    select
      session_id as sessionId,
      events,
      chunk_index,
      event_count,
      started_at,
      ended_at
    from session_replay
    where website_id = {websiteId:UUID}
      and session_id = {sessionId:UUID}
    order by chunk_index asc
    `,
    { websiteId, sessionId },
    FUNCTION_NAME,
  );

  return results.map(row => ({
    sessionId: row.sessionId,
    events: JSON.parse(row.events),
    chunkIndex: row.chunk_index,
    eventCount: row.event_count,
    startedAt: new Date(row.started_at),
    endedAt: new Date(row.ended_at),
  }));
}
