import { beforeEach, describe, expect, test, vi } from 'vitest';

const getR2Binding = vi.hoisted(() => vi.fn());

vi.mock('@/lib/cloudflare-bindings', () => ({ getR2Binding }));

import {
  deleteReplayPayloads,
  getReplayPayload,
  hasReplayObjectStore,
  putReplayPayload,
  replayObjectKey,
} from './replay-storage';

class FakeBucket {
  objects = new Map<string, Uint8Array>();

  async put(key: string, value: Uint8Array) {
    this.objects.set(key, new Uint8Array(value));
  }

  async get(key: string) {
    const value = this.objects.get(key);

    if (!value) return null;

    return {
      arrayBuffer: async () =>
        value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer,
    };
  }

  async delete(key: string) {
    this.objects.delete(key);
  }

  async list({ prefix = '' }: { prefix?: string; cursor?: string } = {}) {
    return {
      objects: [...this.objects.keys()]
        .filter(key => key.startsWith(prefix))
        .sort()
        .map(key => ({ key })),
      truncated: false,
    };
  }
}

beforeEach(() => {
  getR2Binding.mockReset();
});

describe('replay object keys', () => {
  test('scopes the key by website, session and chunk', () => {
    expect(replayObjectKey('w1', 's1', 3)).toBe('replay/w1/s1/3.json.gz');
  });
});

describe('without an R2 binding', () => {
  beforeEach(() => {
    getR2Binding.mockReturnValue(null);
  });

  test('reports no object store and keeps payloads in the relational row', async () => {
    expect(hasReplayObjectStore()).toBe(false);
    expect(await putReplayPayload('replay/w/s/0.json.gz', new Uint8Array([1]))).toBe(false);
    expect(await getReplayPayload('replay/w/s/0.json.gz')).toBeNull();
    expect(await deleteReplayPayloads('w')).toBe(0);
  });
});

describe('with an R2 binding', () => {
  let bucket: FakeBucket;

  beforeEach(() => {
    bucket = new FakeBucket();
    getR2Binding.mockReturnValue(bucket);
  });

  test('round-trips gzip bytes', async () => {
    const key = replayObjectKey('w1', 's1', 0);
    const bytes = new Uint8Array([31, 139, 8, 0]);

    expect(hasReplayObjectStore()).toBe(true);
    expect(await putReplayPayload(key, bytes)).toBe(true);
    expect(await getReplayPayload(key)).toEqual(bytes);
  });

  test('returns null for a missing object', async () => {
    expect(await getReplayPayload('replay/w1/s1/9.json.gz')).toBeNull();
  });

  test('deletes every object under the website prefix', async () => {
    await putReplayPayload('replay/w1/s1/0.json.gz', new Uint8Array([1]));
    await putReplayPayload('replay/w1/s2/0.json.gz', new Uint8Array([2]));
    await putReplayPayload('replay/w2/s1/0.json.gz', new Uint8Array([3]));

    expect(await deleteReplayPayloads('w1')).toBe(2);
    expect([...bucket.objects.keys()]).toEqual(['replay/w2/s1/0.json.gz']);
  });

  test('deletes only the requested session when one is given', async () => {
    await putReplayPayload('replay/w1/s1/0.json.gz', new Uint8Array([1]));
    await putReplayPayload('replay/w1/s2/0.json.gz', new Uint8Array([2]));

    expect(await deleteReplayPayloads('w1', 's1')).toBe(1);
    expect([...bucket.objects.keys()]).toEqual(['replay/w1/s2/0.json.gz']);
  });

  test('follows the list cursor until the prefix is empty', async () => {
    const bucketWithPages = new FakeBucket();
    const deleted: string[] = [];

    bucketWithPages.list = vi
      .fn()
      .mockResolvedValueOnce({
        objects: [{ key: 'replay/w1/s1/0.json.gz' }],
        truncated: true,
        cursor: 'next',
      })
      .mockResolvedValueOnce({
        objects: [{ key: 'replay/w1/s1/1.json.gz' }],
        truncated: false,
      });
    bucketWithPages.delete = vi.fn(async (key: string) => {
      deleted.push(key);
    });
    getR2Binding.mockReturnValue(bucketWithPages);

    expect(await deleteReplayPayloads('w1')).toBe(2);
    expect(deleted).toEqual(['replay/w1/s1/0.json.gz', 'replay/w1/s1/1.json.gz']);
    expect(bucketWithPages.list).toHaveBeenCalledWith({
      prefix: 'replay/w1/',
      cursor: undefined,
      limit: 1000,
    });
  });
});
