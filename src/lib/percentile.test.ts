import { describe, expect, test } from 'vitest';
import { isPerformanceMetric, percentileCont } from './percentile';

describe('percentileCont', () => {
  test('interpolates the way PostgreSQL percentile_cont does', () => {
    // PostgreSQL: percentile_cont(0.5) over {1,2,3,4} = 2.5
    expect(percentileCont([4, 1, 3, 2], 0.5)).toBe(2.5);
    // Position 0.25 * (4 - 1) = 0.75 -> 1 + (2 - 1) * 0.75
    expect(percentileCont([1, 2, 3, 4], 0.25)).toBe(1.75);
    expect(percentileCont([1, 2, 3, 4], 0)).toBe(1);
    expect(percentileCont([1, 2, 3, 4], 1)).toBe(4);
  });

  test('a single value is its own percentile', () => {
    expect(percentileCont([42], 0.75)).toBe(42);
  });

  test('ignores NULLs, the way an ordered-set aggregate ignores them', () => {
    expect(percentileCont([null, 1, undefined, 3], 0.5)).toBe(2);
  });

  test('an empty input has no percentile', () => {
    expect(percentileCont([], 0.5)).toBeNull();
    expect(percentileCont([null, undefined], 0.5)).toBeNull();
  });

  test('rejects a fraction outside [0, 1] instead of returning nonsense', () => {
    expect(() => percentileCont([1], 1.5)).toThrow(RangeError);
    expect(() => percentileCont([1], -0.1)).toThrow(RangeError);
  });

  test('recognises only the five reported vitals', () => {
    expect(isPerformanceMetric('lcp')).toBe(true);
    expect(isPerformanceMetric('fcp')).toBe(true);
    expect(isPerformanceMetric('url_path')).toBe(false);
  });
});
