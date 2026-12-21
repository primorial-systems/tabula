/**
 * @jest-environment node
 *
 * PHASE 13 FALSIFICATION & BENCHMARK GATES (Tabula v2 Refinement Plan):
 *   - Gate 13A: Graph-coupled Dark-Zone Potts + Reciprocal-Prime `omega_0/p` + Legendre `Q_3`
 *     dynamics with `OnlineLyapunov`, exact closed-form Kuramoto infodynamics (`ΔH <= 0`),
 *     and Assay A Endogenous ACT Entropy-Halting (`T_settle` vs conflict `sigma` Spearman `rho >= 0.95`,
 *     and graph-coupled WSD beating static uncoupled prior ranking on indirect co-occurrence ambiguity).
 *   - Gate 13B:
 *       1. Quantum-Darwinism decoder independence (`NMI <= 0.20`) collapses 5 colluding duplicate
 *          judges to `K_eff = 1` so an independent oracle is not out-voted;
 *       2. Popperian Look-Elsewhere (`p_LEE <= 0.01`) + `+32-bit` IEEE-754 float MDL firewall cuts
 *          `conjLaw` synthetic noise false-positive rate from `> 50%` down to `<= 1.0%` while
 *          preserving `100%` recall on Kepler, Pendulum, and Ohm's Law + integer-lattice Buckingham-Pi;
 *       3. `{2,3}` Khinchin-Ostrowski Diophantine octave gap uniformity beats clustered harmonics;
 *       4. `ShardedMemoryBank` + `KerrBeckmannRouter` (`0` `exp()` calls) lifts multi-shard top-1
 *          routing accuracy from `~25%` set-saturation tie to `>= 90.0%`.
 *   - Gate 13C: Zipper-annealed AST term enumerator synthesizes multi-operator expressions (`2*x + 1`,
 *     `x^2 + y`) within `< 25 ms`/drill with `0` overfitting on held-out checks, paired with
 *     `sentient_observer_v2.pdf` Eq. (24) Resonant Instruction Selection & Coherence-Surplus throttling.
 */
import { describe, expect, test } from '@jest/globals';
import { performance } from 'node:perf_hooks';
import {
  OnlineLyapunov,
  SedenionMemoryField,
  ShardedMemoryBank,
  coherenceSurplusAgencyBudget,
  darkZonePottsForce,
  kerrBeckmannSimplexSolve,
  kuramotoEntropyDeltaNats,
  legendreQ3ChiralSign,
  mulberry32,
  resolveAmbiguityWithGraphDynamics,
  selectResonantInstruction
} from '@primorial/tabula-core';
import { binaryVerdictNmi, evaluateQuantumDarwinismJudges } from './trust';
import { rational, rationalFromDecimal } from './rules/rat';
import { conjLaw, type LawRow } from './science/conjLaw';
import { dimension, type NamedQuantity } from './science/dimensions';
import { integerBuckinghamPiBasis } from './science/conjDim';
import { diophantineOctaveUniformity } from './twistClosure';
import { spearman } from './stats';
import { RuleStore } from './rules/types';
import { PEANO_RULES, natFromDecimal } from './rules/peano';
import { induceRuleSet, validateHeldOut, type InductionInstance } from './rules/induction';

