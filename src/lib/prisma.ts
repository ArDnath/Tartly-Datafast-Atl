import { PrismaPg } from '@prisma/adapter-pg';
import { readReplicas } from '@prisma/extension-read-replicas';
import debug from 'debug';
import { PrismaClient } from '@/generated/prisma/client';
// The D1 runtime client. Prisma refuses to pair a driver adapter with a client
// generated for a different provider, so the Workers path uses a client
// generated from `prisma/schema.d1.prisma` (see
// `scripts/build-prisma-d1-schema.mjs`). Both are generated from the same
// models, so the application code sees one shape; the cast at the construction
// site is the only place that knows there are two.
import { PrismaClient as D1PrismaClient } from '@/generated/prisma-d1/client';
import { createD1Adapter, getD1Binding, isD1Runtime } from './cloudflare-bindings';
import { DEFAULT_PAGE_SIZE, FILTER_COLUMNS, OPERATORS, SESSION_COLUMNS } from './constants';
import { isValidTimezone, normalizeTimezone } from './date';
import { withDbRetry } from './db-retry';
import { logger } from './logger';
import { filtersObjectToArray } from './params';
import { bindQuery, currentDialect } from './sql-dialect';
import type { Operator, QueryFilters, QueryOptions } from './types';

const log = debug('talivia:prisma');

const PRISMA = 'prisma';

const PRISMA_LOG_OPTIONS = {
  log: [
    {
      emit: 'event' as const,
      level: 'query' as const,
    },
  ],
};

const DATE_FORMATS = {
  minute: 'YYYY-MM-DD HH24:MI:00',
  hour: 'YYYY-MM-DD HH24:00:00',
  day: 'YYYY-MM-DD HH24:00:00',
  month: 'YYYY-MM-01 HH24:00:00',
  year: 'YYYY-01-01 HH24:00:00',
};

const DATE_FORMATS_UTC = {
  minute: 'YYYY-MM-DD"T"HH24:MI:00"Z"',
  hour: 'YYYY-MM-DD"T"HH24:00:00"Z"',
  day: 'YYYY-MM-DD"T"HH24:00:00"Z"',
  month: 'YYYY-MM-01"T"HH24:00:00"Z"',
  year: 'YYYY-01-01"T"HH24:00:00"Z"',
};

function getAddIntervalQuery(field: string, interval: string): string {
  return `${field} + interval '${interval}'`;
}

function getDayDiffQuery(field1: string, field2: string): string {
  return `${field1}::date - ${field2}::date`;
}

function getCastColumnQuery(field: string, type: string): string {
  return `${field}::${type}`;
}

function getSafeTimezone(timezone?: string) {
  if (!timezone || timezone === 'utc' || !isValidTimezone(timezone)) {
    return null;
  }

  return normalizeTimezone(timezone);
}

function getDateSQL(field: string, unit: string, timezone?: string): string {
  const safeTimezone = getSafeTimezone(timezone);

  if (safeTimezone) {
    return `to_char(date_trunc('${unit}', ${field} at time zone '${safeTimezone}'), '${DATE_FORMATS[unit]}')`;
  }

  return `to_char(date_trunc('${unit}', ${field}), '${DATE_FORMATS_UTC[unit]}')`;
}

function getDateWeeklySQL(field: string, timezone?: string) {
  const safeTimezone = getSafeTimezone(timezone);

  if (!safeTimezone) {
    return `concat(extract(dow from ${field}), ':', to_char(${field}, 'HH24'))`;
  }

  return `concat(extract(dow from (${field} at time zone '${safeTimezone}')), ':', to_char((${field} at time zone '${safeTimezone}'), 'HH24'))`;
}

export function getTimestampSQL(field: string) {
  return `floor(extract(epoch from ${field}))`;
}

function getTimestampDiffSQL(field1: string, field2: string): string {
  return `floor(extract(epoch from (${field2} - ${field1})))`;
}

function getSearchSQL(column: string, param: string = 'search'): string {
  return `and ${column} ilike {{${param}}}`;
}

function mapFilter(
  column: string,
  operator: string,
  name: string,
  type: string = '',
  paramName?: string,
) {
  const param = paramName ?? name;
  const value = `{{${param}${type ? `::${type}` : ''}}}`;

  if (name.startsWith('cohort_')) {
    name = name.slice('cohort_'.length);
  }

  const table = SESSION_COLUMNS.includes(name) ? 'session' : 'website_event';

  switch (operator) {
    case OPERATORS.equals:
      return `${table}.${column} = ANY(${value})`;
    case OPERATORS.notEquals:
      return `${table}.${column} != ALL(${value})`;
    case OPERATORS.contains:
      return `${table}.${column} ilike ${value}`;
    case OPERATORS.doesNotContain:
      return `${table}.${column} not ilike ${value}`;
    case OPERATORS.regex:
      return `${table}.${column} ~* ${value}`;
    case OPERATORS.notRegex:
      return `${table}.${column} !~* ${value}`;
    default:
      return '';
  }
}

