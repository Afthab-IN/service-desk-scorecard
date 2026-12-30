/**
 * Percentiles use linear interpolation between closest ranks: Hyndman and Fan definition 7, the
 * method behind Excel PERCENTILE.INC, R's default quantile and NumPy's default. For n sorted values
 * x[0..n-1], the p-th percentile sits at position h = (n - 1) * p / 100 and is
 * x[floor(h)] + (h - floor(h)) * (x[floor(h) + 1] - x[floor(h)]). The median is the 50th percentile,
 * so with an even count it is the mean of the two middle values.
 */
export function percentile(values: readonly number[], p: number): number | null {
  if (!(p >= 0 && p <= 100)) throw new RangeError(`percentile: p must be 0 to 100, got ${p}`);
  const xs = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  return percentileSorted(xs, p);
}

/** Same as percentile() for input that is already sorted ascending and finite. */
export function percentileSorted(xs: readonly number[], p: number): number | null {
  const n = xs.length;
  if (n === 0) return null;
  const h = ((n - 1) * p) / 100;
  const lo = Math.floor(h);
  const hi = Math.min(lo + 1, n - 1);
  const a = xs[lo]!;
  const b = xs[hi]!;
  return a + (h - lo) * (b - a);
}

export function median(values: readonly number[]): number | null {
  return percentile(values, 50);
}

export function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let s = 0;
  for (const v of values) s += v;
  return s / values.length;
}

/** Share as a percentage, or null when the denominator is zero (shown as "no data", never 0%). */
export function pct(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return (numerator / denominator) * 100;
}

/** Percentage change from a previous value; null when there is nothing to compare against. */
export function change(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

/** Ordinary least squares slope of y against x = 0..n-1. Used to say whether a trend is improving. */
export function slope(ys: readonly number[]): number | null {
  const n = ys.length;
  if (n < 2) return null;
  const mx = (n - 1) / 2;
  const my = ys.reduce((s, y) => s + y, 0) / n;
  let num = 0;
  let den = 0;
  ys.forEach((y, x) => {
    num += (x - mx) * (y - my);
    den += (x - mx) * (x - mx);
  });
  return num / den;
}
