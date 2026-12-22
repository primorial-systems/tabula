/**
 * Compact memory bank — the scale-oriented sibling of SemanticMemoryBank.
 *
 * Where the full bank stores a ~32 KB holographic pattern per trace, this
 * bank stores only the lean trace (content, the SMF sketch vector — width
 * configurable, q8-compact in persistence, ~1.1 KB at the 128-dim production
 * width — prime list, amplitudes) plus an inverted index (prime -> trace ids)
 * for candidate prefiltering.
 *
 * Recall ranks by three terms:
 *   - SMF cosine (the same sketch-orientation similarity as the full bank),
 *     gated by the cue moment's Kuramoto coherence — an incoherent moment
 *     has no reliable orientation, so its orientation term is deweighted;
 *   - amplitude-overlap: how strongly the cue's primes are present in the
 *     trace's stored excitation, normalized (reported under `overlapScore`);
 *  - phase order parameter (W1): traces also store the moment's phase
 *    configuration (the sparse active set), and the cue's converged phase
 *    configuration is compared as the weighted mean resultant length of the
 *    phase-DIFFERENCE ensemble — the Kuramoto order parameter of the two
 *    moments locking against each other (reported under `holographicScore`:
 *    a real reading, never a fabricated 0).
 *
 *    HONEST READING OF THE TERM: because every oscillator's phase advances
 *    at its natural frequency each tick, the phase-difference ensemble over
 *    shared primes is largely determined by the simulated time between the
 *    stored moment and the cue — R → 1 for ANY two same-prime moments close
 *    in time, and R decays with elapsed time even for identical content. The
 *    term is therefore a moment-proximity (recency-weighted lock) signal, not
 *    a content discriminator: it cannot separate same-prime different-content
 *    moments (siblings), and it systematically favors just-stored traces over
 *    older ones. Its weight (phaseWeight, default 0.15) is deliberately small;
 *    discrimination between moments rides on the SMF and overlap terms.
 *
 *    MEASURED CONTENT-VERDICT (phase-frame-bench, improvements.md §4.2 /
 *    §11 "the moment may carry nothing"): the co-rotating frame — which
 *    cancels the free drift and isolates whatever coupling contributed
 *    during the moment — does NOT separate siblings: mean AUC 0.495 across
 *    the elapsed-time sweep vs 0.497 raw, i.e. chance (≈ 0.5) in both
 *    frames. The moment carries no content beyond the excitation. The term
 *    is RETAINED as the moment-proximity/recency signal it measures to be
 *    (verdict DROP recorded: the term stays in code, its content claim
 *    retires). The bank option `phaseTerm` selects the frame: 'proximity'
 *    (the raw term, the pre-experiment control), 'coRotating' (the §4.2
 *    machinery), or 'off' (the term leaves the blend and the remaining
 *    SMF/overlap weights renormalize — the PRODUCTION DEFAULT, set by the
 *    three-arm measurement at COMPACT_DEFAULTS.phaseTerm).
 *
 *   NOTE on the overlap term: the semantic signature scheme (semantic-is-a)
 *   deliberately gives SIBLINGS shared category primes, so the overlap term
 *   cannot separate siblings by construction (the H1 win / H4 cost tradeoff)
 *   — sibling discrimination rides on the SMF term alone. Nothing in this
 *   bank's pruning or recall may assume overlap-based separability.
 *
 * This is the phase-3 substrate from docs/SCALING.md: at 5,000 words the
 * full bank would hold ~160 MB of holographic patterns in a browser; the
 * compact bank holds the lean traces instead (~1.1 KB per trace SERIALIZED
 * at the 128-dim width with q8; live memory per trace is dominated by the
 * 256-prime + 256-amplitude basis arrays plus the SMF components — the SMF
 * projection matrix is lazy and never allocated inside stored traces). The
 * default capacity is deck-scale (50,000) so a bare observer over the 20k
 * vocabulary never thrashes (W10).
 */

import { SedenionMemoryField, SMF_DIMENSION } from './SedenionMemoryField';
import {
  composeOctonionPhrase,
  hilbertPolyaPrimeWeight
} from './OctonionComposition';
import { clampRange, requireFinite, safeDivide } from './numeric';
import { randomUUID } from '../common/random';

// ────────────────────────────────────────────────────────────────────────────
// Shared shapes
// ────────────────────────────────────────────────────────────────────────────

/** The fields every memory trace has, regardless of bank kind. */
export interface TraceLike {
  readonly id: string;
  readonly content: string;
  readonly smf: SedenionMemoryField;
  readonly primes: readonly number[];
  readonly amplitudes: readonly number[];
  /**
   * The stored moment's phase configuration, in radians, parallel to
   * `phasePrimes` (W1). Sparse by design: only the primes that carried
   * meaningful excitation at store time have a stored phase — the phase of
   * a quiescent oscillator is not a reading. Empty when the storing layer
   * captured no phase data (legacy traces, the full bank).
   */
  readonly phases: readonly number[];
  /** The primes whose phases `phases` holds (parallel to `phases`). */
  readonly phasePrimes: readonly number[];
  /**
   * §4.2 (co-rotating phase frame): the observer's SIMULATED time — elapsed
   * seconds of the oscillator clock — at the moment this trace was stored.
   * This is the `t` in the stored co-rotating phase θ_i = φ_i − ω_i·t.
   * Absent on legacy traces and on traces stored by callers that do not
   * observe a simulated clock.
   */
  readonly storedSimTime?: number;
  /**
   * §4.2: the natural frequency ω_i of each stored phase prime, parallel to
   * `phasePrimes`/`phases`. Absent when `storedSimTime` is absent.
   */
  readonly phaseFrequencies?: readonly number[];
  readonly createdAt: number;
  lastAccessAt: number;
  accessCount: number;
  strength: number;
  importance: number;
  consolidated: boolean;
  smfEntropy: number;
  readonly metadata: Readonly<Record<string, unknown>>;
  /** Phase 11B: Optional 8D unit Octonion composition vector (`O_1`, `32 B`). */
  readonly octonion?: Float32Array;
}

export interface RecallQuery {
  smf?: SedenionMemoryField;
  primes?: readonly number[];
  /**
   * Cue-side excitation amplitudes, index-aligned with `primes`. When the
   * query also carries `phases`, they gate the phase term on the cue side
   * exactly like the store side: a quiescent oscillator's phase is not a
   * reading (W1). Without them the cue is treated as excited, preserving
   * legacy callers that do not observe excitation.
   */
  amplitudes?: readonly number[];
  /**
   * The cue moment's phase configuration, aligned with `primes` by index
   * (W1). When present, recall adds the phase order parameter of the
   * phase-difference ensemble — how well the cue's moment phase-locks with
   * each trace's stored moment — under `phaseWeight`.
   */
  phases?: readonly number[];
  /**
   * The cue moment's Kuramoto coherence in [0, 1]. When present it gates
   * the SMF term: an incoherent moment's orientation is deweighted toward
   * half strength, a fully coherent moment keeps its full weight.
   */
  coherence?: number;
  /**
   * §4.2 (co-rotating phase frame): the observer's SIMULATED time — elapsed
   * seconds of the oscillator clock — at the cue moment. Used only when the
   * bank's phaseTerm mode is 'coRotating'; ignored otherwise (the raw
   * frame needs no clock).
   */
  simTime?: number;
  /**
   * §4.2: the natural frequency ω_i of each cue prime, index-aligned with
   * `primes`/`phases`. Used only in the 'coRotating' phaseTerm mode.
   */
  phaseFrequencies?: readonly number[];
  /** Phase 11B: Cue utterance text or precomputed 8D unit Octonion (`O_1`) for order & phrase-grouping discrimination. */
  content?: string;
  octonion?: ArrayLike<number>;
}

export interface RecallResultLike<TTrace extends TraceLike = TraceLike> {
  trace: TTrace;
  score: number;
  smfScore: number;
  /** Prime-amplitude overlap in [0, 1] (compact banks; 0 for the full bank). */
  overlapScore: number;
  /**
   * The phase order parameter of the cue-vs-stored phase-difference
   * ensemble, in [0, 1] — real in the compact bank since W1 (0 only when
   * either side carries no phase data).
   */
  holographicScore: number;
  consolidated: boolean;
}

/**
 * The persistence shape shared by both banks: the full bank's serialized
 * trace plus an optional 'compact' marker. Either bank restores either shape.
 */
export interface SerializedTraceData {
  id: string;
  content: string;
  smf: number[];
  primes: number[];
  amplitudes: number[];
  /**
   * The stored moment's phase configuration (W1): `phasePrimes` names the
   * primes, `phases` their phases in radians. Absent = legacy trace.
   */
  phasePrimes?: number[];
  phases?: number[];
  /**
   * §4.2 (co-rotating phase frame): the observer's simulated time at store
   * and the natural frequency of each stored phase prime (parallel to
   * `phasePrimes`). Absent = legacy trace.
   */
  storedSimTime?: number;
  phaseFrequencies?: number[];
  createdAt: number;
  lastAccessAt: number;
  accessCount: number;
  strength: number;
  importance: number;
  consolidated: boolean;
  smfEntropy: number;
  metadata: Record<string, unknown>;
  bank?: 'compact';
  /** When present, `smf` holds q8 fixed-point integers (dequantized on
   *  restore) instead of float components — the wide-sketch footprint lever. */
  smfEncoding?: 'q8';
  /** Max absolute component used to scale the q8 fixed-point encoding. */
  smfMax?: number;
  /** P11: grade-evidence utility extra, restored so usefulness survives. */
  utilityExtra?: number;
  /** Phase 11B: Optional 8D unit Octonion composition vector (`O_1`, 8 floats). */
  octonion?: number[];
}

/** The surface SemanticObserver and the teacher depend on. */
export interface MemoryBank {
  readonly size: number;
  readonly capacity: number;
  store(
    content: string,
    smf: SedenionMemoryField,
    primes: readonly number[],
    options?: {
      amplitudes?: readonly number[];
      phases?: readonly number[];
      /**
       * §4.2: the observer's simulated time (elapsed seconds) at store —
       * the `t` of the stored co-rotating phase θ_i = φ_i − ω_i·t. Only
       * consumed when the bank's phaseTerm mode is 'coRotating'.
       */
      simTime?: number;
      /**
       * §4.2: natural frequency ω_i per stored prime, index-aligned with
       * `primes`/`phases`. Only consumed in the 'coRotating' phaseTerm mode.
       */
      phaseFrequencies?: readonly number[];
      importance?: number;
      metadata?: Record<string, unknown>;
    }
  ): TraceLike;
  recall(query: RecallQuery, topK?: number): RecallResultLike[];
  /**
   * INSTRUMENTATION (§2 / improvements.md A.2): the FULL scored candidate
   * list for a cue, sorted descending, WITHOUT the top-K slice and WITHOUT
   * touching (reinforcing) any trace — `recall` is the decision; `recallAll`
   * is the distribution the decision was made from, so candidate-
   * distribution entropy can be read over it with no side effects. OPTIONAL:
   * the compact bank implements it; sharded banks do not (their candidate
   * sets are per-shard — read via `routeScores`).
   */
  recallAll?(query: RecallQuery): RecallResultLike[];
  /**
   * INSTRUMENTATION (§2): the prefilter candidate count a recall would score
   * for a cue — the size of the candidate set the scoring loop iterates (the
   * §3.1 figure, ~1,200 at deck scale). Pure read; does not score or touch.
   * OPTIONAL, same ownership as `recallAll`.
   */
  prefilterCandidateCount?(query: RecallQuery): number;
  get(id: string): TraceLike | undefined;
  all(): readonly TraceLike[];
  serializeTrace(traceId: string): SerializedTraceData | null;
  restoreTrace(data: SerializedTraceData): TraceLike | null;
  /**
   * Adjust a trace's strength by `amount` (positive = reinforce, negative =
   * weaken) and refresh its access bookkeeping, as if it had been practiced.
   * Returns false when the trace does not exist.
   */
  reinforce(traceId: string, amount?: number): boolean;
  /** P11: accumulate grade evidence for a trace (retrieval usefulness). */
  bumpUtility(traceId: string, amount: number): void;
  /** Phase 4A: read a trace's grade-evidence utility extra without allocating a full serialized snapshot. */
  utilityExtraOf?(traceId: string): number;
  clear(): void;
  setCapacity(capacity: number): void;
  stats(): { traceCount: number; capacity: number; consolidatedCount: number; storeCount: number; recallCount: number; prunedCount: number };
}