function getFilterQuery(filters: Record<string, any>, options: QueryOptions = {}): string {
  const { isCohort, cohortMatch, cohortActionName } = options;
  const isOr = isCohort ? cohortMatch === 'any' : filters.match === 'any';
  const orClauses: string[] = [];
  const andClauses: string[] = [];

  filtersObjectToArray(filters, options).forEach(
    ({ name, column, operator, prefix = '', paramName }) => {
      if (isCohort) {
        column = FILTER_COLUMNS[name.slice('cohort_'.length)];
      }

      if (column) {
        const clause = mapFilter(`${prefix}${column}`, operator, name, '', paramName);
        const isAlwaysAnd = name === 'eventType' || (isCohort && name === cohortActionName);

        if (isAlwaysAnd) {
          andClauses.push(`and ${clause}`);
        } else if (isOr) {
          orClauses.push(clause);
        } else {
          andClauses.push(`and ${clause}`);
        }

        if (name === 'referrer') {
          andClauses.push(
            `and (website_event.referrer_domain != regexp_replace(website_event.hostname, '^www.', '') or website_event.referrer_domain is null)`,
          );
        }
      }
    },
  );

  const parts: string[] = [];

  if (orClauses.length > 0) {
    parts.push(`and (\n  ${orClauses.join('\n  or ')}\n)`);
  }

  parts.push(...andClauses);

  return parts.join('\n');
}

function getCohortQuery(filters: QueryFilters = {}) {
  if (!filters || Object.keys(filters).length === 0) {
    return '';
  }

  const cohortMatch = (filters as any).cohort_match;
  const cohortActionName = (filters as any).cohort_actionName;

  const filterQuery = getFilterQuery(filters, { isCohort: true, cohortMatch, cohortActionName });

  return `join
    (select distinct website_event.visitor_id
    from website_event
    join session on session.session_id = website_event.session_id
      and session.website_id = website_event.website_id
    where website_event.website_id = {{websiteId}}
      and website_event.created_at between {{cohort_startDate}} and {{cohort_endDate}}
      ${filterQuery}
      and website_event.visitor_id is not null
    ) cohort
    on cohort.visitor_id = website_event.visitor_id
    `;
}

function getExcludeBounceQuery(filters: Record<string, any>) {
  if (filters.excludeBounce !== true) {
    return '';
  }

  return `join
    (select session_id
    from website_event
    where website_id = {{websiteId}}
      and created_at between {{startDate}} and {{endDate}}
      and event_type = 1
    group by session_id
    having count(*) > 1
    ) excludeBounce
    on excludeBounce.session_id = website_event.session_id
    `;
}

function getDateQuery(filters: Record<string, any>) {
  const { startDate, endDate } = filters;

  if (startDate) {
    if (endDate) {
      return `and website_event.created_at between {{startDate}} and {{endDate}}`;
    } else {
      return `and website_event.created_at >= {{startDate}}`;
    }
  }

  return '';
}

function getQueryParams(filters: Record<string, any>) {
  return {
    ...filters,
    ...filtersObjectToArray(filters).reduce((obj, { name, column, operator, value, paramName }) => {
      const resolvedColumn =
        column || (name?.startsWith('cohort_') && FILTER_COLUMNS[name.slice('cohort_'.length)]);

      if (!resolvedColumn) return obj;

      const key = paramName ?? name;

      if (([OPERATORS.contains, OPERATORS.doesNotContain] as Operator[]).includes(operator)) {
        obj[key] = `%${value}%`;
      } else if (([OPERATORS.equals, OPERATORS.notEquals] as Operator[]).includes(operator)) {
        obj[key] = Array.isArray(value) ? value : [value];
      } else {
        obj[key] = value;
      }

      return obj;
    }, {}),
  };
}

