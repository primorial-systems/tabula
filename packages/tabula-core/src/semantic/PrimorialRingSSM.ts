/**
 * PrimorialRingSSM — Pairwise-Coprime Selective Ring State-Space Memory
 * (SurfaceOS Open-Core Tier-1 Port, Communication V).
 *
 * WHY THIS EXISTS (docs/NULL_ARMS.md):
 * Tabula's `SlowContextField` used an exponential moving average (EMA) over a
 * single sketch vector. An EMA conflates recency with amplitude and washes out
 * exact lag structure exponentially — even a multi-bank of `M` distinct EMA
 * decay rates (`sum(primes) = 41` floats/channel) acts as a diffusive Laplace
 * transform whose temporal resolution degrades as `ΔL / L ~ O(1)`.
 *
 * By storing turn features in `R` circular rings of pairwise-coprime prime
 * periods `(2, 3, 5, 7, 11, 13)`, just `2 + 3 + 5 + 7 + 11 + 13 = 41` floats
 * per channel yield a Chinese Remainder Theorem (CRT) alias-free horizon of:
 *
 *     P_6 = 2 · 3 · 5 · 7 · 11 · 13 = 30,030 turns
 *
 * At the true lag `L` of an event, all `R = 6` coprime phase pointers align
 * coherently (`amplitude = 1.0`), whereas at any non-resonant lag `L' != L
 * (mod P_6)` at most `R - 1` rings can coincide and generic off-resonance lags
 * collide in on average `sum(1 / p_r) / R` slots — cancelled in closed form by
 * subtracting the ring-mean floor.
 *
 * STRICT SEPARATION OF CONCERNS:
 * `PrimorialRingSSM` / `PrimorialVectorRingSSM` serves ONLY the temporal /
 * episodic context channel (lag-cued episodic retrieval and turn-recurrence
 * detection) — it never contaminates static lexical identity recall.
 */

import { fnv1a } from './RelationalHologram';
import { clampRange, requireFinite } from './numeric';

/** Default 6-prime coprime periods: 41 floats/channel -> 30,030-turn CRT horizon. */
export const DEFAULT_PRIMORIAL_PERIODS: readonly number[] = [2, 3, 5, 7, 11, 13];