// ────────────────────────────────────────────────────────────────────────────
// Compact bank
// ────────────────────────────────────────────────────────────────────────────

export interface CompactTrace extends TraceLike {
  readonly pattern: null;
}

export interface CompactMemoryBankOptions {
  /** Maximum resident traces (default 50000 — deck scale, W10). */
  capacity?: number;
  /** Weight of the SMF cosine term (default 0.5). */
  smfWeight?: number;
  /** Weight of the amplitude-overlap term (default 0.5). */
  overlapWeight?: number;
  /** Weight of the phase order-parameter term (W1, default 0.15). */
  phaseWeight?: number;
  /**
   * PHASE TERM MODE (§4.2 verdict, default 'off' — the EXECUTED DROP).
   *
   *   · 'proximity'  — the raw phase order parameter in the blend at
   *     `phaseWeight` (the pre-experiment engine, bit-identical).
   *   · 'coRotating' — the co-rotating frame θ_i = φ_i − ω_i·t in the blend
   *     at `phaseWeight`; reuses the merged §4.2 machinery and needs the
   *     sim-time/frequency metadata on both sides (absent metadata is the
   *     honest 0, never a fabricated reading).
   *   · 'off'        — the phase term leaves the blend entirely and the
   *     remaining SMF/overlap weights renormalize over their sum. The raw
   *     order parameter is still REPORTED under `holographicScore` as a
   *     diagnostic (the proximity reading), but it carries no weight.
   *
   * The measured content-verdict (§4.2, recorded in the file doc block)
   * says the term cannot separate content in ANY frame; the three-arm
   * measurement that set the default is test/semantic/PhaseTermArms.test.ts
   * (deck-scale-ish) plus the production gates, recorded at
   * COMPACT_DEFAULTS.phaseTerm.
   */
  phaseTerm?: 'proximity' | 'coRotating' | 'off';
  /** Amplitude below which a prime is not indexed (default 1e-4). */
  indexThreshold?: number;
  /** Strength below which an unconsolidated trace is prunable (default 0.25). */
  pruneStrength?: number;
  /** Access count for consolidation (default 3). */
  minAccessCount?: number;
  /** Strength floor for consolidation (default 0.7). */
  minLockStrength?: number;
  /** SMF entropy ceiling for consolidation (default 0.9). */
  entropyLockThreshold?: number;
  /**
   * SKETCH CENTERING (default false — the honest control).
   *
   * Measured on the real deck: the corpus mean sketch carries ~75% of a
   * typical trace's magnitude, so unrelated traces sit at ~0.30 cosine
   * instead of ~0.08. That shared offset compresses the usable range of
   * the SMF term and starves the identity gate. With centering on, the
   * cosine is taken between (cue - mean) and (trace - mean): a READOUT
   * change only — nothing about storage or persistence changes, so
   * existing bootstrap records keep working.
   */
  centerSketches?: boolean;
  /**
   * CO-ROTATING PHASE FRAME (§4.2, default false — the honest control).
   *
   * The raw phase order parameter compares stored and cue phases directly,
   * so the ensemble is dominated by the free drift each oscillator
   * accumulates at its natural frequency ω_i over the elapsed time — a
   * moment-proximity signal, not a content signal. When this option is on,
   * the order parameter is computed over the CO-ROTATING differences
   *
   *     θ_trace − θ_cue,  with  θ_i = φ_i − ω_i·t (mod 2π),
   *
   * using each trace's stored sim time/frequencies and the cue's. Absent
   * coupling θ is time-invariant, so elapsed-time proximity drops out and
   * only the deviation produced by coupling during the moment remains.
   *
   * Requires the sim-time and frequency metadata on both sides: a trace
   * stored without them (legacy records, the full bank) scores 0 on the
   * phase term, and a cue without them disables the term — the honest
   * absence reading, exactly like a missing phase configuration. OFF is
   * bit-identical to the control: the new fields are stored but never read.
   *
   * DEPRECATED ALIAS for `phaseTerm: 'coRotating'` (the §4.2 call sites
   * and the phase-frame bench still pass this boolean). When `phaseTerm` is
   * given it wins; `true` maps to 'coRotating', `false` to the bank's
   * default phaseTerm mode (COMPACT_DEFAULTS.phaseTerm).
   */
  coRotatingPhases?: boolean;
  /**
   * Phase 11B: Weight of the 8D unit Octonion Born-rule order & phrase-grouping
   * composition term (`cos^4(theta/2)` on `S^7`, default `0` so legacy control
   * benches remain bit-identical until enabled).
   */
  octonionWeight?: number;
  /**
   * Phase 11B: Optional Hilbert-Polya prime-IDF exponent `alpha >= 0` weighting
   * prime overlap by `w(p) = ln(p) / p^alpha` (`undefined` = unweighted control).
   */
  hilbertPolyaAlpha?: number;
}

const COMPACT_DEFAULTS: Required<CompactMemoryBankOptions> = {
  // Deck-scale default: the 20k-word vocabulary plus conversations, creative
  // answers, gaps, and beliefs MUST fit without thrashing — a default of
  // 5000 against a 20k deck pruned 75% of everything a bare observer stored
  // (W10). The production config sets the same value explicitly.
  capacity: 50000,
  smfWeight: 0.5,
  overlapWeight: 0.5,
  phaseWeight: 0.15,
  // PHASE TERM MODE — the §4.2 DROP verdict, EXECUTED (default 'off').
  //
  // Measured (PhaseTermArms.test.ts, deck-scale-ish: 250 sibling pairs,
  // ~5,300 traces, capacity 50,000, 128-dim sketches): the phase order
  // parameter cannot separate content in ANY frame (co-rotating AUC 0.495
  // vs 0.497 raw — chance), and at the amplified sibling cosine where a
  // 0.15 weight CAN flip a ranking it only adds noise: recall 91.2%/90.8%
  // (proximity) and 100%/92.0% (coRotating) vs 100%/100% off, with 0 fuzz
  // false positives in every arm. The production gates (recallBenchmark,
  // semanticRecall, ciGates) are bit-identical across the three arms
  // (100.0% 30/30 · paraphrase 70% · calibration 0.113 · ASK 33%). The
  // term is RETAINED in code — 'proximity'/'coRotating' stay selectable,
  // and `holographicScore` still reports the (weightless) reading under
  // 'off' — but it is a moment-proximity/recency diagnostic, not a content
  // discriminator, and earns no weight in the production blend. Re-run
  // PhaseTermArms before re-arming it.
  phaseTerm: 'off',
  indexThreshold: 1e-4,
  pruneStrength: 0.25,
  minAccessCount: 3,
  minLockStrength: 0.7,
  entropyLockThreshold: 0.9,
  centerSketches: false,
  coRotatingPhases: false,
  octonionWeight: 0,
  hilbertPolyaAlpha: NaN
};

// ── P11 UTILITY-BASED PRUNING ───────────────────────────────────────────────
// Retrieval usefulness, not raw strength: a frequently-retrieved weak trace
// outlives a never-retrieved strong one. The score combines retrieval
// frequency (accessCount, log-scaled), recency (the strongest usefulness
// predictor), the stored importance, the retention strength (the scheduler's
// prediction), and the grade-evidence extra (graded-correct answers bump it).

const UTILITY_ACCESS_SCALE = 20;
const UTILITY_RECENCY_HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000;
const UTILITY_EXTRA_SCALE = 5;

/**
 * The retrieval-usefulness score of a trace, in [0, 1]. Pure and
 * deterministic — the prune order is `traceUtility` ascending.
 */
export function traceUtility(
  trace: Pick<TraceLike, 'accessCount' | 'importance' | 'strength' | 'lastAccessAt'>,
  now: number,
  extra = 0
): number {
  const access = Math.min(1, Math.log2(1 + trace.accessCount) / Math.log2(1 + UTILITY_ACCESS_SCALE));
  const elapsed = Math.max(0, now - trace.lastAccessAt);
  const recency = Math.pow(0.5, elapsed / UTILITY_RECENCY_HALF_LIFE_MS);
  const graded = Math.min(1, Math.max(0, extra) / UTILITY_EXTRA_SCALE);
  return (
    0.35 * access +
    0.3 * recency +
    0.2 * clampRange(trace.importance, 0, 1) +
    0.1 * clampRange(trace.strength, 0, 1) +
    0.05 * graded
  );
}

/** (v - mean) normalized to unit length; a zero result stays zero. */
function centerAndNormalize(vector: ArrayLike<number>, mean: Float64Array): Float64Array {
  const out = new Float64Array(vector.length);
  let norm = 0;
  for (let i = 0; i < vector.length; i += 1) {
    const value = vector[i] - (mean[i] ?? 0);
    out[i] = value;
    norm += value * value;
  }
  norm = Math.sqrt(norm);
  if (norm < 1e-12) return out;
  for (let i = 0; i < out.length; i += 1) out[i] /= norm;
  return out;
}

/** Cosine of two unit vectors, clamped to [0, 1]: a below-average-similarity
 *  trace is simply "not similar" — the score keeps its [0,1] semantics. */
function centeredCosine(a: Float64Array, b: Float64Array): number {
  let dot = 0;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) dot += a[i] * b[i];
  return dot < 0 ? 0 : dot > 1 ? 1 : dot;
}

/** First 256 primes mapped to bit positions 0..255 for 4x64-bit prime bitmasks (Phase 5A). */
const PRIME_TO_BIT_INDEX: ReadonlyMap<number, number> = (() => {
  const map = new Map<number, number>();
  const primes: number[] = [];
  let candidate = 2;
  while (primes.length < 256) {
    let ok = true;
    for (let i = 0; i < primes.length; i += 1) {
      const p = primes[i];
      if (p * p > candidate) break;
      if (candidate % p === 0) {
        ok = false;
        break;
      }
    }
    if (ok) {
      map.set(candidate, primes.length);
      primes.push(candidate);
    }
    candidate += candidate === 2 ? 1 : 2;
  }
  return map;
})();

/** Overflow/underflow-safe unit L2 normalization of an SMF Float64Array; null if zero. */
function buildUnitSmf(raw: Float64Array): Float64Array | null {
  const n = raw.length;
  let maxAbs = 0;
  for (let i = 0; i < n; i += 1) {
    const a = Math.abs(raw[i]);
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs === 0) return null;
  const invMax = 1 / maxAbs;
  let normSq = 0;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const scaled = raw[i] * invMax;
    out[i] = scaled;
    normSq += scaled * scaled;
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return null;
  const invNorm = 1 / norm;
  for (let i = 0; i < n; i += 1) out[i] *= invNorm;
  return out;
}

function dotUnitSmf(a: Float64Array, b: Float64Array): number {
  const n = a.length;
  let dot = 0;
  let i = 0;
  const limit = n - 3;
  for (; i < limit; i += 4) {
    dot += a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3];
  }
  for (; i < n; i += 1) dot += a[i] * b[i];
  return dot < -1 ? -1 : dot > 1 ? 1 : dot;
}