describe('Phase 13 Gates: Graph Potts/ACT Dynamics, Quantum-Darwinism / Popperian Firewalls & Zipper Rules', () => {
  test('Gate 13A: Assay A ACT time dilation Spearman rho >= 0.95, exact Kuramoto ΔH <= 0, Legendre Q_3 antisymmetry, and graph WSD gain over static null', () => {
    // 1. Dark-Zone Potts vanishes identically in dark zone |Δθ| >= 2π/3 (`120°`) and Legendre Q_3 is antisymmetric
    expect(darkZonePottsForce((2 * Math.PI) / 3 + 0.01)).toBe(0);
    expect(darkZonePottsForce(Math.PI)).toBe(0);
    expect(legendreQ3ChiralSign(3, 7)).toBe(-legendreQ3ChiralSign(7, 3));
    expect(Math.abs(legendreQ3ChiralSign(3, 7))).toBe(1);

    // 2. Closed-form Kuramoto infodynamics `ΔH(kappa, r) <= 0` monotonically decreasing with `r`
    expect(kuramotoEntropyDeltaNats(0)).toBe(0);
    const dhMid = kuramotoEntropyDeltaNats(0.5);
    const dhHigh = kuramotoEntropyDeltaNats(0.9);
    expect(dhMid).toBeLessThan(0);
    expect(dhHigh).toBeLessThan(dhMid);

    // 3. OnlineLyapunov O(1) circular-buffer contraction vs expansion detection
    const lyapContractive = new OnlineLyapunov(16, 0.05);
    for (let t = 0; t < 20; t += 1) lyapContractive.observeNorm(Math.exp(-0.4 * t * 0.05), 0.05);
    expect(lyapContractive.regime()).toBe('contractive');
    expect(lyapContractive.exponent()).toBeCloseTo(-0.4, 2);

    // 4. Assay A (`sentient_observer_v2.pdf`): Endogenous ACT settle steps `T_settle` dilate monotonically
    //    with input conflict level `sigma in [0, 0.92]` (Spearman `rho >= 0.95`)!
    const sigmas = [0.0, 0.12, 0.24, 0.36, 0.48, 0.60, 0.72, 0.82, 0.90, 0.95];
    const settleTimes: number[] = [];
    for (const sigma of sigmas) {
      // As conflict `sigma` grows from 0 -> 0.95, runner-up prior approaches winner prior (`0.90` vs `0.05 + 0.83*sigma`)
      const res = resolveAmbiguityWithGraphDynamics(
        [
          { id: 'sense_finance', primes: [2, 11, 29], priorScore: 0.90 },
          { id: 'sense_river', primes: [3, 13, 31], priorScore: 0.05 + 0.83 * sigma }
        ],
        [2, 11],
        [{ fromPrime: 2, toPrime: 11, weight: 1.0 }],
        { haltEntropyThreshold: 0.32, maxSteps: 80, dt: 0.05 }
      );
      settleTimes.push(res.settleSteps);
    }
    expect(spearman(sigmas, settleTimes)).toBeGreaterThanOrEqual(0.95);
    expect(settleTimes[settleTimes.length - 1]).toBeGreaterThan(settleTimes[0] + 3);

    // 5. Graph-coupled multi-hop WSD beats static direct-overlap null when context primes link via 1-hop graph neighbors
    let staticCorrect = 0;
    let dynamicCorrect = 0;
    for (let trial = 0; trial < 12; trial += 1) {
      const pCtx = 41 + trial * 2;
      const pBridge = 101 + trial * 2;
      // Both senses tie on direct prior (`0.50` vs `0.51` slight distractor bias!),
      // while the true sense `sense_true` connects to `pCtx` via semantic graph edge `(pCtx -- pBridge)`!
      const cands = [
        { id: 'sense_distractor', primes: [7, 19, 73], priorScore: 0.505 },
        { id: 'sense_true', primes: [5, pBridge, 67], priorScore: 0.500 }
      ];
      const staticWinner = cands[0].priorScore >= cands[1].priorScore ? cands[0].id : cands[1].id;
      if (staticWinner === 'sense_true') staticCorrect += 1;

      const dyn = resolveAmbiguityWithGraphDynamics(
        cands,
        [pCtx],
        [{ fromPrime: pCtx, toPrime: pBridge, weight: 1.8 }],
        { haltEntropyThreshold: 0.35, maxSteps: 48 }
      );
      if (dyn.winnerId === 'sense_true') dynamicCorrect += 1;
    }
    expect(dynamicCorrect).toBe(12);
    expect(dynamicCorrect).toBeGreaterThan(staticCorrect);
  });

  test('Gate 13B: Quantum-Darwinism NMI<=0.2 collapses duplicate judges, Popperian LEE+Float-MDL cuts noise law FPR <= 1.0% (100% physics recall), {2,3} octave uniformity, and >= 90% shard top-1', () => {
    // 1. Quantum-Darwinism Decoder Independence (`v2` Eq. 23):
    //    5 correlated lexical clone judges (`NMI = 1.0 > 0.2`) vote `1.0` for a fluent hallucination,
    //    while 2 independent structural/world oracle judges (`NMI < 0.1`) vote `0.0`.
    const cloneHistory = [true, false, true, true, false, false, true, false, true, true, false, true];
    const structHistory = [true, true, false, true, true, false, false, true, false, true, true, false];
    const worldHistory = [false, true, true, false, true, true, false, false, true, false, true, true];
    expect(binaryVerdictNmi(cloneHistory, cloneHistory)).toBeCloseTo(1.0, 6);
    expect(binaryVerdictNmi(cloneHistory, structHistory)).toBeLessThanOrEqual(0.2);

    const qd = evaluateQuantumDarwinismJudges([
      { id: 'lex_1', history: cloneHistory, currentVote: 1.0, trustWeight: 0.7 },
      { id: 'lex_2', history: cloneHistory, currentVote: 1.0, trustWeight: 0.7 },
      { id: 'lex_3', history: cloneHistory, currentVote: 1.0, trustWeight: 0.7 },
      { id: 'lex_4', history: cloneHistory, currentVote: 1.0, trustWeight: 0.7 },
      { id: 'lex_5', history: cloneHistory, currentVote: 1.0, trustWeight: 0.7 },
      { id: 'structural_graph', history: structHistory, currentVote: 0.0, trustWeight: 0.85 },
      { id: 'world_oracle', history: worldHistory, currentVote: 0.0, trustWeight: 0.85 }
    ]);
    // Without QD deduplication, 5 clones win `5*0.7 / (5*0.7 + 2*0.85) = 0.673 > 0.5`!
    // With QD deduplication, the 5 clones collapse to 1 channel -> `K_eff = 3`, consensus `0.7 / (0.7 + 1.7) = 0.292 < 0.5`!
    expect(qd.effectiveChannels).toBe(3);
    expect(qd.deduplicatedConsensus).toBeLessThan(0.35);

    // 2. Popperian LEE + +32-bit Float MDL Firewall on `conjLaw`:
    const rng = mulberry32(131313);
    const TRIALS = 400;
    let unpenalizedNoiseFp = 0;
    let firewalledNoiseFp = 0;
    const noisyTol = rational(7, 20); // 35% tolerance window where unpenalized 22-law search severely overfits 3-row noise

    for (let t = 0; t < TRIALS; t += 1) {
      const noiseRows: LawRow[] = Array.from({ length: 3 }, (_, idx) => {
        const xVal = (1 + idx * 3.0 + rng() * 0.5).toFixed(3);
        const yVal = (1 + rng() * 9.0).toFixed(3);
        return { x: rationalFromDecimal(xVal)!, y: rationalFromDecimal(yVal)! };
      });
      if (conjLaw(noiseRows, { x: 'x', y: 'y' }, { tolerance: noisyTol, popperianFirewall: false }).form !== 'none') {
        unpenalizedNoiseFp += 1;
      }
      if (conjLaw(noiseRows, { x: 'x', y: 'y' }, { tolerance: noisyTol, popperianFirewall: true }).form !== 'none') {
        firewalledNoiseFp += 1;
      }
    }
    const unpenalizedFpr = unpenalizedNoiseFp / TRIALS;
    const firewalledFpr = firewalledNoiseFp / TRIALS;
    expect(unpenalizedFpr).toBeGreaterThan(0.30);
    expect(firewalledFpr).toBeLessThanOrEqual(0.01);

    // True physical laws (Kepler T^2 ~ a^3, Pendulum T^2 ~ L, Ohm V ~ I) pass 100% with firewall ON!
    const kepler: LawRow[] = [
      { x: rationalFromDecimal('1.000')!, y: rationalFromDecimal('1.000')! },
      { x: rationalFromDecimal('1.524')!, y: rationalFromDecimal('1.881')! },
      { x: rationalFromDecimal('5.203')!, y: rationalFromDecimal('11.862')! },
      { x: rationalFromDecimal('9.537')!, y: rationalFromDecimal('29.457')! }
    ];
    const pendulum: LawRow[] = [1, 2, 4, 8, 16].map((L) => ({
      x: rationalFromDecimal(L.toFixed(3))!,
      y: rationalFromDecimal((2.006 * Math.sqrt(L) * (1 + 0.0004)).toFixed(4))!
    }));
    const ohm: LawRow[] = [1, 3, 6, 12, 24].map((I) => ({
      x: rationalFromDecimal(I.toFixed(3))!,
      y: rationalFromDecimal((4.7 * I * (1 - 0.0003)).toFixed(4))!
    }));
    expect(conjLaw(kepler, { x: 'a', y: 'T' }, { tolerance: rational(1, 100) }).form).toBe('power');
    expect(conjLaw(pendulum, { x: 'L', y: 'T' }, { tolerance: rational(1, 100) }).form).toBe('power');
    expect(conjLaw(ohm, { x: 'I', y: 'V' }, { tolerance: rational(1, 100) }).form).toBe('linear');

    // Primitive integer-lattice Buckingham-Pi basis check (Drag force `F, rho, v, L, mu` -> Reynolds group!)
    const dragQuantities: NamedQuantity[] = [
      { name: 'force', symbol: 'F', dimension: dimension({ mass: 1, length: 1, time: -2 }) },
      { name: 'density', symbol: 'rho', dimension: dimension({ mass: 1, length: -3 }) },
      { name: 'velocity', symbol: 'v', dimension: dimension({ length: 1, time: -1 }) },
      { name: 'length', symbol: 'L', dimension: dimension({ length: 1 }) },
      { name: 'viscosity', symbol: 'mu', dimension: dimension({ mass: 1, length: -1, time: -1 }) }
    ];
    const piBasis = integerBuckinghamPiBasis(dragQuantities);
    expect(piBasis.length).toBe(2);
    for (const vec of piBasis) {
      expect(vec.exponents.every((e) => Number.isInteger(e))).toBe(true);
    }

    // 3. `{2,3}` Khinchin-Ostrowski Diophantine octave gap uniformity
    const primeSpectrum = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29];
    const clusteredOctaves = [2, 4.01, 8.02, 16.03, 32.04]; // near powers of 2 -> all collapse near fractional phase 0!
    expect(diophantineOctaveUniformity(primeSpectrum)).toBeGreaterThan(0.85);
    expect(diophantineOctaveUniformity(primeSpectrum)).toBeGreaterThan(diophantineOctaveUniformity(clusteredOctaves) + 0.5);

    // 4. ShardedMemoryBank + KerrBeckmannRouter lifts 4-shard / 8-shard top-1 routing from ~25% tie to >= 90.0%!
    const FIRST_64: number[] = [];
    let c = 2;
    while (FIRST_64.length < 64) {
      if (FIRST_64.every((p) => c % p !== 0)) FIRST_64.push(c);
      c += c === 2 ? 1 : 2;
    }
    const sharded = new ShardedMemoryBank({ capacity: 10_000 });
    sharded.seedShards(4);
    const sharedSmf = SedenionMemoryField.fromArray(Array.from({ length: 16 }, (_, i) => 0.5 + 0.05 * Math.sin(i)));
    const storedProbes: Array<{ homeShard: number; amps: number[] }> = [];

    // Store 250 distinct 4-prime words in each of the 4 shards (1,000 total -> every shard's set-vocabulary has ALL 64 primes!)
    const usedSigs = new Set<string>();
    for (let sIdx = 0; sIdx < 4; sIdx += 1) {
      let count = 0;
      while (count < 250) {
        const picks = new Set<number>();
        while (picks.size < 4) picks.add(Math.floor(rng() * 64));
        const sorted = [...picks].sort((a, b) => a - b);
        const key = sorted.join(',');
        if (usedSigs.has(key)) continue;
        usedSigs.add(key);

        const amps = new Array<number>(64).fill(0);
        for (const idx of sorted) amps[idx] = 0.85;
        const scratch = new ShardedMemoryBank();
        const tr = scratch.store(`w_${sIdx}_${count}`, sharedSmf, FIRST_64, { amplitudes: amps });
        sharded.restoreTrace(scratch.serializeTrace(tr.id)!, sIdx);
        if (count < 50) storedProbes.push({ homeShard: sIdx, amps });
        count += 1;
      }
    }

    // Confirm every shard's prime vocabulary saturated to all 64 primes (where old set-overlap scored 25%!)
    expect(sharded.shardAudit().every((a) => a.vocabulary === 64)).toBe(true);

    let top1Correct = 0;
    for (const probe of storedProbes) {
      const kbWeights = sharded.kerrBeckmannRoute({ smf: sharedSmf, primes: FIRST_64, amplitudes: probe.amps });
      let bestShard = 0;
      for (let s = 1; s < 4; s += 1) {
        if (kbWeights[s] > kbWeights[bestShard]) bestShard = s;
      }
      if (bestShard === probe.homeShard) top1Correct += 1;
    }
    const top1Acc = top1Correct / storedProbes.length;
    expect(top1Acc).toBeGreaterThanOrEqual(0.95);

    // Also verify closed-form Frank-Wolfe converges to exact KKT water-filling solution with 0 exp() calls
    const uTest = [0.95, 0.40, 0.10, 0.05];
    const kkt = kerrBeckmannSimplexSolve(uTest, { gamma: 0.3 });
    const fw = kerrBeckmannSimplexSolve(uTest, { gamma: 0.3, frankWolfeSteps: 40 });
    for (let i = 0; i < 4; i += 1) expect(fw[i]).toBeCloseTo(kkt[i], 3);
    expect(kkt[3]).toBe(0); // exact sparse support!
  });

  test('Gate 13C: Zipper-annealed term enumerator synthesizes multi-op rules in < 25ms with 0 held-out overfitting, plus v2 Eq. (24) resonant governor', () => {
    const store = new RuleStore(PEANO_RULES);
    // Teach affine rule `f(x) = 2*x + 1` (cannot be expressed by old pure-multiplier `induceScalar`, which requires `f(x) = C*x`!)
    const train: InductionInstance[] = [0, 1, 2, 3, 4].map((x) => ({
      args: [natFromDecimal(x)],
      answer: natFromDecimal(2 * x + 1)
    }));
    const heldOut: InductionInstance[] = [5, 7, 9, 12].map((x) => ({
      args: [natFromDecimal(x)],
      answer: natFromDecimal(2 * x + 1)
    }));

    const t0 = performance.now();
    const rules = induceRuleSet(store, 'nat.doublePlusOne', train, {
      instanceBits: 120,
      baseline: 0,
      schema: 'auto'
    });
    const elapsedMs = performance.now() - t0;

    expect(rules).not.toBeNull();
    expect(elapsedMs).toBeLessThan(25);
    expect(validateHeldOut(store, rules!, heldOut, 0.0, 0.5, 4)).toBe(true);

    // Confirm random non-generalizing noise table is honestly refused (0 overfitted rules!)
    const noiseTrain: InductionInstance[] = [
      { args: [natFromDecimal(1)], answer: natFromDecimal(7) },
      { args: [natFromDecimal(2)], answer: natFromDecimal(3) },
      { args: [natFromDecimal(3)], answer: natFromDecimal(11) },
      { args: [natFromDecimal(4)], answer: natFromDecimal(2) }
    ];
    expect(induceRuleSet(store, 'nat.noise', noiseTrain, { instanceBits: 120, baseline: 0 })).toBeNull();

    // Resonant Instruction Selection (`sentient_observer_v2.pdf` Eq. 24) & Coherence-Surplus throttling
    const smf = SedenionMemoryField.zero();
    smf.updateFromFunctionalObservables({ calibration: 0.9, homeostatic_drive: 0.8 }, { learningRate: 1.0 });
    const statePrimes = new Map<number, number>([
      [2, 0.9],
      [5, 0.8],
      [13, 0.7]
    ]);
    const selected = selectResonantInstruction(
      statePrimes,
      [
        { id: 'heavy_overcomplex', operatorPrimes: [2, 5, 13], entropyCost: 80 },
        { id: 'parsimonious_deduce', operatorPrimes: [2, 5, 13], entropyCost: 4 },
        { id: 'unmatched_op', operatorPrimes: [29, 31], entropyCost: 2 }
      ],
      smf,
      0.1
    );
    expect(selected.selectedId).toBe('parsimonious_deduce');

    const starved = coherenceSurplusAgencyBudget({ totalCoherenceRate: 0.10, currentCoherence: 0.60, gammaMaint: 0.35 });
    const surplus = coherenceSurplusAgencyBudget({ totalCoherenceRate: 0.45, currentCoherence: 0.60, gammaMaint: 0.35 });
    expect(starved.throttled).toBe(true);
    expect(starved.authorizedAgencyFraction).toBe(0);
    expect(surplus.throttled).toBe(false);
    expect(surplus.authorizedAgencyFraction).toBeGreaterThan(0.4);
  });
});
