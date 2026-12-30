import { describe, expect, it } from 'vitest';
import { change, mean, median, pct, percentile, slope } from './stats';

describe('percentiles (linear interpolation, Hyndman and Fan type 7)', () => {
  it('matches NumPy and Excel PERCENTILE.INC on known values', () => {
    expect(percentile([1, 2, 3, 4], 90)).toBeCloseTo(3.7, 10);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
    expect(percentile([15, 20, 35, 40, 50], 40)).toBeCloseTo(29, 10);
    expect(percentile([15, 20, 35, 40, 50], 90)).toBeCloseTo(46, 10);
    expect(percentile([1, 3, 3, 4, 5, 6, 6, 7, 8, 8], 25)).toBeCloseTo(3.25, 10);
  });

  it('returns the extremes at 0 and 100 and the value itself for one item', () => {
    expect(percentile([9, 2, 7], 0)).toBe(2);
    expect(percentile([9, 2, 7], 100)).toBe(9);
    expect(percentile([42], 90)).toBe(42);
  });

  it('sorts its input and does not change it', () => {
    const xs = [5, 1, 4, 2, 3];
    expect(percentile(xs, 50)).toBe(3);
    expect(xs).toEqual([5, 1, 4, 2, 3]);
  });

  it('ignores non-finite values and returns null for no data', () => {
    expect(percentile([Number.NaN, 2, Number.POSITIVE_INFINITY, 4], 50)).toBe(3);
    expect(percentile([], 50)).toBeNull();
    expect(median([])).toBeNull();
  });

  it('is monotonic in p', () => {
    const xs = [3, 9, 1, 14, 2, 8, 8, 30, 5];
    let last = -Infinity;
    for (let p = 0; p <= 100; p += 5) {
      const v = percentile(xs, p)!;
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });

  it('rejects p outside 0 to 100', () => {
    expect(() => percentile([1], 101)).toThrow(RangeError);
    expect(() => percentile([1], -1)).toThrow(RangeError);
  });

  it('is not the nearest-rank method', () => {
    // Nearest rank would give 4 for p90 of 1..4; interpolation gives 3.7.
    expect(percentile([4, 3, 2, 1], 90)).not.toBe(4);
  });
});

describe('rates and helpers', () => {
  it('never turns a zero denominator into 0%', () => {
    expect(pct(0, 0)).toBeNull();
    expect(pct(1, 4)).toBe(25);
  });
  it('computes change, mean and slope', () => {
    expect(change(110, 100)).toBeCloseTo(10);
    expect(change(5, 0)).toBeNull();
    expect(change(null, 3)).toBeNull();
    expect(mean([1, 2, 3])).toBe(2);
    expect(mean([])).toBeNull();
    expect(slope([1, 2, 3, 4])).toBeCloseTo(1);
    expect(slope([4, 3, 2, 1])).toBeCloseTo(-1);
    expect(slope([7])).toBeNull();
  });
});
