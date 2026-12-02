import { afterEach, describe, expect, it } from 'vitest';
import {
  createD1Adapter,
  getD1Binding,
  resetD1BindingForTests,
  type D1Like,
} from './cloudflare-bindings';

/**
 * These tests run in Node, i.e. the non-Cloudflare path. The point is that the
 * binding probe is inert off-Workers and that the adapter factory does not
 * touch any Workers global until it is actually handed a binding.
 */
describe('cloudflare bindings', () => {
  afterEach(() => {
    resetD1BindingForTests();
  });

  it('returns no D1 binding outside a Cloudflare request context', () => {
    expect(getD1Binding()).toBeNull();
  });

  it('does not cache a failed lookup', () => {
    expect(getD1Binding()).toBeNull();
    expect(getD1Binding()).toBeNull();
  });

  it('builds a sqlite-backed adapter for a D1-shaped binding', () => {
    const db: D1Like = { prepare: () => ({}) };
    const adapter = createD1Adapter(db) as { provider?: string; adapterName?: string };

    expect(adapter.provider).toBe('sqlite');
    expect(adapter.adapterName).toBe('@prisma/adapter-d1');
  });
});
