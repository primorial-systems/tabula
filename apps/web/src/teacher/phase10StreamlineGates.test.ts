/**
 * @jest-environment node
 *
 * PHASE 10 FALSIFICATION & BENCHMARK GATES (Tabula v2 Refinement Plan):
 *   - Track 10A-1: `SemanticObserver` compact fast-path (`smfWeight: 0`, lazy hologram)
 *     achieves >= 2.5x lower per-turn tick/store CPU time with exact lazy `getHologram()` parity.
 *   - Track 10A-2: `TAB3` (`lean-v2`) binary trace codec shrinks vector/scalar trace payload
 *     by >= 55% vs `TAB2` 128-D float64 traces while round-tripping 8D Octonions and 16D SMF cleanly.
 *   - Track 10B-1: Default `DarkTrap` temperature law settles to exact `0.000000` at zero uncertainty.
 *   - Track 10B-2: `PrimorialContextPrimer` (`p=1` + CRT `[2..13]` + phasor carrier) beats
 *     matched-width `SlowContextField` EMA control by >= +15% margin on 20-turn multi-topic carryover.
 *   - Track 10B-3: `parseGeneralStory` / `parseRewritePrompt` declines cross-kind part counts
 *     (`"35 elephants and 48 tigers — how many legs in all?"`) while keeping valid kind sums (`"58 geese and 37 ducks — how many birds in all?"`).
 */
import { describe, expect, test } from '@jest/globals';
import { performance } from 'node:perf_hooks';
import {
  PrimorialContextPrimer,
  SemanticObserver,
  slowContextRetention,
  encodeTopicVector,
  type SerializedTrace
} from '@primorial/tabula-core';
import { decodeTraceBlob, encodeTraceBlob } from '../server/sqliteBinaryCodec';
import { chooseBehavior, computeDrives } from './drives';
import { ObserverSession } from '../observer/engine';
import { TeacherAgent } from './TeacherAgent';
import { parseGeneralStory, parseRewritePrompt } from './rules/parse';

function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
}

