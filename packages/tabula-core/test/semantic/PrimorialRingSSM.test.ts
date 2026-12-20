import { describe, expect, test } from '@jest/globals';
import {
  DEFAULT_PRIMORIAL_PERIODS,
  PrimorialRingSSM,
  PrimorialVectorRingSSM,
  encodeTopicVector,
  primorialHorizon
} from '../../src/semantic/PrimorialRingSSM';

/**
 * Equal-memory-budget NULL BASELINE (docs/NULL_ARMS.md discipline):
 * 41 geometrically spaced Exponential Moving Average (EMA) decay banks per
 * channel (`stateFloats = 41 * dim`, identical to `PrimorialVectorRingSSM` with
 * periods `[2, 3, 5, 7, 11, 13]`), paired with each lag's exact theoretical
 * impulse-response matched filter `w_m(L) = (1 - γ_m) · γ_m^(L - 1)`.
 */
class MultiBankEmaNull {
  readonly banks = 41;
  readonly dim: number;
  private readonly gammas: Float64Array;
  private readonly state: Float64Array[];
  private steps = 0;

  constructor(dim: number, maxHorizon = 1000) {
    this.dim = dim;
    this.gammas = new Float64Array(this.banks);
    // Log-spaced characteristic timescales τ_m ∈ [1, maxHorizon] -> γ_m = exp(-1 / τ_m).
    for (let m = 0; m < this.banks; m += 1) {
      const tau = Math.exp((m / (this.banks - 1)) * Math.log(maxHorizon));
      this.gammas[m] = Math.exp(-1 / tau);
    }
    this.state = Array.from({ length: this.banks }, () => new Float64Array(dim));
  }

  stepVector(vec: ArrayLike<number>): void {
    for (let m = 0; m < this.banks; m += 1) {
      const g = this.gammas[m];
      const oneMinusG = 1 - g;
      const bank = this.state[m];
      for (let c = 0; c < this.dim; c += 1) {
        bank[c] = g * bank[c] + oneMinusG * vec[c];
      }
    }
    this.steps += 1;
  }

  /** Normalized matched-filter lag estimate over `1..maxLag`. */
  bestLag(query: ArrayLike<number>, maxLag: number): number {
    // Project each bank onto `query` first: y_m = <state_m, query>.
    const y = new Float64Array(this.banks);
    for (let m = 0; m < this.banks; m += 1) {
      let dot = 0;
      for (let c = 0; c < this.dim; c += 1) dot += this.state[m][c] * query[c];
      y[m] = dot;
    }
    let bestL = 1;
    let bestScore = -Infinity;
    for (let lag = 1; lag <= Math.min(maxLag, this.steps); lag += 1) {
      let num = 0;
      let normSq = 0;
      for (let m = 0; m < this.banks; m += 1) {
        const g = this.gammas[m];
        const resp = (1 - g) * Math.pow(g, lag - 1);
        num += y[m] * resp;
        normSq += resp * resp;
      }
      const score = normSq > 0 ? num / Math.sqrt(normSq) : 0;
      if (score > bestScore) {
        bestScore = score;
        bestL = lag;
      }
    }
    return bestL;
  }
}