function parseFilters(filters: Record<string, any>, options?: QueryOptions) {
  const joinSession = Object.keys(filters).find(key => {
    const baseName = key.replace(/\d+$/, '');
    return ['referrer', ...SESSION_COLUMNS].includes(baseName);
  });

  const cohortFilters = Object.fromEntries(
    Object.entries(filters).filter(([key]) => key.startsWith('cohort_')),
  );

  return {
    joinSessionQuery:
      options?.joinSession || joinSession
        ? `inner join session on website_event.session_id = session.session_id and website_event.website_id = session.website_id`
        : '',
    dateQuery: getDateQuery(filters),
    filterQuery: getFilterQuery(filters, options),
    queryParams: getQueryParams(filters),
    cohortQuery: getCohortQuery(cohortFilters),
    excludeBounceQuery: getExcludeBounceQuery(filters),
  };
}

async function rawQuery(sql: string, data: Record<string, any>, name?: string): Promise<any> {
  if (process.env.LOG_QUERY) {
    log('QUERY:\n', sql);
    log('PARAMETERS:\n', data);
    log('NAME:\n', name);
  }
  const schema = getSchema();

  if (schema) {
    await withDbRetry(() => resolveClient().$executeRawUnsafe(`SET search_path TO "${schema}";`));
  }

  // The query text stays PostgreSQL; the D1 runtime gets a bound SQLite
  // statement. `bindQuery` throws `UnsupportedSqlError` for a construct it
  // cannot translate faithfully, so a missing feature is a loud error and never
  // a quietly wrong number.
  const { sql: query, params } = bindQuery(sql, data, currentDialect());

  // Analytics reads are idempotent, so retrying a suspended Neon compute is safe.
  if (process.env.DATABASE_REPLICA_URL && '$replica' in resolveClient()) {
    return withDbRetry(() => (resolveClient() as any).$replica().$queryRawUnsafe(query, ...params));
  }

  try {
    return await withDbRetry(() => resolveClient().$queryRawUnsafe(query, ...params));
  } catch (error) {
    // A translated query that fails on D1 is a porting gap, and the only way to
    // fix it is to see the statement. Log the SQL text and the parameter count,
    // never the values: they identify a tenant and a visitor.
    if (isD1Runtime()) {
      logger.error('analytics.query_failed', {
        name,
        parameters: params.length,
        message: error instanceof Error ? error.message : String(error),
        sql: query.slice(0, 2000),
      });
    }

    throw error;
  }
}

async function pagedQuery<T>(model: string, criteria: T, filters?: QueryFilters) {
  const { page = 1, pageSize, orderBy, sortDescending = false, search } = filters || {};
  const size = +pageSize || DEFAULT_PAGE_SIZE;

  const data = await resolveClient()[model].findMany({
    ...criteria,
    ...{
      ...(size > 0 && { take: +size, skip: +size * (+page - 1) }),
      ...(orderBy && {
        orderBy: [
          {
            [orderBy]: sortDescending ? 'desc' : 'asc',
          },
        ],
      }),
    },
  });

  const count = await resolveClient()[model].count({ where: (criteria as any).where });

  return { data, count, page: +page, pageSize: size, orderBy, search };
}

async function pagedRawQuery(
  query: string,
  queryParams: Record<string, any>,
  filters: QueryFilters,
  name?: string,
) {
  const { page = 1, pageSize, orderBy, sortDescending = false } = filters;
  const size = +pageSize || DEFAULT_PAGE_SIZE;
  const offset = +size * (+page - 1);
  const direction = sortDescending ? 'desc' : 'asc';

  const statements = [
    orderBy && `order by ${orderBy} ${direction}`,
    +size > 0 && `limit ${+size} offset ${offset}`,
  ]
    .filter(n => n)
    .join('\n');

  // Go through the exported object, not the module-local function, so every
  // statement in the layer shares one seam (instrumentation and the D1
  // translation test both rely on it).
  const count = await api
    .rawQuery(`select count(*) as num from (${query}) t`, queryParams)
    .then(res => res[0].num);

  const data = await api.rawQuery(`${query}${statements}`, queryParams, name);

  return { data, count, page: +page, pageSize: size, orderBy };
}

function getSearchParameters(query: string, filters: Record<string, any>[]) {
  if (!query) return;

  const parseFilter = (filter: Record<string, any>) => {
    const [[key, value]] = Object.entries(filter);

    return {
      [key]:
        typeof value === 'string'
          ? {
              [value]: query,
              mode: 'insensitive',
            }
          : parseFilter(value),
    };
  };

  const params = filters.map(filter => parseFilter(filter));

  return {
    AND: {
      OR: params,
    },
  };
}

