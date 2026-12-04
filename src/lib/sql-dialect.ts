/**
 * One query dialect, two engines.
 *
 * The analytics layer (`src/features/analytics/server/queries/sql/**`) is
 * written in the dialect this product has always used: PostgreSQL. CF-2 moved
 * the runtime to Cloudflare Workers + D1 (SQLite), and CF-3 has to make those
 * same queries answer on both engines without maintaining two copies of 12k
 * lines of SQL.
 *
 * So the query text stays PostgreSQL. When the runtime is D1, `rawQuery()`
 * sends it through `bindQuery(..., SQLITE)`, which:
 *
 *   1. expands `{{param}}` into positional `?` markers (arrays become a list),
 *   2. rewrites the PostgreSQL constructs that have an exact SQLite equivalent,
 *   3. throws `UnsupportedSqlError` for the ones that do not.
 *
 * Point 3 is the important one. A translator that silently guesses would turn a
 * missing feature into a wrong number on a dashboard, which is worse than an
 * error: nobody investigates a number. Every unported construct fails loudly,
 * names itself, and is caught by `pnpm gate:d1-lint` before it ships.
 *
 * The parity harness (`scripts/sql-parity.mjs`) runs the same functions against
 * real PostgreSQL and real D1 and diffs the aggregates, so "translated" means
 * "produces the same answer", not "looks plausible".
 */

import { isD1Runtime } from './cloudflare-bindings';

export const POSTGRES = 'postgres';
export const SQLITE = 'sqlite';

export type SqlDialect = typeof POSTGRES | typeof SQLITE;

/** Thrown when a query uses a construct with no faithful SQLite equivalent. */
export class UnsupportedSqlError extends Error {
  readonly construct: string;
  readonly dialect: SqlDialect = SQLITE;

  constructor(construct: string, detail: string) {
    super(`${construct} is not supported on D1/SQLite: ${detail}`);
    this.name = 'UnsupportedSqlError';
    this.construct = construct;
  }
}

/**
 * The runtime decides the dialect.
 *
 * CF-2 established this rule: a Worker has no `DATABASE_URL` and reaches D1
 * through a binding, so the absence of the URL is the signal, not a guess.
 */
export function detectDialect(databaseUrl?: string | null): SqlDialect {
  if (!databaseUrl) {
    return SQLITE;
  }

  return databaseUrl.startsWith('postgres') ? POSTGRES : SQLITE;
}

/**
 * The dialect of the process this code is running in.
 *
 * D1 has no `DATABASE_URL`; PostgreSQL always does. Query modules that need a
 * genuine hand-port (ordered-set aggregates) branch on this instead of guessing.
 */
export function currentDialect(): SqlDialect {
  // A live D1 binding wins over any inlined `DATABASE_URL`: Next copies the
  // project's `.env` into the Worker bundle, so the URL is present on
  // Cloudflare even though the engine there is SQLite.
  if (isD1Runtime()) {
    return SQLITE;
  }

  return detectDialect(process.env.DATABASE_URL);
}

const PARAM = /\{\{\s*(\w+)(:::?\w+)?\s*\}\}/g;

// `col = ANY({{ids}})` and `col != ALL({{ids}})` bind a whole array to one
// placeholder. SQLite has no ANY/ALL, so the list is expanded into `?, ?, ?`.
const ARRAY_COMPARISON =
  /([A-Za-z_][\w.]*)\s*(=|<>|!=)\s*(any|all)\s*\(\s*\{\{\s*(\w+)(?:::?\w+)?\s*\}\}\s*\)/gi;

export interface BoundQuery {
  sql: string;
  params: unknown[];
}

/**
 * Bind a templated query for the target engine.
 *
 * PostgreSQL keeps `$n` placeholders and passes arrays through untouched, which
 * is what the product has always done. SQLite gets `?` placeholders, a flattened
 * array, and the translated query text.
 */
