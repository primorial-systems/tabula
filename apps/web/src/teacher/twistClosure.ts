export interface TwistClosure {
  totalDegrees: number;
  distanceDegrees: number;
  score: number;
  primeCount: number;
  /** Phase 13B (*Comm. V*): `{2,3}` Khinchin-Ostrowski fractional log-octave gap uniformity in `[0, 1]`. */
  octaveUniformity?: number;
}

/**
 * `{2,3}` Khinchin-Ostrowski Diophantine Octave Gap Uniformity (*Communication V*, Tier 1):
 * Projects distinct active primes `p` onto fractional binary octave phases `phi_p = {log_2(p)} in [0, 1)`
 * and computes normalized circular spacing uniformity `1 - maxGap_excess` (`1.0` = equi-spaced Weyl optimum,
 * minimizing spectral clustering / beating resonances across octave harmonics).
 */
export function diophantineOctaveUniformity(primes: readonly number[]): number {
  const phases: number[] = [];
  const seen = new Set<number>();
  for (const p of primes) {
    if (!Number.isFinite(p) || p < 2 || seen.has(p)) continue;
    seen.add(p);
    const l2 = Math.log2(p);
    phases.push(l2 - Math.floor(l2));
  }
  const m = phases.length;
  if (m <= 1) return m === 1 ? 1 : 0;
  phases.sort((a, b) => a - b);

  // Sum of squared circular gaps `sum_{i=0}^{m-1} g_i^2`: minimum is `1/m` (equi-spaced), maximum is `1.0` (collapsed)
  let sumGapSq = 0;
  for (let i = 0; i < m; i += 1) {
    const next = i + 1 < m ? phases[i + 1] : phases[0] + 1.0;
    const gap = next - phases[i];
    sumGapSq += gap * gap;
  }
  const minSq = 1 / m;
  const normalized = (1 - sumGapSq) / Math.max(1e-12, 1 - minSq);
  return Math.max(0, Math.min(1, normalized));
}

/** Closeness to the nearest full 360-degree turn, normalized to [0, 1], plus `{2,3}` octave gap uniformity. */
export function twistClosure(
  tokens: readonly string[],
  vocabulary: Readonly<Record<string, readonly number[]>>
): TwistClosure {
  const primes = tokens.flatMap((token) => vocabulary[token.toLowerCase()] ?? []);
  if (primes.length === 0) {
    return { totalDegrees: 0, distanceDegrees: 180, score: 0, primeCount: 0, octaveUniformity: 0 };
  }
  const totalDegrees = primes.reduce((sum, prime) => sum + 360 / prime, 0);
  const remainder = ((totalDegrees % 360) + 360) % 360;
  const distanceDegrees = Math.min(remainder, 360 - remainder);
  return {
    totalDegrees,
    distanceDegrees,
    score: 1 - distanceDegrees / 180,
    primeCount: primes.length,
    octaveUniformity: diophantineOctaveUniformity(primes)
  };
}