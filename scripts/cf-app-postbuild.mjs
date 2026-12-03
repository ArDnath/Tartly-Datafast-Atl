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
import { copyFileSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_WASM = join(ROOT, 'cf', 'wasm', 'prisma_query_compiler_sqlite.wasm');
const OUT_DIR = join(ROOT, '.open-next');
const OUT_WASM = join(OUT_DIR, 'prisma-query-compiler.wasm');
const OUT_LOADER = join(OUT_DIR, 'prisma-query-compiler.mjs');
const WORKER = join(OUT_DIR, 'worker.js');

const MARKER = '// [cf-app-postbuild] prisma query compiler';

function main() {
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

  const worker = readFileSync(WORKER, 'utf8');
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
