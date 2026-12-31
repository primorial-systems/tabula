/**
 * Rank 3A Verification Suite:
 *   - P034: Hurwitz-safe S^15 Geodesic SLERP, All 16 Functional SMF Axis Updates,
 *           & Canonical Moreno Zero-Divisor Tunneling Assays
 *   - P036/P037: Inflationary Prime Operator Chains, Strong Normalization & Confluence
 *   - P038: Mod-30 3x7 Matrix Language & Non-Commutative Unit-Sedenion Rotor Folds
 *   - P039: k >= 1 108-Degree Triadic Prime Fusion
 */
import { describe, it, expect } from '@jest/globals';
import {
  MOD30_COPRIME_RESIDUES,
  MOD30_LETTER_TABLE,
  MOD30_MATRIX_PRIMES,
  SMF_DIMENSION,
  SMF_FUNCTIONAL_AXIS_NAMES,
  SedenionMemoryField,
  SemanticObserver,
  canonical108Triad,
  canonicalMorenoZeroDivisorPair,
  computeAllSMFFunctionalObservables,
  discoursePrefixEntails,
  evaluateDiscourseSequence,
  evaluatePrimeTerm,
  foldMod30WordToSedenion,
  inflationaryPrimeApply,
  isExactPadicTwistClosed,
  isWellFormedPrimeTerm,
  parseMod30Word,
  primeFuse,
  primeModifier,
  primeNoun,
  runCayleyDicksonAlgebraAssay,
  runSedenionMorenoTunnelAssay,
  s15GeodesicDistance,
  s15GeodesicSlerp,
  sedenionNorm,
  sedenionSemanticDistance,
  verifyPrimeTermConfluence,
  verifyTriadicSeedClosure
} from '../../src/semantic';
import { freshKernel } from './helpers';

