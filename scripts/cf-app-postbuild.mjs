#!/usr/bin/env node
/**
 * Post-processes the OpenNext build so Prisma's query compiler can run on
 * Cloudflare Workers.
 *
 * THE PROBLEM
 *
 * Prisma 7 instantiates its SQLite query compiler from a base64 string with
 * `new WebAssembly.Module(bytes)`. Workers forbid runtime WASM compilation -
 * verified on this repo's workerd: `new WebAssembly.Module`, `WebAssembly.compile`
 * and `WebAssembly.instantiate` all fail with "Wasm code generation disallowed
 * by embedder". `wasm_modules` bindings are rejected outright for
 * modules-format Workers ("Wasm bindings are not allowed in modules-based
 * scripts. Use Wasm modules instead").
 *
 * What Workers do support is a static `.wasm` import compiled at deploy time by
 * the `CompiledWasm` rule. So this script:
 *
 *   1. copies the extracted module next to `.open-next/worker.js`;
 *   2. writes a tiny ES module that imports it, and prepends a lazy factory to
 *      the worker entrypoint publishing `Symbol.for(
 *      "prisma.d1.queryCompilerWasmFactory")`, the key the generated D1 client
 *      reads (see scripts/build-prisma-d1-schema.mjs);
 *   3. installs a global `require` built from `createRequire`, because the
 *      un-bundled OpenNext server function keeps bare `require("node:fs")`
 *      calls and Workers only exposes `require` inside CommonJS modules.
 *
 * The WASM import is deliberately NOT static in the entrypoint. Workers get a
 * 1 s global-scope startup budget, and the 46 MB server-function bundle alone
 * exceeded it (verified 2026-12-03: deploy rejected with "Script startup
 * exceeded CPU time limit"; after keeping the module lazy, the same deploy
 * reported "Worker Startup Time: 28 ms"). Loading it through a dynamic import
 * moves the compile cost to the first request; Prisma caches the client per
 * isolate afterwards.
 *
 * The app bundle is untouched, so Next's webpack never has to understand WASM.
 *
 * Runs as part of `pnpm cf:app:build`.
 */
import { copyFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_WASM = join(ROOT, 'cf', 'wasm', 'prisma_query_compiler_sqlite.wasm');
const OUT_DIR = join(ROOT, '.open-next');
const OUT_WASM = join(OUT_DIR, 'prisma-query-compiler.wasm');
const OUT_LOADER = join(OUT_DIR, 'prisma-query-compiler.mjs');
const WORKER = join(OUT_DIR, 'worker.js');

const MARKER = '// [cf-app-postbuild] prisma query compiler';
const NEXT_ENV = join(OUT_DIR, 'cloudflare', 'next-env.mjs');
const BUNDLED_DOTENV = join(OUT_DIR, 'server-functions', 'default', '.env');

/**
 * Strip the project's `.env*` values out of the Worker bundle.
 *
 * `opennextjs-cloudflare build` compiles every value it finds in `.env`,
 * `.env.local`, `.env.production*` into `.open-next/cloudflare/next-env.mjs`,
 * and the Worker's init copies those into `process.env`. That shipped local
 * development secrets (database URL, APP_SECRET, payment provider keys) inside
 * a deployed Worker, and it made `process.env.DATABASE_URL` look like a
 * reachable PostgreSQL on a runtime that only has D1.
 *
 * Production values belong in `wrangler secret put` / `vars`; OpenNext copies
 * the Cloudflare `env` object into `process.env` before consulting this file,
 * so an empty map loses nothing. The check below fails the build if a secret
 * ever slips back in.
 */
function sanitizeBundledEnv() {
  const empty = ['production', 'development', 'test']
    .map(mode => `export const ${mode} = {};\n`)
    .join('');

  if (existsSync(NEXT_ENV)) {
    writeFileSync(NEXT_ENV, empty);
    console.log('Emptied .open-next/cloudflare/next-env.mjs (secrets stay in wrangler).');
  }

  if (existsSync(BUNDLED_DOTENV)) {
    rmSync(BUNDLED_DOTENV, { force: true });
    console.log('Removed the copied .env from the server-function bundle.');
  }

  const remaining = existsSync(NEXT_ENV) ? readFileSync(NEXT_ENV, 'utf8') : '';
  const forbidden = [
    'DATABASE_URL',
    'APP_SECRET',
    'GOOGLE_CLIENT_SECRET',
    'DODO_PAYMENTS_API_KEY',
    'DODO_PAYMENTS_WEBHOOK_SECRET',
    'REDIS_URL',
  ].filter(name => remaining.includes(name));

  if (forbidden.length > 0) {
    throw new Error(`Worker bundle still contains secrets: ${forbidden.join(', ')}`);
  }
}

const SCHEDULED_MARKER = '// [cf-app-postbuild] cron triggers';

/**
 * Add a `scheduled` handler to the Worker's default export.
 *
 * The product's jobs are in-process `croner` tasks, which cannot exist in a
 * Worker. `wrangler.app.jsonc` declares the same five schedules as Cron
 * Triggers; this handler maps the fired cron expression to the job name and
 * calls the authenticated `/api/internal/cron` route in the same Worker. Doing
 * the work through a request keeps one code path: the job runs inside a normal
 * request context with the D1/KV/R2 bindings installed.
 */
function injectScheduledHandler(worker) {
  if (worker.includes(SCHEDULED_MARKER)) {
    return worker;
  }

  const handler = [
    `  ${SCHEDULED_MARKER}`,
    '  async scheduled(controller, env, ctx) {',
    '    const jobs = {',
    "      '* * * * *': 'provider-webhook-cleanup',",
    "      '15 3 * * *': 'auth-maintenance',",
    "      '30 3 * * *': 'analytics-retention',",
    "      '45 3 * * *': 'operational-data-retention',",
    "      '0 4 * * *': 'usage-notices',",
    '    };',
    '    const job = jobs[controller.cron];',
    '    if (!job) return;',
    '    const base = env.APP_URL || "https://revenuelens-app.ariyamandebnath-ad.workers.dev";',
    '    const response = await fetch(',
    '      `${base}/api/internal/cron?job=${encodeURIComponent(job)}`,',
    '      {',
    '        method: "POST",',
    '        headers: { authorization: `Bearer ${env.CRON_SECRET || ""}` },',
    '      },',
    '    );',
    '    if (!response.ok) {',
    '      console.error(`[cron] ${job} failed with ${response.status}`);',
    '    }',
    '  },',
  ].join('\n');

  const anchor = 'export default {';

  if (!worker.includes(anchor)) {
    throw new Error('Cannot find the Worker default export to add the scheduled handler.');
  }

  return worker.replace(anchor, `${anchor}\n${handler}`);
}

function main() {
  sanitizeBundledEnv();

  try {
    statSync(SOURCE_WASM);
  } catch {
    throw new Error(
      `Missing ${SOURCE_WASM}. Run: node scripts/build-prisma-d1-wasm.mjs (part of "pnpm build").`,
    );
  }

  copyFileSync(SOURCE_WASM, OUT_WASM);
  writeFileSync(
    OUT_LOADER,
    [
      '// [cf-app-postbuild] compiled by the CompiledWasm rule in wrangler.app.jsonc.',
      '// Loaded through a dynamic import so module instantiation stays out of the',
      '// Worker global scope (see scripts/cf-app-postbuild.mjs).',
      "import wasm from './prisma-query-compiler.wasm';",
      'export default wasm;',
      '',
    ].join('\n'),
  );

  let worker = readFileSync(WORKER, 'utf8');
  worker = injectScheduledHandler(worker);

  const hasFactory = worker.includes(MARKER);
  const hasRequireShim = worker.includes('__cfCreateRequire');

  if (hasFactory && hasRequireShim) {
    console.log('Worker entrypoint already carries the Cloudflare shims.');
    return;
  }

  const factory = hasFactory
    ? ''
    : [
        MARKER,
        '// Workers cannot compile WASM at runtime; this module is compiled at deploy',
        '// time by the CompiledWasm rule in wrangler.app.jsonc. The dynamic import',
        '// keeps its compile cost out of the 1s global-scope startup budget.',
        'globalThis[Symbol.for("prisma.d1.queryCompilerWasmFactory")] = async () =>',
        "  (await import('./prisma-query-compiler.mjs')).default;",
        '',
      ].join('\n');

  const requireShim = hasRequireShim
    ? ''
    : [
        '// The OpenNext handler is uploaded un-bundled (see `no_bundle` in',
        '// wrangler.app.jsonc), so the `require("node:*")` calls it still contains',
        '// would throw "require is not defined" in a Workers ES module.',
        'import { createRequire as __cfCreateRequire } from "node:module";',
        'globalThis.require ??= __cfCreateRequire(import.meta.url);',
        '',
      ].join('\n');

  writeFileSync(WORKER, factory + requireShim + worker);
  console.log('Injected the Cloudflare entrypoint shims into .open-next/worker.js.');
}

main();
