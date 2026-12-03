#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
/**
 * Extracts Prisma's SQLite query-compiler WebAssembly module into a real
 * `.wasm` file so it can be shipped to Cloudflare Workers.
 *
 * WHY THIS EXISTS
 *
 * Prisma 7's client engine is Rust-free: it compiles query plans with a WASM
 * query compiler that the generated client loads from a base64 string and
 * instantiates with `new WebAssembly.Module(bytes)`. Cloudflare Workers forbids
 * runtime WASM *compilation* - verified directly on this repo's workerd build,
 * where `new WebAssembly.Module`, `WebAssembly.compile` and
 * `WebAssembly.instantiate` on a byte array all fail with
 * "Wasm code generation disallowed by embedder". Statically imported modules
 * (and `wasm_modules` bindings) are compiled by the platform before the isolate
 * starts, and `new WebAssembly.Instance(module, imports)` on those is allowed.
 *
 * So the module is extracted here, bound through `wasm_modules` in
 * `wrangler.app.jsonc`, and injected into the generated client by
 * `src/lib/cloudflare-bindings.ts`. Nothing about the query compiler changes;
 * only how the compiled module reaches the isolate.
 *
 * The output is a build artifact (3.3 MB) and is gitignored.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TARGET = join(ROOT, 'cf', 'wasm', 'prisma_query_compiler_sqlite.wasm');

const MODULE_ID = '@prisma/client/runtime/query_compiler_fast_bg.sqlite.wasm-base64.mjs';

function extract() {
  const localRequire = createRequire(join(ROOT, 'package.json'));
  const modulePath = localRequire.resolve(MODULE_ID);
  const source = readFileSync(modulePath, 'utf8');

  // The module is `export const wasm = "<base64>"` (possibly wrapped in quotes
  // and concatenation). Match the longest base64-looking literal.
  const matches = source.match(/"[A-Za-z0-9+/=]{1000,}"/g);
  if (!matches || matches.length === 0) {
    throw new Error(
      `Could not find a base64 WASM payload in ${modulePath}. The Prisma runtime layout changed; update scripts/build-prisma-d1-wasm.mjs.`,
    );
  }

  const base64 = matches.sort((a, b) => b.length - a.length)[0].slice(1, -1);
  const bytes = Buffer.from(base64, 'base64');

  // A WebAssembly module always starts with the magic `\0asm` and version 1.
  if (bytes.subarray(0, 4).toString('latin1') !== '\0asm') {
    throw new Error('Decoded payload is not a WebAssembly module (bad magic).');
  }

  return bytes;
}

const bytes = extract();
mkdirSync(dirname(TARGET), { recursive: true });
writeFileSync(TARGET, bytes);
console.log(
  `Wrote cf/wasm/prisma_query_compiler_sqlite.wasm (${(bytes.length / 1024 / 1024).toFixed(2)} MiB).`,
);