function dotUnitSmf128(cue: Float64Array, flat: Float64Array, base: number): number {
  let d0 = 0;
  let d1 = 0;
  let d2 = 0;
  let d3 = 0;
  for (let i = 0; i < 128; i += 4) {
    d0 += cue[i] * flat[base + i];
    d1 += cue[i + 1] * flat[base + i + 1];
    d2 += cue[i + 2] * flat[base + i + 2];
    d3 += cue[i + 3] * flat[base + i + 3];
  }
  const dot = (d0 + d1) + (d2 + d3);
  return dot < -1 ? -1 : dot > 1 ? 1 : dot;
}

export class CompactMemoryBank implements MemoryBank {
  private readonly traces = new Map<string, CompactTrace>();
  private readonly config: Required<CompactMemoryBankOptions>;
  private storeCounter = 0;
  private recallCounter = 0;
  private prunedCounter = 0;
  /** P11: grade-evidence extras (graded-correct answers), per trace id. */
  private readonly utilityExtras = new Map<string, number>();

  // ── Phase 5A: Contiguous SoA & 256-Prime 8x32-bit Register Bitmask Sidecar ─
  private slotCapacity = 256;
  private nextSlot = 0;
  private readonly freeSlots: number[] = [];
  private readonly traceIdToSlot = new Map<string, number>();
  private slotTraces: Array<CompactTrace | null> = new Array(256).fill(null);
  /** 8 x uint32 (256-bit) indexed-prime mask per slot (`slot * 8 .. slot * 8 + 7`), zero BigInt boxing. */
  private slotPrimeMasks = new Uint32Array(256 * 8);
  private slotNorm = new Float64Array(256);
  /** Contiguous inline <= 8 non-zero (rank, amp) storage (`255` sentinel falls back to heap arrays). */
  private slotInlineNzCount = new Uint8Array(256);
  private flatNzRanks8 = new Int16Array(256 * 8);
  private flatNzAmps8 = new Float64Array(256 * 8);
  private slotNzRanks: Array<Int16Array | null> = new Array(256).fill(null);
  private slotNzPrimes: Array<Int32Array | null> = new Array(256).fill(null);
  private slotNzAmps: Array<Float64Array | null> = new Array(256).fill(null);
  private slotUnitSmf: Array<Float64Array | null> = new Array(256).fill(null);
  /** Contiguous stride-128 flat Float64Array for production 128-dim SMF cosine scans. */
  private flatUnitSmf128 = new Float64Array(256 * 128);
  private slotHasUnit128 = new Uint8Array(256);
  private slotPhaseRanks: Array<Int16Array | null> = new Array(256).fill(null);
  private slotPhasePrimes: Array<Int32Array | null> = new Array(256).fill(null);
  private slotPhases: Array<Float64Array | null> = new Array(256).fill(null);
  private slotPhaseAmps: Array<Float64Array | null> = new Array(256).fill(null);
  private slotPhaseFreqs: Array<Float64Array | null> = new Array(256).fill(null);
  private slotHasNonStdPrime = new Uint8Array(256);
  /** Phase 11B: Contiguous stride-8 `Float32Array` (`32 B/slot`) for 8D unit Octonions. */
  private flatOctonions = new Float32Array(256 * 8);
  private slotHasOctonion = new Uint8Array(256);
  /** Integer-slot inverted postings: prime -> active slot indices (O(1) swap-remove). */
  private readonly primeSlots = new Map<number, number[]>();
  private readonly primeSlotPos = new Map<number, Map<number, number>>();
  /** Reusable zero-allocation query epoch scratch arrays. */
  private queryEpoch = 0;
  private seenSlotEpoch = new Uint32Array(256);
  private candidateScratch = new Int32Array(256);
  private readonly cueRankEpoch = new Uint32Array(256);
  private readonly cuePhaseRankEpoch = new Uint32Array(256);
  private readonly cueFreqRankEpoch = new Uint32Array(256);
  private readonly cuePhaseByRank = new Float64Array(256);
  private readonly cueAmpByRank = new Float64Array(256);
  private readonly cueFreqByRank = new Float64Array(256);

  // ── Sketch centering state (readout only) ─────────────────────────────
  /** Running sum of stored sketch vectors (null until the first store). */
  private sketchSum: Float64Array | null = null;
  private sketchCount = 0;
  /** The mean the centered cache was built against, and its trace count —
   *  the mean is a slowly-moving statistic, refreshed when the population
   *  moved by >5% (or 8 traces), which keeps the cache stable. */
  private meanSnapshot: Float64Array | null = null;
  private meanSnapshotCount = 0;
  private readonly centeredCache = new Map<string, Float64Array>();

  constructor(options: CompactMemoryBankOptions = {}) {
    this.config = {
      ...COMPACT_DEFAULTS,
      ...options,
      // The §4.2 boolean option is a deprecated alias: `coRotatingPhases:
      // true` selects the 'coRotating' frame. An explicit `phaseTerm` wins;
      // otherwise the bank keeps COMPACT_DEFAULTS.phaseTerm (the executed
      // §4.2 DROP default), and a caller passing `phaseTerm: undefined`
      // must NOT defeat it (same rule as capacity below).
      phaseTerm:
        options.phaseTerm ??
        (options.coRotatingPhases === true ? 'coRotating' : COMPACT_DEFAULTS.phaseTerm),
      // A caller passing `capacity: undefined` (the observer does when no
      // memoryCapacity is configured) must NOT defeat the default — an
      // undefined capacity would prune every new trace under utility rules.
      capacity: Math.max(1, Math.floor(options.capacity ?? COMPACT_DEFAULTS.capacity))
    };
  }

  /** Accumulate (sign +1) or remove (sign -1) a sketch from the running sum. */
  private noteSketch(smf: SedenionMemoryField, sign: 1 | -1): void {
    if (!this.config.centerSketches) return;
    const vector = smf.toArray();
    if (this.sketchSum === null) this.sketchSum = new Float64Array(vector.length);
    for (let i = 0; i < this.sketchSum.length && i < vector.length; i += 1) {
      this.sketchSum[i] += sign * vector[i];
    }
    this.sketchCount += sign;
    if (this.sketchCount < 0) this.sketchCount = 0;
  }

  /** The corpus mean sketch (null when centering is off or nothing stored).
   *  Refreshed when the population moved by >5% (or 8 traces) — the mean is
   *  a slowly-moving statistic and a stable snapshot keeps the cache warm. */
  private currentMean(): Float64Array | null {
    if (!this.config.centerSketches || this.sketchSum === null || this.sketchCount <= 0) return null;
    const drift = Math.abs(this.sketchCount - this.meanSnapshotCount);
    if (this.meanSnapshot === null || drift > Math.max(8, this.meanSnapshotCount * 0.05)) {
      const mean = new Float64Array(this.sketchSum.length);
      for (let i = 0; i < mean.length; i += 1) mean[i] = this.sketchSum[i] / this.sketchCount;
      this.meanSnapshot = mean;
      this.meanSnapshotCount = this.sketchCount;
      this.centeredCache.clear();
    }
    return this.meanSnapshot;
  }

  /** The trace's mean-centered unit sketch (cached against the current mean). */
  private centeredOf(trace: CompactTrace, mean: Float64Array): Float64Array {
    const cached = this.centeredCache.get(trace.id);
    if (cached !== undefined) return cached;
    const centered = centerAndNormalize(trace.smf.rawComponents(), mean);
    this.centeredCache.set(trace.id, centered);
    return centered;
  }

  get size(): number {
    return this.traces.size;
  }

  get capacity(): number {
    return this.config.capacity;
  }

  setCapacity(capacity: number): void {
    this.config.capacity = Math.max(1, Math.floor(capacity));
    this.pruneToCapacity();
  }

  store(
    content: string,
    smf: SedenionMemoryField,
    primes: readonly number[],
    options: {
      amplitudes?: readonly number[];
      phases?: readonly number[];
      simTime?: number;
      phaseFrequencies?: readonly number[];
      importance?: number;
      metadata?: Record<string, unknown>;
      octonion?: ArrayLike<number>;
    } = {}
  ): CompactTrace {
    const primeList = Array.from(primes);
    if (primeList.length === 0) {
      throw new Error('CompactMemoryBank.store requires at least one prime');
    }
    const amplitudes = options.amplitudes
      ? Array.from(options.amplitudes).slice(0, primeList.length).map((a) => (Number.isFinite(a) ? a : 0))
      : primeList.map(() => 1);
    while (amplitudes.length < primeList.length) amplitudes.push(1);

    // W1: keep the moment's phase configuration SPARSELY — only primes that
    // carry meaningful excitation have a phase that is a reading. The phase
    // of a quiescent oscillator is not stored (and would be noise in the
    // phase order parameter).
    const phasePrimes: number[] = [];
    const phases: number[] = [];
    // §4.2: the co-rotating frame needs each stored phase prime's natural
    // frequency, picked by the SAME index so it stays parallel to
    // `phasePrimes`. All-finite-or-absent: a partial or mismatched
    // frequency array is not a reading and is dropped whole (mirroring the
    // corrupt-phase-pair rule) — never a fabricated frame.
    let phaseFrequencies: number[] = [];
    if (options.phases !== undefined) {
      for (let i = 0; i < primeList.length; i += 1) {
        const phase = options.phases[i];
        if (phase === undefined || !Number.isFinite(phase)) continue;
        if (amplitudes[i] < this.config.indexThreshold) continue;
        phasePrimes.push(primeList[i]);
        phases.push(phase);
        const frequency = options.phaseFrequencies?.[i];
        if (frequency !== undefined) phaseFrequencies.push(frequency);
      }
      if (
        phaseFrequencies.length !== phasePrimes.length ||
        !phaseFrequencies.every((f) => Number.isFinite(f))
      ) {
        phaseFrequencies = [];
      }
    }

    const octVec =
      options.octonion !== undefined && options.octonion.length === 8
        ? Float32Array.from(options.octonion)
        : this.config.octonionWeight > 0 && content.trim().length > 0
          ? Float32Array.from(composeOctonionPhrase(content))
          : undefined;

    const now = Date.now();
    const trace: CompactTrace = {
      id: randomUUID(),
      content,
      smf: smf.clone(),
      primes: primeList,
      amplitudes,
      phases,
      phasePrimes,
      storedSimTime: options.simTime,
      phaseFrequencies,
      pattern: null,
      createdAt: now,
      lastAccessAt: now,
      accessCount: 0,
      strength: 1,
      importance: clampRange(options.importance ?? 0.5, 0, 1),
      consolidated: false,
      smfEntropy: smf.normalizedEntropy(),
      metadata: options.metadata ? { ...options.metadata } : {},
      ...(octVec !== undefined ? { octonion: octVec } : {})
    };

    this.traces.set(trace.id, trace);
    this.noteSketch(trace.smf, 1);
    this.storeCounter += 1;
    this.indexTrace(trace);
    this.pruneToCapacity();
    return trace;
  }

  /**
   * Candidate-prefiltered recall.
   *
   * Only traces whose indexed (excited) primes intersect the cue's primes
   * are scored; without a prime cue all traces are candidates. The cue with
   * no overlap anywhere yields no results rather than noise.
   */
  recall(query: RecallQuery, topK = 5): RecallResultLike<CompactTrace>[] {
    if (!query.smf && (!query.primes || query.primes.length === 0)) {
      throw new Error('CompactMemoryBank.recall requires an smf and/or primes cue');
    }
    const limit = Math.max(0, Math.floor(topK));
    if (limit === 0 || this.traces.size === 0) return [];

    this.recallCounter += 1;

    if (limit <= 64) {
      const { scored } = this.scoreCandidates(query, limit);
      for (const hit of scored) this.touch(hit.trace);
      for (const hit of scored) hit.consolidated = hit.trace.consolidated;
      return scored;
    }

    const { scored } = this.scoreCandidates(query);
    scored.sort((a, b) => b.score - a.score);
    const hits = scored.slice(0, limit);
    for (const hit of hits) this.touch(hit.trace);
    for (const hit of hits) hit.consolidated = hit.trace.consolidated;
    return hits;
  }