function l2Diff(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

describe('P034: S^15 Geodesic Sedenion SMF, All 16 Axes & Moreno Tunneling Assays', () => {
  it('maintains S^15 SLERP unit-norm drift < 1e-12 across arbitrary, orthogonal, collinear & antipodal pairs', () => {
    const moreno = canonicalMorenoZeroDivisorPair();
    expect(moreno.productNorm).toBeLessThan(1e-15);

    const tSamples = [0, 0.05, 0.25, 0.5, 0.75, 0.95, 1];
    for (const t of tSamples) {
      const mid = s15GeodesicSlerp(moreno.unitA, moreno.unitB, t);
      expect(Math.abs(sedenionNorm(mid) - 1)).toBeLessThan(1e-12);
    }

    // Monotonic geodesic distance along S^15 arc
    const d0 = s15GeodesicDistance(moreno.unitA, s15GeodesicSlerp(moreno.unitA, moreno.unitB, 0.25));
    const d1 = s15GeodesicDistance(moreno.unitA, s15GeodesicSlerp(moreno.unitA, moreno.unitB, 0.75));
    expect(d1).toBeGreaterThan(d0);

    // Near-collinear & exact antipodal handling (both shortestArc true & false)
    const antipodalNeg = Array.from(moreno.unitA, v => -v);
    const shortMid = s15GeodesicSlerp(moreno.unitA, antipodalNeg, 0.5, { shortestArc: true });
    expect(Math.abs(sedenionNorm(shortMid) - 1)).toBeLessThan(1e-12);

    const longMid = s15GeodesicSlerp(moreno.unitA, antipodalNeg, 0.5, { shortestArc: false });
    expect(Math.abs(sedenionNorm(longMid) - 1)).toBeLessThan(1e-12);
    // Midpoint on antipodal circle is orthogonal to endpoint
    let dot = 0;
    for (let i = 0; i < 16; i += 1) dot += moreno.unitA[i] * longMid[i];
    expect(Math.abs(dot)).toBeLessThan(1e-12);

    // SedenionMemoryField class wrappers
    const f0 = SedenionMemoryField.fromArray(Array.from(moreno.unitA));
    const f1 = SedenionMemoryField.fromArray(Array.from(moreno.unitB));
    const fMid = SedenionMemoryField.geodesicSlerp(f0, f1, 0.5);
    expect(fMid.width).toBe(SMF_DIMENSION);
    expect(Math.abs(fMid.norm() - 1)).toBeLessThan(1e-12);

    f0.geodesicSlerpTo(f1, 0.5);
    expect(l2Diff(f0.rawComponents(), fMid.rawComponents())).toBeLessThan(1e-12);
  });

  it('computes and updates all 16 SMF axes geodesically on S^15', () => {
    expect(SMF_FUNCTIONAL_AXIS_NAMES).toHaveLength(16);

    const observables = computeAllSMFFunctionalObservables({
      fieldState: {
        primes: [2, 3, 5, 7, 11],
        phases: [0.1, 0.2, 0.15, 2.9, 3.0],
        amplitudes: [0.9, 0.8, 0.7, 0.4, 0.3],
        coherence: 0.78
      },
      identityPhases: [0.1, 0.2, 0.1, 0.2, 0.1],
      compositionDepth: 3,
      maxCompositionDepth: 8,
      stateTransformRate: 0.22,
      currentEntropy: 1.4,
      previousEntropy: 1.7,
      targetEntropy: 1.0,
      maxEntropy: 2.3,
      dt: 1.0,
      novelAttractorRate: 0.3,
      expectedCalibrationError: 0.08,
      crossBoundaryAlignment: 0.85,
      actionSuccessEma: 0.9,
      tickRate: 0.6,
      maxTickRate: 2.0,
      broadcastPassRate: 0.95
    });

    for (const axisName of SMF_FUNCTIONAL_AXIS_NAMES) {
      const val = observables[axisName];
      expect(Number.isFinite(val)).toBe(true);
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThanOrEqual(1);
    }
    expect(observables.integration).toBeCloseTo(0.78, 12);
    expect(observables.contrast_register).toBeGreaterThan(0);
    expect(observables.predictive_traction).toBeCloseTo(0.3, 12);
    expect(observables.calibration).toBeCloseTo(0.92, 12);

    const smf = SedenionMemoryField.identity();
    const firstUpdated = smf.updateFromFunctionalObservables(observables, {
      learningRate: 0.4,
      geodesic: true
    });
    expect(firstUpdated).toBe(16);
    expect(Math.abs(smf.norm() - 1)).toBeLessThan(1e-12);

    const secondUpdated = smf.updateFromFunctionalObservables(
      { ...observables, integration: 0.99, predictive_traction: 0.8 },
      { learningRate: 0.35, geodesic: true }
    );
    expect(secondUpdated).toBe(16);
    expect(Math.abs(smf.norm() - 1)).toBeLessThan(1e-12);
  });

  it('wires all 16 functional SMF axis updates cleanly into SemanticObserver with atomic rollback', async () => {
    const kernel = await freshKernel();
    const observer = new SemanticObserver({
      kernel,
      primeCount: 16,
      gridSize: 64,
      smfUpdateMode: 'functional-16'
    });
    await observer.initialize();

    observer.setConstituencyDepth(4, 8);
    observer.recordActionOutcome(true, 1.0);
    observer.recordCalibrationOutcome(0.9, true, 1.0);
    observer.recordAffiliativeAlignment(0.88, 1.0);
    observer.processInput([2, 3, 5, 7], 0.8);
    observer.tick(0.016);
    observer.storeMemory('identity-anchor', { metadata: { identity: true } });
    observer.tick(0.016);

    const funcSmf = observer.getFunctionalMemoryField();
    const obs = observer.getLastFunctionalObservables();
    expect(Math.abs(funcSmf.norm() - 1)).toBeLessThan(1e-12);
    expect(Math.abs(observer.getMemoryField().norm() - 1)).toBeLessThan(1e-12);
    expect(obs.constituency_depth).toBeCloseTo(0.5, 12);
    expect(obs.efficacy).toBeCloseTo(1, 12);
    expect(obs.calibration).toBeCloseTo(0.9, 12);
    expect(obs.affiliative_valence).toBeCloseTo(0.88, 12);
    expect(obs.horizon_scope).toBeGreaterThan(0);

    // Invalid dt triggers atomic rollback without mutating functionalSmf
    const snapBeforeFail = observer.getFunctionalMemoryField().toArray();
    expect(() => observer.tick(-0.1)).toThrow();
    expect(observer.getFunctionalMemoryField().toArray()).toEqual(snapBeforeFail);

    observer.dispose();
  });

  it('passes Cayley-Dickson Assay D and canonical Moreno zero-divisor tunneling assay', () => {
    const assayD = runCayleyDicksonAlgebraAssay(120, 2026);
    expect(assayD.passed).toBe(true);
    expect(assayD.complex.meanCommutatorNorm).toBeLessThan(1e-12);
    expect(assayD.quaternion.meanCommutatorNorm).toBeGreaterThan(0.5);
    expect(assayD.quaternion.meanAssociatorNorm).toBeLessThan(1e-12);
    expect(assayD.octonion.meanAssociatorNorm).toBeGreaterThan(0.5);
    expect(assayD.octonion.maxNormMultiplicationDrift).toBeLessThan(1e-12);
    expect(assayD.canonicalMorenoZeroDivisorNorm).toBeLessThan(1e-15);

    const tunnelAssay = runSedenionMorenoTunnelAssay();
    expect(tunnelAssay.passed).toBe(true);
    expect(tunnelAssay.pairAxes).toEqual([3, 10, 6, 15]);
    expect(tunnelAssay.canonicalMorenoProductNorm).toBeLessThan(1e-15);
    expect(tunnelAssay.blockedOnSafetyOrCooldown).toBe(true);
    expect(tunnelAssay.postTunnelNormDrift).toBeLessThan(1e-12);
    expect(tunnelAssay.slerpMaxUnitNormDrift).toBeLessThan(1e-12);
    expect(tunnelAssay.prePostCosineSimilarity).toBeLessThan(0.95);
  });
});

describe('P036/P037/P038/P039: Confluent Prime Calculi & Mod-30 Rotor Folds', () => {
  it('enforces P036/P037 inflationary operator chains, subject reduction, confluence & prefix entailment', () => {
    expect(inflationaryPrimeApply(11, 5)).toBe(17);
    expect(inflationaryPrimeApply(13, 7)).toBe(23);
    expect(() => inflationaryPrimeApply(7, 11)).toThrow();

    // Valid nested multi-redex term:
    // A(5, N(11)) -> N(17), FUSE(N(3), N(11), N(17)) -> N(31), A(7, N(13)) -> N(23)
    // FUSE(17, 31, 23) -> N(71), A(3, N(71)) -> N(79)
    const nested = primeModifier(
      3,
      primeFuse(
        primeModifier(5, primeNoun(11)),
        primeFuse(primeNoun(3), primeNoun(11), primeNoun(17)),
        primeModifier(7, primeNoun(13))
      )
    );
    expect(isWellFormedPrimeTerm(nested)).toBe(true);

    const evalRes = evaluatePrimeTerm(nested);
    expect(evalRes.value).toBe(79);
    expect(evalRes.steps).toBe(5);

    const conf = verifyPrimeTermConfluence(nested);
    expect(conf.stronglyNormalizing).toBe(true);
    expect(conf.confluent).toBe(true);
    expect(conf.normalForms).toEqual(['N(79)']);
    expect(conf.uniqueValue).toBe(79);
    expect(conf.visitedEdges).toBeGreaterThan(10);

    // Stratification violation rejected cleanly
    const bad = primeModifier(19, primeNoun(11));
    expect(isWellFormedPrimeTerm(bad)).toBe(false);

    // P037 discourse sequence & Heyting prefix entailment
    const seq1 = evaluateDiscourseSequence([primeNoun(7), nested]);
    const seq2 = evaluateDiscourseSequence([primeNoun(7), nested, primeNoun(89)]);
    expect(seq1).toEqual([7, 79]);
    expect(discoursePrefixEntails(seq1, seq2)).toBe(true);
    expect(discoursePrefixEntails(seq2, seq1)).toBe(false);
  });

  it('enforces P039 k >= 1 108-deg canonical triad selection at P=601 and seed closure', () => {
    const triad601 = canonical108Triad(601);
    const [p, q, r] = triad601.triad;
    expect(p + q + r).toBe(601);
    expect(p).toBe(3); // k >= 1 prevents k=0 large-prime asymptotic collapse
    expect(triad601.harmonicK).toBeGreaterThanOrEqual(1);
    expect(triad601.twistDeg).toBeGreaterThan(108);
    expect(triad601.deltaDeg).toBeLessThan(15);

    const closure = verifyTriadicSeedClosure([3, 5, 7, 11, 13, 17], 500);
    expect(closure.complete).toBe(true);
    expect(closure.missingPrimes).toEqual([]);
  });

  it('implements P038 3x7 mod-30 matrix, exact p-adic closure & non-commutative rotor folds (||S(OL)-S(LO)|| > 0.2)', () => {
    expect(MOD30_COPRIME_RESIDUES).toEqual([1, 7, 11, 13, 17, 19, 23, 29]);
    expect(MOD30_MATRIX_PRIMES).toEqual([7, 11, 13, 17, 19, 23, 29]);
    expect(Object.keys(MOD30_LETTER_TABLE).length).toBe(24); // 21 primary + K, Y, V alternates

    const zacar = parseMod30Word('ZACAR');
    expect(zacar.primes).toEqual([29, 7, 7, 7, 23]);
    expect(zacar.totalTwistDeg).toBeCloseTo(182.35, 1);
    expect(zacar.approxTwistClosed).toBe(false);

    // Exact p-adic closure: 7 copies of prime 7 + 11 copies of prime 11 -> sum(1/p) = 2
    expect(isExactPadicTwistClosed([...Array(7).fill(7), ...Array(11).fill(11)])).toBe(true);
    expect(isExactPadicTwistClosed([7, 7, 11])).toBe(false);

    // Non-commutative unit-sedenion rotor folds: ||S('OL') - S('LO')|| > 0.2
    const sOL = foldMod30WordToSedenion('OL');
    const sLO = foldMod30WordToSedenion('LO');
    expect(Math.abs(sedenionNorm(sOL) - 1)).toBeLessThan(1e-12);
    expect(Math.abs(sedenionNorm(sLO) - 1)).toBeLessThan(1e-12);

    const diffOL = l2Diff(sOL, sLO);
    expect(diffOL).toBeGreaterThan(0.2);
    expect(sedenionSemanticDistance(sOL, sOL)).toBeLessThan(1e-12);
    expect(sedenionSemanticDistance(sOL, sLO)).toBeGreaterThan(0.01);
  });
});