function transaction(input: any, options?: any) {
  const client = resolveClient();

  // D1 has no interactive transactions: a Worker cannot hold a transaction open
  // across separate D1 calls (verified on workerd 2026-12-04: "Cloudflare D1
  // does not support interactive transactions"). The callback therefore runs
  // against the client directly, so each statement commits on its own. Call
  // sites that must be atomic are refactored to the array form below, which D1
  // executes as one batch. The array form is a real transaction on both engines.
  if (isD1Runtime() && typeof input === 'function') {
    return input(client);
  }

  return client.$transaction(input, options);
}

function getSchema() {
  // D1 has no schemas, and on Workers the inlined DATABASE_URL is not a
  // reachable engine (see isD1Runtime()).
  if (isD1Runtime() || !process.env.DATABASE_URL) {
    return null;
  }

  const connectionUrl = new URL(process.env.DATABASE_URL);

  return connectionUrl.searchParams.get('schema');
}

/**
 * The Cloudflare D1 client (CF-2). D1 is SQLite behind Prisma's official
 * `@prisma/adapter-d1`, so model queries and `$queryRaw` templates work; the
 * PostgreSQL-specific raw analytics SQL is ported in CF-3.
 */
function getD1Client(db: NonNullable<ReturnType<typeof getD1Binding>>) {
  const logQuery = process.env.LOG_QUERY;

  const d1Client = new D1PrismaClient({
    adapter: createD1Adapter(db) as never,
    errorFormat: 'pretty',
    ...(logQuery ? PRISMA_LOG_OPTIONS : {}),
  });

  if (logQuery) {
    (d1Client as unknown as { $on: (event: string, cb: (...args: unknown[]) => void) => void }).$on(
      'query',
      log,
    );
  }

  const baseClient = d1Client as unknown as PrismaClient;

  log('Prisma initialized (D1)');
  globalThis[PRISMA] ??= baseClient;

  return baseClient;
}

function getClient() {
  // Workers first: on Cloudflare there is no DATABASE_URL, and the binding is
  // only visible inside a request context.
  const d1 = getD1Binding();
  if (d1) {
    return getD1Client(d1);
  }

  const url = process.env.DATABASE_URL;
  const replicaUrl = process.env.DATABASE_REPLICA_URL;
  const logQuery = process.env.LOG_QUERY;
  const schema = getSchema();

  // Keep the pool small: the production PostgreSQL container has a 100
  // connection cap shared by the app, worker, migrations, and operator
  // sessions. The timeouts bound a connection attempt without hanging a
  // request indefinitely.
  const baseAdapter = new PrismaPg(
    {
      connectionString: url,
      max: 10,
      connectionTimeoutMillis: 15_000,
      idleTimeoutMillis: 30_000,
    },
    { schema },
  );

  const baseClient = new PrismaClient({
    adapter: baseAdapter,
    errorFormat: 'pretty',
    ...(logQuery ? PRISMA_LOG_OPTIONS : {}),
  });

  if (logQuery) {
    baseClient.$on('query', log);
  }

  if (!replicaUrl) {
    log('Prisma initialized');
    globalThis[PRISMA] ??= baseClient;
    return baseClient;
  }

  const replicaAdapter = new PrismaPg(
    {
      connectionString: replicaUrl,
      max: 10,
      connectionTimeoutMillis: 15_000,
      idleTimeoutMillis: 30_000,
    },
    { schema },
  );

  const replicaClient = new PrismaClient({
    adapter: replicaAdapter,
    errorFormat: 'pretty',
    ...(logQuery ? PRISMA_LOG_OPTIONS : {}),
  });

  if (logQuery) {
    replicaClient.$on('query', log);
  }

  const extended = baseClient.$extends(
    readReplicas({
      replicas: [replicaClient],
    }),
  );

  log('Prisma initialized (with replica)');
  globalThis[PRISMA] ??= extended;

  return extended;
}

type PrismaClientLike = ReturnType<typeof getClient>;

/**
 * Lazily resolve the client. On Workers the binding only exists inside a
 * request, so the client must not be constructed at module evaluation time
 * (the OpenNext entrypoint installs the Cloudflare context per request).
 */
function resolveClient(): PrismaClientLike {
  return (globalThis[PRISMA] as PrismaClientLike) || getClient();
}

const api = {
  get client() {
    return resolveClient();
  },
  transaction,
  getAddIntervalQuery,
  getCastColumnQuery,
  getDayDiffQuery,
  getDateSQL,
  getDateWeeklySQL,
  getFilterQuery,
  getSearchParameters,
  getTimestampDiffSQL,
  getSearchSQL,
  pagedQuery,
  pagedRawQuery,
  parseFilters,
  rawQuery,
};

export default api;
