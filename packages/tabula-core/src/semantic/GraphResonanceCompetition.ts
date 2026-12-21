/**
 * GraphResonanceCompetition & Assay A Endogenous ACT Halting (Phase 13A).
 *
 * Sparse graph-coupled multi-candidate phase competition invoked ONLY when
 * genuine ambiguity exists (`candidates.length >= 2`), keeping oscillator
 * integration completely off deterministic lookup/math hot paths (`0 ms` tax).
 *
 * Physics formalisms (`sentient_observer_v2.pdf` §6–7 & Assay A, `SurfaceOS` Tier-1):
 *   1. Reciprocal-prime frequencies: `omega_p = omega_0 / p`.
 *   2. Monotonic Dark-Zone Potts attractive kernel:
 *        `u(Δθ) = (4/9) * max(0, 0.5 + cos Δθ)^2`,
 *        `F_Potts(Δθ) = -(du/dΔθ) = (8/9) * max(0, 0.5 + cos Δθ) * sin Δθ`,
 *      which vanishes identically in the dark zone `|Δθ| >= 2π/3` (`120°`),
 *      allowing >= 3 mutually repulsive candidate phase basins without spurious
 *      anti-phase trapping.
 *   3. Legendre `Q_3` chiral antisymmetric directed weights on primes `p === 3 (mod 4)`.
 *   4. Endogenous ACT Entropy-Halting (`T_settle`): integrates until candidate
 *      normalized resonance entropy `H_norm(t) <= haltEntropy` (or maxSteps safety cap),
 *      producing monotonic cognitive time dilation with input conflict `sigma`
 *      (Assay A: Spearman `rho(T_settle, sigma) >= 0.95`).
 */

import { OnlineLyapunov, kuramotoEntropyDeltaNats } from './OnlineLyapunov';

export interface AmbiguousCandidate {
  readonly id: string;
  /** Candidate's active semantic prime signature. */
  readonly primes: readonly number[];
  /** Prior static plausibility / overlap score in `[0, 1]`. */
  readonly priorScore: number;
}

export interface GraphCompetitionEdge {
  readonly fromPrime: number;
  readonly toPrime: number;
  readonly weight: number;
  readonly directed?: boolean;
}

export interface GraphCompetitionOptions {
  /** Base frequency scale `omega_0` for `omega_p = omega_0 / p` (default `0.35`). */
  omega0?: number;
  /** Potts attractive coupling strength `K_potts` (default `2.4`). */
  pottsCoupling?: number;
  /** Legendre `Q_3` chiral skew coupling strength `eta_Q3` (default `0.18`). */
  chiralCoupling?: number;
  /** Winner-take-all lateral inhibition strength across rival candidates (default `1.35`). */
  lateralInhibition?: number;
  /** Normalized entropy halting threshold in `(0, 1)` (default `0.38`). */
  haltEntropyThreshold?: number;
  /** Hard safety fuel ceiling on settle steps (default `64`). */
  maxSteps?: number;
  /** Integration step `dt` (default `0.08`). */
  dt?: number;
}

export interface GraphCompetitionResult {
  readonly winnerId: string;
  readonly probabilities: ReadonlyMap<string, number>;
  /** Endogenous ACT settle step count `T_settle` (`1 .. maxSteps`). */
  readonly settleSteps: number;
  readonly finalNormalizedEntropy: number;
  readonly lyapunovExponent: number;
  readonly kuramotoDeltaHNats: number;
}

/** Monotonic Dark-Zone Potts potential `u(Δθ) = (4/9) * max(0, 0.5 + cos Δθ)^2 in [0, 1]`. */
export function darkZonePottsPotential(deltaTheta: number): number {
  const c = 0.5 + Math.cos(deltaTheta);
  if (c <= 0) return 0;
  return (4 / 9) * c * c;
}

/** Phase restoring force `-du/d(Δθ) = (8/9) * max(0, 0.5 + cos Δθ) * sin(Δθ)` (`0` for `|Δθ| >= 2π/3`). */
export function darkZonePottsForce(deltaTheta: number): number {
  const c = 0.5 + Math.cos(deltaTheta);
  if (c <= 0) return 0;
  return (8 / 9) * c * Math.sin(deltaTheta);
}

/** Jacobi / Legendre quadratic-reciprocity symbol `(a / p) in {-1, 0, +1}` for odd prime `p`. */
export function legendreSymbol(aIn: number, pIn: number): -1 | 0 | 1 {
  let p = Math.abs(Math.trunc(pIn));
  if (p < 3 || p % 2 === 0) return 0;
  let a = ((Math.trunc(aIn) % p) + p) % p;
  if (a === 0) return 0;
  let result: -1 | 1 = 1;
  while (a !== 0) {
    while (a % 2 === 0) {
      a /= 2;
      const mod8 = p % 8;
      if (mod8 === 3 || mod8 === 5) result = (result === 1 ? -1 : 1);
    }
    const tmp = a;
    a = p;
    p = tmp;
    if (a % 4 === 3 && p % 4 === 3) result = (result === 1 ? -1 : 1);
    a %= p;
  }
  return p === 1 ? result : 0;
}