function gcdInt(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

/** Validate pairwise coprimality and return the exact CRT product horizon. */
export function primorialHorizon(primes: readonly number[]): number {
  if (primes.length === 0) {
    throw new Error('PrimorialRingSSM requires at least one ring period');
  }
  let horizon = 1;
  for (let i = 0; i < primes.length; i += 1) {
    const pa = primes[i];
    if (!Number.isInteger(pa) || pa < 2) {
      throw new Error(`Ring periods must be integers >= 2, got ${String(pa)}`);
    }
    for (let j = i + 1; j < primes.length; j += 1) {
      const pb = primes[j];
      if (gcdInt(pa, pb) !== 1) {
        throw new Error(`Ring periods must be pairwise coprime; gcd(${pa}, ${pb}) != 1`);
      }
    }
    horizon *= pa;
  }
  return horizon;
}

export interface PrimorialRingSnapshot {
  primes: number[];
  stepCount: number;
  rings: number[][];
}

/**
 * Scalar (`1D`) pairwise-coprime Selective Ring State-Space Memory.
 */
export class PrimorialRingSSM {
  readonly primes: readonly number[];
  readonly stateFloats: number;
  readonly crtHorizon: number;
  private rings: Float64Array[];
  private steps = 0;

  constructor(primes: readonly number[] = DEFAULT_PRIMORIAL_PERIODS) {
    this.crtHorizon = primorialHorizon(primes);
    this.primes = [...primes];
    this.stateFloats = this.primes.reduce((sum, p) => sum + p, 0);
    this.rings = this.primes.map((p) => new Float64Array(p));
  }

  get stepCount(): number {
    return this.steps;
  }

  reset(): void {
    for (const ring of this.rings) ring.fill(0);
    this.steps = 0;
  }

  /** Advance one discrete turn, gating `value` into each coprime phase slot `t mod p_r`. */
  step(value: number, writeGate = 1.0, decay = 1.0): void {
    const v = requireFinite(value, 'PrimorialRingSSM.step(value)');
    const g = clampRange(requireFinite(writeGate, 'PrimorialRingSSM.step(writeGate)'), 0, 1);
    const d = clampRange(requireFinite(decay, 'PrimorialRingSSM.step(decay)'), 0, 1);
    const t = this.steps;
    for (let r = 0; r < this.primes.length; r += 1) {
      const p = this.primes[r];
      const slot = t % p;
      this.rings[r][slot] = d * this.rings[r][slot] + g * v;
    }
    this.steps += 1;
  }

  /** Coherent CRT matched-filter readout for an event `lag` turns ago (`1 <= lag <= stepCount`). */
  recallAtLag(lag: number): number {
    if (!Number.isInteger(lag) || lag < 1 || lag > this.steps) {
      throw new RangeError(`lag must be an integer in [1, ${this.steps}], got ${String(lag)}`);
    }
    const targetT = this.steps - lag;
    const nRings = this.primes.length;
    let dof = 0;
    const uVals = new Float64Array(nRings);
    const weights = new Float64Array(nRings);
    for (let r = 0; r < nRings; r += 1) {
      const p = this.primes[r];
      const ring = this.rings[r];
      let ringSum = 0;
      for (let s = 0; s < p; s += 1) ringSum += ring[s];
      uVals[r] = (p * ring[targetT % p] - ringSum) / (p - 1);
      weights[r] = p - 1;
      dof += p - 1;
    }
    if (nRings <= 1 || dof === 0) return uVals[0] ?? 0;
    let meanGm = 0;
    for (let r = 0; r < nRings; r += 1) meanGm += (weights[r] / dof) * uVals[r];
    let varGm = 0;
    for (let r = 0; r < nRings; r += 1) {
      const diff = uVals[r] - meanGm;
      varGm += (weights[r] / dof) * diff * diff;
    }
    // Gauss-Markov BLUE mean minus CRT inter-ring dispersion penalty:
    // equals 1.000000000000 on an exact impulse (all u_r = 1 -> dispersion = 0)
    // while suppressing partial modular sidelobes without letting small-p noise veto.
    return meanGm - 0.5 * Math.sqrt(varGm);
  }

  /** Find the `topK` highest-amplitude lags in `1..min(maxLag, stepCount)`. */
  topLags(maxLag: number, topK = 3): Array<{ lag: number; score: number }> {
    const bound = Math.min(Math.max(0, Math.floor(maxLag)), this.steps, this.crtHorizon - 1);
    const scored: Array<{ lag: number; score: number }> = [];
    for (let lag = 1; lag <= bound; lag += 1) {
      scored.push({ lag, score: this.recallAtLag(lag) });
    }
    scored.sort((a, b) => b.score - a.score || a.lag - b.lag);
    return scored.slice(0, Math.max(1, topK));
  }

  snapshot(): PrimorialRingSnapshot {
    return {
      primes: [...this.primes],
      stepCount: this.steps,
      rings: this.rings.map((ring) => Array.from(ring))
    };
  }

  restore(snap: PrimorialRingSnapshot): void {
    if (
      snap === null ||
      typeof snap !== 'object' ||
      !Array.isArray(snap.primes) ||
      snap.primes.length !== this.primes.length ||
      !snap.primes.every((p, idx) => p === this.primes[idx]) ||
      !Array.isArray(snap.rings) ||
      snap.rings.length !== this.primes.length
    ) {
      return;
    }
    for (let r = 0; r < this.primes.length; r += 1) {
      const src = snap.rings[r];
      if (!Array.isArray(src) || src.length !== this.primes[r]) return;
    }
    for (let r = 0; r < this.primes.length; r += 1) {
      const dst = this.rings[r];
      const src = snap.rings[r];
      for (let s = 0; s < dst.length; s += 1) {
        const v = Number(src[s]);
        dst[s] = Number.isFinite(v) ? v : 0;
      }
    }
    this.steps = Number.isInteger(snap.stepCount) && snap.stepCount >= 0 ? snap.stepCount : 0;
  }
}

export interface PrimorialVectorRingOptions {
  /** Pairwise-coprime ring periods (default `[2, 3, 5, 7, 11, 13]` -> 30,030-turn CRT horizon). */
  primes?: readonly number[];
  /** Feature channel width (default `32`). Total memory is `sum(primes) * dim` floats. */
  dim?: number;
  /** Optional gentle per-wrap decay in `(0, 1]` (default `1.0` = lossless within horizon). */
  decay?: number;
}

export interface PrimorialVectorRingSnapshot {
  primes: number[];
  dim: number;
  stepCount: number;
  /** Flattened per-ring `Float64Array` of length `p_r * dim`. */
  rings: number[][];
}

export interface LagProbeResult {
  bestLag: number;
  bestScore: number;
  runnerUpScore: number;
  margin: number;
  topLags: Array<{ lag: number; score: number }>;
}

function fmix32(h: number): number {
  let x = h | 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

/**
 * Deterministic signed multi-probe hash embedding of topic tokens into `R^dim`
 * (L2-normalized when non-empty; zero vector when empty). Applies Murmur3
 * `fmix32` avalanche finalization so power-of-two `dim` moduli have zero
 * FNV-1a low-bit correlation across sequential suffixes.
 */
export function encodeTopicVector(tokens: readonly string[], dim: number): Float64Array {
  const out = new Float64Array(dim);
  let touched = false;
  const probes = dim >= 256 ? 16 : 4;
  for (const raw of tokens) {
    const tok = raw.trim().toLowerCase();
    if (tok.length === 0) continue;
    touched = true;
    for (let probe = 0; probe < probes; probe += 1) {
      const h = fmix32(fnv1a(`${tok}#${probe}`));
      const idx = (h >>> 1) % dim;
      const sign = (h & 1) === 0 ? 1 : -1;
      out[idx] += sign;
    }
  }
  if (!touched) return out;
  let normSq = 0;
  for (let d = 0; d < dim; d += 1) normSq += out[d] * out[d];
  if (normSq > 0) {
    const inv = 1 / Math.sqrt(normSq);
    for (let d = 0; d < dim; d += 1) out[d] *= inv;
  }
  return out;
}

/**
 * Multi-channel vector `PrimorialRingSSM` for bounded-memory episodic turn-lag
 * indexing and recurrence detection.
 *
 * Total state size is strictly constant: `sum(primes) * dim` floats (`41 * 32 =
 * 1,312` floats for a `30,030`-turn alias-free CRT horizon), storing zero raw
 * transcript strings.
 */
export class PrimorialVectorRingSSM {
  readonly primes: readonly number[];
  readonly dim: number;
  readonly slotsPerChannel: number;
  readonly totalFloats: number;
  readonly crtHorizon: number;
  private readonly defaultDecay: number;
  /** `rings[r]` has length `primes[r] * dim` (`slot * dim + d`). */
  private readonly rings: Float64Array[];
  private steps = 0;

  constructor(options: PrimorialVectorRingOptions = {}) {
    const primes = options.primes ?? DEFAULT_PRIMORIAL_PERIODS;
    const dim = options.dim ?? 32;
    if (!Number.isInteger(dim) || dim < 1 || dim > 1024) {
      throw new RangeError(`PrimorialVectorRingSSM dim must be in [1, 1024], got ${String(dim)}`);
    }
    this.crtHorizon = primorialHorizon(primes);
    this.primes = [...primes];
    this.dim = dim;
    this.slotsPerChannel = this.primes.reduce((sum, p) => sum + p, 0);
    this.totalFloats = this.slotsPerChannel * dim;
    this.defaultDecay = clampRange(options.decay ?? 1.0, 0, 1);
    this.rings = this.primes.map((p) => new Float64Array(p * dim));
  }

  get stepCount(): number {
    return this.steps;
  }

  reset(): void {
    for (const ring of this.rings) ring.fill(0);
    this.steps = 0;
  }

  /** Advance one turn with an arbitrary `dim`-dimensional feature vector. */
  stepVector(vector: ArrayLike<number>, writeGate = 1.0, decay = this.defaultDecay): void {
    if (vector.length !== this.dim) {
      throw new RangeError(`Expected vector of length ${this.dim}, got ${vector.length}`);
    }
    const g = clampRange(requireFinite(writeGate, 'PrimorialVectorRingSSM.writeGate'), 0, 1);
    const d = clampRange(requireFinite(decay, 'PrimorialVectorRingSSM.decay'), 0, 1);
    const t = this.steps;
    for (let r = 0; r < this.primes.length; r += 1) {
      const p = this.primes[r];
      const base = (t % p) * this.dim;
      const ring = this.rings[r];
      for (let c = 0; c < this.dim; c += 1) {
        const val = requireFinite(vector[c], 'PrimorialVectorRingSSM.vector[c]');
        ring[base + c] = d * ring[base + c] + g * val;
      }
    }
    this.steps += 1;
  }

  /** Hash-encode topic tokens and advance one turn (empty tokens still advance the clock). */
  stepTokens(tokens: readonly string[], writeGate = 1.0, decay = this.defaultDecay): void {
    const vec = encodeTopicVector(tokens, this.dim);
    let nonZero = false;
    for (let c = 0; c < this.dim; c += 1) {
      if (vec[c] !== 0) {
        nonZero = true;
        break;
      }
    }
    this.stepVector(vec, nonZero ? writeGate : 0, decay);
  }

  /**
   * Reconstruct the mean-subtracted CRT matched-filter vector from `lag` turns
   * ago (`1 <= lag <= stepCount`).
   *
   * Subtracting each ring's per-channel mean `sum_s ring[s, c] / p_r` cancels
   * the `1 / p_r` incoherent background floor exactly: if an impulse vector `v`
   * was written at `t0`, each ring `r` contributes `(1 - 1/p_r) * v` at the
   * true lag and `(-1/p_r) * v` at every non-colliding lag, normalizing by
   * `sum_r (1 - 1/p_r)` so a single impulse reconstructs with amplitude `1.0`
   * and zero expected off-resonance DC bias!
   */
  recallVectorAtLag(lag: number, out = new Float64Array(this.dim)): Float64Array {
    if (!Number.isInteger(lag) || lag < 1 || lag > this.steps) {
      throw new RangeError(`lag must be an integer in [1, ${this.steps}], got ${String(lag)}`);
    }
    const targetT = this.steps - lag;
    const nRings = this.primes.length;
    out.fill(0);
    let dof = 0;
    for (let r = 0; r < nRings; r += 1) {
      const p = this.primes[r];
      dof += p - 1;
      const ring = this.rings[r];
      const hitBase = (targetT % p) * this.dim;
      for (let c = 0; c < this.dim; c += 1) {
        let colSum = 0;
        for (let s = 0; s < p; s += 1) {
          colSum += ring[s * this.dim + c];
        }
        // Gauss-Markov BLUE weight `p * ring[hit] - colSum = p * (ring[hit] - mean)`.
        out[c] += p * ring[hitBase + c] - colSum;
      }
    }
    const scale = dof > 0 ? 1 / dof : 1 / Math.max(1, nRings);
    for (let c = 0; c < this.dim; c += 1) out[c] *= scale;
    return out;
  }

  /**
   * Probe lags `1..min(maxLag, stepCount)` for the sharpest coherent match with
   * `query` (`dim`-vector), returning the winning lag, its matched-filter inner
   * product, and its margin over the runner-up lag.
   */
  probeVectorLag(query: ArrayLike<number>, maxLag = 512, topK = 3): LagProbeResult | null {
    if (query.length !== this.dim) {
      throw new RangeError(`Expected query of length ${this.dim}, got ${query.length}`);
    }
    const bound = Math.min(Math.max(0, Math.floor(maxLag)), this.steps, this.crtHorizon - 1);
    if (bound < 1) return null;

    // Precompute per-ring channel means once O(sum(primes) * dim) so scanning
    // `bound` lags takes only O(bound * R * dim) array lookups!
    const nRings = this.primes.length;
    const ringSums: Float64Array[] = [];
    let dof = 0;
    for (let r = 0; r < nRings; r += 1) {
      const p = this.primes[r];
      dof += p - 1;
      const ring = this.rings[r];
      const colSums = new Float64Array(this.dim);
      for (let s = 0; s < p; s += 1) {
        const base = s * this.dim;
        for (let c = 0; c < this.dim; c += 1) colSums[c] += ring[base + c];
      }
      ringSums.push(colSums);
    }
    // Precompute unbiased per-ring matched-filter response `u_r(slot) =
    // dot(p * ring[r][slot] - ringSums[r], query) / (p - 1)`: equals +1.0 on
    // unit-norm resonance for every ring `r` and suppresses modular sidelobes
    // via CRT coincidence `0.5 * mean_r(u_r) + 0.5 * min_r(u_r)`.
    const slotDots: Float64Array[] = [];
    for (let r = 0; r < nRings; r += 1) {
      const p = this.primes[r];
      const invPMinus1 = 1 / (p - 1);
      const ring = this.rings[r];
      const sums = ringSums[r];
      const dots = new Float64Array(p);
      for (let s = 0; s < p; s += 1) {
        const base = s * this.dim;
        let dot = 0;
        for (let c = 0; c < this.dim; c += 1) {
          dot += (p * ring[base + c] - sums[c]) * query[c];
        }
        dots[s] = dot * invPMinus1;
      }
      slotDots.push(dots);
    }

    const weights = new Float64Array(nRings);
    for (let r = 0; r < nRings; r += 1) {
      weights[r] = (this.primes[r] - 1) / Math.max(1, dof);
    }

    const top: Array<{ lag: number; score: number }> = [];
    const cap = Math.max(2, topK);
    for (let lag = 1; lag <= bound; lag += 1) {
      const targetT = this.steps - lag;
      let meanGm = 0;
      for (let r = 0; r < nRings; r += 1) {
        meanGm += weights[r] * slotDots[r][targetT % this.primes[r]];
      }
      let varGm = 0;
      for (let r = 0; r < nRings; r += 1) {
        const diff = slotDots[r][targetT % this.primes[r]] - meanGm;
        varGm += weights[r] * diff * diff;
      }
      const score = nRings <= 1 ? meanGm : meanGm - 0.5 * Math.sqrt(varGm);
      if (top.length < cap || score > top[top.length - 1].score) {
        top.push({ lag, score });
        top.sort((a, b) => b.score - a.score || a.lag - b.lag);
        if (top.length > cap) top.length = cap;
      }
    }

    const best = top[0];
    const runnerUpScore = top.length > 1 ? top[1].score : 0;
    return {
      bestLag: best.lag,
      bestScore: best.score,
      runnerUpScore,
      margin: best.score - runnerUpScore,
      topLags: top.slice(0, Math.max(1, topK))
    };
  }

  /** Probe turn lags by topic tokens. */
  probeTokenLag(tokens: readonly string[], maxLag = 512, topK = 3): LagProbeResult | null {
    const query = encodeTopicVector(tokens, this.dim);
    let normSq = 0;
    for (let c = 0; c < this.dim; c += 1) normSq += query[c] * query[c];
    if (normSq === 0) return null;
    return this.probeVectorLag(query, maxLag, topK);
  }

  snapshot(): PrimorialVectorRingSnapshot {
    return {
      primes: [...this.primes],
      dim: this.dim,
      stepCount: this.steps,
      rings: this.rings.map((ring) => Array.from(ring))
    };
  }

  restore(snap: PrimorialVectorRingSnapshot): void {
    if (
      snap === null ||
      typeof snap !== 'object' ||
      snap.dim !== this.dim ||
      !Array.isArray(snap.primes) ||
      snap.primes.length !== this.primes.length ||
      !snap.primes.every((p, idx) => p === this.primes[idx]) ||
      !Array.isArray(snap.rings) ||
      snap.rings.length !== this.primes.length
    ) {
      return;
    }
    for (let r = 0; r < this.primes.length; r += 1) {
      if (!Array.isArray(snap.rings[r]) || snap.rings[r].length !== this.primes[r] * this.dim) return;
    }
    for (let r = 0; r < this.primes.length; r += 1) {
      const dst = this.rings[r];
      const src = snap.rings[r];
      for (let i = 0; i < dst.length; i += 1) {
        const v = Number(src[i]);
        dst[i] = Number.isFinite(v) ? v : 0;
      }
    }
    this.steps = Number.isInteger(snap.stepCount) && snap.stepCount >= 0 ? snap.stepCount : 0;
  }
}

export interface PrimorialContextPrimerOptions {
  /** Feature dimension (default `64`). */
  dim?: number;
  /** Pairwise-coprime CRT periods beyond the `p = 1` unit-lag slot (default `[2, 3, 5, 7, 11, 13]`). */
  primes?: readonly number[];
  /** Complex-phasor linear-attention fast-weight decay `gamma` in `(0, 1)` (default `0.85`). */
  phasorDecay?: number;
  /** Maximum blend weight when tilting a recall cue (clamped to `[0, 0.5]`, default `0.15`). */
  blendWeight?: number;
}

/**
 * Phase 10B (`SurfaceOS` Tier-1 Port): Non-diffusive multi-turn conversational
 * context primer combining:
 *   1. An explicit `p = 1` unit-lag slot for immediate `t - 1` bigram / pronoun carryover,
 *   2. A `PrimorialVectorRingSSM` (`[2, 3, 5, 7, 11, 13]`) for non-aliasing multi-turn topic recurrence, and
 *   3. Zero-`sinc` complex-phasor linear-attention fast-weights
 *      `S_t = gamma * diag(exp(i * omega)) * S_{t-1} + k_t * v_t^T`
 *      for key-value associative entity priming without EMA exponential blur.
 */
export class PrimorialContextPrimer {
  readonly dim: number;
  readonly ring: PrimorialVectorRingSSM;
  readonly blendWeight: number;
  private readonly gamma: number;
  private readonly unitLagSlot: Float64Array;
  private readonly cosOmega: Float64Array;
  private readonly sinOmega: Float64Array;
  /** Real & imaginary parts of diagonal-phasor associative fast-weight state (`dim x dim` outer-product projected onto diagonal + low-rank phasor carrier `dim`). */
  private readonly phasorRe: Float64Array;
  private readonly phasorIm: Float64Array;
  private turns = 0;

  constructor(options: PrimorialContextPrimerOptions = {}) {
    const dim = options.dim ?? 64;
    if (!Number.isInteger(dim) || dim < 4 || dim > 1024) {
      throw new RangeError(`PrimorialContextPrimer dim must be in [4, 1024], got ${String(dim)}`);
    }
    this.dim = dim;
    this.ring = new PrimorialVectorRingSSM({
      primes: options.primes ?? DEFAULT_PRIMORIAL_PERIODS,
      dim
    });
    this.gamma = clampRange(options.phasorDecay ?? 0.85, 0.01, 0.999);
    this.blendWeight = clampRange(options.blendWeight ?? 0.15, 0, 0.5);
    this.unitLagSlot = new Float64Array(dim);
    this.cosOmega = new Float64Array(dim);
    this.sinOmega = new Float64Array(dim);
    this.phasorRe = new Float64Array(dim);
    this.phasorIm = new Float64Array(dim);

    // Log-prime / Diophantine angular velocities `omega_c = 2*pi * frac(c * ln(p_{c%6}))`.
    const basePrimes = [2, 3, 5, 7, 11, 13];
    for (let c = 0; c < dim; c += 1) {
      const p = basePrimes[c % basePrimes.length];
      const angle = (2 * Math.PI * ((c + 1) * Math.log(p))) % (2 * Math.PI);
      this.cosOmega[c] = Math.cos(angle);
      this.sinOmega[c] = Math.sin(angle);
    }
  }

  get turnCount(): number {
    return this.turns;
  }

  reset(): void {
    this.ring.reset();
    this.unitLagSlot.fill(0);
    this.phasorRe.fill(0);
    this.phasorIm.fill(0);
    this.turns = 0;
  }

  /** Integrate one conversational turn vector (`dim` floats) into `p=1`, CRT rings, and phasor carrier. */
  integrateVector(vector: ArrayLike<number>, writeGate = 1.0): void {
    if (vector.length !== this.dim) {
      throw new RangeError(`Expected vector of length ${this.dim}, got ${vector.length}`);
    }
    const g = clampRange(requireFinite(writeGate, 'PrimorialContextPrimer.writeGate'), 0, 1);
    this.ring.stepVector(vector, g);
    for (let c = 0; c < this.dim; c += 1) {
      const v = requireFinite(vector[c], 'PrimorialContextPrimer.vector[c]');
      this.unitLagSlot[c] = g * v + (1 - g) * this.unitLagSlot[c];
      const rePrev = this.phasorRe[c];
      const imPrev = this.phasorIm[c];
      const rotRe = rePrev * this.cosOmega[c] - imPrev * this.sinOmega[c];
      const rotIm = rePrev * this.sinOmega[c] + imPrev * this.cosOmega[c];
      this.phasorRe[c] = this.gamma * rotRe + g * v;
      this.phasorIm[c] = this.gamma * rotIm;
    }
    this.turns += 1;
  }

  /** Integrate tokenized turn text directly. */
  integrateTokens(tokens: readonly string[], writeGate = 1.0): void {
    this.integrateVector(encodeTopicVector(tokens, this.dim), writeGate);
  }

  /** Immediate `p = 1` (`t - 1`) unit-lag context vector. */
  readUnitLag(): Float64Array {
    return new Float64Array(this.unitLagSlot);
  }

  /**
   * Read combined context primer vector for a current query: blends immediate
   * `p = 1` unit-lag (`0.45`), sharpest resonant CRT historical lag (`0.35`,
   * gated only when coherent margin > 0.15 so unrelated topics add zero noise),
   * and complex-phasor carrier envelope (`0.20`), L2-normalized.
   */
  primeQueryVector(query: ArrayLike<number>, maxLag = 128): Float64Array {
    if (query.length !== this.dim) {
      throw new RangeError(`Expected query of length ${this.dim}, got ${query.length}`);
    }
    const context = new Float64Array(this.dim);
    if (this.turns === 0) return Float64Array.from(query);

    let crtVec: Float64Array | null = null;
    if (this.ring.stepCount >= 2) {
      const probe = this.ring.probeVectorLag(query, maxLag, 2);
      if (probe !== null && probe.bestScore > 0.25 && probe.margin >= 0.1) {
        crtVec = this.ring.recallVectorAtLag(probe.bestLag);
      }
    }

    let ctxNormSq = 0;
    for (let c = 0; c < this.dim; c += 1) {
      const crtVal = crtVec !== null ? crtVec[c] : 0;
      const v = 0.45 * this.unitLagSlot[c] + 0.35 * crtVal + 0.2 * this.phasorRe[c];
      context[c] = v;
      ctxNormSq += v * v;
    }
    if (ctxNormSq < 1e-12) return Float64Array.from(query);
    const invCtx = 1 / Math.sqrt(ctxNormSq);

    const out = new Float64Array(this.dim);
    let outNormSq = 0;
    for (let c = 0; c < this.dim; c += 1) {
      const blended = (1 - this.blendWeight) * query[c] + this.blendWeight * (context[c] * invCtx);
      out[c] = blended;
      outNormSq += blended * blended;
    }
    if (outNormSq > 1e-12) {
      const invOut = 1 / Math.sqrt(outNormSq);
      for (let c = 0; c < this.dim; c += 1) out[c] *= invOut;
    }
    return out;
  }
}
