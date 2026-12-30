/** Mulberry32: small, fast, deterministic. Same seed, same demo data, same screenshots. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Rng {
  next(): number;
  int(min: number, max: number): number;
  pick<T>(xs: readonly T[]): T;
  weighted<T>(items: readonly T[], weight: (x: T) => number): T;
  chance(p: number): boolean;
  /** Poisson draw (Knuth for small means, normal approximation above 30). */
  poisson(mean: number): number;
  /** Log-normal draw with the given median and spread (sigma of the underlying normal). */
  lognormal(medianValue: number, sigma: number): number;
  normal(): number;
}

export function rng(seed: number): Rng {
  const next = mulberry32(seed);
  const normal = () => {
    let u = 0;
    while (u === 0) u = next();
    const v = next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (xs) => xs[Math.floor(next() * xs.length)]!,
    weighted(items, weight) {
      let total = 0;
      for (const x of items) total += Math.max(0, weight(x));
      let r = next() * total;
      for (const x of items) {
        r -= Math.max(0, weight(x));
        if (r < 0) return x;
      }
      return items[items.length - 1]!;
    },
    chance: (p) => next() < p,
    poisson(mean) {
      if (mean <= 0) return 0;
      if (mean > 30) return Math.max(0, Math.round(mean + Math.sqrt(mean) * normal()));
      const l = Math.exp(-mean);
      let k = 0;
      let p = 1;
      do {
        k++;
        p *= next();
      } while (p > l);
      return k - 1;
    },
    lognormal: (m, sigma) => m * Math.exp(sigma * normal()),
    normal,
  };
}
