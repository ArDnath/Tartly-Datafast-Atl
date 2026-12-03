#!/usr/bin/env node
/**
 * Cloudflare D1 dialect lint.
 *
 * The analytics layer is written in PostgreSQL and translated for D1 at the
 * `rawQuery()` boundary (`src/lib/sql-dialect.ts`). That translation is only
 * safe if the set of constructs is known. This lint makes the set explicit and
 * keeps it from growing silently:
 *
 *   translated  the translator rewrites it faithfully (or the engine agrees)
 *   hand-port   the file branches on `currentDialect()` and has a D1 path
 *   needs-port  still PostgreSQL-only; the endpoint fails loudly on D1
 *   violation   PostgreSQL-only construct with no recorded plan
 *
 * `needs-port` findings are allowed only for the files listed in KNOWN_GAPS,
 * which is the CF-3 work list. Anything else exits non-zero, so a new query
 * cannot ship an unported construct by accident.
 *
 * Run with `--strict` to fail on `needs-port` too (used when the list empties).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SCAN_DIRS = ['src/features/analytics/server/queries/sql'];
const SCAN_FILES = ['src/lib/prisma.ts'];

// Every construct the translator rewrites, or that SQLite also accepts.
const TRANSLATED = [
  ['ilike', /\bilike\b/i],
  ['cast (::type)', /::\s*[a-z]/i],
  ['date_trunc / to_char', /\b(?:date_trunc|to_char)\s*\(/i],
  ['at time zone', /\bat\s+time\s+zone\b/i],
  ['extract', /\bextract\s*\(/i],
  ['concat()', /\bconcat\s*\(/i],
  ['regexp_replace(^www.)', /regexp_replace\s*\(\s*[^,]+,\s*'\^www\.'/i],
  ['now() ± interval', /now\s*\(\s*\)\s*[+-]\s*interval/i],
  ['column ± interval', /[A-Za-z_][\w.]*\s*[+-]\s*interval/i],
  ['ANY/ALL', /\b(?:any|all)\s*\(\s*\{\{/i],
];

// Constructs that need a hand-port (a `currentDialect()` branch or a rewrite).
const NEEDS_PORT = [
  ['array_agg', /\barray_agg\s*\(/i],
  ['percentile_cont', /\bpercentile_(?:cont|disc)\s*\(/i],
  ['ordered-set aggregate', /\bwithin\s+group\s*\(/i],
  ['aggregate FILTER', /\bfilter\s*\(\s*where\b/i],
  ['DISTINCT ON', /\bselect\s+distinct\s+on\s*\(/i],
  ['jsonb aggregation', /\bjsonb?_(?:agg|build_object)\s*\(/i],
  ['regex match', /\s~[*]?\s/],
  ['unnest / generate_series / lateral', /\b(?:unnest|generate_series|lateral)\b/i],
];

/**
 * Files that still need the port. Each entry names the constructs so the list
 * cannot silently absorb a new one. `getWebsiteSession` is model-query based and
 * is checked separately (its SQL is not in this directory).
 */
const KNOWN_GAPS = {
  'src/features/analytics/server/queries/sql/sessions/getWebsiteSessions.ts': [
    'array_agg',
    'aggregate FILTER',
    'jsonb aggregation',
  ],
  'src/features/analytics/server/queries/sql/sessions/getWebsiteSession.ts': [
    'array_agg',
    'aggregate FILTER',
    'jsonb aggregation',
  ],
  'src/features/analytics/server/queries/sql/sessions/getSessionData.ts': ['DISTINCT ON'],
  'src/features/analytics/server/queries/sql/pageviews/getPageviewMetrics.ts': ['DISTINCT ON'],
  // `re` / `nre` filter operators emit `~*`; SQLite has no regex engine, so the
  // translator throws. The route that offers those operators must reject them
  // on D1 with a clear message (tracked with the filter port).
  'src/lib/prisma.ts': ['regex match'],
};

const strict = process.argv.includes('--strict');

function listFiles(dir) {
  const absolute = join(ROOT, dir);

  return readdirSync(absolute, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);

    if (entry.isDirectory()) return listFiles(path);
    if (!entry.name.endsWith('.ts') || entry.name.endsWith('.test.ts')) return [];

    return [path];
  });
}

const files = [...SCAN_DIRS.flatMap(listFiles), ...SCAN_FILES];

const findings = [];

/**
 * The ClickHouse implementation of a query lives in the same file. It is not
 * PostgreSQL, so scanning it would report false positives. Drop its body and
 * keep the Prisma/PostgreSQL one.
 */
function withoutClickhouse(source) {
  const start = source.search(/\n\s*(?:async\s+)?function\s+clickhouseQuery\s*\(/);

  if (start === -1) return source;

  const rest = source.slice(start + 1);
  const end = rest.search(/\n(?:export\s+)?(?:async\s+)?function\s/);
  const bodyEnd = end === -1 ? source.length : start + 1 + end;

  return source.slice(0, start) + source.slice(bodyEnd);
}

for (const file of files) {
  const source = withoutClickhouse(readFileSync(join(ROOT, file), 'utf8'));
  const lines = source.split('\n');
  const handPorted = /currentDialect\s*\(\s*\)/.test(source);

  lines.forEach((line, index) => {
    // Skip comments: the inventory is about executable SQL.
    if (/^\s*(?:\*|\/\/|\/\*)/.test(line)) return;

    for (const [name, pattern] of NEEDS_PORT) {
      if (!pattern.test(line)) continue;

      const known = KNOWN_GAPS[file]?.includes(name);
      const status = known ? 'needs-port' : handPorted ? 'hand-port' : 'violation';

      findings.push({ file, line: index + 1, construct: name, status });
    }
  });
}

const violations = findings.filter(finding => finding.status === 'violation');
const gaps = findings.filter(finding => finding.status === 'needs-port');
const handPorts = findings.filter(finding => finding.status === 'hand-port');

function summarise(predicate) {
  const grouped = new Map();

  for (const finding of findings.filter(predicate)) {
    const key = `${relative(ROOT, join(ROOT, finding.file))} — ${finding.construct}`;
    const entry = grouped.get(key) ?? { count: 0, first: finding.line };

    entry.count += 1;
    grouped.set(key, entry);
  }

  return [...grouped.entries()].map(
    ([key, { count, first }]) => `${key} (${count}x, first at line ${first})`,
  );
}

if (handPorts.length > 0) {
  console.log(
    `D1 lint: ${handPorts.length} PostgreSQL construct(s) in hand-ported files (behind currentDialect()):`,
  );

  for (const line of summarise(finding => finding.status === 'hand-port')) {
    console.log(`  hand-port   ${line}`);
  }
}

if (gaps.length > 0) {
  console.log(`D1 lint: ${gaps.length} known PostgreSQL-only construct(s) still awaiting a port:`);

  for (const line of summarise(finding => finding.status === 'needs-port')) {
    console.log(`  needs-port  ${line}`);
  }
}

if (violations.length > 0) {
  console.error(`D1 lint: ${violations.length} unrecorded PostgreSQL-only construct(s):`);

  for (const line of summarise(finding => finding.status === 'violation')) {
    console.error(`  violation   ${line}`);
  }

  console.error(
    '\nTranslate it in src/lib/sql-dialect.ts, hand-port it behind currentDialect(), or add it to KNOWN_GAPS with a reason.',
  );
  process.exit(1);
}

if (strict && gaps.length > 0) {
  console.error('D1 lint --strict: the needs-port list must be empty.');
  process.exit(1);
}

console.log(
  `D1 lint: ${files.length} files scanned, ${TRANSLATED.length} translated constructs, 0 violations.`,
);