  /**
   * INSTRUMENTATION (§2 / improvements.md A.2): the FULL scored candidate
   * list for a cue, sorted descending by score — every prefiltered candidate
   * `recall` scores, WITHOUT the top-K slice and WITHOUT touching
   * (reinforcing) any trace. `recall` is the decision; `recallAll` is the
   * distribution the decision was made from, so candidate-distribution
   * entropy H̃ can be read over it without mutating the bank. Pure read.
   */
  recallAll(query: RecallQuery): RecallResultLike<CompactTrace>[] {
    if (!query.smf && (!query.primes || query.primes.length === 0)) {
      throw new Error('CompactMemoryBank.recallAll requires an smf and/or primes cue');
    }
    if (this.traces.size === 0) return [];

    const { scored } = this.scoreCandidates(query);
    scored.sort((a, b) => b.score - a.score);
    return scored;
  }

  /**
   * INSTRUMENTATION: the prefilter candidate count a recall would score for
   * a cue — the size of the candidate set the scoring loop iterates (the
   * §3.1 figure, ~1,200 at deck scale). Pure read; does not score or touch.
   */
  prefilterCandidateCount(query: RecallQuery): number {
    if (!query.smf && (!query.primes || query.primes.length === 0)) return 0;
    if (this.traces.size === 0) return 0;
    const epoch = this.advanceQueryEpoch();
    const cue = this.prepareCuePrimes(query.primes, epoch);
    return this.candidateSlotsFor(cue, epoch);
  }

  private advanceQueryEpoch(): number {
    this.queryEpoch = (this.queryEpoch + 1) >>> 0;
    if (this.queryEpoch === 0) {
      this.seenSlotEpoch.fill(0);
      this.cueRankEpoch.fill(0);
      this.cuePhaseRankEpoch.fill(0);
      this.cueFreqRankEpoch.fill(0);
      this.queryEpoch = 1;
    }
    return this.queryEpoch;
  }

  private prepareCuePrimes(
    rawPrimes: readonly number[] | undefined,
    epoch: number
  ): {
    uniquePrimes: number[];
    q0: number;
    q1: number;
    q2: number;
    q3: number;
    q4: number;
    q5: number;
    q6: number;
    q7: number;
    nonStdSet: Set<number> | null;
  } {
    const uniquePrimes: number[] = [];
    let q0 = 0;
    let q1 = 0;
    let q2 = 0;
    let q3 = 0;
    let q4 = 0;
    let q5 = 0;
    let q6 = 0;
    let q7 = 0;
    let nonStdSet: Set<number> | null = null;
    if (rawPrimes === undefined || rawPrimes.length === 0) {
      return { uniquePrimes, q0, q1, q2, q3, q4, q5, q6, q7, nonStdSet };
    }
    for (let i = 0; i < rawPrimes.length; i += 1) {
      const p = rawPrimes[i];
      const r = PRIME_TO_BIT_INDEX.get(p);
      if (r !== undefined) {
        if (this.cueRankEpoch[r] === epoch) continue;
        this.cueRankEpoch[r] = epoch;
        uniquePrimes.push(p);
        const bit = 1 << (r & 31);
        switch (r >> 5) {
          case 0:
            q0 |= bit;
            break;
          case 1:
            q1 |= bit;
            break;
          case 2:
            q2 |= bit;
            break;
          case 3:
            q3 |= bit;
            break;
          case 4:
            q4 |= bit;
            break;
          case 5:
            q5 |= bit;
            break;
          case 6:
            q6 |= bit;
            break;
          default:
            q7 |= bit;
            break;
        }
      } else {
        if (nonStdSet === null) nonStdSet = new Set();
        if (nonStdSet.has(p)) continue;
        nonStdSet.add(p);
        uniquePrimes.push(p);
      }
    }
    return { uniquePrimes, q0, q1, q2, q3, q4, q5, q6, q7, nonStdSet };
  }

  private candidateSlotsFor(
    cue: {
      uniquePrimes: readonly number[];
      q0: number;
      q1: number;
      q2: number;
      q3: number;
      q4: number;
      q5: number;
      q6: number;
      q7: number;
      nonStdSet: Set<number> | null;
    },
    epoch: number
  ): number {
    const out = this.candidateScratch;
    let count = 0;
    const cueLen = cue.uniquePrimes.length;
    if (cueLen === 0) {
      const limit = this.nextSlot;
      const slotTraces = this.slotTraces;
      for (let s = 0; s < limit; s += 1) {
        if (slotTraces[s] !== null) {
          out[count] = s;
          count += 1;
        }
      }
      return count;
    }

    // For broad prime cues (> 20 unique primes) with no exotic non-standard
    // primes, sweep the contiguous 8-word 256-bit Uint32Array register masks directly.
    if (cueLen > 20 && cue.nonStdSet === null) {
      const limit = this.nextSlot;
      const slotTraces = this.slotTraces;
      const masks = this.slotPrimeMasks;
      const { q0, q1, q2, q3, q4, q5, q6, q7 } = cue;
      for (let s = 0; s < limit; s += 1) {
        if (slotTraces[s] === null) continue;
        const base = s << 3;
        if (
          ((masks[base] & q0) |
            (masks[base + 1] & q1) |
            (masks[base + 2] & q2) |
            (masks[base + 3] & q3) |
            (masks[base + 4] & q4) |
            (masks[base + 5] & q5) |
            (masks[base + 6] & q6) |
            (masks[base + 7] & q7)) !==
          0
        ) {
          out[count] = s;
          count += 1;
        }
      }
      return count;
    }

    // Sparse cue fast path: integer slot postings + O(1) epoch array dedup.
    const seen = this.seenSlotEpoch;
    for (let i = 0; i < cueLen; i += 1) {
      const slots = this.primeSlots.get(cue.uniquePrimes[i]);
      if (slots === undefined) continue;
      for (let j = 0; j < slots.length; j += 1) {
        const slot = slots[j];
        if (seen[slot] !== epoch) {
          seen[slot] = epoch;
          out[count] = slot;
          count += 1;
        }
      }
    }
    return count;
  }

