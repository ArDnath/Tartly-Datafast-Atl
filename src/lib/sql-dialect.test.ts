import { describe, expect, test } from 'vitest';
import {
  bindQuery,
  detectDialect,
  POSTGRES,
  SQLITE,
  SQLITE_MAX_LIST,
  translateToSqlite,
  UnsupportedSqlError,
  zoneOffsetMinutes,
} from './sql-dialect';

const normalise = (sql: string) => sql.replace(/\s+/g, ' ').trim();

describe('detectDialect', () => {
  test('a Worker has no DATABASE_URL, so it means D1', () => {
    expect(detectDialect(null)).toBe(SQLITE);
    expect(detectDialect('')).toBe(SQLITE);
  });

  test('postgres URLs keep the PostgreSQL dialect', () => {
    expect(detectDialect('postgresql://user:pass@host/db')).toBe(POSTGRES);
    expect(detectDialect('postgres://user:pass@host/db')).toBe(POSTGRES);
  });
});

describe('bindQuery (postgres)', () => {
  test('keeps $n placeholders and their casts', () => {
    const { sql, params } = bindQuery(
      'select 1 where website_id = {{ websiteId::uuid }} and created_at between {{startDate}} and {{endDate}}',
      { websiteId: 'w1', startDate: 1, endDate: 2 },
      POSTGRES,
    );

    expect(normalise(sql)).toBe(
      'select 1 where website_id = $1::uuid and created_at between $2 and $3',
    );
    expect(params).toEqual(['w1', 1, 2]);
  });

  test('leaves ANY() intact and passes the array through', () => {
    const { sql, params } = bindQuery(
      'select 1 where browser = ANY({{browser}})',
      { browser: ['a', 'b'] },
      POSTGRES,
    );

    expect(normalise(sql)).toBe('select 1 where browser = ANY($1)');
    expect(params).toEqual([['a', 'b']]);
  });
});

describe('bindQuery (sqlite)', () => {
  test('expands an array into a positional list', () => {
    const { sql, params } = bindQuery(
      'select 1 where website_event.browser = ANY({{browser::uuid}})',
      { browser: ['chrome', 'firefox'] },
      SQLITE,
    );

    expect(normalise(sql)).toBe('select 1 where website_event.browser in (?, ?)');
    expect(params).toEqual(['chrome', 'firefox']);
  });

  test('translates != ALL into NOT IN', () => {
    const { sql, params } = bindQuery(
      'select 1 where x != ALL({{ids}})',
      { ids: [1, 2, 3] },
      SQLITE,
    );

    expect(normalise(sql)).toBe('select 1 where x not in (?, ?, ?)');
    expect(params).toEqual([1, 2, 3]);
  });

  test('an empty list is decided at bind time, because not in (null) is NULL', () => {
    expect(normalise(bindQuery('where x = ANY({{ids}})', { ids: [] }, SQLITE).sql)).toBe(
      'where 1 = 0',
    );
    expect(normalise(bindQuery('where x != ALL({{ids}})', { ids: [] }, SQLITE).sql)).toBe(
      'where 1 = 1',
    );
  });

  test('refuses a list longer than D1 can bind in one statement', () => {
    const ids = Array.from({ length: SQLITE_MAX_LIST + 1 }, (_, index) => index);

    expect(() => bindQuery('where x = ANY({{ids}})', { ids }, SQLITE)).toThrow(UnsupportedSqlError);
  });

  test('refuses an array outside an ANY/ALL comparison instead of guessing', () => {
    expect(() => bindQuery('where x = {{ids}}', { ids: [1, 2] }, SQLITE)).toThrow(
      /SQLite has no array parameters/,
    );
  });

  test('binds a Date as the representation Prisma stores (+00:00, not Z)', () => {
    const { params } = bindQuery(
      'where created_at >= {{startDate}}',
      {
        startDate: new Date('2026-12-01T09:00:00.000Z'),
      },
      SQLITE,
    );

    expect(params).toEqual(['2026-12-01T09:00:00.000+00:00']);
  });

  test('binds a missing filter as NULL and a boolean as 0/1', () => {
    const { params } = bindQuery(
      'where a = {{search}} and b = {{flag}}',
      {
        search: undefined,
        flag: true,
      },
      SQLITE,
    );

    expect(params).toEqual([null, 1]);
  });

  test('drops template casts, because SQLite has no :: operator', () => {
    const { sql } = bindQuery('where website_id = {{websiteId::uuid}}', { websiteId: 'w' }, SQLITE);

    expect(normalise(sql)).toBe('where website_id = ?');
  });
});

