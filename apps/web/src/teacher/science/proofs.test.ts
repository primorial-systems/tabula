/**
 * `proof.smallmodel` and `proof.induct` (docs/SCIENCE_OPERATORS.md, build
 * order step 6).
 *
 * The distinction this suite exists to hold: **checking is not proving.**
 * "It works for n = 0 to 8" is the most common wrong proof there is, and the
 * small model here has no verdict named "proved" to return — the best it can
 * say is that it found no counterexample, and it says out loud that raising
 * the bound will never change that.
 *
 * Induction, meanwhile, really does prove, and it needs no new machinery:
 * the Peano deck IS a base case and a step case written as rewrites, and
 * assuming the hypothesis is adding one rule to the store.
 */
import { describe, expect, test } from '@jest/globals';
import { natFromDecimal, PEANO_RULES } from '../rules/peano';
import { tLit, tSym, type Term } from '../rules/terms';
import { attemptProof, proofInduct, proofSmallModel, type NaturalStatement } from './proofs';

const add = (left: Term, right: Term): Term => tSym('nat.add', [left, right]);
const mul = (left: Term, right: Term): Term => tSym('nat.mul', [left, right]);
const zero = tSym('nat.z');

/** True, and provable by induction: the step is one rewrite plus the IH. */
const ADD_ZERO: NaturalStatement = {
  name: 'adding zero changes nothing',
  left: (n) => add(n, zero),
  right: (n) => n
};

/** False from n = 1 on. */
const MUL_ZERO: NaturalStatement = {
  name: 'multiplying by zero changes nothing',
  left: (n) => mul(n, zero),
  right: (n) => n
};

/** True for the first nine naturals and false forever after. */
const UNDER_NINE: NaturalStatement = {
  name: 'every number is less than nine',
  left: (n) => tSym('nat.lt', [n, natFromDecimal(9)]),
  right: () => tLit(true)
};

describe('proof.smallmodel can refute and cannot prove', () => {
  test('it finds the counterexample, and names both sides', () => {
    const verdict = proofSmallModel(PEANO_RULES, MUL_ZERO);
    expect(verdict.verdict).toBe('refuted');
    if (verdict.verdict !== 'refuted') return;
    expect(verdict.at).toBe(1);
    expect(verdict.left).toBe('0');
    expect(verdict.right).toBe('1');
  });

  test('and when it finds nothing it says so in a word that is not "proved"', () => {
    const verdict = proofSmallModel(PEANO_RULES, ADD_ZERO, { upTo: 12 });
    expect(verdict.verdict).toBe('no-counterexample');
    expect(verdict.verdict === 'no-counterexample' && verdict.note).toContain('That is not a proof');
  });

  test('the case that makes the distinction worth holding', () => {
    // Nine cases of agreement and then a counterexample. A system that
    // called the first result a proof would have been wrong about the
    // second, and it would have been confident.
    expect(proofSmallModel(PEANO_RULES, UNDER_NINE, { upTo: 8 }).verdict).toBe('no-counterexample');
    const refuted = proofSmallModel(PEANO_RULES, UNDER_NINE, { upTo: 9 });
    expect(refuted.verdict).toBe('refuted');
    expect(refuted.verdict === 'refuted' && refuted.at).toBe(9);
  });
});

describe('proof.induct proves, through the same rewrite engine', () => {
  test('adding zero changes nothing — base case and step, both reductions', () => {
    const verdict = proofInduct(PEANO_RULES, ADD_ZERO);
    expect(verdict.verdict).toBe('proved');
    if (verdict.verdict !== 'proved') return;
    expect(verdict.base).toContain('at zero both sides are 0');
    // The step is exactly: nat.add-s peels one successor, and the induction
    // hypothesis closes what is left.
    expect(verdict.ruleIds).toContain('nat.add-s');
    expect(verdict.ruleIds).toContain('proof.ih');
  });

  test('a false statement fails at the base case when that is where it fails', () => {
    const verdict = proofInduct(PEANO_RULES, { name: 'one equals zero', left: () => tSym('nat.s', [zero]), right: () => zero });
    expect(verdict.verdict).toBe('base-fails');
    expect(verdict.verdict === 'base-fails' && verdict.reason).toContain('1 and 0');
  });

  test('a step it cannot close is reported as a failure to prove, not as a falsehood', () => {
    const verdict = proofInduct(PEANO_RULES, UNDER_NINE);
    expect(verdict.verdict).toBe('step-fails');
    expect(verdict.verdict === 'step-fails' && verdict.reason).toContain('not the same as the claim being false');
  });
});

describe('the small model runs first, always', () => {
  test('a refuted statement is never handed to the prover', () => {
    const attempt = attemptProof(PEANO_RULES, MUL_ZERO);
    expect(attempt.smallModel.verdict).toBe('refuted');
    // Not merely unproved: not attempted. The prover would have spent its
    // fuel failing to prove something already known to be false.
    expect(attempt.induction).toBe(null);
  });

  test('and one it cannot refute goes through to the proof', () => {
    const attempt = attemptProof(PEANO_RULES, ADD_ZERO, { upTo: 6 });
    expect(attempt.smallModel.verdict).toBe('no-counterexample');
    expect(attempt.induction?.verdict).toBe('proved');
  });
});