  /** Score every prefiltered candidate for a cue (the shared scoring loop
   *  behind `recall` and `recallAll`). When `topKLimit` (<= 64) is supplied,
   *  maintains a sorted top-K buffer directly without allocating or sorting
   *  thousands of losing candidate objects. */
  private scoreCandidates(
    query: RecallQuery,
    topKLimit?: number
  ): {
    scored: RecallResultLike<CompactTrace>[];
    prefilterCount: number;
  } {
    const epoch = this.advanceQueryEpoch();
    const cue = this.prepareCuePrimes(query.primes, epoch);
    const prefilterCount = this.candidateSlotsFor(cue, epoch);
    const candidateSlots = this.candidateScratch;

    const useSmf = query.smf !== undefined;
    const cuePrimeCount = cue.uniquePrimes.length;
    const useOverlap = cuePrimeCount > 0;
    const sqrtCueCount = useOverlap ? Math.sqrt(cuePrimeCount) : 0;

    const coRotating = this.config.phaseTerm === 'coRotating';
    const phaseOff = this.config.phaseTerm === 'off';

    let hasCuePhases = false;
    let hasNonStdPhasePrime = false;
    let cuePhasesByPrimeFallback: Map<number, number> | undefined;
    let cueAmpByPrimeFallback: Map<number, number> | undefined;
    let cueFreqByPrimeFallback: Map<number, number> | undefined;
    let hasCueFreqs = false;

    if (useOverlap && query.phases !== undefined && query.phases.length > 0 && query.primes !== undefined) {
      for (let i = 0; i < query.primes.length; i += 1) {
        const phase = query.phases[i];
        if (phase === undefined || !Number.isFinite(phase)) continue;
        const p = query.primes[i];
        const amp = query.amplitudes?.[i] ?? 1;
        const r = PRIME_TO_BIT_INDEX.get(p);
        if (r !== undefined) {
          this.cuePhaseRankEpoch[r] = epoch;
          this.cuePhaseByRank[r] = phase;
          this.cueAmpByRank[r] = amp;
          hasCuePhases = true;
        } else {
          hasNonStdPhasePrime = true;
          hasCuePhases = true;
        }
      }
      if (coRotating && query.phaseFrequencies !== undefined) {
        for (let i = 0; i < query.primes.length; i += 1) {
          const phase = query.phases[i];
          if (phase === undefined || !Number.isFinite(phase)) continue;
          const frequency = query.phaseFrequencies[i];
          if (frequency === undefined || !Number.isFinite(frequency)) continue;
          const r = PRIME_TO_BIT_INDEX.get(query.primes[i]);
          if (r !== undefined) {
            this.cueFreqRankEpoch[r] = epoch;
            this.cueFreqByRank[r] = frequency;
            hasCueFreqs = true;
          } else {
            hasCueFreqs = true;
          }
        }
      }
      if (hasNonStdPhasePrime) {
        cuePhasesByPrimeFallback = new Map();
        cueAmpByPrimeFallback = new Map();
        for (let i = 0; i < query.primes.length; i += 1) {
          const phase = query.phases[i];
          if (phase === undefined || !Number.isFinite(phase)) continue;
          cuePhasesByPrimeFallback.set(query.primes[i], phase);
          cueAmpByPrimeFallback.set(query.primes[i], query.amplitudes?.[i] ?? 1);
        }
        if (coRotating && query.phaseFrequencies !== undefined) {
          cueFreqByPrimeFallback = new Map();
          for (let i = 0; i < query.primes.length; i += 1) {
            const frequency = query.phaseFrequencies[i];
            if (frequency === undefined || !Number.isFinite(frequency)) continue;
            cueFreqByPrimeFallback.set(query.primes[i], frequency);
          }
        }
      }
    }

    const usePhase = hasCuePhases;
    const phaseTermUsable =
      usePhase &&
      !phaseOff &&
      (!coRotating ||
        (query.simTime !== undefined && Number.isFinite(query.simTime) && hasCueFreqs));

    const coherence =
      query.coherence !== undefined && Number.isFinite(query.coherence)
        ? clampRange(query.coherence, 0, 1)
        : 1;
    const smfGate = 0.5 + 0.5 * coherence;
    const smfW = useSmf ? this.config.smfWeight * smfGate : 0;
    const ovW = useOverlap ? this.config.overlapWeight : 0;
    const phW = phaseTermUsable ? this.config.phaseWeight : 0;
    const cueOct =
      this.config.octonionWeight > 0
        ? query.octonion !== undefined && query.octonion.length === 8
          ? query.octonion
          : query.content !== undefined && query.content.trim().length > 0
            ? composeOctonionPhrase(query.content)
            : null
        : null;
    let hasCueOct = false;
    let qOct0 = 0, qOct1 = 0, qOct2 = 0, qOct3 = 0, qOct4 = 0, qOct5 = 0, qOct6 = 0, qOct7 = 0;
    if (cueOct !== null) {
      const nSq =
        cueOct[0] * cueOct[0] + cueOct[1] * cueOct[1] + cueOct[2] * cueOct[2] + cueOct[3] * cueOct[3] +
        cueOct[4] * cueOct[4] + cueOct[5] * cueOct[5] + cueOct[6] * cueOct[6] + cueOct[7] * cueOct[7];
      if (nSq > 1e-24) {
        const inv = 1 / Math.sqrt(nSq);
        qOct0 = cueOct[0] * inv; qOct1 = cueOct[1] * inv; qOct2 = cueOct[2] * inv; qOct3 = cueOct[3] * inv;
        qOct4 = cueOct[4] * inv; qOct5 = cueOct[5] * inv; qOct6 = cueOct[6] * inv; qOct7 = cueOct[7] * inv;
        hasCueOct = true;
      }
    }
    const octW = hasCueOct ? this.config.octonionWeight : 0;
    const weightTotal = smfW + ovW + phW + octW;
    const useHpWeights = Number.isFinite(this.config.hilbertPolyaAlpha);
    let cueHpNorm = 0;
    let cueHpByRank: Float64Array | null = null;
    if (useOverlap && useHpWeights) {
      cueHpByRank = new Float64Array(256);
      let sumSq = 0;
      for (let i = 0; i < cue.uniquePrimes.length; i += 1) {
        const p = cue.uniquePrimes[i];
        const w = hilbertPolyaPrimeWeight(p, this.config.hilbertPolyaAlpha);
        sumSq += w * w;
        const r = PRIME_TO_BIT_INDEX.get(p);
        if (r !== undefined) cueHpByRank[r] = w;
      }
      cueHpNorm = Math.sqrt(sumSq);
    }

    const sketchMean = this.currentMean();
    const centeredCue =
      sketchMean !== null && query.smf !== undefined
        ? centerAndNormalize(query.smf.rawComponents(), sketchMean)
        : null;
    const cueUnitSmf =
      useSmf && centeredCue === null && query.smf !== undefined
        ? buildUnitSmf(query.smf.rawComponents())
        : null;
    const cueSmfWidth = query.smf?.width ?? 0;

    const threshold = this.config.indexThreshold;
    const useTopK = topKLimit !== undefined && topKLimit > 0 && topKLimit <= 64;
    const kCap = useTopK ? topKLimit! : 0;
    const topSlots = useTopK ? new Int32Array(kCap) : null;
    const topScores = useTopK ? new Float64Array(kCap) : null;
    const topSmf = useTopK ? new Float64Array(kCap) : null;
    const topOv = useTopK ? new Float64Array(kCap) : null;
    const topPh = useTopK ? new Float64Array(kCap) : null;
    let topCount = 0;
    let minTopScore = Number.NEGATIVE_INFINITY;
    const scored = useTopK ? [] : new Array<RecallResultLike<CompactTrace>>(prefilterCount);
    const cueIs128 = cueSmfWidth === 128 && cueUnitSmf !== null && centeredCue === null;
    const flat128 = this.flatUnitSmf128;
    const has128 = this.slotHasUnit128;
    const inlineNzCount = this.slotInlineNzCount;
    const flatRanks8 = this.flatNzRanks8;
    const flatAmps8 = this.flatNzAmps8;
    const slotNorm = this.slotNorm;
    const cueRankEpoch = this.cueRankEpoch;
    const cueNoNonStd = cue.nonStdSet === null;
    const invWeightTotal = weightTotal !== 0 ? 1 / weightTotal : 0;

    for (let c = 0; c < prefilterCount; c += 1) {
      const slot = candidateSlots[c];

      // 1. Amplitude Overlap Score first (inline flat arrays, 0 heap pointer chases)
      let overlapScore = 0;
      if (useOverlap) {
        const tNorm = slotNorm[slot];
        if (tNorm > 0) {
          if (cueHpByRank !== null && cueHpNorm > 0) {
            let hpDot = 0;
            let tHpNormSq = 0;
            const inlineLen = inlineNzCount[slot];
            if (inlineLen <= 8) {
              const base8 = slot << 3;
              for (let k = 0; k < inlineLen; k += 1) {
                const r = flatRanks8[base8 + k];
                const a = flatAmps8[base8 + k];
                const p = this.slotTraces[slot]!.primes[k] ?? 2;
                const tw = a * hilbertPolyaPrimeWeight(p, this.config.hilbertPolyaAlpha);
                tHpNormSq += tw * tw;
                if (cueRankEpoch[r] === epoch) hpDot += tw * cueHpByRank[r];
              }
            } else {
              const nzRanks = this.slotNzRanks[slot]!;
              const nzPrimes = this.slotNzPrimes[slot]!;
              const nzAmps = this.slotNzAmps[slot]!;
              for (let k = 0; k < nzRanks.length; k += 1) {
                const r = nzRanks[k];
                const p = nzPrimes[k];
                const tw = nzAmps[k] * hilbertPolyaPrimeWeight(p, this.config.hilbertPolyaAlpha);
                tHpNormSq += tw * tw;
                if (r >= 0 && cueRankEpoch[r] === epoch) {
                  hpDot += tw * cueHpByRank[r];
                } else if (r < 0 && cue.nonStdSet !== null && cue.nonStdSet.has(p)) {
                  hpDot += tw * hilbertPolyaPrimeWeight(p, this.config.hilbertPolyaAlpha);
                }
              }
            }
            const denom = cueHpNorm * Math.sqrt(tHpNormSq);
            const ov = denom > 0 ? hpDot / denom : 0;
            overlapScore = ov > 1 ? 1 : ov;
          } else {
            let dot = 0;
            const inlineLen = inlineNzCount[slot];
            if (inlineLen <= 8) {
              const base8 = slot << 3;
              for (let k = 0; k < inlineLen; k += 1) {
                if (cueRankEpoch[flatRanks8[base8 + k]] === epoch) {
                  dot += flatAmps8[base8 + k];
                }
              }
            } else {
              const nzRanks = this.slotNzRanks[slot]!;
              const nzAmps = this.slotNzAmps[slot]!;
              if (cueNoNonStd && this.slotHasNonStdPrime[slot] === 0) {
                for (let k = 0; k < nzRanks.length; k += 1) {
                  if (cueRankEpoch[nzRanks[k]] === epoch) {
                    dot += nzAmps[k];
                  }
                }
              } else {
                const nzPrimes = this.slotNzPrimes[slot]!;
                for (let k = 0; k < nzRanks.length; k += 1) {
                  const r = nzRanks[k];
                  if (r >= 0) {
                    if (cueRankEpoch[r] === epoch) dot += nzAmps[k];
                  } else if (cue.nonStdSet !== null && cue.nonStdSet.has(nzPrimes[k])) {
                    dot += nzAmps[k];
                  }
                }
              }
            }
            const ov = dot / (sqrtCueCount * tNorm);
            overlapScore = ov > 1 ? 1 : ov;
          }
        }
      }

      // Exact branch-and-bound prune BEFORE 128-float SMF dot product (smfScore <= 1, octScore <= 1, phaseScore <= 1):
      if (useTopK && topCount === kCap && weightTotal > 0) {
        if ((smfW + octW + phW + ovW * overlapScore) * invWeightTotal + 1e-12 <= minTopScore) continue;
      }

      // 2. SMF Cosine Score (contiguous stride-128 Float64Array fast path)
      let smfScore = 0;
      if (useSmf && query.smf !== undefined) {
        if (cueIs128 && has128[slot] === 1) {
          smfScore = dotUnitSmf128(cueUnitSmf!, flat128, slot << 7);
        } else if (centeredCue !== null) {
          const trace = this.slotTraces[slot]!;
          smfScore = centeredCosine(centeredCue, this.centeredOf(trace, sketchMean!));
        } else if (cueUnitSmf !== null) {
          const tUnit = this.slotUnitSmf[slot];
          if (tUnit !== null) {
            smfScore =
              tUnit.length === cueSmfWidth
                ? dotUnitSmf(cueUnitSmf, tUnit)
                : query.smf.coherenceWith(this.slotTraces[slot]!.smf);
          }
        }
      }

      // Exact branch-and-bound prune AFTER SMF dot product (octScore <= 1, phaseScore <= 1):
      if (useTopK && topCount === kCap && weightTotal > 0) {
        const fastUpper = (smfW * smfScore + ovW * overlapScore + octW + phW) * invWeightTotal;
        if (fastUpper + 1e-12 <= minTopScore) continue;
      }

      // 2b. Phase 11B: 8D Unit Octonion Born-Rule Order & Constituency Score (`cos^4(theta/2)`)
      // Both `qOct0..7` and `flatOctonions[slot*8..+7]` are pre-normalized to unit length on `S^7`.
      let octScore = 0;
      if (octW > 0 && this.slotHasOctonion[slot] === 1) {
        const octBase = slot << 3;
        const flatOct = this.flatOctonions;
        let oCos =
          qOct0 * flatOct[octBase] +
          qOct1 * flatOct[octBase + 1] +
          qOct2 * flatOct[octBase + 2] +
          qOct3 * flatOct[octBase + 3] +
          qOct4 * flatOct[octBase + 4] +
          qOct5 * flatOct[octBase + 5] +
          qOct6 * flatOct[octBase + 6] +
          qOct7 * flatOct[octBase + 7];
        if (oCos > 1) oCos = 1;
        else if (oCos < -1) oCos = -1;
        const half = 0.5 * (1 + oCos);
        octScore = half * half;
      }

      // Exact branch-and-bound prune BEFORE trig phase loop (`phaseScore <= 1`, or `phW === 0` diagnostic):
      if (useTopK && topCount === kCap && weightTotal > 0) {
        const prePhaseUpper = (smfW * smfScore + ovW * overlapScore + octW * octScore + phW) * invWeightTotal;
        if (prePhaseUpper + 1e-12 <= minTopScore) continue;
      }

      // 3. Phase Order Parameter (holographicScore) over precomputed sparse arrays
      let phaseScore = 0;
      if (usePhase) {
        const pRanks = this.slotPhaseRanks[slot];
        if (pRanks !== null && pRanks.length > 0) {
          if (!hasNonStdPhasePrime && this.slotHasNonStdPrime[slot] === 0) {
            const pVals = this.slotPhases[slot]!;
            const pAmps = this.slotPhaseAmps[slot]!;
            if (coRotating) {
              if (phaseTermUsable) {
                const traceSimTime = this.slotTraces[slot]!.storedSimTime;
                const pFreqs = this.slotPhaseFreqs[slot];
                if (traceSimTime !== undefined && Number.isFinite(traceSimTime) && pFreqs !== null) {
                  const cueSimTime = query.simTime!;
                  let sx = 0;
                  let sy = 0;
                  let weightSum = 0;
                  for (let k = 0; k < pRanks.length; k += 1) {
                    const r = pRanks[k];
                    if (this.cuePhaseRankEpoch[r] !== epoch || this.cueFreqRankEpoch[r] !== epoch) continue;
                    if (this.cueAmpByRank[r] < threshold) continue;
                    const weight = pAmps[k];
                    if (weight < threshold) continue;
                    const tFreq = pFreqs[k];
                    if (!Number.isFinite(tFreq)) continue;
                    const delta = (pVals[k] - tFreq * traceSimTime) - (this.cuePhaseByRank[r] - this.cueFreqByRank[r] * cueSimTime);
                    sx += weight * Math.cos(delta);
                    sy += weight * Math.sin(delta);
                    weightSum += weight;
                  }
                  if (weightSum > 0) {
                    const op = Math.hypot(sx, sy) / weightSum;
                    phaseScore = op > 1 ? 1 : op;
                  }
                }
              }
            } else {
              let sx = 0;
              let sy = 0;
              let weightSum = 0;
              for (let k = 0; k < pRanks.length; k += 1) {
                const r = pRanks[k];
                if (this.cuePhaseRankEpoch[r] !== epoch) continue;
                if (this.cueAmpByRank[r] < threshold) continue;
                const weight = pAmps[k];
                if (weight < threshold) continue;
                const delta = pVals[k] - this.cuePhaseByRank[r];
                sx += weight * Math.cos(delta);
                sy += weight * Math.sin(delta);
                weightSum += weight;
              }
              if (weightSum > 0) {
                const op = Math.hypot(sx, sy) / weightSum;
                phaseScore = op > 1 ? 1 : op;
              }
            }
          } else {
            phaseScore = this.scorePhaseNonStdFallback(
              this.slotTraces[slot]!,
              query,
              coRotating,
              phaseTermUsable,
              cuePhasesByPrimeFallback,
              cueAmpByPrimeFallback,
              cueFreqByPrimeFallback
            );
          }
        }
      }

      const weighted = smfW * smfScore + ovW * overlapScore + phW * phaseScore + octW * octScore;
      const finalScore = requireFinite(safeDivide(weighted, weightTotal, 0), 'compact-recall.score');

      if (useTopK) {
        if (topCount < kCap || finalScore > minTopScore) {
          let pos = topCount < kCap ? topCount : kCap - 1;
          if (topCount < kCap) topCount += 1;
          while (pos > 0 && finalScore > topScores![pos - 1]) {
            topScores![pos] = topScores![pos - 1];
            topSlots![pos] = topSlots![pos - 1];
            topSmf![pos] = topSmf![pos - 1];
            topOv![pos] = topOv![pos - 1];
            topPh![pos] = topPh![pos - 1];
            pos -= 1;
          }
          topScores![pos] = finalScore;
          topSlots![pos] = slot;
          topSmf![pos] = smfScore;
          topOv![pos] = overlapScore;
          topPh![pos] = phaseScore;
          minTopScore = topScores![topCount - 1];
        }
      } else {
        const trace = this.slotTraces[slot]!;
        scored[c] = {
          trace,
          score: finalScore,
          smfScore,
          overlapScore,
          holographicScore: phaseScore,
          consolidated: trace.consolidated
        };
      }
    }

    if (useTopK) {
      const topOut = new Array<RecallResultLike<CompactTrace>>(topCount);
      for (let i = 0; i < topCount; i += 1) {
        const trace = this.slotTraces[topSlots![i]]!;
        topOut[i] = {
          trace,
          score: topScores![i],
          smfScore: topSmf![i],
          overlapScore: topOv![i],
          holographicScore: topPh![i],
          consolidated: trace.consolidated
        };
      }
      return { scored: topOut, prefilterCount };
    }

    return { scored, prefilterCount };
  }