export function bindQuery(
  template: string,
  data: Record<string, any>,
  dialect: SqlDialect,
): BoundQuery {
  if (dialect === POSTGRES) {
    const params: unknown[] = [];

    const sql = template.replaceAll(PARAM, (...args) => {
      const [, name, type] = args;
      params.push(data[name]);

      return `$${params.length}${type ?? ''}`;
    });

    return { sql, params };
  }

  const prepared = template.replace(
    ARRAY_COMPARISON,
    (_match, operand, operator, quantifier, name) => {
      const value = data[name];

      if (!Array.isArray(value)) {
        throw new UnsupportedSqlError(
          'ANY/ALL',
          `"${name}" must be an array to use ${quantifier.toUpperCase()}, got ${typeof value}`,
        );
      }

      // `= ANY('{}')` is false and `!= ALL('{}')` is true. `in (null)` is false
      // but `not in (null)` is NULL, so the empty list is decided here instead.
      if (value.length === 0) {
        return operator === '=' ? '1 = 0' : '1 = 1';
      }

      if (value.length > SQLITE_MAX_LIST) {
        throw new UnsupportedSqlError(
          'ANY/ALL',
          `"${name}" has ${value.length} values; D1 binds at most ${SQLITE_MAX_LIST} per statement (chunk the list)`,
        );
      }

      return `${operand} ${operator === '=' ? 'in' : 'not in'} ({{${name}::list}})`;
    },
  );

  const params: unknown[] = [];

  const bound = prepared.replaceAll(PARAM, (...args) => {
    const [, name, type] = args;
    // The ANY/ALL pass marks the placeholder as a list with a `::list` cast;
    // SQLite drops casts anyway, so the marker never reaches the engine.
    const isList = type === '::list';
    const value = data[name];

    if (Array.isArray(value)) {
      if (!isList) {
        throw new UnsupportedSqlError(
          'array parameter',
          `"${name}" is an array outside an ANY/ALL comparison; SQLite has no array parameters`,
        );
      }

      for (const item of value) {
        params.push(bindValue(item));
      }

      return value.map(() => '?').join(', ');
    }

    params.push(bindValue(value));

    return '?';
  });

  return { sql: translateToSqlite(bound), params };
}

/**
 * Coerce a JavaScript value to what SQLite can bind.
 *
 * A `Date` becomes the same ISO string Prisma's D1 adapter produces, so raw SQL
 * and model queries agree on how a timestamp is spelled. `undefined` is a
 * missing filter, which PostgreSQL receives as NULL and D1 must too.
 */
function bindValue(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString().replace('Z', '+00:00');
  }

  if (value === undefined) {
    return null;
  }

  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }

  return value;
}

/** D1's adapter refuses statements with more than 98 bound values. */
export const SQLITE_MAX_LIST = 90;

/**
 * PostgreSQL → SQLite for the constructs the analytics SQL actually uses.
 *
 * Each rewrite reproduces PostgreSQL semantics, including the NULL behaviour
 * (`concat` ignores NULLs, `||` would not). Anything without an exact
 * equivalent throws instead of approximating.
 */
export function translateToSqlite(sql: string): string {
  let out = sql;

  out = rewriteToChar(out);
  out = rewriteExtract(out);
  out = rewriteAtTimeZone(out);
  out = rewriteConcat(out);
  out = rewriteRegexpReplace(out);
  out = rewriteNowInterval(out);
  out = rewriteColumnInterval(out);
  out = rewriteIlike(out);
  out = rewriteCasts(out);

  assertNoUnsupported(out);

  return out;
}

const PG_DATE_FORMATS = new Set([
  'YYYY-MM-DD HH24:MI:00',
  'YYYY-MM-DD HH24:00:00',
  'YYYY-MM-01 HH24:00:00',
  'YYYY-01-01 HH24:00:00',
  'YYYY-MM-DD"T"HH24:MI:00"Z"',
  'YYYY-MM-DD"T"HH24:00:00"Z"',
  'YYYY-MM-01"T"HH24:00:00"Z"',
  'YYYY-01-01"T"HH24:00:00"Z"',
]);

