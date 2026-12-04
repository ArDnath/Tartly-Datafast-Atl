/**
 * D1 dialect coverage: every raw analytics query must be valid SQLite.
 *
 * The analytics layer is written in PostgreSQL and translated at the boundary
 * (`src/lib/sql-dialect.ts`) for the Workers/D1 runtime. This test runs the real
 * query functions against a real SQLite engine (Node's built-in `node:sqlite`)
 * loaded with the generated D1 schema, so a construct the translator cannot
 * express — or a statement it mistranslates into invalid SQL — fails here
 * instead of on a customer's dashboard.
 *
 * It is not a correctness oracle: it proves the statements compile and execute
 * against the D1 schema. Parity with PostgreSQL is proven separately by
 * `scripts/sql-parity.mjs`.
 */
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import prisma from '@/lib/prisma';
import { bindQuery } from '@/lib/sql-dialect';
// Not in the barrel: these are only reached through the report endpoints.
import { getWebsiteEventStats } from './events/getWebsiteEventStats';
import {
  getActiveVisitors,
  getBreakdown,
  getChannelExpandedMetrics,
  getChannelMetrics,
  getEventDataEvents,
  getEventDataFields,
  getEventDataStats,
  getEventDataValues,
  getEventExpandedMetrics,
  getEventMetrics,
  getEventStats,
  getFunnel,
  getJourney,
  getPageviewExpandedMetrics,
  getPageviewMetrics,
  getPageviewStats,
  getPerformanceStats,
  getRealtimeActivity,
  getRetention,
  getSessionDataProperties,
  getSessionDataValues,
  getSessionExpandedMetrics,
  getSessionMetrics,
  getSessionStats,
  getUTM,
  getValues,
  getWebsiteDateRange,
  getSessionData,
  getWebsiteSession,
  getWebsiteSessionStats,
  getWebsiteSessions,
  getWebsiteStats,
  getWeeklyTraffic,
} from './index';
import { getAttribution } from './reports/getAttribution';
import { getGoal } from './reports/getGoal';
import { getPerformance } from './reports/getPerformance';
import { getPerformanceMetrics } from './reports/getPerformanceMetrics';
import { getRevenue } from './reports/getRevenue';
import { getRevenueMetrics } from './reports/getRevenueMetrics';
import { getRevenueSessions } from './reports/getRevenueSessions';
import { getRevenueStats } from './reports/getRevenueStats';

const WEBSITE_ID = '22222222-2222-4222-8222-222222222222';
const ORIGINAL_RAW_QUERY = prisma.rawQuery;
const ORIGINAL_CLIENT_DESCRIPTOR = Object.getOwnPropertyDescriptor(prisma, 'client');

const db = new DatabaseSync(':memory:');
const statements: string[] = [];

