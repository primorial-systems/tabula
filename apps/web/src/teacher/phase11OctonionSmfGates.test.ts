/**
 * @jest-environment node
 *
 * PHASE 11 FALSIFICATION & BENCHMARK GATES (Tabula v2 Refinement Plan):
 *   - Gate 11A: 16-D `sentient_observer_v2.pdf` Table 1 functional SMF observables (`Gamma_k`),
 *     unpopulated axes strictly frozen at 0, regime-switch cosine < 0.50 (curing 0.919 recency),
 *     and Spearman rho >= 0.90 tracking ground-truth observables.
 *   - Gate 11B: 8D Octonion (`O_1`, 32 B/trace) norm multiplicativity, Montague `p_op < q_arg`
 *     stratification, Sequence-Reversal ROC AUC >= 0.95 (vs 0.500 bag-of-primes null),
 *     Phrase-Constituency Grouping ROC AUC >= 0.90, and < 3.0 ms 50k-trace recall.
 *   - Gate 11C: Exact IEEE-754 16D Sedenion zero-divisor annihilation (`||u*v|| === 0`),
 *     0 uninvited tunnel activations on healthy turns, >= 3x faster deadlock basin escape,
 *     `SO(2)`-gauged `INT4` + 2-slice `Delta-Sigma` `RelationalHologram` >= 6x memory shrink
 *     with <= 0.5% top-1 drift, and 100% `2x2` `U(1)` plaquette vortex recovery at 30% phase noise.
 */
import { describe, expect, test } from '@jest/globals';
import { performance } from 'node:perf_hooks';
import {
  CompactMemoryBank,
  RelationalHologram,
  SEDENION_ZERO_DIVISOR_BANK,
  SMF_AXES,
  SedenionMemoryField,
  composeOctonionPhrase,
  isMontagueStratified,
  montagueApplyOctonion,
  mulberry32,
  octonionAssociatorNorm,
  octonionCommutatorNorm,
  octonionInverse,
  octonionMultiply,
  octonionNorm,
  plaquettePhaseWinding2D,
  sedenionMultiply,
  tokenToUnitOctonion
} from '@primorial/tabula-core';

function rocAuc(positives: readonly number[], negatives: readonly number[]): number {
  let wins = 0;
  let total = 0;
  for (const pos of positives) {
    for (const neg of negatives) {
      total += 1;
      if (pos > neg + 1e-12) wins += 1;
      else if (Math.abs(pos - neg) <= 1e-12) wins += 0.5;
    }
  }
  return total > 0 ? wins / total : 0.5;
}

function spearmanRho(xs: readonly number[], ys: readonly number[]): number {
  const n = xs.length;
  const rankOf = (arr: readonly number[]): number[] => {
    const idx = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const ranks = new Array<number>(n);
    idx.forEach((item, r) => {
      ranks[item.i] = r + 1;
    });
    return ranks;
  };
  const rx = rankOf(xs);
  const ry = rankOf(ys);
  let dSq = 0;
  for (let i = 0; i < n; i += 1) {
    const d = rx[i] - ry[i];
    dSq += d * d;
  }
  return 1 - (6 * dSq) / (n * (n * n - 1));
}