describe('translateToSqlite', () => {
  test('date bucketing becomes a single strftime (UTC)', () => {
    expect(
      normalise(
        translateToSqlite(
          `to_char(date_trunc('hour', website_event.created_at), 'YYYY-MM-DD"T"HH24:00:00"Z"')`,
        ),
      ),
    ).toBe(`strftime('%Y-%m-%dT%H:00:00Z', website_event.created_at)`);
  });

  test('date bucketing with a timezone shifts the row before truncating', () => {
    const sql = normalise(
      translateToSqlite(
        `to_char(date_trunc('day', website_event.created_at at time zone 'Asia/Kolkata'), 'YYYY-MM-DD HH24:00:00')`,
      ),
    );

    expect(sql).toMatch(
      /^strftime\('%Y-%m-%d 00:00:00', datetime\(website_event\.created_at, '\+\d+ minutes'\)\)$/,
    );
  });

  test('an unmapped to_char format throws instead of returning a different string', () => {
    expect(() => translateToSqlite(`to_char(date_trunc('hour', x), 'FMDD Mon')`)).toThrow(
      /format "FMDD Mon" is not mapped/,
    );
  });

  test('epoch extraction uses strftime for a single timestamp', () => {
    expect(
      normalise(translateToSqlite(`floor(extract(epoch from website_event.created_at))`)),
    ).toBe(`cast(strftime('%s', website_event.created_at) as integer)`);
  });

  test('an epoch difference is computed once, in julianday, so it is not rounded twice', () => {
    expect(
      normalise(translateToSqlite(`floor(extract(epoch from (t.max_time - t.min_time)))`)),
    ).toBe(`cast((julianday(t.max_time) - julianday(t.min_time)) * 86400 as integer)`);
  });

  test('concat keeps PostgreSQL NULL behaviour', () => {
    expect(normalise(translateToSqlite(`concat(a, ':', b)`))).toBe(
      `(coalesce(a, '') || coalesce(':', '') || coalesce(b, ''))`,
    );
  });

  test('regexp_replace only supports the www prefix strip the queries use', () => {
    expect(normalise(translateToSqlite(`regexp_replace(hostname, '^www.', '')`))).toBe(
      `(case when hostname like 'www.%' then substr(hostname, 5) else hostname end)`,
    );

    expect(() => translateToSqlite(`regexp_replace(hostname, '^m\\.', '')`)).toThrow(
      /regexp_replace/,
    );
  });

  test('now() minus an interval becomes a datetime modifier', () => {
    expect(normalise(translateToSqlite(`created_at >= now() - interval '365 days'`))).toBe(
      `created_at >= datetime('now', '-365 days')`,
    );
  });

  test('a column plus an interval becomes a datetime modifier', () => {
    expect(
      normalise(
        translateToSqlite(
          `where y.created_at between x.created_at and x.created_at + interval 60 minute`,
        ),
      ),
    ).toBe(`where y.created_at between x.created_at and datetime(x.created_at, '+60 minutes')`);
    expect(normalise(translateToSqlite(`a.created_at - interval 1 day`))).toBe(
      `datetime(a.created_at, '-1 day')`,
    );
  });

  test('ilike becomes like (SQLite LIKE is ASCII case-insensitive)', () => {
    expect(normalise(translateToSqlite(`url_path ilike $1`))).toBe(`url_path like $1`);
    expect(normalise(translateToSqlite(`url_path not ilike $1`))).toBe(`url_path not like $1`);
  });

  test('casts are rewritten around the whole expression', () => {
    expect(normalise(translateToSqlite(`count(*)::int as total`))).toBe(
      `cast(count(*) as integer) as total`,
    );
    expect(normalise(translateToSqlite(`(sum(x) * 1000)::bigint`))).toBe(
      `cast((sum(x) * 1000) as integer)`,
    );
    expect(normalise(translateToSqlite(`'[]'::jsonb`))).toBe(`cast('[]' as text)`);
    expect(normalise(translateToSqlite(`session.visitor_id::text`))).toBe(
      `cast(session.visitor_id as text)`,
    );
  });

  test('a chained cast fails loudly rather than silently casting twice', () => {
    expect(() => translateToSqlite(`x::int::text`)).toThrow(/chained casts/);
  });

  test('leaves portable SQL alone', () => {
    const portable = `select count(distinct website_event.visitor_id) as visitors, coalesce(sum(t.c), 0) as pageviews from website_event where website_event.created_at between ? and ? group by 1 order by 1 desc limit 10 offset 0`;

    expect(normalise(translateToSqlite(portable))).toBe(portable);
  });
});

describe('translateToSqlite refuses what it cannot express', () => {
  const cases: [string, string, RegExp][] = [
    ['array_agg', `(array_agg(id order by max_time desc))[1] as id`, /array_agg/],
    ['percentile_cont', `percentile_cont(0.75) within group (order by lcp)`, /percentile/],
    ['distinct on', `select distinct on (session_id) session_id from website_event`, /DISTINCT ON/],
    ['filter clause', `count(*) filter (where x > 1)`, /aggregate FILTER/],
    ['regex operator', `browser ~* ?`, /regex match/],
    ['leftover cast', `x::money`, /double colon cast/],
    [
      'interval arithmetic on a compound expression',
      `(a + b) + interval '1 day'`,
      /interval arithmetic/,
    ],
    ['ANY', `x = ANY(?)`, /ANY\/ALL/],
  ];

  for (const [name, sql, message] of cases) {
    test(name, () => {
      expect(() => translateToSqlite(sql)).toThrow(message);
    });
  }
});

describe('zoneOffsetMinutes', () => {
  test('matches the known fixed offsets', () => {
    expect(zoneOffsetMinutes('UTC')).toBe(0);
    expect(zoneOffsetMinutes('Asia/Kolkata')).toBe(330);
    expect(zoneOffsetMinutes('Europe/London', new Date('2026-01-15T12:00:00Z'))).toBe(0);
    expect(zoneOffsetMinutes('Europe/London', new Date('2026-07-15T12:00:00Z'))).toBe(60);
  });
});
