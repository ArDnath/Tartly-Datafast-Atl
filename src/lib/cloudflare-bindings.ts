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

let d1Binding: D1Like | null = null;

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

/** Instantiate Prisma's official D1 adapter for a binding. */
export function createD1Adapter(db: D1Like): unknown {
  const { PrismaD1 } = localRequire('@prisma/adapter-d1') as {
    PrismaD1: new (binding: D1Like) => unknown;
  };

  return new PrismaD1(db);
}

/** Test-only: forget the cached binding. */
export function resetD1BindingForTests(): void {
  d1Binding = null;
}
