#!/usr/bin/env node
/**
 * Derives the SQLite/D1 Prisma schema from `prisma/schema.prisma`.
 *
 * Why a derived schema instead of a hand-maintained second one:
 *
 * - `prisma/schema.prisma` stays the single source of truth for models, and the
 *   app keeps generating its types from it. Nothing about the PostgreSQL
 *   deployment changes while the Cloudflare port is in progress.
 * - Prisma refuses to pair a driver adapter with a client generated for another
 *   provider, so the D1 runtime needs its own generated client.
 * - Hand-maintaining a second schema guarantees drift. Deriving it means the
 *   only possible difference is the provider line and the native type
 *   attributes that SQLite does not have.
 *
 * What it changes, and nothing else:
 *
 * 1. `provider = "postgresql"` -> `"sqlite"`.
 * 2. Removes native type annotations such as VarChar(100), Uuid or
 *    Timestamptz(6). SQLite has no native types; the declarations carry no
 *    information the column types do not already have.
 * 3. Points `output` at `src/generated/prisma-d1`.
 *
 * Everything else - `relationMode = "prisma"`, `Json`, `Decimal`, `@map`,
 * `@@index`, `@@unique` - is already valid for SQLite and is left untouched.
 * The script fails loudly if it meets a construct it cannot translate, rather
 * than emitting a schema that silently drops behaviour.
 *
 * Usage:
 *   node scripts/build-prisma-d1-schema.mjs           # write + generate
 *   node scripts/build-prisma-d1-schema.mjs --check   # fail if out of date
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'prisma', 'schema.prisma');
const TARGET = join(ROOT, 'prisma', 'schema.d1.prisma');
const TARGET_OUTPUT = '../src/generated/prisma-d1';

/**
 * Constructs that are valid for PostgreSQL but have no SQLite equivalent. If one
 * ever appears in the schema this script must be taught about it, because
 * quietly emitting a broken schema would surface much later as a runtime error.
 */
