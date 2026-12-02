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
 *   2. prepends a static import of it to the generated worker entrypoint and
 *      publishes it under `Symbol.for("prisma.d1.queryCompilerWasm")`, the key
 *      the generated D1 client reads (see scripts/build-prisma-d1-schema.mjs).
 *
 * The app bundle is untouched, so Next's webpack never has to understand WASM.
 * Prisma's client is created lazily inside a request, long after the worker
 * module body has run, so the symbol is always in place before it is read.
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

  const worker = readFileSync(WORKER, 'utf8');

  if (worker.includes(MARKER)) {
    console.log('Worker entrypoint already carries the query-compiler import.');
    return;
  }

  const injection = [
    MARKER,
    '// Workers cannot compile WASM at runtime; this module is compiled at deploy',
    '// time by the CompiledWasm rule in wrangler.app.jsonc.',
    "import __prismaQueryCompilerWasm from './prisma-query-compiler.wasm';",
    'globalThis[Symbol.for("prisma.d1.queryCompilerWasm")] = __prismaQueryCompilerWasm;',
    '',
  ].join('\n');

  writeFileSync(WORKER, injection + worker);
  console.log('Injected the Prisma query-compiler import into .open-next/worker.js.');
}

main();