  private scorePhaseNonStdFallback(
    trace: CompactTrace,
    query: RecallQuery,
    coRotating: boolean,
    phaseTermUsable: boolean,
    cuePhasesIn?: Map<number, number>,
    cueAmpsIn?: Map<number, number>,
    cueFreqsIn?: Map<number, number>
  ): number {
    let cuePhasesByPrime = cuePhasesIn;
    let cueAmpByPrime = cueAmpsIn;
    if (cuePhasesByPrime === undefined || cueAmpByPrime === undefined) {
      cuePhasesByPrime = new Map();
      cueAmpByPrime = new Map();
      const primes = query.primes ?? [];
      const phases = query.phases ?? [];
      for (let i = 0; i < primes.length; i += 1) {
        const ph = phases[i];
        if (ph === undefined || !Number.isFinite(ph)) continue;
        cuePhasesByPrime.set(primes[i], ph);
        cueAmpByPrime.set(primes[i], query.amplitudes?.[i] ?? 1);
      }
    }
    const traceAmpByPrime = new Map<number, number>();
    for (let i = 0; i < trace.primes.length; i += 1) {
      traceAmpByPrime.set(trace.primes[i], trace.amplitudes[i]);
    }
    const tracePhaseByPrime = new Map<number, number>();
    for (let i = 0; i < trace.phasePrimes.length; i += 1) {
      tracePhaseByPrime.set(trace.phasePrimes[i], trace.phases[i]);
    }
    if (coRotating) {
      if (!phaseTermUsable) return 0;
      let cueFreqByPrime = cueFreqsIn;
      if (cueFreqByPrime === undefined) {
        cueFreqByPrime = new Map();
        const primes = query.primes ?? [];
        const freqs = query.phaseFrequencies ?? [];
        for (let i = 0; i < primes.length; i += 1) {
          const f = freqs[i];
          if (f !== undefined && Number.isFinite(f)) cueFreqByPrime.set(primes[i], f);
        }
      }
      const traceFreqByPrime = new Map<number, number>();
      const freqs = trace.phaseFrequencies;
      if (freqs !== undefined) {
        for (let i = 0; i < trace.phasePrimes.length && i < freqs.length; i += 1) {
          if (Number.isFinite(freqs[i])) traceFreqByPrime.set(trace.phasePrimes[i], freqs[i]);
        }
      }
      return this.phaseOrderParameterCoRotating(
        cuePhasesByPrime,
        cueAmpByPrime,
        cueFreqByPrime,
        query.simTime!,
        tracePhaseByPrime,
        traceAmpByPrime,
        traceFreqByPrime,
        trace.storedSimTime
      );
    }
    return this.phaseOrderParameter(cuePhasesByPrime, cueAmpByPrime, tracePhaseByPrime, traceAmpByPrime);
  }

  get(id: string): CompactTrace | undefined {
    return this.traces.get(id);
  }

  reinforce(traceId: string, amount = 0.1): boolean {
    const trace = this.traces.get(traceId);
    if (!trace) return false;
    trace.strength = clampRange(trace.strength + amount, 0, 1);
    trace.lastAccessAt = Date.now();
    trace.smfEntropy = trace.smf.normalizedEntropy();
    return true;
  }

  all(): readonly CompactTrace[] {
    return [...this.traces.values()];
  }

  serializeTrace(traceId: string): SerializedTraceData | null {
    const trace = this.traces.get(traceId);
    if (!trace) return null;
    const { q, maxAbs } = SedenionMemoryField.toCompact(trace.smf.toArray());
    return {
      id: trace.id,
      content: trace.content,
      smf: q,
      primes: [...trace.primes],
      amplitudes: [...trace.amplitudes],
      phasePrimes: trace.phasePrimes.length > 0 ? [...trace.phasePrimes] : undefined,
      phases: trace.phases.length > 0 ? [...trace.phases] : undefined,
      // §4.2: the co-rotating frame metadata survives the round trip only
      // when it is complete — a stored clock without a parallel frequency
      // array (or vice versa) is not a reading and stays absent on the wire.
      storedSimTime:
        trace.storedSimTime !== undefined &&
        trace.phaseFrequencies !== undefined &&
        trace.phaseFrequencies.length === trace.phasePrimes.length
          ? trace.storedSimTime
          : undefined,
      phaseFrequencies:
        trace.storedSimTime !== undefined &&
        trace.phaseFrequencies !== undefined &&
        trace.phaseFrequencies.length === trace.phasePrimes.length
          ? [...trace.phaseFrequencies]
          : undefined,
      createdAt: trace.createdAt,
      lastAccessAt: trace.lastAccessAt,
      accessCount: trace.accessCount,
      strength: trace.strength,
      importance: trace.importance,
      consolidated: trace.consolidated,
      smfEntropy: trace.smfEntropy,
      metadata: { ...trace.metadata },
      bank: 'compact',
      smfEncoding: 'q8',
      smfMax: maxAbs,
      utilityExtra: this.utilityExtras.get(trace.id) ?? undefined,
      ...(trace.octonion !== undefined ? { octonion: Array.from(trace.octonion) } : {})
    };
  }

  restoreTrace(data: SerializedTraceData): CompactTrace | null {
    const snapshot = data as {
      id?: string; content?: string; smf?: number[]; primes?: number[];
      amplitudes?: number[]; phasePrimes?: number[]; phases?: number[];
      storedSimTime?: number; phaseFrequencies?: number[];
      createdAt?: number; lastAccessAt?: number;
      accessCount?: number; strength?: number; importance?: number;
      consolidated?: boolean; smfEntropy?: number; metadata?: Record<string, unknown>;
      smfEncoding?: 'q8'; smfMax?: number; utilityExtra?: number; octonion?: number[];
    } | null;
    if (snapshot === null || typeof snapshot !== 'object' || typeof snapshot.id !== 'string') return null;
    if (this.traces.has(snapshot.id)) return null;

    const primeList = Array.from(snapshot.primes ?? []);
    if (primeList.length === 0) return null;
    // Amplitudes must be finite: a NaN amplitude would leak NaN overlap and
    // phase scores to every consumer (NaN² → NaN norms, and NaN passes the
    // index-threshold guard). Non-finite entries are sanitized to 0 — the
    // prime then simply carries no excitation, mirroring the phase-pair rule.
    const amplitudes = Array.from(snapshot.amplitudes ?? []).map((a) =>
      Number.isFinite(a) ? a : 0
    );
    while (amplitudes.length < primeList.length) amplitudes.push(1);
    // W1: the stored phase configuration restores when present; a partial
    // or mismatched pair is dropped (a corrupt phase pair would poison the
    // order parameter, and 0 is the honest absence reading).
    const phasePrimes = Array.isArray(snapshot.phasePrimes) ? Array.from(snapshot.phasePrimes) : [];
    const phases = Array.isArray(snapshot.phases) ? Array.from(snapshot.phases) : [];
    const phasePairValid =
      phasePrimes.length === phases.length &&
      phases.every((phase) => Number.isFinite(phase));
    // §4.2: the co-rotating frame restores only as a complete, parallel
    // triple (phases, frequencies, clock) — a partial record is not a
    // reading and stays absent, mirroring the phase-pair rule.
    const storedSimTime = Number.isFinite(snapshot.storedSimTime) ? snapshot.storedSimTime! : undefined;
    const phaseFrequencies = Array.isArray(snapshot.phaseFrequencies)
      ? Array.from(snapshot.phaseFrequencies)
      : [];
    const frameValid =
      storedSimTime !== undefined &&
      phasePairValid &&
      phaseFrequencies.length === phasePrimes.length &&
      phaseFrequencies.every((f) => Number.isFinite(f));

    const smfValues =
      snapshot.smfEncoding === 'q8'
        ? SedenionMemoryField.fromCompact(snapshot.smf ?? [], snapshot.smfMax ?? 0)
        : snapshot.smf ?? new Array(SMF_DIMENSION).fill(0);

    const createdAt = Number.isFinite(snapshot.createdAt) ? snapshot.createdAt! : Date.now();
    const trace: CompactTrace = {
      id: snapshot.id,
      content: snapshot.content ?? '',
      smf: SedenionMemoryField.fromArray(smfValues),
      primes: primeList,
      amplitudes,
      phases: phasePairValid ? phases : [],
      phasePrimes: phasePairValid ? phasePrimes : [],
      storedSimTime: frameValid ? storedSimTime : undefined,
      phaseFrequencies: frameValid ? phaseFrequencies : undefined,
      pattern: null,
      createdAt,
      // lastAccessAt drives the retention/utility math: a non-finite value
      // would make `Date.now() - lastAccessAt` NaN and poison every sort.
      lastAccessAt: Number.isFinite(snapshot.lastAccessAt) ? snapshot.lastAccessAt! : createdAt,
      accessCount: Math.max(0, Number.isFinite(snapshot.accessCount) ? snapshot.accessCount! : 0),
      strength: clampRange(Number.isFinite(snapshot.strength) ? snapshot.strength! : 1, 0, 1),
      importance: clampRange(Number.isFinite(snapshot.importance) ? snapshot.importance! : 0.5, 0, 1),
      consolidated: snapshot.consolidated ?? false,
      smfEntropy: Number.isFinite(snapshot.smfEntropy) ? snapshot.smfEntropy! : 0,
      metadata: snapshot.metadata ? { ...snapshot.metadata } : {},
      ...(Array.isArray(snapshot.octonion) && snapshot.octonion.length === 8
        ? { octonion: Float32Array.from(snapshot.octonion) }
        : this.config.octonionWeight > 0 && (snapshot.content ?? '').trim().length > 0
          ? { octonion: Float32Array.from(composeOctonionPhrase(snapshot.content ?? '')) }
          : {})
    };
    this.traces.set(trace.id, trace);
    this.noteSketch(trace.smf, 1);
    this.storeCounter += 1;
    this.indexTrace(trace);
    // P11: the grade-evidence extra survives reloads.
    if (typeof snapshot.utilityExtra === 'number' && snapshot.utilityExtra > 0) {
      this.utilityExtras.set(trace.id, snapshot.utilityExtra);
    }
    return trace;
  }