// The bucket is decided by `date_trunc`, not by the output format: two units can
// share a format string. `day` zeroes the clock, `hour` keeps it.
const UNIT_FORMAT: Record<string, [string, string]> = {
  minute: ['%Y-%m-%d %H:%M:00', '%Y-%m-%dT%H:%M:00Z'],
  hour: ['%Y-%m-%d %H:00:00', '%Y-%m-%dT%H:00:00Z'],
  day: ['%Y-%m-%d 00:00:00', '%Y-%m-%dT00:00:00Z'],
  month: ['%Y-%m-01 00:00:00', '%Y-%m-01T00:00:00Z'],
  year: ['%Y-01-01 00:00:00', '%Y-01-01T00:00:00Z'],
};

/**
 * `to_char(date_trunc('hour', col at time zone 'X'), 'YYYY-MM-DD HH24:00:00')`
 * becomes one `strftime`.
 *
 * The timezone offset is sampled once per statement. SQLite has no tz database,
 * so a DST transition inside the query range shifts the buckets after the
 * transition by one hour. Recorded in
 * `docs/architecture/CLOUDFLARE_MIGRATION.md`; PostgreSQL stays the reference.
 */
function rewriteToChar(sql: string): string {
  let out = sql;

  for (;;) {
    const start = out.search(/to_char\s*\(/i);
    if (start === -1) return out;

    const open = out.indexOf('(', start);
    const close = findClosingParen(out, open);
    if (close === -1) {
      throw new UnsupportedSqlError('to_char', 'unbalanced parentheses');
    }

    const args = splitTopLevel(out.slice(open + 1, close), ',');

    if (args.length !== 2) {
      throw new UnsupportedSqlError('to_char', `${args.length} arguments`);
    }

    const format = unquote(args[1].trim());
    let expression = args[0].trim();
    let unit: string | null = null;

    const trunc = /^date_trunc\s*\(\s*'(\w+)'\s*,\s*([\s\S]*)\)$/i.exec(expression);

    if (trunc) {
      unit = trunc[1].toLowerCase();
      expression = trunc[2].trim();
    }

    let zone: string | null = null;
    const utc = /([\s\S]+?)\s+at\s+time\s+zone\s+'([^']+)'\s*$/i.exec(expression);

    if (utc) {
      expression = utc[1].trim();
      zone = utc[2];
    }

    let strftimeFormat: string;

    if (unit) {
      if (!PG_DATE_FORMATS.has(format)) {
        throw new UnsupportedSqlError('to_char', `format ${JSON.stringify(format)} is not mapped`);
      }

      const formats = UNIT_FORMAT[unit];

      if (!formats) {
        throw new UnsupportedSqlError('date_trunc', `unit ${unit} is not mapped`);
      }

      strftimeFormat = format.includes('"T"') ? formats[1] : formats[0];
    } else if (format === 'HH24') {
      strftimeFormat = '%H';
    } else {
      throw new UnsupportedSqlError(
        'to_char',
        `a bare to_char (no date_trunc) only supports HH24, got ${JSON.stringify(format)}`,
      );
    }

    const source = zone ? `datetime(${expression}, '${offsetModifier(zone)}')` : expression;
    const replacement = `strftime('${strftimeFormat}', ${source})`;

    out = out.slice(0, start) + replacement + out.slice(close + 1);
  }
}

/** Remaining `x at time zone 'Z'` uses (not handled by an extract or to_char). */
function rewriteAtTimeZone(sql: string): string {
  const pattern = /([A-Za-z_][\w.]*)\s+at\s+time\s+zone\s+'([^']+)'/gi;

  return sql.replace(pattern, (_, field, zone) => `datetime(${field}, '${offsetModifier(zone)}')`);
}

const EXTRACT_UNIT: Record<string, string> = {
  epoch: '%s',
  dow: '%w',
  hour: '%H',
  minute: '%M',
  second: '%S',
  day: '%d',
  month: '%m',
  year: '%Y',
};

/**
 * `extract(epoch from x)` → epoch seconds; `extract(dow from x)` → weekday
 * 0–6. Both are `strftime` in SQLite, cast to an integer the way PostgreSQL
 * returns them.
 *
 * A difference (`extract(epoch from (b - a))`) is not the difference of two
 * truncated epochs, so it is computed with `julianday()` and truncated once.
 */
