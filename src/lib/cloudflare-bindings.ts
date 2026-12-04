/**
 * Cloudflare binding resolution for the D1 driver adapter (phase CF-2).
 *
 * WHY `createRequire` AND NOT A STATIC IMPORT: `@prisma/adapter-d1` and
 * `@opennextjs/cloudflare` both ship `.d.ts` files that import
 * `@cloudflare/workers-types`. Loading that package into the Next.js app type
 * program merges `Request`/`Response`/`ExecutionContext` with `lib.dom` and
 * breaks ~30 call sites (documented in `docs/PHASES.md` 2026-12-02 CF-0 and in
 * `tsconfig.cf.json`). Runtime access through `createRequire` keeps the
 * Workers globals out of `tsc --noEmit` while bundlers still resolve the
 * string literal and pick the package's `workerd` export condition.
 *
 * Nothing here runs until the first database call, so the Node/PostgreSQL
 * runtime (`pnpm dev`, tests, the historical VPS path) is unaffected: the
 * binding lookup returns null and `src/lib/prisma.ts` keeps using
 * `@prisma/adapter-pg`.
 */
import { createRequire } from 'node:module';

const localRequire = createRequire(import.meta.url);

/**
 * Structural stand-in for `D1Database`. Deliberately not the real type — see
 * the header. The adapter only needs `prepare`/`batch`/`exec`.
 */
export interface D1Like {
  prepare(sql: string): unknown;
  batch?(statements: unknown[]): Promise<unknown>;
  exec?(sql: string): Promise<unknown>;
}

interface CloudflareContextLike {
  env?: Record<string, unknown>;
}

/**
 * Structural stand-in for the R2 bucket methods we use. `arrayBuffer()` is the
 * only read path replay needs; `list` is used to purge a tenant prefix.
 */
export interface R2Like {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: Record<string, unknown>,
  ): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  delete(key: string): Promise<void>;
  list?(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<{
    objects: Array<{ key: string }>;
    truncated?: boolean;
    cursor?: string;
  }>;
}

let d1Binding: D1Like | null = null;
const r2Bindings = new Map<string, R2Like>();

/**
 * Key the generated D1 client reads to obtain an already-compiled query
 * compiler module.
 *
 * Workers forbid runtime WASM compilation: on this repo's workerd,
 * `new WebAssembly.Module`, `WebAssembly.compile` and `WebAssembly.instantiate`
 * on a byte array all fail with "Wasm code generation disallowed by embedder".
 * A statically imported `.wasm` (compiled by the `CompiledWasm` rule in
 * `wrangler.app.jsonc`) instantiates fine, so `scripts/cf-app-postbuild.mjs`
 * imports the module in the worker entrypoint and publishes it under this
 * symbol. `scripts/build-prisma-d1-schema.mjs` rewrites the generated client's
 * loader to read it, falling back to the original base64 path on Node.
 */
export const QUERY_COMPILER_WASM_SYMBOL = Symbol.for('prisma.d1.queryCompilerWasm');

/**
 * The D1 binding from the current Cloudflare context, or null off-Workers.
 *
 * A failed lookup is NOT cached: `getCloudflareContext()` only has a value
 * inside a request on Workers, and module evaluation happens before the first
 * request context exists. A cached null would permanently pin the process to
 * the PostgreSQL path.
 */
export function getD1Binding(): D1Like | null {
  if (d1Binding) return d1Binding;

  try {
    const { getCloudflareContext } = localRequire('@opennextjs/cloudflare') as {
      getCloudflareContext: () => CloudflareContextLike;
    };
    const candidate = getCloudflareContext().env?.DB;

    if (candidate && typeof (candidate as D1Like).prepare === 'function') {
      d1Binding = candidate as D1Like;
      return d1Binding;
    }
  } catch {
    // No OpenNext runtime (Node, vitest, plain `next start`): stay on PrismaPg.
  }

  return null;
}

/**
 * True when this process is the Workers runtime with a live D1 binding.
 *
 * Do NOT infer the runtime from `process.env.DATABASE_URL`: Next inlines the
 * project's `.env` values into the Worker bundle, so on Cloudflare the variable
 * is present and truthy even though there is no PostgreSQL to reach. Branching
 * on it selected Prisma's interactive transactions (which D1 rejects) and the
 * PostgreSQL SQL dialect. The binding is the only reliable signal.
 */
export function isD1Runtime(): boolean {
  return getD1Binding() !== null;
}

/**
 * The named R2 bucket from the current Cloudflare context, or null off-Workers.
 *
 * A missing binding is not cached, for the same request-context reason as the
 * D1 binding. A found binding is cached per name.
 */
export function getR2Binding(name: string): R2Like | null {
  const cached = r2Bindings.get(name);
  if (cached) return cached;

  try {
    const { getCloudflareContext } = localRequire('@opennextjs/cloudflare') as {
      getCloudflareContext: () => CloudflareContextLike;
    };
    const candidate = getCloudflareContext().env?.[name];

    if (candidate && typeof (candidate as R2Like).get === 'function') {
      r2Bindings.set(name, candidate as R2Like);
      return candidate as R2Like;
    }
  } catch {
    // No OpenNext runtime: replay payloads stay in the relational store.
  }

  return null;
}

/** Instantiate Prisma's official D1 adapter for a binding. */
export function createD1Adapter(db: D1Like): unknown {
  const { PrismaD1 } = localRequire('@prisma/adapter-d1') as {
    PrismaD1: new (binding: D1Like) => unknown;
  };

  return new PrismaD1(db);
}

/** Test-only: forget the cached bindings. */
export function resetD1BindingForTests(): void {
  d1Binding = null;
  r2Bindings.clear();
}

/**
 * True inside a Cloudflare request context (Worker), false on Node/vitest.
 *
 * Used where a capability differs by runtime and there is no binding to test
 * directly — for example outbound HTTP: the Node path pins a resolved address
 * into the socket, while the Workers path uses the platform `fetch`, whose
 * `global_fetch_strictly_public` flag blocks private addresses at connect time.
 */
export function isCloudflareRuntime(): boolean {
  try {
    const { getCloudflareContext } = localRequire('@opennextjs/cloudflare') as {
      getCloudflareContext: () => CloudflareContextLike;
    };

    return Boolean(getCloudflareContext().env);
  } catch {
    return false;
  }
}