  clear(): void {
    this.traces.clear();
    this.utilityExtras.clear();
    this.nextSlot = 0;
    this.freeSlots.length = 0;
    this.traceIdToSlot.clear();
    this.slotTraces.fill(null);
    this.slotPrimeMasks.fill(0);
    this.slotNorm.fill(0);
    this.slotInlineNzCount.fill(0);
    this.flatNzRanks8.fill(0);
    this.flatNzAmps8.fill(0);
    this.slotNzRanks.fill(null);
    this.slotNzPrimes.fill(null);
    this.slotNzAmps.fill(null);
    this.slotUnitSmf.fill(null);
    this.flatUnitSmf128.fill(0);
    this.slotHasUnit128.fill(0);
    this.flatOctonions.fill(0);
    this.slotHasOctonion.fill(0);
    this.slotPhaseRanks.fill(null);
    this.slotPhasePrimes.fill(null);
    this.slotPhases.fill(null);
    this.slotPhaseAmps.fill(null);
    this.slotPhaseFreqs.fill(null);
    this.slotHasNonStdPrime.fill(0);
    this.primeSlots.clear();
    this.primeSlotPos.clear();
    this.seenSlotEpoch.fill(0);
    this.candidateScratch.fill(0);
    this.sketchSum = null;
    this.sketchCount = 0;
    this.meanSnapshot = null;
    this.meanSnapshotCount = 0;
    this.centeredCache.clear();
  }

  /** Decay every unconsolidated trace's strength. Consolidated traces persist. */
  decay(rate = 0.02): void {
    const factor = 1 - clampRange(rate, 0, 1);
    for (const trace of this.traces.values()) {
      if (trace.consolidated) continue;
      trace.strength = clampRange(trace.strength * factor, 0, 1);
    }
  }

  /** Trim to capacity: least USEFUL traces first (P11). Retrieval usefulness
   *  replaces raw strength — a frequently-retrieved weak trace outlives a
   *  never-retrieved strong one. Consolidated traces are exempt until every
   *  unconsolidated trace is gone (capacity is the only forcing condition). */
  prune(): number {
    const before = this.traces.size;
    if (before <= this.config.capacity) return 0;
    const now = Date.now();
    const byUtility = (trace: CompactTrace): number =>
      traceUtility(trace, now, this.utilityExtras.get(trace.id) ?? 0);
    let removed = 0;

    // Pass 1: unconsolidated traces, least useful first.
    const unconsolidated = [...this.traces.values()]
      .filter((trace) => !trace.consolidated)
      .sort((a, b) => byUtility(a) - byUtility(b) || a.lastAccessAt - b.lastAccessAt);
    for (const trace of unconsolidated) {
      if (this.traces.size <= this.config.capacity) break;
      this.removeTrace(trace.id);
      removed += 1;
    }

    // Pass 2 (only when STILL over capacity): consolidated traces, least
    // useful first — a consolidation lock is a floor, not an immortality.
    if (this.traces.size > this.config.capacity) {
      const consolidated = [...this.traces.values()]
        .filter((trace) => trace.consolidated)
        .sort((a, b) => byUtility(a) - byUtility(b) || a.lastAccessAt - b.lastAccessAt);
      for (const trace of consolidated) {
        if (this.traces.size <= this.config.capacity) break;
        this.removeTrace(trace.id);
        removed += 1;
      }
    }

    this.prunedCounter += removed;
    return removed;
  }

  /** P11: accumulate grade evidence for a trace (graded-correct answers make
   *  it more useful to keep, whatever its raw strength says). */
  bumpUtility(traceId: string, amount: number): void {
    if (!this.traces.has(traceId)) return;
    const current = this.utilityExtras.get(traceId) ?? 0;
    this.utilityExtras.set(traceId, Math.max(0, current + amount));
  }

  utilityExtraOf(traceId: string): number {
    return this.utilityExtras.get(traceId) ?? 0;
  }

  stats(): {
    traceCount: number;
    capacity: number;
    consolidatedCount: number;
    storeCount: number;
    recallCount: number;
    prunedCount: number;
  } {
    return {
      traceCount: this.traces.size,
      capacity: this.config.capacity,
      consolidatedCount: [...this.traces.values()].filter((t) => t.consolidated).length,
      storeCount: this.storeCounter,
      recallCount: this.recallCounter,
      prunedCount: this.prunedCounter
    };
  }

  // ── internals (Phase 5A SoA + 256-bit Bitmask Management) ────────────────

  private allocateSlot(): number {
    if (this.freeSlots.length > 0) {
      return this.freeSlots.pop()!;
    }
    if (this.nextSlot >= this.slotCapacity) {
      const nextCap = this.slotCapacity * 2;
      const masks = new Uint32Array(nextCap * 8);
      masks.set(this.slotPrimeMasks);
      this.slotPrimeMasks = masks;

      const norms = new Float64Array(nextCap);
      norms.set(this.slotNorm);
      this.slotNorm = norms;

      const inlineCnt = new Uint8Array(nextCap);
      inlineCnt.set(this.slotInlineNzCount);
      this.slotInlineNzCount = inlineCnt;

      const ranks8 = new Int16Array(nextCap * 8);
      ranks8.set(this.flatNzRanks8);
      this.flatNzRanks8 = ranks8;

      const amps8 = new Float64Array(nextCap * 8);
      amps8.set(this.flatNzAmps8);
      this.flatNzAmps8 = amps8;

      const nonStd = new Uint8Array(nextCap);
      nonStd.set(this.slotHasNonStdPrime);
      this.slotHasNonStdPrime = nonStd;

      const seen = new Uint32Array(nextCap);
      seen.set(this.seenSlotEpoch);
      this.seenSlotEpoch = seen;

      this.candidateScratch = new Int32Array(nextCap);

      const flat128 = new Float64Array(nextCap * 128);
      flat128.set(this.flatUnitSmf128);
      this.flatUnitSmf128 = flat128;

      const has128 = new Uint8Array(nextCap);
      has128.set(this.slotHasUnit128);
      this.slotHasUnit128 = has128;

      const flatOct = new Float32Array(nextCap * 8);
      flatOct.set(this.flatOctonions);
      this.flatOctonions = flatOct;

      const hasOct = new Uint8Array(nextCap);
      hasOct.set(this.slotHasOctonion);
      this.slotHasOctonion = hasOct;

      const growArr = <T>(arr: Array<T | null>): void => {
        arr.length = nextCap;
        arr.fill(null, this.slotCapacity, nextCap);
      };
      growArr(this.slotTraces);
      growArr(this.slotNzRanks);
      growArr(this.slotNzPrimes);
      growArr(this.slotNzAmps);
      growArr(this.slotUnitSmf);
      growArr(this.slotPhaseRanks);
      growArr(this.slotPhasePrimes);
      growArr(this.slotPhases);
      growArr(this.slotPhaseAmps);
      growArr(this.slotPhaseFreqs);

      this.slotCapacity = nextCap;
    }
    const slot = this.nextSlot;
    this.nextSlot += 1;
    return slot;
  }

  private indexTrace(trace: CompactTrace): void {
    const slot = this.allocateSlot();
    this.traceIdToSlot.set(trace.id, slot);
    this.slotTraces[slot] = trace;
    const unitSmf = buildUnitSmf(trace.smf.rawComponents());
    this.slotUnitSmf[slot] = unitSmf;
    if (unitSmf !== null && unitSmf.length === 128) {
      this.flatUnitSmf128.set(unitSmf, slot << 7);
      this.slotHasUnit128[slot] = 1;
    } else {
      this.slotHasUnit128[slot] = 0;
    }
    if (trace.octonion !== undefined && trace.octonion.length === 8) {
      const oct = trace.octonion;
      const nSq =
        oct[0] * oct[0] + oct[1] * oct[1] + oct[2] * oct[2] + oct[3] * oct[3] +
        oct[4] * oct[4] + oct[5] * oct[5] + oct[6] * oct[6] + oct[7] * oct[7];
      if (nSq > 1e-24) {
        const inv = 1 / Math.sqrt(nSq);
        const octBase = slot << 3;
        for (let k = 0; k < 8; k += 1) this.flatOctonions[octBase + k] = oct[k] * inv;
        this.slotHasOctonion[slot] = 1;
      } else {
        this.slotHasOctonion[slot] = 0;
      }
    } else {
      this.slotHasOctonion[slot] = 0;
    }

    let normSq = 0;
    const dedupAmp = new Map<number, number>();
    for (let i = 0; i < trace.primes.length; i += 1) {
      const amp = trace.amplitudes[i];
      normSq += amp * amp;
      dedupAmp.set(trace.primes[i], amp);
    }
    this.slotNorm[slot] = Math.sqrt(normSq);

    const nzPrimesList: number[] = [];
    const nzRanksList: number[] = [];
    const nzAmpsList: number[] = [];
    let m0 = 0;
    let m1 = 0;
    let m2 = 0;
    let m3 = 0;
    let m4 = 0;
    let m5 = 0;
    let m6 = 0;
    let m7 = 0;
    let hasNonStd = 0;
    const threshold = this.config.indexThreshold;

    for (const [prime, amp] of dedupAmp) {
      const r = PRIME_TO_BIT_INDEX.get(prime);
      if (r === undefined) hasNonStd = 1;
      if (amp !== 0) {
        nzPrimesList.push(prime);
        nzRanksList.push(r ?? -1);
        nzAmpsList.push(amp);
      }
      if (amp >= threshold) {
        if (r !== undefined) {
          const bit = 1 << (r & 31);
          switch (r >> 5) {
            case 0:
              m0 |= bit;
              break;
            case 1:
              m1 |= bit;
              break;
            case 2:
              m2 |= bit;
              break;
            case 3:
              m3 |= bit;
              break;
            case 4:
              m4 |= bit;
              break;
            case 5:
              m5 |= bit;
              break;
            case 6:
              m6 |= bit;
              break;
            default:
              m7 |= bit;
              break;
          }
        }
        let slots = this.primeSlots.get(prime);
        let posMap = this.primeSlotPos.get(prime);
        if (slots === undefined || posMap === undefined) {
          slots = [];
          posMap = new Map();
          this.primeSlots.set(prime, slots);
          this.primeSlotPos.set(prime, posMap);
        }
        posMap.set(slot, slots.length);
        slots.push(slot);
      }
    }

    const maskBase = slot << 3;
    this.slotPrimeMasks[maskBase] = m0;
    this.slotPrimeMasks[maskBase + 1] = m1;
    this.slotPrimeMasks[maskBase + 2] = m2;
    this.slotPrimeMasks[maskBase + 3] = m3;
    this.slotPrimeMasks[maskBase + 4] = m4;
    this.slotPrimeMasks[maskBase + 5] = m5;
    this.slotPrimeMasks[maskBase + 6] = m6;
    this.slotPrimeMasks[maskBase + 7] = m7;

    if (hasNonStd === 0 && nzRanksList.length <= 8) {
      this.slotInlineNzCount[slot] = nzRanksList.length;
      const base8 = slot << 3;
      for (let k = 0; k < nzRanksList.length; k += 1) {
        this.flatNzRanks8[base8 + k] = nzRanksList[k];
        this.flatNzAmps8[base8 + k] = nzAmpsList[k];
      }
      this.slotNzRanks[slot] = null;
      this.slotNzPrimes[slot] = null;
      this.slotNzAmps[slot] = null;
    } else {
      this.slotInlineNzCount[slot] = 255;
      this.slotNzRanks[slot] = Int16Array.from(nzRanksList);
      this.slotNzPrimes[slot] = Int32Array.from(nzPrimesList);
      this.slotNzAmps[slot] = Float64Array.from(nzAmpsList);
    }

    if (trace.phasePrimes.length > 0) {
      const dedupPhase = new Map<number, { phase: number; freq: number }>();
      const freqs = trace.phaseFrequencies;
      for (let i = 0; i < trace.phasePrimes.length; i += 1) {
        const p = trace.phasePrimes[i];
        const f = freqs !== undefined && i < freqs.length && Number.isFinite(freqs[i]) ? freqs[i] : NaN;
        dedupPhase.set(p, { phase: trace.phases[i], freq: f });
      }
      const pCount = dedupPhase.size;
      const pRanks = new Int16Array(pCount);
      const pPrimes = new Int32Array(pCount);
      const pVals = new Float64Array(pCount);
      const pAmps = new Float64Array(pCount);
      const pFreqs = freqs !== undefined ? new Float64Array(pCount) : null;
      let idx = 0;
      for (const [p, entry] of dedupPhase) {
        const r = PRIME_TO_BIT_INDEX.get(p);
        if (r === undefined) hasNonStd = 1;
        pRanks[idx] = r ?? -1;
        pPrimes[idx] = p;
        pVals[idx] = entry.phase;
        pAmps[idx] = dedupAmp.get(p) ?? 0;
        if (pFreqs !== null) pFreqs[idx] = entry.freq;
        idx += 1;
      }
      this.slotPhaseRanks[slot] = pRanks;
      this.slotPhasePrimes[slot] = pPrimes;
      this.slotPhases[slot] = pVals;
      this.slotPhaseAmps[slot] = pAmps;
      this.slotPhaseFreqs[slot] = pFreqs;
    } else {
      this.slotPhaseRanks[slot] = null;
      this.slotPhasePrimes[slot] = null;
      this.slotPhases[slot] = null;
      this.slotPhaseAmps[slot] = null;
      this.slotPhaseFreqs[slot] = null;
    }

    this.slotHasNonStdPrime[slot] = hasNonStd;
  }

