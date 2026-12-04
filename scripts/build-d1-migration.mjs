#!/usr/bin/env node
/**
 * Generates the D1 (SQLite) baseline migration from `prisma/schema.d1.prisma`.
 *
 * The Cloudflare data layer must match what the Prisma D1 client expects, down
 * to column names, nullability and index coverage. Writing that DDL by hand
 * already produced drift once (`visitor.token` instead of `visitor_token`,
 * missing `replay_config`, `NOT NULL` on timestamps Prisma leaves nullable), so
 * it is generated instead and reviewed as a diff.
 *
 * One deliberate post-processing step: Prisma emits `DEFAULT CURRENT_TIMESTAMP`
 * for `@default(now())`, which SQLite renders as `YYYY-MM-DD HH:MM:SS`. That
 * sorts *before* an ISO-8601 string (`' '` < `'T'`) on the same day, so a range
 * query `created_at >= '2026-12-02T00:00:00.000Z'` would silently drop rows the
 * database defaulted. Every such default is rewritten to emit exactly the
 * format `Date.prototype.toISOString()` produces, so database-defaulted and
 * explicitly-written timestamps are byte-comparable and lexicographic order is
 * chronological order.
 *
 * Usage:
 *   node scripts/build-d1-migration.mjs           # write the baseline
 *   node scripts/build-d1-migration.mjs --check   # fail if out of date
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA = join(ROOT, 'prisma', 'schema.d1.prisma');
const TARGET = join(ROOT, 'cf', 'migrations', '0001_schema.sql');

const ISO_DEFAULT = `(strftime('%Y-%m-%dT%H:%M:%f+00:00','now'))`;

const HEADER = `-- ---------------------------------------------------------------------------
-- GENERATED FILE - do not edit by hand.
--
-- Baseline schema for the Cloudflare D1 database. Generated from
-- prisma/schema.d1.prisma by scripts/build-d1-migration.mjs, so the tables the
-- Prisma D1 client queries and the tables D1 actually has cannot drift apart.
--
-- Prisma is configured with relationMode = "prisma", so there are no FOREIGN
-- KEY clauses: referential integrity is emulated by the client. D1 does not
-- enforce foreign keys by default either, so this is not a behaviour change.
--
-- Timestamps are ISO-8601 TEXT (the format Prisma's D1 adapter reads and
-- writes), never epoch integers. The default is rewritten to
--   strftime('%Y-%m-%dT%H:%M:%f+00:00','now')
-- so a database-defaulted value and an application-written
-- Date#toISOString() value are byte-identical in shape and sort correctly as
-- text.
--
-- This file is the baseline for a database that has never been deployed. Any
-- later change to prisma/schema.d1.prisma must be a NEW migration file, not an
-- edit here.
-- ---------------------------------------------------------------------------

`;

export function normaliseDdl(sql) {
  if (/FOREIGN KEY|REFERENCES|CREATE TYPE|ALTER TABLE/.test(sql)) {
    throw new Error(
      'prisma migrate diff emitted a statement this generator does not handle (FOREIGN KEY / REFERENCES / CREATE TYPE / ALTER TABLE). Review the output before shipping it.',
    );
  }

  const normalised = sql.replace(/DEFAULT CURRENT_TIMESTAMP/g, `DEFAULT ${ISO_DEFAULT}`);

  if (/CURRENT_TIMESTAMP/.test(normalised)) {
    throw new Error('A CURRENT_TIMESTAMP default survived normalisation.');
  }

  return normalised;
}

function generate() {
  const sql = execFileSync(
    'pnpm',
    ['exec', 'prisma', 'migrate', 'diff', '--from-empty', '--to-schema', SCHEMA, '--script'],
    { cwd: ROOT, encoding: 'utf8', env: { ...process.env, CHECKPOINT_DISABLE: '1' } },
  );

  return HEADER + normaliseDdl(sql).trimEnd() + '\n';
}

function main() {
  const check = process.argv.includes('--check');
  const generated = generate();

  if (check) {
    let current = '';
    try {
      current = readFileSync(TARGET, 'utf8');
    } catch {
      current = '';
    }
    if (current !== generated) {
      console.error(
        'cf/migrations/0001_schema.sql is out of date with prisma/schema.d1.prisma. Run: node scripts/build-d1-migration.mjs',
      );
      process.exit(1);
    }
    console.log('cf/migrations/0001_schema.sql matches prisma/schema.d1.prisma.');
    return;
  }

  mkdirSync(dirname(TARGET), { recursive: true });
  writeFileSync(TARGET, generated);

  const tables = (generated.match(/^CREATE TABLE/gm) ?? []).length;
  const indexes = (generated.match(/^CREATE (UNIQUE )?INDEX/gm) ?? []).length;
  console.log(`Wrote cf/migrations/0001_schema.sql: ${tables} tables, ${indexes} indexes.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