/** Antisymmetric chiral sign `Q_3(p, q) in {-1, 0, +1}` for `p, q === 3 (mod 4)` (`Q_3(q, p) = -Q_3(p, q)`). */
export function legendreQ3ChiralSign(p: number, q: number): -1 | 0 | 1 {
  if (p === q || p % 4 !== 3 || q % 4 !== 3) return 0;
  return legendreSymbol(p, q);
}

/**
 * Run sparse graph-coupled Dark-Zone Potts + replicator-phase competition over
 * ambiguous candidates with endogenous ACT entropy halting.
 */
export function resolveAmbiguityWithGraphDynamics(
  candidates: readonly AmbiguousCandidate[],
  contextPrimes: readonly number[],
  graphEdges: readonly GraphCompetitionEdge[] = [],
  options: GraphCompetitionOptions = {}
): GraphCompetitionResult {
  if (candidates.length === 0) {
    throw new Error('resolveAmbiguityWithGraphDynamics requires >= 1 candidate');
  }
  if (candidates.length === 1) {
    return {
      winnerId: candidates[0].id,
      probabilities: new Map([[candidates[0].id, 1.0]]),
      settleSteps: 0,
      finalNormalizedEntropy: 0,
      lyapunovExponent: 0,
      kuramotoDeltaHNats: 0
    };
  }

  const K = candidates.length;
  const omega0 = options.omega0 ?? 0.35;
  const kPotts = options.pottsCoupling ?? 2.4;
  const etaQ3 = options.chiralCoupling ?? 0.18;
  const gain = options.lateralInhibition ?? 1.35;
  const haltThresh = options.haltEntropyThreshold ?? 0.38;
  const maxSteps = Math.max(1, options.maxSteps ?? 64);
  const dt = options.dt ?? 0.08;

  // Collect sparse union of active primes (`candidates U context U graphEdges`)
  const primeToIdx = new Map<number, number>();
  const primes: number[] = [];
  const internPrime = (p: number): number => {
    const hit = primeToIdx.get(p);
    if (hit !== undefined) return hit;
    const idx = primes.length;
    primes.push(p);
    primeToIdx.set(p, idx);
    return idx;
  };
  for (const p of contextPrimes) internPrime(p);
  for (const c of candidates) for (const p of c.primes) internPrime(p);
  for (const e of graphEdges) {
    internPrime(e.fromPrime);
    internPrime(e.toPrime);
  }

  const N = primes.length;
  const theta = new Float64Array(N);
  const omega = new Float64Array(N);
  const isContext = new Uint8Array(N);
  for (const p of contextPrimes) isContext[primeToIdx.get(p)!] = 1;

  // Assign each candidate `c` a distinct phase sector `2*pi*c / K` (`>= 120°` apart for K=2,3 -> Dark Zone!),
  // and place context primes at phase `0` (aligned with evidence carrier).
  const candPrimeIndices: number[][] = candidates.map((c) => c.primes.map((p) => primeToIdx.get(p)!));
  const primeOwnerCount = new Uint16Array(N);
  const primePhaseSumX = new Float64Array(N);
  const primePhaseSumY = new Float64Array(N);

  for (let c = 0; c < K; c += 1) {
    // Symmetric angular offsets around context phase `0` with inter-candidate separation `> 2π/3` (`120°` Dark Zone):
    // For `K = 2`, `+1.15 rad` (`+66°`) and `-1.15 rad` (`-66°`) sit at identical `66°` distance from `theta_ctx = 0`
    // while `|+1.15 - (-1.15)| = 2.30 rad = 132° > 120°` puts the two rivals in each other's Dark Zone!
    const sector = K === 2 ? (c === 0 ? 1.15 : -1.15) : ((2 * Math.PI * (c + 0.5)) / K) - Math.PI;
    for (const idx of candPrimeIndices[c]) {
      primeOwnerCount[idx] += 1;
      primePhaseSumX[idx] += Math.cos(sector);
      primePhaseSumY[idx] += Math.sin(sector);
    }
  }

  for (let i = 0; i < N; i += 1) {
    omega[i] = omega0 / Math.max(2, primes[i]);
    if (isContext[i] === 1) {
      theta[i] = 0;
    } else if (primeOwnerCount[i] > 0) {
      theta[i] = Math.atan2(primePhaseSumY[i], primePhaseSumX[i]);
    } else {
      theta[i] = (i * 2.399963229728653) % (2 * Math.PI);
    }
  }

  // Build sparse graph coupling list + intra-candidate Dark-Zone Potts links
  const edgeU: number[] = [];
  const edgeV: number[] = [];
  const edgeW: number[] = [];
  const edgeSkew: number[] = [];

  for (const e of graphEdges) {
    const u = primeToIdx.get(e.fromPrime)!;
    const v = primeToIdx.get(e.toPrime)!;
    if (u === v) continue;
    edgeU.push(u);
    edgeV.push(v);
    edgeW.push(e.weight);
    const q3 = e.directed ? legendreQ3ChiralSign(e.fromPrime, e.toPrime) : 0;
    edgeSkew.push(etaQ3 * q3);
  }
  for (let c = 0; c < K; c += 1) {
    const pList = candPrimeIndices[c];
    for (let a = 0; a < pList.length; a += 1) {
      for (let b = a + 1; b < pList.length; b += 1) {
        edgeU.push(pList[a]);
        edgeV.push(pList[b]);
        edgeW.push(0.5);
        edgeSkew.push(0);
      }
    }
  }

  // Candidate mass vector `mass[c]` initialized from `priorScore`
  const mass = new Float64Array(K);
  let sumM = 0;
  for (let c = 0; c < K; c += 1) {
    mass[c] = Math.max(1e-4, candidates[c].priorScore);
    sumM += mass[c];
  }
  for (let c = 0; c < K; c += 1) mass[c] /= sumM;

  const normalizedEntropy = (): number => {
    let h = 0;
    for (let c = 0; c < K; c += 1) {
      if (mass[c] > 1e-15) h -= mass[c] * Math.log(mass[c]);
    }
    return h / Math.log(K);
  };

  const lyapunov = new OnlineLyapunov(32, 0.05);
  const dTheta = new Float64Array(N);
  const fitness = new Float64Array(K);
  let settleSteps = maxSteps;
  let curNormH = normalizedEntropy();

  for (let step = 1; step <= maxSteps; step += 1) {
    if (curNormH <= haltThresh) {
      settleSteps = step - 1;
      break;
    }

    dTheta.set(omega);
    for (let e = 0; e < edgeU.length; e += 1) {
      const u = edgeU[e];
      const v = edgeV[e];
      const diff = theta[v] - theta[u] + edgeSkew[e];
      const force = kPotts * edgeW[e] * darkZonePottsForce(diff);
      if (isContext[u] === 0) dTheta[u] += force;
      if (isContext[v] === 0) dTheta[v] -= force;
    }

    let velSq = 0;
    for (let i = 0; i < N; i += 1) {
      if (isContext[i] === 1) continue; // clamped context evidence anchors
      theta[i] += dt * dTheta[i];
      velSq += dTheta[i] * dTheta[i];
    }
    lyapunov.observeNorm(Math.sqrt(velSq), dt);

    // Candidate fitness = prior + Dark-Zone Potts resonance with context carrier (`theta = 0`) + internal cluster coherence
    let meanFit = 0;
    for (let c = 0; c < K; c += 1) {
      const pList = candPrimeIndices[c];
      let ctxPotts = 0;
      let sx = 0;
      let sy = 0;
      for (let k = 0; k < pList.length; k += 1) {
        const th = theta[pList[k]];
        ctxPotts += darkZonePottsPotential(th);
        sx += Math.cos(th);
        sy += Math.sin(th);
      }
      const denom = Math.max(1, pList.length);
      const rCluster = Math.hypot(sx, sy) / denom;
      const f = candidates[c].priorScore + 0.55 * (ctxPotts / denom) + 0.35 * rCluster;
      fitness[c] = f;
      meanFit += mass[c] * f;
    }

    // Replicator / softmax competition step driving candidate entropy toward decision
    let nextSum = 0;
    for (let c = 0; c < K; c += 1) {
      mass[c] = Math.max(1e-9, mass[c] * Math.exp(dt * gain * (fitness[c] - meanFit) * 6.0));
      nextSum += mass[c];
    }
    for (let c = 0; c < K; c += 1) mass[c] /= nextSum;

    curNormH = normalizedEntropy();
    if (curNormH <= haltThresh) {
      settleSteps = step;
      break;
    }
  }

  let bestIdx = 0;
  for (let c = 1; c < K; c += 1) {
    if (mass[c] > mass[bestIdx]) bestIdx = c;
  }

  // Global Kuramoto order parameter over active prime phases
  let gSx = 0;
  let gSy = 0;
  for (let i = 0; i < N; i += 1) {
    gSx += Math.cos(theta[i]);
    gSy += Math.sin(theta[i]);
  }
  const rGlobal = N > 0 ? Math.hypot(gSx, gSy) / N : 0;

  const probabilities = new Map<string, number>();
  for (let c = 0; c < K; c += 1) probabilities.set(candidates[c].id, mass[c]);

  return {
    winnerId: candidates[bestIdx].id,
    probabilities,
    settleSteps: Math.max(1, settleSteps),
    finalNormalizedEntropy: curNormH,
    lyapunovExponent: lyapunov.exponent(),
    kuramotoDeltaHNats: kuramotoEntropyDeltaNats(rGlobal)
  };
}