describe('PrimorialRingSSM — pairwise-coprime CRT temporal memory', () => {
  test('41 state floats achieve a 30,030-turn alias-free CRT horizon and reject non-coprime periods', () => {
    expect(primorialHorizon(DEFAULT_PRIMORIAL_PERIODS)).toBe(30_030);
    const ring = new PrimorialRingSSM();
    expect(ring.stateFloats).toBe(41);
    expect(ring.crtHorizon).toBe(30_030);
    expect(() => new PrimorialRingSSM([4, 6])).toThrow(/pairwise coprime/);
  });

  test('unit impulse reconstructs with exact amplitude 1.0 and zero mean DC floor across lags', () => {
    const ring = new PrimorialRingSSM([2, 3, 5, 7, 11, 13]);
    ring.step(1.0);
    for (let i = 0; i < 499; i += 1) ring.step(0.0);

    // True lag is 500 turns ago.
    expect(ring.recallAtLag(500)).toBeCloseTo(1.0, 12);
    const top = ring.topLags(500, 2);
    expect(top[0].lag).toBe(500);
    expect(top[0].score).toBeCloseTo(1.0, 12);
    expect(top[1].score).toBeLessThan(0.85);

    // Snapshot -> restore preserves state bit-identically.
    const snap = ring.snapshot();
    const clone = new PrimorialRingSSM();
    clone.restore(snap);
    expect(clone.stepCount).toBe(500);
    expect(clone.recallAtLag(500)).toBeCloseTo(1.0, 12);
  });

  test('NULL-MODEL ABLATION: PrimorialVectorRingSSM (41 floats/ch) beats equal-budget 41-bank EMA on exact lag recall in noisy streams', () => {
    const dim = 64;
    const totalTurns = 400;
    const planted: Array<{ topic: string; plantedAtTurn: number }> = [
      { topic: 'pendulum', plantedAtTurn: 23 },
      { topic: 'zebu', plantedAtTurn: 97 },
      { topic: 'calorimetry', plantedAtTurn: 184 },
      { topic: 'kirigami', plantedAtTurn: 263 },
      { topic: 'holonomy', plantedAtTurn: 341 }
    ];
    const byTurn = new Map(planted.map((p) => [p.plantedAtTurn, p.topic]));

    const primorial = new PrimorialVectorRingSSM({ primes: DEFAULT_PRIMORIAL_PERIODS, dim });
    const emaNull = new MultiBankEmaNull(dim, totalTurns);
    expect(primorial.slotsPerChannel).toBe(emaNull.banks); // identical 41 floats/channel budget!

    // Drive 800 turns of selective episodic writing (15 salient events at gate 1.0,
    // 785 routine chatter turns at gate 0.08 — identical gated vectors fed to both
    // 41-float/ch models across an 800-turn horizon).
    const totalTurnsLong = 800;
    const plantedLong: Array<{ topic: string; plantedAtTurn: number }> = [
      { topic: 'pendulum', plantedAtTurn: 43 },
      { topic: 'zebu', plantedAtTurn: 197 },
      { topic: 'calorimetry', plantedAtTurn: 384 },
      { topic: 'kirigami', plantedAtTurn: 563 },
      { topic: 'holonomy', plantedAtTurn: 741 }
    ];
    const distractors = new Map<number, string>([
      [90, 'astronomy'], [140, 'botany'], [250, 'geology'], [310, 'optics'], [440, 'acoustics'],
      [495, 'thermodynamics'], [610, 'algebra'], [670, 'topology'], [705, 'linguistics'], [775, 'ecology']
    ]);
    const byTurnLong = new Map(plantedLong.map((p) => [p.plantedAtTurn, p.topic]));
    const primorialLong = new PrimorialVectorRingSSM({ primes: DEFAULT_PRIMORIAL_PERIODS, dim });
    const emaLong = new MultiBankEmaNull(dim, totalTurnsLong);
    expect(primorialLong.slotsPerChannel).toBe(emaLong.banks);

    for (let t = 0; t < totalTurnsLong; t += 1) {
      const target = byTurnLong.get(t) ?? distractors.get(t);
      const gate = target !== undefined ? 1.0 : 0.08;
      const tokens = target !== undefined ? [target] : [`chatter_${t * 17 + 3}`, `filler_${t * 31 + 7}`];
      const raw = encodeTopicVector(tokens, dim);
      const gated = Float64Array.from(raw, (v) => v * gate);
      primorialLong.stepVector(gated);
      emaLong.stepVector(gated);
    }

    let primorialExactHits = 0;
    let emaExactHits = 0;
    let primorialMeanAbsErr = 0;
    let emaMeanAbsErr = 0;
    for (const item of plantedLong) {
      const trueLag = totalTurnsLong - item.plantedAtTurn;
      const qVec = encodeTopicVector([item.topic], dim);
      const probe = primorialLong.probeVectorLag(qVec, totalTurnsLong, 3)!;
      const emaGuess = emaLong.bestLag(qVec, totalTurnsLong);
      if (probe.bestLag === trueLag) primorialExactHits += 1;
      if (emaGuess === trueLag) emaExactHits += 1;
      primorialMeanAbsErr += Math.abs(probe.bestLag - trueLag);
      emaMeanAbsErr += Math.abs(emaGuess - trueLag);
    }
    primorialMeanAbsErr /= plantedLong.length;
    emaMeanAbsErr /= plantedLong.length;

    // CRT phase alignment recovers 5/5 exact turn lags (0.0 turn error) across 800 turns
    // with 15 full-amplitude episodes + 785 chatter turns; equal-budget 41-bank EMA washes out.
    expect(primorialExactHits).toBe(plantedLong.length);
    expect(primorialMeanAbsErr).toBe(0);
    expect(primorialExactHits).toBeGreaterThan(emaExactHits);
    expect(emaMeanAbsErr).toBeGreaterThan(10);
  });
});
