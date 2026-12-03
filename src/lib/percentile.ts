/**
 * PostgreSQL's `percentile_cont` without PostgreSQL.
 *
 * SQLite has no ordered-set aggregates, so the three performance queries read
 * the raw vital columns and interpolate here when the runtime is D1. This is the
 * definition PostgreSQL uses: sort the non-NULL inputs, place the result at
 * `fraction * (n - 1)`, and interpolate linearly between the two neighbours.
 *
 * Keeping it in TypeScript rather than emitting SQLite window-function SQL is a
 * deliberate trade-off: the statement stays one simple read, the maths is
 * testable in isolation, and there is no second, subtly different percentile
 * implementation to keep in sync. The cost is transferring the rows; recorded in
 * `docs/architecture/CLOUDFLARE_MIGRATION.md`.
 */
export function percentileCont(
  values: readonly (number | null | undefined)[],
  fraction: number,
): number | null {
  if (!(fraction >= 0 && fraction <= 1)) {
    throw new RangeError(`percentile fraction must be between 0 and 1, got ${fraction}`);
  }

  const sorted = values
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    .sort((a, b) => a - b);

  if (sorted.length === 0) {
    return null;
  }

  if (sorted.length === 1) {
    return sorted[0];
  }

  const position = fraction * (sorted.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);

  if (lower === upper) {
    return sorted[lower];
  }

  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

/** The five Web Vitals the performance endpoints report on. */
export const PERFORMANCE_METRICS = ['lcp', 'inp', 'cls', 'fcp', 'ttfb'] as const;

export type PerformanceMetric = (typeof PERFORMANCE_METRICS)[number];

export function isPerformanceMetric(value: unknown): value is PerformanceMetric {
  return typeof value === 'string' && (PERFORMANCE_METRICS as readonly string[]).includes(value);
}