  private removeTrace(id: string): void {
    const trace = this.traces.get(id);
    if (!trace) return;
    const slot = this.traceIdToSlot.get(id);
    if (slot !== undefined) {
      for (let i = 0; i < trace.primes.length; i += 1) {
        const prime = trace.primes[i];
        const posMap = this.primeSlotPos.get(prime);
        if (posMap === undefined) continue;
        const pos = posMap.get(slot);
        if (pos === undefined) continue;
        const slots = this.primeSlots.get(prime)!;
        const lastSlot = slots.pop()!;
        posMap.delete(slot);
        if (pos < slots.length) {
          slots[pos] = lastSlot;
          posMap.set(lastSlot, pos);
        }
        if (slots.length === 0) {
          this.primeSlots.delete(prime);
          this.primeSlotPos.delete(prime);
        }
      }
      const maskBase = slot << 3;
      this.slotPrimeMasks[maskBase] = 0;
      this.slotPrimeMasks[maskBase + 1] = 0;
      this.slotPrimeMasks[maskBase + 2] = 0;
      this.slotPrimeMasks[maskBase + 3] = 0;
      this.slotPrimeMasks[maskBase + 4] = 0;
      this.slotPrimeMasks[maskBase + 5] = 0;
      this.slotPrimeMasks[maskBase + 6] = 0;
      this.slotPrimeMasks[maskBase + 7] = 0;
      this.slotTraces[slot] = null;
      this.slotNorm[slot] = 0;
      this.slotInlineNzCount[slot] = 0;
      this.slotNzRanks[slot] = null;
      this.slotNzPrimes[slot] = null;
      this.slotNzAmps[slot] = null;
      this.slotUnitSmf[slot] = null;
      this.slotHasUnit128[slot] = 0;
      this.slotHasOctonion[slot] = 0;
      this.slotPhaseRanks[slot] = null;
      this.slotPhasePrimes[slot] = null;
      this.slotPhases[slot] = null;
      this.slotPhaseAmps[slot] = null;
      this.slotPhaseFreqs[slot] = null;
      this.slotHasNonStdPrime[slot] = 0;
      this.traceIdToSlot.delete(id);
      this.freeSlots.push(slot);
    }
    this.noteSketch(trace.smf, -1);
    this.centeredCache.delete(id);
    this.utilityExtras.delete(id);
    this.traces.delete(id);
  }

  /**
   * W1: the phase order parameter of the cue-vs-trace phase-difference
   * ensemble — the weighted mean resultant length of {φ_trace(p) − φ_cue(p)}
   * over the primes both sides excited. This is literally the Kuramoto order
   * parameter of the two moments locking against each other: R → 1 when the
   * cue's converged phase configuration matches the stored moment's (all
   * differences concentrate), R → 0 when the ensembles are unrelated. The
   * weight is the trace's amplitude at each shared prime (strongly-excited
   * oscillators count more), gated by the index threshold on both sides: the
   * trace side by its stored amplitudes, the cue side by the live amplitudes
   * the query carries (absent cue amplitudes treat the cue as excited).
   */
  private phaseOrderParameter(
    cuePhasesByPrime: Map<number, number>,
    cueAmpByPrime: Map<number, number>,
    tracePhaseByPrime: Map<number, number>,
    traceAmpByPrime: Map<number, number>
  ): number {
    if (tracePhaseByPrime.size === 0) return 0;
    let sx = 0;
    let sy = 0;
    let weightSum = 0;
    for (const [prime, cuePhase] of cuePhasesByPrime) {
      if ((cueAmpByPrime.get(prime) ?? 1) < this.config.indexThreshold) continue;
      const tracePhase = tracePhaseByPrime.get(prime);
      if (tracePhase === undefined) continue;
      const weight = traceAmpByPrime.get(prime) ?? 0;
      if (weight < this.config.indexThreshold) continue;
      const delta = tracePhase - cuePhase;
      sx += weight * Math.cos(delta);
      sy += weight * Math.sin(delta);
      weightSum += weight;
    }
    if (weightSum <= 0) return 0;
    return Math.min(1, Math.hypot(sx, sy) / weightSum);
  }

  /**
   * §4.2: the phase order parameter in the CO-ROTATING frame — the weighted
   * mean resultant length of {θ_trace(p) − θ_cue(p)} over the primes both
   * sides excited, where θ_i = φ_i − ω_i·t uses each side's OWN simulated
   * time and natural frequencies:
   *
   *     θ_trace − θ_cue = (φ_trace − φ_cue) − (ω_trace·t_trace − ω_cue·t_cue).
   *
   * Absent coupling every oscillator's phase advances at exactly ω_i per
   * tick, so a moment re-excited later differs from its stored self by the
   * free drift ω_i·(t_cue − t_trace) — and this term cancels exactly that
   * drift. What remains is the deviation COUPLING produced during each
   * moment, which is what the phase term was meant to carry (see the raw
   * term's honest reading in the file doc block).
   *
   * Honest absence rules mirror the raw term: a prime missing its natural
   * frequency on either side (or a trace missing its store-time clock) does
   * not join the ensemble — a reading needs the frame, and 0 is the absence
   * reading, never a fabricated 1. The amplitude gating is identical to the
   * raw term (index threshold on both sides).
   */
  private phaseOrderParameterCoRotating(
    cuePhasesByPrime: Map<number, number>,
    cueAmpByPrime: Map<number, number>,
    cueFreqByPrime: Map<number, number>,
    cueSimTime: number,
    tracePhaseByPrime: Map<number, number>,
    traceAmpByPrime: Map<number, number>,
    traceFreqByPrime: Map<number, number>,
    traceSimTime: number | undefined
  ): number {
    if (tracePhaseByPrime.size === 0) return 0;
    if (traceSimTime === undefined || !Number.isFinite(traceSimTime)) return 0;
    let sx = 0;
    let sy = 0;
    let weightSum = 0;
    for (const [prime, cuePhase] of cuePhasesByPrime) {
      if ((cueAmpByPrime.get(prime) ?? 1) < this.config.indexThreshold) continue;
      const tracePhase = tracePhaseByPrime.get(prime);
      if (tracePhase === undefined) continue;
      const weight = traceAmpByPrime.get(prime) ?? 0;
      if (weight < this.config.indexThreshold) continue;
      const traceFreq = traceFreqByPrime.get(prime);
      const cueFreq = cueFreqByPrime.get(prime);
      if (traceFreq === undefined || cueFreq === undefined) continue;
      const delta = (tracePhase - traceFreq * traceSimTime) - (cuePhase - cueFreq * cueSimTime);
      sx += weight * Math.cos(delta);
      sy += weight * Math.sin(delta);
      weightSum += weight;
    }
    if (weightSum <= 0) return 0;
    return Math.min(1, Math.hypot(sx, sy) / weightSum);
  }

  private touch(trace: CompactTrace): void {
    trace.accessCount += 1;
    trace.lastAccessAt = Date.now();
    trace.strength = clampRange(trace.strength + 0.1, 0, 1);
    trace.smfEntropy = trace.smf.normalizedEntropy();
    if (
      !trace.consolidated &&
      trace.accessCount >= this.config.minAccessCount &&
      trace.strength >= this.config.minLockStrength &&
      trace.smfEntropy <= this.config.entropyLockThreshold
    ) {
      trace.consolidated = true;
    }
  }

  private pruneToCapacity(): void {
    if (this.traces.size <= this.config.capacity) return;
    this.prune();
  }

  /**
   * Phase 13B: Fast O(candidates) single-trace peak prime-cooccurrence score in `[0, 1]`
   * for `KerrBeckmannRouter` shard routing. Filters quiescent cue oscillators via
   * `amplitudes[i] >= indexThreshold` so 256-oscillator dense cues only route on excited primes.
   */
  bestTracePrimeOverlap(primes?: readonly number[], amplitudes?: readonly number[]): number {
    if (primes === undefined || primes.length === 0 || this.traces.size === 0) return 0;
    const threshold = this.config.indexThreshold;
    let activePrimes: number[];
    if (amplitudes !== undefined && amplitudes.length > 0) {
      activePrimes = [];
      for (let i = 0; i < primes.length; i += 1) {
        const a = amplitudes[i];
        if (a !== undefined && Number.isFinite(a) && a >= threshold) {
          activePrimes.push(primes[i]);
        }
      }
      if (activePrimes.length === 0) return 0;
    } else {
      activePrimes = primes as number[];
    }

    const epoch = this.advanceQueryEpoch();
    const cue = this.prepareCuePrimes(activePrimes, epoch);
    const cueCount = cue.uniquePrimes.length;
    if (cueCount === 0) return 0;
    const sqrtCue = Math.sqrt(cueCount);
    const candCount = this.candidateSlotsFor(cue, epoch);
    const cSlots = this.candidateScratch;
    const inlineCnt = this.slotInlineNzCount;
    const flatRanks8 = this.flatNzRanks8;
    const flatAmps8 = this.flatNzAmps8;
    const slotNorm = this.slotNorm;
    const cueRankEp = this.cueRankEpoch;
    let best = 0;

    for (let c = 0; c < candCount; c += 1) {
      const slot = cSlots[c];
      const tNorm = slotNorm[slot];
      if (tNorm <= 0) continue;
      let dot = 0;
      const inLen = inlineCnt[slot];
      if (inLen <= 8) {
        const base8 = slot << 3;
        for (let k = 0; k < inLen; k += 1) {
          if (cueRankEp[flatRanks8[base8 + k]] === epoch) {
            dot += flatAmps8[base8 + k];
          }
        }
      } else {
        const nzRanks = this.slotNzRanks[slot]!;
        const nzAmps = this.slotNzAmps[slot]!;
        const nzPrimes = this.slotNzPrimes[slot];
        for (let k = 0; k < nzRanks.length; k += 1) {
          const r = nzRanks[k];
          if (r >= 0) {
            if (cueRankEp[r] === epoch) dot += nzAmps[k];
          } else if (cue.nonStdSet !== null && nzPrimes !== null && cue.nonStdSet.has(nzPrimes[k])) {
            dot += nzAmps[k];
          }
        }
      }
      const ov = dot / (sqrtCue * tNorm);
      const clamped = ov > 1 ? 1 : ov;
      if (clamped > best) {
        best = clamped;
        if (best >= 0.999999) return 1;
      }
    }
    return best;
  }
}