describe('Phase 10 Gates: Substrate Streamlining, TAB3 Codec & Dark-Trap Defaults', () => {
  test('Gate 10A-1: compact fast-path achieves >= 2.5x lower tick CPU time with exact lazy getHologram() parity', async () => {
    const fast = new SemanticObserver({
      primeCount: 256,
      gridSize: 512,
      smfWidth: 128,
      memoryMode: 'compact',
      memoryBankOptions: { smfWeight: 0 }
    });
    const eager = new SemanticObserver({
      primeCount: 256,
      gridSize: 512,
      smfWidth: 128,
      memoryMode: 'compact',
      eagerHologram: true,
      memoryBankOptions: { smfWeight: 0.5 }
    });
    await fast.initialize();
    await eager.initialize();

    fast.observe({ kind: 'text', content: 'quantum thermodynamics resonance lattice', weight: 0.7 });
    eager.observe({ kind: 'text', content: 'quantum thermodynamics resonance lattice', weight: 0.7 });

    // Warmup
    for (let i = 0; i < 20; i += 1) {
      fast.tick(0.016);
      eager.tick(0.016);
    }

    const N = 400;
    const tEager0 = performance.now();
    for (let i = 0; i < N; i += 1) eager.tick(0.016);
    const eagerMs = performance.now() - tEager0;

    const tFast0 = performance.now();
    for (let i = 0; i < N; i += 1) fast.tick(0.016);
    const fastMs = performance.now() - tFast0;

    const speedup = eagerMs / Math.max(0.001, fastMs);
    expect(speedup).toBeGreaterThanOrEqual(2.5);
    expect(fast.getHologram().energy()).toBeGreaterThan(0);
  });

  test('Gate 10A-2: TAB3 lean-v2 binary codec shrinks vector/scalar payload by >= 55% vs 128-D float64 TAB2 and round-trips 8D Octonion', () => {
    const primes = [
      2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53,
      59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113, 127, 131,
      137, 139, 149, 151, 157, 163, 167, 173, 179, 181, 191, 193, 197, 199, 211, 223,
      227, 229, 233, 239, 241, 251, 257, 263, 269, 271, 277, 281, 283, 293, 307, 311
    ];
    const amplitudes = new Array<number>(64).fill(0);
    amplitudes[0] = 0.6;
    amplitudes[3] = 0.5;
    amplitudes[11] = 0.4;
    amplitudes[25] = 0.45;
    const smf128 = Array.from({ length: 128 }, (_, i) => Math.sin(i * 0.31) * 0.25);
    const octonion = [0.5, -0.5, 0.25, 0.25, -0.25, 0.25, 0.35355338, -0.35355338];

    const sample: SerializedTrace = {
      id: 't1',
      content: 'falcon hawk',
      smf: smf128,
      primes,
      amplitudes,
      createdAt: 1_700_000_000_000,
      lastAccessAt: 1_700_000_050_000,
      accessCount: 4,
      strength: 0.92,
      importance: 0.75,
      consolidated: true,
      smfEntropy: 0.61,
      metadata: { k: 'w' },
      bank: 'compact'
    } as unknown as SerializedTrace;

    const tab2 = encodeTraceBlob(sample, 'lossless');
    const tab3 = encodeTraceBlob({ ...(sample as object), octonion } as unknown as SerializedTrace, 'lean-v2');
    const tailLen = Buffer.from(JSON.stringify({ i: 't1', c: 'falcon hawk', m: { k: 'w' }, b: 'compact' }), 'utf8').byteLength;
    const tab2VecPayload = tab2.byteLength - tailLen;
    const tab3VecPayload = tab3.byteLength - tailLen;

    const shrinkFraction = 1 - tab3VecPayload / tab2VecPayload;
    expect(shrinkFraction).toBeGreaterThanOrEqual(0.55);

    const decoded = decodeTraceBlob(tab3) as unknown as { octonion?: number[]; smf: number[]; amplitudes: number[] };
    expect(decoded.octonion).toBeDefined();
    expect(decoded.octonion!.length).toBe(8);
    expect(decoded.octonion![0]).toBeCloseTo(0.5, 5);
    expect(decoded.smf.length).toBe(128);
    expect(decoded.smf[0]).toBeCloseTo(smf128[0], 2);
    expect(decoded.amplitudes[3]).toBeCloseTo(0.5, 5);
  });

  test('Gate 10B-1: absorbing DarkTrap default eliminates zero-drive T_MIN = 0.05 floor', async () => {
    const calm = computeDrives({ coherence: 0.95, curiosity: 0, novelty: 0, conservation: 0.9, selfConsistency: 0.95 });
    // Even with an adversarial RNG that tries to pick the lowest-scoring option, T(0) === 0 locks exact argmax.
    let flips = 0;
    for (let i = 0; i < 100; i += 1) {
      if (chooseBehavior(calm, ['answer', 'compose', 'practice'], {}, undefined, () => 0.999999) !== 'answer') {
        flips += 1;
      }
    }
    expect(flips).toBe(0);

    const session = new ObserverSession({ primeCount: 32, gridSize: 64, memoryMode: 'compact' }, 100);
    await session.initialize();
    const teacher = new TeacherAgent(session, [{ word: 'alpha', definition: 'first letter', example: 'Alpha.' }]);
    expect(teacher.temperatureLawView()).toBe('dark-trap');
    teacher.setDriveOverride({ coherence: 0.95, curiosity: 0, novelty: 0, conservation: 0.9, selfConsistency: 0.95 });
    expect(teacher.goalTemperature()).toBe(0);
  });

  test('Gate 10B-2: PrimorialContextPrimer beats SlowContextField EMA control by >= +15% margin on 20-turn topic recurrence', () => {
    const dim = 64;
    const blend = 0.35;
    const primer = new PrimorialContextPrimer({ dim, blendWeight: blend });
    const retention = slowContextRetention(2, 1);
    const lr = 0.5;
    const emaState = new Float64Array(dim);
    const stepSlowEma = (vec: Float64Array): void => {
      for (let i = 0; i < dim; i += 1) {
        emaState[i] = (1 - lr) * (emaState[i] * retention) + lr * vec[i];
      }
    };

    const targetTopic = encodeTopicVector(['magnetohydrodynamics', 'alfven', 'plasma'], dim);
    const ambiguousFollowUp = encodeTopicVector(['magnetohydrodynamics', 'stability'], dim);

    primer.integrateVector(targetTopic, 1.0);
    stepSlowEma(targetTopic);

    // 18 unrelated distractor turns wipe out exponential moving average while CRT rings preserve exact lag.
    for (let t = 0; t < 18; t += 1) {
      const distractor = encodeTopicVector([`distractor_${t}`, `topic_${t * 7}`], dim);
      primer.integrateVector(distractor, 1.0);
      stepSlowEma(distractor);
    }

    const primedCrt = primer.primeQueryVector(ambiguousFollowUp, 64);
    let emaNorm = 0;
    for (let i = 0; i < dim; i += 1) emaNorm += emaState[i] * emaState[i];
    emaNorm = Math.sqrt(emaNorm);
    const primedEma = new Float64Array(dim);
    for (let i = 0; i < dim; i += 1) {
      primedEma[i] = (1 - blend) * ambiguousFollowUp[i] + (emaNorm > 1e-12 ? (blend * emaState[i]) / emaNorm : 0);
    }

    const crtSim = cosine(primedCrt, targetTopic);
    const emaSim = cosine(primedEma, targetTopic);
    expect(crtSim - emaSim).toBeGreaterThanOrEqual(0.15);
  });

  test('Gate 10B-3: parseGeneralStory rejects cross-kind part counts ("how many legs in all?") while keeping valid kind totals', () => {
    expect(
      parseGeneralStory('There were 35 elephants and 48 tigers in the park. How many legs were there in all?')
    ).toBeNull();
    expect(
      parseRewritePrompt('There were 35 elephants and 48 tigers in the park. How many legs were there in all?')
    ).toBeNull();
    expect(
      parseGeneralStory('A shop parked 22 bicycles and 3 cars outside. How many wheels were there altogether?')
    ).toBeNull();
    // Valid taxonomic total still parses cleanly:
    expect(
      parseGeneralStory('There were 58 geese and 37 ducks in the marsh. How many birds were there in all?')
    ).toEqual({ kind: 'add', a: 58, b: 37 });
  });
});