const UNSUPPORTED = [
  { pattern: /@db\.Unsupported\b/, reason: 'Unsupported native type' },
  { pattern: /\bJson\[\]/, reason: 'scalar list of Json' },
  { pattern: /\bString\[\]/, reason: 'scalar list' },
  { pattern: /\bInt\[\]/, reason: 'scalar list' },
  { pattern: /\bBigInt\[\]/, reason: 'scalar list' },
  { pattern: /\bFloat\[\]/, reason: 'scalar list' },
  { pattern: /\bBoolean\[\]/, reason: 'scalar list' },
  { pattern: /\bDateTime\[\]/, reason: 'scalar list' },
  { pattern: /\bDecimal\[\]/, reason: 'scalar list' },
  { pattern: /\bBytes\[\]/, reason: 'scalar list' },
  { pattern: /@default\(dbgenerated\(/, reason: 'database-generated default' },
  { pattern: /\bcitext\b/, reason: 'citext extension type' },
];

/**
 * Prisma's generated client instantiates its query compiler from a base64
 * string with `new WebAssembly.Module(bytes)`. Cloudflare Workers forbid runtime
 * WASM compilation, so the compiled module has to be handed in from a
 * `wasm_modules` binding instead (see scripts/build-prisma-d1-wasm.mjs and
 * src/lib/cloudflare-bindings.ts).
 *
 * This rewrites the one loader so it prefers an injected, already-compiled
 * module and falls back to the original base64 path everywhere else (Node,
 * vitest). The generated SQL, plans and behaviour are unchanged.
 */
export function injectQueryCompilerHook(source) {
  const pattern =
    /getQueryCompilerWasmModule: async \(\) => \{\s*const \{ wasm \} = await import\("(@prisma\/client\/runtime\/query_compiler_fast_bg\.[a-z]+\.wasm-base64\.mjs)"\)\s*return await decodeBase64AsWasm\(wasm\)\s*\}/;

  if (!pattern.test(source)) {
    throw new Error(
      'Could not find the query-compiler loader in the generated client. The Prisma client template changed; update injectQueryCompilerHook().',
    );
  }

  return source.replace(
    pattern,
    `getQueryCompilerWasmModule: async () => {
    // Workers: the entrypoint publishes a lazy factory, so the 3.3 MiB query
    // compiler is instantiated on the first database call instead of during
    // global-scope evaluation (where it costs ~0.8s of the 1s startup budget).
    const factory = (globalThis as Record<symbol, unknown>)[
      Symbol.for("prisma.d1.queryCompilerWasmFactory")
    ] as (() => Promise<WebAssembly.Module>) | undefined
    if (factory) return await factory()

    const injected = (globalThis as Record<symbol, unknown>)[
      Symbol.for("prisma.d1.queryCompilerWasm")
    ] as WebAssembly.Module | undefined
    if (injected) return injected

    const { wasm } = await import("$1")
    return await decodeBase64AsWasm(wasm)
  }`,
  );
}

export function deriveD1Schema(source) {
  for (const { pattern, reason } of UNSUPPORTED) {
    if (pattern.test(source)) {
      throw new Error(
        `prisma/schema.prisma uses a PostgreSQL-only construct SQLite cannot express: ${reason} (${pattern}). ` +
          'Teach scripts/build-prisma-d1-schema.mjs how to translate it, or move the model out of the D1 client.',
      );
    }
  }

  let out = source;

  const providerPattern = /(datasource\s+db\s*\{[^}]*?provider\s*=\s*)"postgresql"/;
  if (!providerPattern.test(out)) {
    throw new Error('Could not find `provider = "postgresql"` in the datasource block.');
  }
  out = out.replace(providerPattern, '$1"sqlite"');

  // Native type attributes: `@db.VarChar(100)`, `@db.Timestamptz(6)`, `@db.Uuid`.
  out = out.replace(/[ \t]*@db\.[A-Za-z][A-Za-z0-9]*(\s*\([^)]*\))?/g, '');

  // The generator output must not collide with the PostgreSQL client.
  out = out.replace(/(generator\s+client\s*\{[^}]*?output\s*=\s*)"[^"]*"/, `$1"${TARGET_OUTPUT}"`);

  // Strip trailing whitespace left behind by the removed attributes.
  out = out
    .split('\n')
    .map(line => line.replace(/[ \t]+$/, ''))
    .join('\n');

  const banner = [
    '// ---------------------------------------------------------------------------',
    '// GENERATED FILE - do not edit. Derived from prisma/schema.prisma by',
    '// scripts/build-prisma-d1-schema.mjs. The only differences are the provider',
    '// (sqlite), the removed native type attributes and the client output directory.',
    '// ---------------------------------------------------------------------------',
    '',
  ].join('\n');

  return banner + out;
}

function main() {
  const check = process.argv.includes('--check');
  const derived = deriveD1Schema(readFileSync(SOURCE, 'utf8'));

  if (check) {
    let current = '';
    try {
      current = readFileSync(TARGET, 'utf8');
    } catch {
      current = '';
    }
    if (current !== derived) {
      console.error(
        'prisma/schema.d1.prisma is out of date. Run: node scripts/build-prisma-d1-schema.mjs',
      );
      process.exit(1);
    }
    console.log('prisma/schema.d1.prisma is in sync with prisma/schema.prisma.');
    return;
  }

  writeFileSync(TARGET, derived);
  console.log(`Wrote prisma/schema.d1.prisma (${derived.split('\n').length} lines).`);

  execFileSync('pnpm', ['exec', 'prisma', 'generate', '--schema', TARGET], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, CHECKPOINT_DISABLE: '1' },
  });

  // `prisma generate` rewrites the client, so the loader hook is applied after
  // it runs, not to the schema text.
  const classFile = join(ROOT, 'src', 'generated', 'prisma-d1', 'internal', 'class.ts');
  const generated = readFileSync(classFile, 'utf8');
  writeFileSync(classFile, injectQueryCompilerHook(generated));
  console.log('Injected the injectable query-compiler loader into the D1 client.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
