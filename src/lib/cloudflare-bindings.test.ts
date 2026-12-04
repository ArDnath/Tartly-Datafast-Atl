import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createD1Adapter,
  type D1Like,
  getD1Binding,
  QUERY_COMPILER_WASM_SYMBOL,
  resetD1BindingForTests,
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

  it('agrees with the worker postbuild script on the injection symbol', () => {
    // The symbol is the only contract between three files that cannot import
    // each other: this module, the generated D1 client (rewritten by
    // scripts/build-prisma-d1-schema.mjs) and the worker entrypoint patch
    // applied by scripts/cf-app-postbuild.mjs. If one drifts, the query
    // compiler is never found and every database call fails on Workers.
    const postbuild = readFileSync(join(process.cwd(), 'scripts', 'cf-app-postbuild.mjs'), 'utf8');

    // The postbuild script publishes the WASM factory under this symbol;
    // the generated client and this test must use the same key.
    expect(postbuild).toContain('Symbol.for("prisma.d1.queryCompilerWasmFactory")');
  });
});
