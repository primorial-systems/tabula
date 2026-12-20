/**
 * Phase 5 Falsification Gate — Contiguous SoA/Bitmask Memory Bank & O(N) Field Dynamics.
 *
 * Benchmarks head-to-head against the exact pre-Phase-5 control algorithms:
 *   1. Track 5A: 50,000-trace `CompactMemoryBank.recall` (sparse 4-prime cues
 *      and broad 32-prime sentence cues via `BigUint64Array[4]` bitmask sweep)
 *      vs. legacy `Map<number, Set<string>>` + per-candidate `Map` + `toArray()`
 *      control. KEEP gate: >= 4x speedup, < 6 ms mean recall at 50k traces,
 *      100.0% top-1 agreement, and < 1e-6 score delta.
 *   2. Track 5B: 256-prime `PrimeOscillatorField.tick` (both uniform `inhibition=0`
 *      and inhibited `inhibition=0.6`) vs. tinyaleph's O(N^2) `KuramotoModel.tick`
 *      control. KEEP gate: >= 3x tick speedup and converged 4-tick SMF cosine
 *      >= 0.99999.
 */
import { describe, it, expect } from '@jest/globals';
import { performance } from 'node:perf_hooks';
import {
  CompactMemoryBank,
  PrimeOscillatorField,
  SedenionMemoryField,
  SemanticObserver,
  getSharedKernel,
  mulberry32,
  stableCosineSimilarity,
  type CompactTrace
} from '../../src';
import type { RecallQuery } from '../../src/semantic/CompactMemoryBank';

const FIRST_256_PRIMES: number[] = (() => {
  const out: number[] = [];
  let n = 2;
  while (out.length < 256) {
    let ok = true;
    for (let i = 0; i < out.length; i += 1) {
      if (out[i] * out[i] > n) break;
      if (n % out[i] === 0) {
        ok = false;
        break;
      }
    }
    if (ok) out.push(n);
    n += n === 2 ? 1 : 2;
  }
  return out;
})();

/** Exact pre-Phase-5 object/Map/toArray() scorer used as the head-to-head control. */
class LegacyReferenceBank {
  private readonly traces = new Map<string, CompactTrace>();
  private readonly index = new Map<number, Set<string>>();

  populateFrom(traces: readonly CompactTrace[]): void {
    for (const t of traces) {
      this.traces.set(t.id, t);
      for (let i = 0; i < t.primes.length; i += 1) {
        if (t.amplitudes[i] < 1e-4) continue;
        const p = t.primes[i];
        let set = this.index.get(p);
        if (!set) {
          set = new Set();
          this.index.set(p, set);
        }
        set.add(t.id);
      }
    }
  }