function seed() {
  const iso = (offsetMinutes: number) =>
    new Date(Date.UTC(2026, 11, 1, 9, 0, 0) + offsetMinutes * 60_000).toISOString();

  db.exec(`
    INSERT INTO website (website_id, name, domain, workspace_id, created_at, updated_at)
      VALUES ('${WEBSITE_ID}', 'Fixture', 'fixture.example.com',
              '11111111-1111-4111-8111-111111111111',
              '${iso(0)}', '${iso(0)}');

    INSERT INTO session (session_id, website_id, visitor_id, browser, os, device, screen, language,
                         country, region, city, distinct_id, created_at)
      VALUES ('s1', '${WEBSITE_ID}', 'v1', 'Chrome', 'Mac OS', 'desktop', '1920x1080', 'en-US',
              'US', 'California', 'San Francisco', 'user-1', '${iso(0)}'),
             ('s2', '${WEBSITE_ID}', 'v2', 'Firefox', 'Linux', 'desktop', '1440x900', 'de-DE',
              'DE', 'Berlin', 'Berlin', 'user-2', '${iso(10)}');
  `);

  const pageviews: string[] = [];
  const vitals: string[] = [];

  for (let index = 0; index < 6; index += 1) {
    const session = index % 2 === 0 ? 's1' : 's2';
    const visitor = index % 2 === 0 ? 'v1' : 'v2';
    const paid = index % 2 === 0;

    pageviews.push(
      `('e-page-${index}', '${WEBSITE_ID}', '${visitor}', '${session}', '${iso(index * 5)}',
        '${index % 3 === 0 ? '/pricing' : '/'}',
        '${paid ? 'utm_source=google&utm_medium=cpc' : 'utm_source=newsletter'}',
        '${paid ? 'google' : 'newsletter'}', '${paid ? 'cpc' : 'email'}', 'launch', 'header',
        'analytics', '${paid ? 'google.com' : 'news.ycombinator.com'}', 'Fixture',
        '${paid ? 'gclid-1' : ''}', 1, 'fixture.example.com')`,
    );

    vitals.push(
      `('e-vital-${index}', '${WEBSITE_ID}', '${visitor}', '${session}', '${iso(index * 5 + 1)}',
        '/', 5, ${2400 + index * 100}, ${180 + index * 10}, ${0.08 + index * 0.01},
        ${1200 + index * 50}, ${400 + index * 20}, 'fixture.example.com')`,
    );
  }

  db.exec(`
    INSERT INTO website_event (event_id, website_id, visitor_id, session_id, created_at, url_path,
      url_query, utm_source, utm_medium, utm_campaign, utm_content, utm_term, referrer_domain,
      page_title, gclid, event_type, hostname)
    VALUES ${pageviews.join(',\n')};

    INSERT INTO website_event (event_id, website_id, visitor_id, session_id, created_at, url_path,
      event_type, lcp, inp, cls, fcp, ttfb, hostname)
    VALUES ${vitals.join(',\n')};
  `);

  db.exec(`
    INSERT INTO website_event (event_id, website_id, visitor_id, session_id, created_at, url_path,
      url_query, referrer_domain, page_title, event_type, event_name, tag, hostname)
    VALUES ('e-signup-1', '${WEBSITE_ID}', 'v1', 's1', '${iso(12)}', '/pricing', '',
            'google.com', 'Fixture', 2, 'signup', 'pro', 'fixture.example.com'),
           ('e-signup-2', '${WEBSITE_ID}', 'v2', 's2', '${iso(17)}', '/pricing', '',
            'news.ycombinator.com', 'Fixture', 2, 'signup', 'solo', 'fixture.example.com');
  `);
}

const ORIGINAL_DATABASE_URL = process.env.DATABASE_URL;

beforeAll(() => {
  // This file asserts what the D1 runtime executes. `currentDialect()` reads
  // `DATABASE_URL`, so the harness must present itself as a Worker.
  delete process.env.DATABASE_URL;

  db.exec(readFileSync('cf/migrations/0001_schema.sql', 'utf8'));
  seed();

  // The session lookups resolve a visitor id with model queries before their
  // raw statement. Stub only that preselection; the SQL under test still runs
  // against node:sqlite.
  Object.defineProperty(prisma, 'client', {
    configurable: true,
    value: new Proxy(
      {
        session: {
          findFirst: async ({ where }: any) => ({ id: where.id, visitorId: 'v1' }),
        },
        visitor: { findFirst: async () => null, findMany: async () => [] },
      },
      {
        // Every other model read downstream of the session queries (payment
        // summaries, visitor context) returns an empty result.
        get: (target: any, key: string) =>
          target[key] ??
          new Proxy(
            {},
            {
              get: () => async () => [],
            },
          ),
      },
    ),
  });

  (prisma as any).rawQuery = async (sql: string, data: Record<string, any>, name?: string) => {
    const bound = bindQuery(sql, data, 'sqlite');

    statements.push(`${name ?? 'query'}: ${bound.sql.replace(/\s+/g, ' ').trim()}`);

    expect(bound.params.length).toBe(countPlaceholders(bound.sql));

    // `bindQuery` already coerces Dates and undefined to what SQLite binds.
    return db.prepare(bound.sql).all(...(bound.params as never[]));
  };
});