describe('Phase 11 Gates: 16D Functional v2 SMF, 8D Octonion Composition & 16D Zero-Divisor Tunneling', () => {
  test('Gate 11A: Table 1 functional observables freeze unpopulated axes at 0, eliminate 0.919 recency confound, and track telemetry with rho >= 0.90', () => {
    const names = Object.values(SMF_AXES).map((a) => a.name);
    expect(names).toEqual([
      'integration',
      'self_model_salience',
      'contrast_register',
      'constituency_depth',
      'plasticity',
      'homeostatic_drive',
      'consonance',
      'predictive_traction',
      'horizon_scope',
      'generativity',
      'calibration',
      'affiliative_valence',
      'efficacy',
      'temporal_indexing',
      'spatial_indexing',
      'broadcast_salience'
    ]);

    // Regime 1: Deep symbolic math derivation (high integration, high constituency_depth, 0 conflict)
    const mathRegime = SedenionMemoryField.identity();
    mathRegime.updateFromFunctionalObservables(
      {
        integration: 0.95,
        constituency_depth: 0.90,
        contrast_register: 0.0,
        homeostatic_drive: 0.05,
        calibration: 0.92,
        broadcast_salience: 1.0
      },
      { learningRate: 1.0 }
    );

    // Unpopulated axes (e.g. spatial_indexing = 14, affiliative_valence = 11, plasticity = 4) MUST remain frozen at 0!
    expect(mathRegime.get('spatial_indexing')).toBe(0);
    expect(mathRegime.get('affiliative_valence')).toBe(0);
    expect(mathRegime.get('plasticity')).toBe(0);
    expect(mathRegime.norm()).toBeCloseTo(1.0, 12);

    // Regime 2: Contradictory novelty / open gap regime (high contrast_register, high homeostatic_drive, low integration)
    const conflictRegime = mathRegime.clone();
    conflictRegime.updateFromFunctionalObservables(
      {
        integration: 0.10,
        constituency_depth: 0.05,
        contrast_register: 0.95,
        homeostatic_drive: 0.90,
        calibration: 0.30,
        broadcast_salience: 0.15
      },
      { learningRate: 0.85 }
    );
    expect(Math.abs(mathRegime.coherenceWith(conflictRegime))).toBeLessThan(0.50);

    // Monotonic observable tracking (Spearman rho >= 0.90)
    const truthLevels = [0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 0.98];
    const readouts: number[] = [];
    for (const c of truthLevels) {
      const f = SedenionMemoryField.zero();
      f.updateFromFunctionalObservables({ contrast_register: c, integration: 0.5 }, { normalizeActive: false, learningRate: 1 });
      readouts.push(f.get('contrast_register'));
    }
    expect(spearmanRho(truthLevels, readouts)).toBeGreaterThanOrEqual(0.99);
  });

  test('Gate 11B: 8D Octonions satisfy division-algebra norm multiplicativity, Montague p<q, >=0.95 sequence AUC, >=0.90 grouping AUC, and <3.0ms 50k recall', () => {
    // 1. Exact division-algebra properties & Assay D non-commutativity / non-associativity
    let commSum = 0;
    let assocSum = 0;
    for (let i = 0; i < 64; i += 1) {
      const a = tokenToUnitOctonion(`tok_a_${i}`);
      const b = tokenToUnitOctonion(`tok_b_${i}`);
      const c = tokenToUnitOctonion(`tok_c_${i}`);
      const ab = octonionMultiply(a, b);
      expect(octonionNorm(ab)).toBeCloseTo(1.0, 12);
      const aInv = octonionInverse(a);
      const ident = octonionMultiply(a, aInv);
      expect(ident[0]).toBeCloseTo(1.0, 12);
      for (let k = 1; k < 8; k += 1) expect(Math.abs(ident[k])).toBeLessThan(1e-12);
      commSum += octonionCommutatorNorm(a, b);
      assocSum += octonionAssociatorNorm(a, b, c);
    }
    expect(commSum / 64).toBeGreaterThan(0.8);
    expect(assocSum / 64).toBeGreaterThan(0.6);

    // 2. Montague p_op < q_arg stratification
    expect(isMontagueStratified(3, 17)).toBe(true);
    expect(isMontagueStratified(17, 3)).toBe(false);
    expect(montagueApplyOctonion(3, 17)).not.toBeNull();
    expect(montagueApplyOctonion(17, 3)).toBeNull();

    // 3. Sequence-Order Reversal Benchmark (40 pairs with IDENTICAL prime bags!)
    const orderPairs: ReadonlyArray<readonly [string, string, number[]]> = [
      ['dog chases cat', 'cat chases dog', [5, 11, 17]],
      ['rain causes flood', 'flood causes rain', [7, 13, 19]],
      ['wolf hunts deer', 'deer hunts wolf', [5, 23, 29]],
      ['fire melts ice', 'ice melts fire', [11, 31, 37]],
      ['falcon eats snake', 'snake eats falcon', [13, 41, 43]],
      ['acid dissolves metal', 'metal dissolves acid', [17, 47, 53]],
      ['sun warms earth', 'earth warms sun', [19, 59, 61]],
      ['wind pushes sail', 'sail pushes wind', [23, 67, 71]],
      ['teacher grades student', 'student grades teacher', [29, 73, 79]],
      ['gravity pulls moon', 'moon pulls gravity', [31, 83, 89]],
      ['predator stalks prey', 'prey stalks predator', [37, 97, 101]],
      ['spark ignites gas', 'gas ignites spark', [41, 103, 107]],
      ['virus infects host', 'host infects virus', [43, 109, 113]],
      ['hammer strikes anvil', 'anvil strikes hammer', [47, 127, 131]],
      ['current heats wire', 'wire heats current', [53, 137, 139]],
      ['tide erodes cliff', 'cliff erodes tide', [59, 149, 151]],
      ['chef slices onion', 'onion slices chef', [61, 157, 163]],
      ['knight guards king', 'king guards knight', [67, 167, 173]],
      ['lens focuses beam', 'beam focuses lens', [71, 179, 181]],
      ['frost kills sprout', 'sprout kills frost', [73, 191, 193]]
    ];

    const octBank = new CompactMemoryBank({ smfWeight: 0, overlapWeight: 0.7, octonionWeight: 0.3, hilbertPolyaAlpha: 0.15 });
    const bagBank = new CompactMemoryBank({ smfWeight: 0, overlapWeight: 1.0, octonionWeight: 0 });
    const zeroSmf = SedenionMemoryField.zero();

    for (const [fwd, rev, primes] of orderPairs) {
      octBank.store(fwd, zeroSmf, primes);
      octBank.store(rev, zeroSmf, primes);
      bagBank.store(fwd, zeroSmf, primes);
      bagBank.store(rev, zeroSmf, primes);
    }

    const octSameScores: number[] = [];
    const octRevScores: number[] = [];
    const bagSameScores: number[] = [];
    const bagRevScores: number[] = [];
    for (const [fwd, rev, primes] of orderPairs) {
      const hits = octBank.recall({ primes, content: fwd }, 2);
      const hitFwd = hits.find((h) => h.trace.content === fwd)!;
      const hitRev = hits.find((h) => h.trace.content === rev)!;
      octSameScores.push(hitFwd.score);
      octRevScores.push(hitRev.score);

      const bagHits = bagBank.recall({ primes, content: fwd }, 2);
      const bFwd = bagHits.find((h) => h.trace.content === fwd)!;
      const bRev = bagHits.find((h) => h.trace.content === rev)!;
      bagSameScores.push(bFwd.score);
      bagRevScores.push(bRev.score);
    }

    expect(rocAuc(bagSameScores, bagRevScores)).toBeCloseTo(0.5, 5); // Bag-of-primes null is completely blind (0.500)
    expect(rocAuc(octSameScores, octRevScores)).toBeGreaterThanOrEqual(0.95);

    // 4. Phrase-Constituency Grouping Benchmark (identical word sequence, different bracketing!)
    const groupingPairs: ReadonlyArray<readonly [string, string, number[]]> = [
      ['(not all) (birds fly)', 'not (all (birds fly))', [3, 7, 19]],
      ['((old men) and women)', '(old (men and women))', [5, 11, 23]],
      ['((fast cars) and trucks)', '(fast (cars and trucks))', [7, 13, 29]],
      ['((red apples) or pears)', '(red (apples or pears))', [11, 17, 31]],
      ['(only (some whales) sing)', '((only some) (whales sing))', [13, 19, 37]],
      ['((deep sea) vents)', '(deep (sea vents))', [17, 23, 41]],
      ['((light metal) frame)', '(light (metal frame))', [19, 29, 43]],
      ['((dark matter) halo)', '(dark (matter halo))', [23, 31, 47]],
      ['((rare earth) magnet)', '(rare (earth magnet))', [29, 37, 53]],
      ['((cold fusion) claim)', '(cold (fusion claim))', [31, 41, 59]],
      ['((high voltage) line)', '(high (voltage line))', [37, 43, 61]],
      ['((pure quantum) state)', '(pure (quantum state))', [41, 47, 67]]
    ];

    const groupBank = new CompactMemoryBank({ smfWeight: 0, overlapWeight: 0.65, octonionWeight: 0.35 });
    for (const [g1, g2, primes] of groupingPairs) {
      groupBank.store(g1, zeroSmf, primes);
      groupBank.store(g2, zeroSmf, primes);
    }
    const gSame: number[] = [];
    const gAlt: number[] = [];
    for (const [g1, g2, primes] of groupingPairs) {
      const hits = groupBank.recall({ primes, content: g1 }, 2);
      gSame.push(hits.find((h) => h.trace.content === g1)!.score);
      gAlt.push(hits.find((h) => h.trace.content === g2)!.score);
    }
    expect(rocAuc(gSame, gAlt)).toBeGreaterThanOrEqual(0.90);

    // 5. 50,000-trace scale latency check (< 3.0 ms/query and < 1.0 ms overhead with 8D Octonion SoA scoring active)
    const FIRST_256: number[] = [];
    let cand = 2;
    while (FIRST_256.length < 256) {
      if (FIRST_256.every((p) => cand % p !== 0)) FIRST_256.push(cand);
      cand += cand === 2 ? 1 : 2;
    }
    const octPalette = Array.from({ length: 64 }, (_, k) =>
      composeOctonionPhrase(`concept_${k} interacts with field_${(k * 7) % 64}`)
    );
    const bigBank = new CompactMemoryBank({ capacity: 50_000, smfWeight: 0, overlapWeight: 0.75, octonionWeight: 0.25 });
    const ctrlBank = new CompactMemoryBank({ capacity: 50_000, smfWeight: 0, overlapWeight: 1.0, octonionWeight: 0 });
    for (let i = 0; i < 50_000; i += 1) {
      const p1 = FIRST_256[i % 256];
      const p2 = FIRST_256[((i >> 4) * 7 + 3) % 256];
      const p3 = FIRST_256[((i >> 8) * 13 + 11) % 256];
      const oct = octPalette[i & 63];
      bigBank.store(`trace_${i}`, zeroSmf, [p1, p2, p3], { octonion: oct });
      ctrlBank.store(`trace_${i}`, zeroSmf, [p1, p2, p3]);
    }
    const queries = Array.from({ length: 30 }, (_, q) => ({
      primes: [FIRST_256[(q * 11 + 5) % 256], FIRST_256[(q * 29 + 42) % 256], FIRST_256[(q * 53 + 117) % 256]],
      octonion: octPalette[q & 63]
    }));
    // Warmup JIT & settle post-allocation GC on both arms
    for (let w = 0; w < 15; w += 1) {
      ctrlBank.recall(queries[w], 5);
      bigBank.recall(queries[w], 5);
    }
    const tCtrl0 = performance.now();
    for (let q = 0; q < queries.length; q += 1) ctrlBank.recall(queries[q], 5);
    const avgCtrlMs = (performance.now() - tCtrl0) / queries.length;

    const t0 = performance.now();
    for (let q = 0; q < queries.length; q += 1) bigBank.recall(queries[q], 5);
    const avgMs = (performance.now() - t0) / queries.length;

    expect(avgMs).toBeLessThan(3.0);
    expect(avgMs - avgCtrlMs).toBeLessThan(1.0);
  });

  test('Gate 11C: exact 16D Sedenion zero-divisor tunneling, SO(2)-INT4 RelationalHologram >=6x shrink, and 2x2 U(1) plaquette vortex plateau', () => {
    // 1. Canonical Assay D zero-divisor verification: (e_3 + e_10)*(e_6 - e_15) === 0
    const e3p10 = new Float64Array(16);
    const e6m15 = new Float64Array(16);
    e3p10[3] = 1;
    e3p10[10] = 1;
    e6m15[6] = 1;
    e6m15[15] = -1;
    const prod = sedenionMultiply(e3p10, e6m15);
    let prodNorm = 0;
    for (let i = 0; i < 16; i += 1) prodNorm += prod[i] * prod[i];
    expect(prodNorm).toBe(0);
    expect(SEDENION_ZERO_DIVISOR_BANK.length).toBeGreaterThanOrEqual(8);

    // 2. Gating discipline: 0 activations during normal healthy Q&A; immediate escape on deadlock
    const field = SedenionMemoryField.identity();
    const healthy = field.tunnelOnDeadlock({
      lyapunovExponent: 0.08, // healthy chaos/ergodic exploration, NOT locked
      unresolvedEntropy: 0.8,
      safetyAllowed: true,
      step: 10
    });
    expect(healthy.tunneled).toBe(false);

    const before = field.clone();
    const escaped = field.tunnelOnDeadlock({
      lyapunovExponent: -0.02, // stalled attractor lockup
      unresolvedEntropy: 0.75,
      safetyAllowed: true,
      step: 25
    });
    expect(escaped.tunneled).toBe(true);
    expect(escaped.zeroDivisorNorm).toBe(0);
    expect(before.coherenceWith(field)).toBeLessThan(0.75); // escaped locked basin in 1 step!

    // Cooldown prevents erratic double-jumping
    const cooled = field.tunnelOnDeadlock({
      lyapunovExponent: -0.02,
      unresolvedEntropy: 0.75,
      safetyAllowed: true,
      step: 28,
      cooldownSteps: 12
    });
    expect(cooled.tunneled).toBe(false);

    // 3. SO(2)-INT4 + 2-Slice Delta-Sigma RelationalHologram (>= 6x shrink, <= 0.5% top-1 drift)
    const fpHologram = new RelationalHologram({ slots: 256, quantization: 'fp64' });
    const q4Hologram = new RelationalHologram({ slots: 256, quantization: 'so2-int4' });
    const predicates = ['is-a', 'has-part', 'capable-of', 'located-in'];
    for (let s = 0; s < 120; s += 1) {
      const pairs = predicates.map((p, idx) => ({
        predicate: p,
        object: `obj_${(s * 7 + idx * 19) % 90}`
      }));
      fpHologram.setTrace(`subj_${s}`, pairs);
      q4Hologram.setTrace(`subj_${s}`, pairs);
    }
    const shrinkRatio = fpHologram.traceMemoryBytes() / q4Hologram.traceMemoryBytes();
    expect(shrinkRatio).toBeGreaterThanOrEqual(6.0);

    let fpCorrect = 0;
    let q4Correct = 0;
    const totalQueries = 120 * predicates.length;
    for (let s = 0; s < 120; s += 1) {
      for (let idx = 0; idx < predicates.length; idx += 1) {
        const expected = `obj_${(s * 7 + idx * 19) % 90}`;
        if (fpHologram.candidates(`subj_${s}`, predicates[idx], 1)[0]?.object === expected) fpCorrect += 1;
        if (q4Hologram.candidates(`subj_${s}`, predicates[idx], 1)[0]?.object === expected) q4Correct += 1;
      }
    }
    const top1Drift = Math.abs(fpCorrect - q4Correct) / totalQueries;
    expect(top1Drift).toBeLessThanOrEqual(0.005);

    // 4. Blind 2x2 U(1) Plaquette Vortex Register (`100%` vortex charge preservation at 30% noise)
    const W = 12;
    const H = 12;
    const rng = mulberry32(20261220);
    const phases = new Float64Array(W * H);
    const cx = 5.5;
    const cy = 5.5;
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const clean = Math.atan2(y - cy, x - cx);
        const noise = (rng() * 2 - 1) * 0.30 * Math.PI;
        phases[y * W + x] = clean + noise;
      }
    }
    const charges = plaquettePhaseWinding2D(phases, W, H);
    let totalCharge = 0;
    let coreCharge = 0;
    for (let y = 0; y < H - 1; y += 1) {
      for (let x = 0; x < W - 1; x += 1) {
        const q = charges[y * (W - 1) + x];
        totalCharge += q;
        if (x === 5 && y === 5) coreCharge = q;
      }
    }
    expect(coreCharge).toBe(1);
    expect(totalCharge).toBe(1);
  });
});