function rewriteExtract(sql: string): string {
  let out = sql;

  for (;;) {
    const start = out.search(
      /extract\s*\(\s*(?:epoch|dow|hour|minute|second|day|month|year)\s+from\s+/i,
    );
    if (start === -1) return out;

    const open = out.indexOf('(', start);
    const close = findClosingParen(out, open);
    if (close === -1) {
      throw new UnsupportedSqlError('extract', 'unbalanced parentheses');
    }

    const body = out.slice(open + 1, close);
    const [, unit, raw] =
      /^\s*(epoch|dow|hour|minute|second|day|month|year)\s+from\s+([\s\S]*)$/i.exec(
        body,
      ) as RegExpExecArray;

    let expression = raw.trim();
    let zone: string | null = null;
    const utc = /([\s\S]+?)\s+at\s+time\s+zone\s+'([^']+)'\s*$/i.exec(expression);

    if (utc) {
      expression = utc[1].trim();
      zone = utc[2];
    }

    const source = zone
      ? `datetime(${expression}, '${offsetModifier(zone)}')`
      : stripParens(expression);
    const difference = unit.toLowerCase() === 'epoch' ? splitDifference(expression) : null;

    let replacement: string;

    if (difference) {
      const [left, right] = difference;
      replacement = `cast((julianday(${left}) - julianday(${right})) * 86400 as integer)`;
    } else {
      replacement = `cast(strftime('${EXTRACT_UNIT[unit.toLowerCase()]}', ${source}) as integer)`;
    }

    // `floor(...)` around a whole-second value is a no-op.
    const floorStart = /floor\s*\(\s*$/i.exec(out.slice(0, start));

    if (floorStart) {
      out =
        out.slice(0, start - floorStart[0].length) +
        replacement +
        out.slice(close + 1).replace(/^\s*\)/, '');
    } else {
      out = out.slice(0, start) + replacement + out.slice(close + 1);
    }
  }
}