afterAll(() => {
  process.env.DATABASE_URL = ORIGINAL_DATABASE_URL;
  if (ORIGINAL_CLIENT_DESCRIPTOR) {
    Object.defineProperty(prisma, 'client', ORIGINAL_CLIENT_DESCRIPTOR);
  }
  (prisma as any).rawQuery = ORIGINAL_RAW_QUERY;
  db.close();
});

function countPlaceholders(sql: string): number {
  return (sql.match(/\?/g) ?? []).length;
}

const filters = {
  startDate: new Date('2026-12-01T00:00:00.000Z'),
  endDate: new Date('2026-12-02T00:00:00.000Z'),
  timezone: 'UTC',
  unit: 'day',
} as never;

const range = {
  startDate: new Date('2026-12-01T00:00:00.000Z'),
  endDate: new Date('2026-12-02T00:00:00.000Z'),
};

describe('analytics queries compile and execute on the D1 schema', () => {
  const cases: [string, () => Promise<unknown>][] = [
    ['getWebsiteStats', () => getWebsiteStats(WEBSITE_ID, filters)],
    ['getWebsiteDateRange', () => getWebsiteDateRange(WEBSITE_ID)],
    ['getActiveVisitors', () => getActiveVisitors(WEBSITE_ID)],
    ['getChannelMetrics', () => getChannelMetrics(WEBSITE_ID, filters)],
    ['getChannelExpandedMetrics', () => getChannelExpandedMetrics(WEBSITE_ID, filters)],
    ['getValues url_path', () => getValues(WEBSITE_ID, 'url_path', filters)],
    ['getValues referrer_domain', () => getValues(WEBSITE_ID, 'referrer_domain', filters)],
    ['getEventMetrics', () => getEventMetrics(WEBSITE_ID, { type: 'event' }, filters)],
    ['getEventStats', () => getEventStats(WEBSITE_ID, {}, filters)],
    ['getPageviewMetrics', () => getPageviewMetrics(WEBSITE_ID, { type: 'path' }, filters)],
    ['getPageviewStats', () => getPageviewStats(WEBSITE_ID, filters)],
    ['getSessionMetrics', () => getSessionMetrics(WEBSITE_ID, { type: 'browser' }, filters)],
    ['getSessionStats', () => getSessionStats(WEBSITE_ID, filters)],
    ['getWeeklyTraffic', () => getWeeklyTraffic(WEBSITE_ID, filters)],
    [
      'getPageviewExpandedMetrics',
      () => getPageviewExpandedMetrics(WEBSITE_ID, { type: 'path' }, filters),
    ],
    [
      'getBreakdown',
      () => getBreakdown(WEBSITE_ID, { ...range, fields: ['path'] } as never, filters),
    ],
    ['getUTM', () => getUTM(WEBSITE_ID, { ...range, column: 'utm_source' } as never, filters)],
    [
      'getGoal',
      () => getGoal(WEBSITE_ID, { ...range, type: 'event', value: 'signup' } as never, filters),
    ],
    [
      'getFunnel',
      () =>
        getFunnel(
          WEBSITE_ID,
          {
            ...range,
            window: 60,
            steps: [
              { type: 'path', value: '/' },
              { type: 'path', value: '/pricing' },
            ],
          } as never,
          filters,
        ),
    ],
    ['getJourney', () => getJourney(WEBSITE_ID, { ...range, steps: 3 } as never, filters)],
    [
      'getRetention',
      () => getRetention(WEBSITE_ID, { ...range, timezone: 'UTC' } as never, filters),
    ],
    [
      'getPerformance',
      () =>
        getPerformance(
          WEBSITE_ID,
          { ...range, unit: 'day', timezone: 'UTC', metric: 'lcp' } as never,
          filters,
        ),
    ],
    ['getPerformanceStats', () => getPerformanceStats(WEBSITE_ID, filters)],
    // The handler may omit `metric`; PostgreSQL defaults it to `lcp` and the
    // D1 path must do the same instead of throwing "Unknown performance metric".
    [
      'getPerformance (default metric)',
      () =>
        getPerformance(WEBSITE_ID, { ...range, unit: 'day', timezone: 'UTC' } as never, filters),
    ],
    [
      'getPerformanceMetrics (default metric)',
      () =>
        getPerformanceMetrics(
          WEBSITE_ID,
          { ...range, unit: 'day', timezone: 'UTC' } as never,
          filters,
          'url_path',
          5,
        ),
    ],
    [
      'getPerformanceMetrics',
      () =>
        getPerformanceMetrics(
          WEBSITE_ID,
          { ...range, unit: 'day', timezone: 'UTC', metric: 'lcp' } as never,
          filters,
          'url_path',
          5,
        ),
    ],
    [
      'getAttribution',
      () =>
        getAttribution(
          WEBSITE_ID,
          { ...range, model: 'last-click', type: 'path', step: '/' } as never,
          filters,
        ),
    ],
    [
      'getRevenue',
      () =>
        getRevenue(
          WEBSITE_ID,
          { ...range, unit: 'day', timezone: 'UTC', currency: 'USD' } as never,
          filters,
        ),
    ],
    [
      'getRevenueMetrics',
      () =>
        getRevenueMetrics(
          WEBSITE_ID,
          { ...range, unit: 'day', timezone: 'UTC', currency: 'USD' } as never,
          filters,
        ),
    ],
    [
      'getRevenueStats',
      () =>
        getRevenueStats(
          WEBSITE_ID,
          { ...range, unit: 'day', timezone: 'UTC', currency: 'USD' } as never,
          filters,
        ),
    ],
    ['getRevenueSessions', () => getRevenueSessions(WEBSITE_ID, 'USD', filters)],
    ['getEventDataStats', () => getEventDataStats(WEBSITE_ID, filters)],
    ['getEventDataEvents', () => getEventDataEvents(WEBSITE_ID, filters)],
    ['getEventDataFields', () => getEventDataFields(WEBSITE_ID, filters)],
    [
      'getEventDataValues',
      () =>
        getEventDataValues(WEBSITE_ID, {
          ...(filters as object),
          propertyName: 'plan',
        } as never),
    ],
    [
      'getEventExpandedMetrics',
      () => getEventExpandedMetrics(WEBSITE_ID, { type: 'event' } as never, filters),
    ],
    [
      'getSessionDataValues',
      () =>
        getSessionDataValues(WEBSITE_ID, {
          ...(filters as object),
          propertyName: 'plan',
        } as never),
    ],
    ['getSessionDataProperties', () => getSessionDataProperties(WEBSITE_ID, filters)],
    [
      'getSessionExpandedMetrics',
      () => getSessionExpandedMetrics(WEBSITE_ID, { type: 'browser' } as never, filters),
    ],
    ['getWebsiteSessionStats', () => getWebsiteSessionStats(WEBSITE_ID, filters)],
    ['getWebsiteSessions', () => getWebsiteSessions(WEBSITE_ID, filters)],
    ['getWebsiteSession', () => getWebsiteSession(WEBSITE_ID, 's1', 'UTC')],
    [
      'getPageviewMetrics entry',
      () => getPageviewMetrics(WEBSITE_ID, { type: 'entry' } as never, filters),
    ],
    [
      'getPageviewMetrics exit',
      () => getPageviewMetrics(WEBSITE_ID, { type: 'exit' } as never, filters),
    ],
    ['getSessionData', () => getSessionData(WEBSITE_ID, 's1')],
    ['getWebsiteEventStats', () => getWebsiteEventStats(WEBSITE_ID, filters)],
    ['getRealtimeActivity', () => getRealtimeActivity(WEBSITE_ID, filters)],
  ];

  for (const [label, run] of cases) {
    test(label, async () => {
      const before = statements.length;
      await expect(run()).resolves.not.toBeUndefined();

      expect(statements.length).toBeGreaterThan(before);

      const last = statements[statements.length - 1];

      expect(last).not.toMatch(/\bilike\b|::|date_trunc|to_char|\bany\(|\ball\(/i);
    });
  }
});
