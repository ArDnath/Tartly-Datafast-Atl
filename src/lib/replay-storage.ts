/**
 * Session replay payload storage.
 *
 * D1 caps a single value at 2 MB. A replay chunk is up to 10 MB of JSON, so the
 * gzip payload cannot be a `session_replay.events` value on Workers. When the
 * `REPLAY` R2 binding is present the payload lives in R2 and the D1 row keeps
 * only the metadata (chunk index, event count, timestamps). Off-Workers the
 * payload stays in the relational row, exactly as before this module existed.
 *
 * Keys are `replay/<websiteId>/<sessionId>/<chunkIndex>.json.gz`. The website
 * prefix is the purge unit: deleting a website removes every replay object it
 * owns without scanning other tenants.
 */
import { getR2Binding } from '@/lib/cloudflare-bindings';

const REPLAY_BINDING = 'REPLAY';
const REPLAY_PREFIX = 'replay';
const LIST_PAGE_SIZE = 1000;

export function replayObjectKey(websiteId: string, sessionId: string, chunkIndex: number): string {
  return `${REPLAY_PREFIX}/${websiteId}/${sessionId}/${chunkIndex}.json.gz`;
}

export function hasReplayObjectStore(): boolean {
  return getR2Binding(REPLAY_BINDING) !== null;
}

/** Store a gzip payload. Returns false when no object store is bound. */
export async function putReplayPayload(key: string, bytes: Uint8Array): Promise<boolean> {
  const bucket = getR2Binding(REPLAY_BINDING);

  if (!bucket) return false;

  await bucket.put(key, bytes, {
    httpMetadata: { contentType: 'application/gzip' },
  });

  return true;
}

/** Read a gzip payload, or null when the object is absent. */
export async function getReplayPayload(key: string): Promise<Uint8Array | null> {
  const bucket = getR2Binding(REPLAY_BINDING);

  if (!bucket) return null;

  const object = await bucket.get(key);

  if (!object) return null;

  return new Uint8Array(await object.arrayBuffer());
}

/**
 * Delete replay payloads for a website, or for one session of it.
 *
 * Best-effort by design: a failed purge must not fail website deletion, and a
 * leftover object is unreachable once its D1 row is gone. Returns the number of
 * objects deleted.
 */
export async function deleteReplayPayloads(websiteId: string, sessionId?: string): Promise<number> {
  const bucket = getR2Binding(REPLAY_BINDING);

  if (!bucket?.list) return 0;

  const prefix = sessionId
    ? `${REPLAY_PREFIX}/${websiteId}/${sessionId}/`
    : `${REPLAY_PREFIX}/${websiteId}/`;
  let cursor: string | undefined;
  let deleted = 0;

  do {
    const page = await bucket.list({ prefix, cursor, limit: LIST_PAGE_SIZE });

    for (const object of page.objects ?? []) {
      await bucket.delete(object.key);
      deleted += 1;
    }

    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  return deleted;
}