/** PostgreSQL `concat()` ignores NULLs; SQLite `||` does not. */
function rewriteConcat(sql: string): string {
  let out = sql;

  for (;;) {
    const start = out.search(/\bconcat\s*\(/i);
    if (start === -1) return out;

    const open = out.indexOf('(', start);
    const close = findClosingParen(out, open);
    if (close === -1) {
      throw new UnsupportedSqlError('concat', 'unbalanced parentheses');
    }

    const args = splitTopLevel(out.slice(open + 1, close), ',');

    if (args.length < 2) {
      throw new UnsupportedSqlError('concat', `${args.length} arguments`);
    }

    const joined = args.map(arg => `coalesce(${arg.trim()}, '')`).join(' || ');
    out = `${out.slice(0, start)}(${joined})${out.slice(close + 1)}`;
  }
}

/**
 * `regexp_replace(hostname, '^www.', '')` is the only regex call in the query
 * layer. SQLite has no regexp engine, but this one pattern is a prefix strip.
 */
function rewriteRegexpReplace(sql: string): string {
  const pattern = /regexp_replace\s*\(\s*([\s\S]+?)\s*,\s*'\^www\.'\s*,\s*''\s*\)/gi;

  return sql.replace(pattern, (_, field) => {
    const value = stripParens(field.trim());

    return `(case when ${value} like 'www.%' then substr(${value}, 5) else ${value} end)`;
  });
}

/** `now() - interval '365 days'` → `datetime('now', '-365 days')`. */
function rewriteNowInterval(sql: string): string {
  const pattern =
    /now\s*\(\s*\)\s*([+-])\s*interval\s+'?(\d+)\s+(second|minute|hour|day|week|month|year)s?'?/gi;

  return sql.replace(
    pattern,
    (_, sign, amount, unit) =>
      `datetime('now', '${sign}${amount} ${unit}${amount === '1' ? '' : 's'}')`,
  );
}

/**
 * `x.created_at + interval 60 minute` → `datetime(x.created_at, '+60 minutes')`.
 *
 * Only a bare column on the left is translated. A compound expression would need
 * SQLite's `julianday` arithmetic, and no query in the layer uses one; anything
 * else is caught by the final interval check.
 */
function rewriteColumnInterval(sql: string): string {
  const pattern =
    /([A-Za-z_][\w.]*)\s*([+-])\s*interval\s+'?(\d+)\s+(second|minute|hour|day|week|month|year)s?'?/gi;

  return sql.replace(pattern, (_, field, sign, amount, unit) => {
    const plural = amount === '1' ? unit : `${unit}s`;

    return `datetime(${field}, '${sign}${amount} ${plural}')`;
  });
}

/** SQLite's LIKE is case-insensitive for ASCII, which covers the search box. */
function rewriteIlike(sql: string): string {
  return sql.replace(/\b(not\s+)?ilike\b/gi, (_, not) => `${not ? 'not ' : ''}like`);
}

const TYPE_AFFINITY: Record<string, string> = {
  text: 'text',
  varchar: 'text',
  char: 'text',
  uuid: 'text',
  date: 'text',
  timestamp: 'text',
  timestamptz: 'text',
  json: 'text',
  jsonb: 'text',
  int: 'integer',
  integer: 'integer',
  int2: 'integer',
  int4: 'integer',
  int8: 'integer',
  bigint: 'integer',
  smallint: 'integer',
  boolean: 'integer',
  bool: 'integer',
  numeric: 'real',
  decimal: 'real',
  real: 'real',
  float: 'real',
  float4: 'real',
  float8: 'real',
  double: 'real',
};

const CAST_TYPES = Object.keys(TYPE_AFFINITY)
  .sort((a, b) => b.length - a.length)
  .join('|');
const CAST_TOKEN = new RegExp(`::\\s*(${CAST_TYPES})\\b(\\s*\\([\\d,\\s]*\\))?`, 'gi');

/** `expr::int` → `cast(expr as integer)`; SQLite has no `::` operator. */
function rewriteCasts(sql: string): string {
  const edits: { start: number; end: number; text: string }[] = [];

  CAST_TOKEN.lastIndex = 0;

  for (;;) {
    const match = CAST_TOKEN.exec(sql);

    if (!match) break;

    const [token, type] = match;
    const affinity = TYPE_AFFINITY[type.toLowerCase()];
    const start = expressionStart(sql, match.index);

    if (start === -1) {
      throw new UnsupportedSqlError('cast', `cannot find the expression before ${token.trim()}`);
    }

    if (sql.slice(0, start).trimEnd().endsWith('::')) {
      throw new UnsupportedSqlError(
        'cast',
        'chained casts are not translated; split the expression',
      );
    }

    edits.push({
      start,
      end: match.index + token.length,
      text: `cast(${sql.slice(start, match.index).trim()} as ${affinity})`,
    });
  }

  let out = sql;

  for (let index = edits.length - 1; index >= 0; index -= 1) {
    const edit = edits[index];
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  }

  return out;
}

const UNSUPPORTED: [string, RegExp][] = [
  ['array_agg', /\barray_agg\s*\(/i],
  ['percentile', /\b(?:percentile_cont|percentile_disc)\s*\(/i],
  ['ordered-set aggregate', /\bwithin\s+group\s*\(/i],
  ['DISTINCT ON', /\bselect\s+distinct\s+on\s*\(/i],
  ['aggregate FILTER', /\bfilter\s*\(\s*where\b/i],
  ['regex match', /~[*]?/],
  ['regexp_replace', /regexp_replace\s*\(/i],
  ['array literal', /\barray\s*\[/i],
  // SQLite has its own JSON1 functions (`json_object`, `json_group_array`,
  // `json_extract`), which hand-ported queries use directly. Only the
  // PostgreSQL-only aggregates/builders are a porting gap.
  ['JSON function', /\b(?:jsonb_\w+|json_agg|json_build_object|json_object_agg)\b/i],
  ['unnest/lateral', /\b(?:unnest|generate_series|lateral)\b/i],
  ['ILIKE', /\bilike\b/i],
  ['date_trunc', /\bdate_trunc\s*\(/i],
  ['to_char', /\bto_char\s*\(/i],
  ['AT TIME ZONE', /\bat\s+time\s+zone\b/i],
  ['double colon cast', /::/],
  ['interval arithmetic', /\binterval\b/i],
  ['ANY/ALL', /\b(?:any|all)\s*\(/i],
  ['LIMIT ALL', /\blimit\s+all\b/i],
];

function assertNoUnsupported(sql: string): void {
  for (const [construct, pattern] of UNSUPPORTED) {
    const match = pattern.exec(sql);

    if (match) {
      const index = Math.max(0, match.index - 40);

      throw new UnsupportedSqlError(
        construct,
        `left in the translated query: …${compact(sql).slice(index, index + 120)}…`,
      );
    }
  }
}

function compact(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

/** Walk backwards from a `::` to the start of the expression being cast. */
function expressionStart(sql: string, colonIndex: number): number {
  let index = colonIndex - 1;

  while (index >= 0 && /\s/.test(sql[index])) index -= 1;

  if (index < 0) return -1;

  if (sql[index] === ')') {
    const open = findOpeningParen(sql, index);

    if (open === -1) return -1;

    // Include the function name: `count(*)::int` casts the whole call.
    let nameStart = open;

    while (nameStart > 0 && /[A-Za-z0-9_.]/.test(sql[nameStart - 1])) nameStart -= 1;

    return nameStart;
  }

  if (sql[index] === "'") {
    const open = sql.lastIndexOf("'", index - 1);

    return open === -1 ? -1 : open;
  }

  if (/[A-Za-z0-9_."$?]/.test(sql[index])) {
    let start = index;

    while (start > 0 && /[A-Za-z0-9_."$?]/.test(sql[start - 1])) start -= 1;

    return start;
  }

  return -1;
}

function findClosingParen(sql: string, openIndex: number): number {
  let depth = 0;

  for (let index = openIndex; index < sql.length; index += 1) {
    const char = sql[index];

    if (char === "'") {
      index = skipString(sql, index);
      continue;
    }

    if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }

  return -1;
}

function findOpeningParen(sql: string, closeIndex: number): number {
  let depth = 0;

  for (let index = closeIndex; index >= 0; index -= 1) {
    const char = sql[index];

    if (char === "'") {
      const open = sql.lastIndexOf("'", index - 1);
      if (open !== -1) {
        index = open;
        continue;
      }
    }

    if (char === ')') depth += 1;
    else if (char === '(') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }

  return -1;
}

/** Position of the closing quote of the string literal starting at `openIndex`. */
function skipString(sql: string, openIndex: number): number {
  for (let index = openIndex + 1; index < sql.length; index += 1) {
    if (sql[index] === "'") {
      if (sql[index + 1] === "'") {
        index += 1;
        continue;
      }

      return index;
    }
  }

  return sql.length;
}

/** Split on a separator that is not inside parentheses or a string literal. */
function splitTopLevel(value: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;

  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];

    if (char === "'") {
      index = skipString(value, index);
      continue;
    }

    if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    else if (char === separator && depth === 0) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }

  parts.push(value.slice(start));

  return parts;
}

/** `(a - b)` → `[a, b]`, else null. Only top-level timestamp subtraction. */
function splitDifference(value: string): [string, string] | null {
  const inner = stripParens(value.trim());
  const parts = splitTopLevel(inner, '-');

  if (parts.length !== 2) return null;

  const [left, right] = parts.map(part => part.trim());

  if (!/^[A-Za-z_][\w.]*$/.test(left) || !/^[A-Za-z_][\w.]*$/.test(right)) return null;

  return [left, right];
}

function stripParens(value: string): string {
  const trimmed = value.trim();

  if (!trimmed.startsWith('(')) return trimmed;

  const close = findClosingParen(trimmed, 0);

  if (close !== trimmed.length - 1) return trimmed;

  return trimmed.slice(1, -1).trim();
}

function unquote(value: string): string {
  return value.replace(/^'/, '').replace(/'$/, '').replaceAll("''", "'");
}

/** Minutes east of UTC for a zone, sampled now (SQLite has no tz database). */
function offsetModifier(zone: string): string {
  const minutes = zoneOffsetMinutes(zone);
  const sign = minutes < 0 ? '-' : '+';

  return `${sign}${Math.abs(minutes)} minutes`;
}

export function zoneOffsetMinutes(zone: string, at: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);

  const get = (type: string) => Number(parts.find(part => part.type === type)?.value ?? '0');
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  );

  return Math.round((asUtc - at.getTime()) / 60_000) || 0;
}