  recallControl(query: RecallQuery, topK = 5): Array<{ id: string; score: number }> {
    const cuePrimes = query.primes ? [...new Set(query.primes)] : [];
    const ids = new Set<string>();
    for (const p of cuePrimes) {
      const m = this.index.get(p);
      if (m) for (const id of m) ids.add(id);
    }
    const candidates: CompactTrace[] = [];
    for (const id of ids) {
      const t = this.traces.get(id);
      if (t) candidates.push(t);
    }

    const coherence = query.coherence ?? 1;
    const smfGate = 0.5 + 0.5 * coherence;
    const wSmf = 0.5 * smfGate;
    const wOv = 0.5;
    const wTotal = wSmf + wOv;
    const qArr = query.smf!.toArray();

    const scored: Array<{ id: string; score: number }> = [];
    for (const trace of candidates) {
      const ampByPrime = new Map<number, number>();
      let normSq = 0;
      for (let i = 0; i < trace.primes.length; i += 1) {
        const a = trace.amplitudes[i];
        ampByPrime.set(trace.primes[i], a);
        normSq += a * a;
      }
      const smfScore = Math.max(-1, Math.min(1, stableCosineSimilarity(qArr, trace.smf.toArray())));
      let dot = 0;
      for (const p of cuePrimes) dot += ampByPrime.get(p) ?? 0;
      const overlapScore =
        normSq > 0 ? Math.min(1, dot / (Math.sqrt(cuePrimes.length) * Math.sqrt(normSq))) : 0;
      const score = (wSmf * smfScore + wOv * overlapScore) / wTotal;
      scored.push({ id: trace.id, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }
}

describe('Phase 5 Falsification Gates: SoA/Bitmask Bank & O(N) Field Dynamics', () => {
  it('Track 5A: 50,000-trace SoA/Bitmask recall achieves >= 4x speedup, < 6 ms latency, and 100.0% top-1 identity', () => {
    const rng = mulberry32(5050);
    const TOTAL = 50_000;
    const bank = new CompactMemoryBank({ capacity: TOTAL + 100 });

    for (let i = 0; i < TOTAL; i += 1) {
      const amps = new Array<number>(256).fill(0);
      for (let k = 0; k < 4; k += 1) {
        const idx = Math.floor(rng() * 256);
        amps[idx] = 0.3 + rng() * 0.7;
      }
      const vec = new Float64Array(128);
      for (let d = 0; d < 128; d += 1) vec[d] = rng() * 2 - 1;
      const smf = new SedenionMemoryField(vec, { width: 128 });
      bank.store(`t_${i}`, smf, FIRST_256_PRIMES, { amplitudes: amps });
    }

    const legacy = new LegacyReferenceBank();
    legacy.populateFrom(bank.all() as readonly CompactTrace[]);

    // Build 15 sparse 4-prime queries + 5 broad 30-prime queries (bitmask path).
    const queries: RecallQuery[] = [];
    for (let q = 0; q < 20; q += 1) {
      const primeCount = q < 15 ? 4 : 30;
      const qPrimes: number[] = [];
      for (let k = 0; k < primeCount; k += 1) {
        qPrimes.push(FIRST_256_PRIMES[Math.floor(rng() * 256)]);
      }
      const vec = new Float64Array(128);
      for (let d = 0; d < 128; d += 1) vec[d] = rng() * 2 - 1;
      queries.push({
        smf: new SedenionMemoryField(vec, { width: 128 }),
        primes: qPrimes,
        coherence: 0.85
      });
    }

    // Warmup JIT on both arms (pure recallAll on bank so accessCount/touch never mutates state).
    for (let w = 0; w < 5; w += 1) {
      legacy.recallControl(queries[w], 5);
      bank.recallAll(queries[w]);
    }

    const tLegacy0 = performance.now();
    const controlResults = queries.map((q) => legacy.recallControl(q, 5));
    const legacyMs = performance.now() - tLegacy0;

    const tFast0 = performance.now();
    const fastResults = queries.map((q) => bank.recallAll(q).slice(0, 5));
    const fastMs = performance.now() - tFast0;

    // Also measure `bank.recall(q, 5)` directly for the < 6 ms mean recall gate.
    const tRecall0 = performance.now();
    for (const q of queries) bank.recall(q, 5);
    const meanRecallMs = (performance.now() - tRecall0) / queries.length;

    let top1Matches = 0;
    let maxScoreDelta = 0;
    for (let i = 0; i < queries.length; i += 1) {
      const ctrl = controlResults[i];
      const fast = fastResults[i];
      expect(fast.length).toBe(ctrl.length);
      if (fast[0]?.trace.id === ctrl[0]?.id) top1Matches += 1;
      for (let k = 0; k < ctrl.length; k += 1) {
        const delta = Math.abs(fast[k].score - ctrl[k].score);
        if (delta > maxScoreDelta) maxScoreDelta = delta;
      }
    }

    const speedup = legacyMs / Math.max(0.01, fastMs);
    const top1Agreement = top1Matches / queries.length;

    // eslint-disable-next-line no-console
    console.log(
      `[Phase 5A 50k Bank Gate] queries=${queries.length} over ${TOTAL} traces:\n` +
        `  control total=${legacyMs.toFixed(1)} ms (${(legacyMs / queries.length).toFixed(2)} ms/q) -> SoA/Bitmask total=${fastMs.toFixed(1)} ms (${meanRecallMs.toFixed(2)} ms/recall)\n` +
        `  speedup=${speedup.toFixed(2)}x (gate >= 4.0x) · top1Agreement=${(top1Agreement * 100).toFixed(2)}% · maxScoreDelta=${maxScoreDelta.toExponential(2)}`
    );

    expect(top1Agreement).toBe(1.0);
    expect(maxScoreDelta).toBeLessThan(1e-6);
    expect(meanRecallMs).toBeLessThan(6.0);
    expect(speedup).toBeGreaterThanOrEqual(4.0);
  }, 120_000);

  it('Track 5B: O(N) oscillator sweep achieves >= 3x speedup with >= 0.99999 converged 4-tick SMF cosine vs O(N^2) KuramotoModel', async () => {
    const kernel = getSharedKernel();
    await kernel.initialize();

    const primeCount = 256;
    const primes = kernel.firstNPrimes(primeCount);
    const freqs = primes.map((p) => kernel.primeToFrequency(p));

    // Arm A (control): tinyaleph's O(N^2) KuramotoModel.tick(dt)
    const controlModel = kernel.createKuramotoModel(freqs, 0.45);
    const smfControl = SedenionMemoryField.identity({ width: 128, primeCount });

    // Arm B (candidate): Phase-5 O(N) PrimeOscillatorField.tick(dt)
    const fastField = new PrimeOscillatorField({ primeCount, coupling: 0.45, decayRate: 0 });
    await fastField.initialize();
    const smfFast = SedenionMemoryField.identity({ width: 128, primeCount });

    // Verify 4-tick converged SMF cosine and phase exactness across 25 utterances.
    const rng = mulberry32(256);
    let minSmfCosine = 1;
    let maxPhaseDiff = 0;

    for (let u = 0; u < 25; u += 1) {
      controlModel.reset();
      fastField.reset();
      const indices = [
        Math.floor(rng() * primeCount),
        Math.floor(rng() * primeCount),
        Math.floor(rng() * primeCount),
        Math.floor(rng() * primeCount)
      ];
      controlModel.exciteByIndices(indices, 0.5);
      fastField.exciteIndices(indices, 0.5);

      for (let step = 0; step < 4; step += 1) {
        const dt = step === 0 ? 0.02 : 0.05;
        controlModel.tick(dt);
        const fastMetrics = fastField.tick(dt);

        const cPhases = controlModel.getPhases();
        const cAmps = controlModel.getAmplitudes();
        const fState = fastField.getState();

        smfControl.updateFromPrimeActivity({
          primes,
          phases: cPhases,
          amplitudes: cAmps,
          coherence: fastMetrics.coherence
        });
        smfFast.updateFromPrimeActivity(fState);
      }

      const cos = smfControl.coherenceWith(smfFast);
      if (cos < minSmfCosine) minSmfCosine = cos;

      const cPhases = controlModel.getPhases();
      const fPhases = fastField.getPhases();
      for (let i = 0; i < primeCount; i += 1) {
        const diff = Math.abs(cPhases[i] - fPhases[i]);
        if (diff > maxPhaseDiff) maxPhaseDiff = diff;
      }
    }

    // Also verify inhibited O(N) sweep matches O(N^2) inhibited equation to < 1e-12!
    const inhField = new PrimeOscillatorField({
      primeCount: 64,
      coupling: 0.45,
      inhibition: 0.6,
      decayRate: 0
    });
    await inhField.initialize();
    inhField.exciteIndices([1, 5, 9, 14], 0.6);
    const snap = inhField.snapshot();
    const phasesManual = [...snap.phases];
    const ampsManual = [...snap.amplitudes];
    const crossW = 1 - 2 * 0.6;
    const actFlags = ampsManual.map((a) => a >= 0.05);
    const inhFreqs = inhField.frequencies;
    for (let i = 0; i < 64; i += 1) {
      let s = 0;
      for (let j = 0; j < 64; j += 1) {
        if (j === i) continue;
        s += (actFlags[j] === actFlags[i] ? 1 : crossW) * Math.sin(phasesManual[j] - phasesManual[i]);
      }
      phasesManual[i] =
        (phasesManual[i] + 2 * Math.PI * inhFreqs[i] * 0.05 + ((0.45 * s) / 64) * 0.05) %
        (2 * Math.PI);
    }
    inhField.tick(0.05);
    const inhPhases = inhField.getPhases();
    for (let i = 0; i < 64; i += 1) {
      expect(Math.abs(inhPhases[i] - phasesManual[i])).toBeLessThan(1e-12);
    }

    // Micro-benchmark 400 oscillator ticks (apples-to-apples: phase sweep + decay + metrics):
    const TICKS = 400;
    controlModel.exciteByIndices([3, 17, 42, 99], 0.6);
    fastField.exciteIndices([3, 17, 42, 99], 0.6);

    const tCtrl0 = performance.now();
    for (let t = 0; t < TICKS; t += 1) {
      controlModel.tick(0.05);
      // Same metric readouts PrimeOscillatorField.tick computes every step:
      const ph = controlModel.getPhases();
      const am = controlModel.getAmplitudes();
      let sx = 0;
      let sy = 0;
      for (let i = 0; i < primeCount; i += 1) {
        if (am[i] >= 0.05) {
          sx += Math.cos(ph[i]);
          sy += Math.sin(ph[i]);
        }
      }
      void Math.hypot(sx, sy);
      void kernel.oscillatorEntropy(controlModel);
      void controlModel.orderParameter();
    }
    const ctrlTickMs = (performance.now() - tCtrl0) / TICKS;

    const tFast0 = performance.now();
    for (let t = 0; t < TICKS; t += 1) fastField.tick(0.05);
    const fastTickMs = (performance.now() - tFast0) / TICKS;

    // Also measure full SemanticObserver.tick(0.05) at production 256-prime / 512-grid / 128-SMF!
    const observer = new SemanticObserver({
      primeCount: 256,
      gridSize: 512,
      smfWidth: 128,
      memoryMode: 'compact'
    });
    await observer.initialize();
    observer.processInput([2, 7, 19, 43], 0.6);
    const tObs0 = performance.now();
    for (let t = 0; t < 100; t += 1) observer.tick(0.05);
    const observerTickMs = (performance.now() - tObs0) / 100;
    observer.dispose();

    const tickSpeedup = ctrlTickMs / Math.max(1e-4, fastTickMs);
    // eslint-disable-next-line no-console
    console.log(
      `[Phase 5B Oscillator Gate] N=256 oscillators:\n` +
        `  O(N^2) control=${ctrlTickMs.toFixed(3)} ms/tick -> O(N) fast=${fastTickMs.toFixed(3)} ms/tick · speedup=${tickSpeedup.toFixed(2)}x (gate >= 3.0x)\n` +
        `  full SemanticObserver.tick (256p/512g/128smf)=${observerTickMs.toFixed(3)} ms/tick (gate <= 2.3 ms)\n` +
        `  min4TickSmfCosine=${minSmfCosine.toFixed(12)} (gate >= 0.99999) · maxPhaseDiff=${maxPhaseDiff.toExponential(2)} rad`
    );

    expect(minSmfCosine).toBeGreaterThanOrEqual(0.99999);
    expect(maxPhaseDiff).toBeLessThan(1e-12);
    expect(tickSpeedup).toBeGreaterThanOrEqual(3.0);
    expect(observerTickMs).toBeLessThanOrEqual(2.3);
  });
});
