/**
 * `conj.dim` AND `check.units` — the first generator and its refuter, tested
 * together because the operator plan's governing rule is that they ship
 * together (docs/SCIENCE_OPERATORS.md, "Build order").
 *
 * The pair is the plan's starting point for one reason: validation here is
 * decidable. The generator proposes only what the arithmetic forces, the
 * refuter rejects what the arithmetic forbids, and neither of them needs an
 * experiment, a corpus or an opinion. Whatever the observer says about
 * dimensions, it can defend.
 */
import { describe, expect, test } from '@jest/globals';
import { rational } from '../rules/rat';
import { checkUnits, dimensionOf, div, mul, num, pow, qty, add } from './checkUnits';
import { conjDim, dimensionOfTerms } from './conjDim';
import { dimEqual, dimension, dimensionOfNoun, type NamedQuantity } from './dimensions';

const LENGTH = dimension({ length: 1 });
const MASS = dimension({ mass: 1 });
const TIME = dimension({ time: 1 });
const SPEED = dimension({ length: 1, time: -1 });
const ACCELERATION = dimension({ length: 1, time: -2 });
const FORCE = dimension({ length: 1, mass: 1, time: -2 });
const ENERGY = dimension({ length: 2, mass: 1, time: -2 });

const named = (name: string, dim: ReturnType<typeof dimension>, symbol: string): NamedQuantity => ({ name, dimension: dim, symbol });

describe('conj.dim proposes the only power-product that fits', () => {
  const PENDULUM: NamedQuantity[] = [
    named('length', LENGTH, 'L'),
    named('mass', MASS, 'm'),
    named('gravity', ACCELERATION, 'g')
  ];

  test('the pendulum: the period is proportional to the square root of L over g', () => {
    const proposal = conjDim(TIME, PENDULUM);
    expect(proposal.verdict).toBe('unique');
    if (proposal.verdict !== 'unique') return;
    expect(proposal.terms).toEqual([
      { name: 'length', symbol: 'L', exponent: { numerator: 1, denominator: 2 } },
      { name: 'gravity', symbol: 'g', exponent: { numerator: -1, denominator: 2 } }
    ]);
    expect(proposal.text).toBe('proportional to the square root of length divided by gravity');
  });

  test('and it says, as a separate claim, that the mass does not matter', () => {
    // The surprising half of the result, and the falsifiable one: an
    // exponent of exactly zero is a prediction about heavy bobs, not an
    // absence of information. It is exact because the exponents are
    // rationals and Gauss-Jordan over the rationals does not round.
    const proposal = conjDim(TIME, PENDULUM);
    expect(proposal.verdict === 'unique' && proposal.independentOf).toEqual(['mass']);
  });

  test('the generator is checked by the refuter: the proposal has the target dimension', () => {
    const proposal = conjDim(TIME, PENDULUM);
    if (proposal.verdict !== 'unique') throw new Error('expected a unique proposal');
    expect(dimEqual(dimensionOfTerms(proposal.terms, PENDULUM), TIME)).toBe(true);
    const asEquation = checkUnits({
      left: qty('period', TIME),
      right: mul(pow(qty('length', LENGTH), rational(1, 2)), pow(qty('gravity', ACCELERATION), rational(-1, 2)))
    });
    expect(asEquation.verdict).toBe('sound');
  });

  test('a target nothing can reach is reported as impossible, which is a result', () => {
    // No product of a length and a time is a mass. Learning that is how you
    // learn the list of quantities is missing one.
    const proposal = conjDim(MASS, [named('length', LENGTH, 'L'), named('time', TIME, 't')]);
    expect(proposal.verdict).toBe('impossible');
    expect(proposal.verdict === 'impossible' && proposal.reason).toContain('nothing made from length, time');
  });

  test('a family is reported as a family, with the dimensionless group named', () => {
    // Speed, length and time carry a π-group (v·t/L), so the answer is not
    // unique and dimensional analysis must not pretend otherwise.
    const proposal = conjDim(LENGTH, [named('speed', SPEED, 'v'), named('length', LENGTH, 'L'), named('time', TIME, 't')]);
    expect(proposal.verdict).toBe('underdetermined');
    if (proposal.verdict !== 'underdetermined') return;
    expect(proposal.groups).toHaveLength(1);
    const group = proposal.groups[0];
    expect(group.terms.map((term) => term.name).sort()).toEqual(['length', 'speed', 'time']);
    // And the group really is dimensionless — the refuter says so.
    expect(
      dimEqual(
        dimensionOfTerms(group.terms, [named('speed', SPEED, 'v'), named('length', LENGTH, 'L'), named('time', TIME, 't')]),
        dimension()
      )
    ).toBe(true);
  });

  test('offered nothing, it proposes nothing', () => {
    expect(conjDim(TIME, []).verdict).toBe('impossible');
  });
});

describe('check.units refuses what the arithmetic forbids', () => {
  test('force equals mass times acceleration passes; force equals energy does not', () => {
    expect(checkUnits({ left: qty('force', FORCE), right: mul(qty('mass', MASS), qty('acceleration', ACCELERATION)) }).verdict).toBe('sound');
    const bad = checkUnits({ left: qty('force', FORCE), right: qty('energy', ENERGY) });
    expect(bad.verdict).toBe('refuted');
    expect(bad.verdict === 'refuted' && bad.reason).toBe('the left side is L·M·T^-2 and the right side is L^2·M·T^-2');
  });

  test('a sum of unlike quantities is refuted wherever it hides', () => {
    const buried = checkUnits({ left: qty('x', LENGTH), right: mul(num('2'), add(qty('length', LENGTH), qty('time', TIME))) });
    expect(buried.verdict).toBe('refuted');
    expect(buried.verdict === 'refuted' && buried.reason).toContain('cannot be added to');
  });

  test('a dimensionless constant changes nothing, which is exactly the method’s blind spot', () => {
    // 2π is invisible here — the checker cannot tell T = √(L/g) from
    // T = 2π√(L/g), and says so by passing both.
    const withConstant = checkUnits({
      left: qty('period', TIME),
      right: mul(num('2π'), pow(div(qty('length', LENGTH), qty('gravity', ACCELERATION)), rational(1, 2)))
    });
    expect(withConstant.verdict).toBe('sound');
    expect(withConstant.verdict === 'sound' && withConstant.note).toContain('not the same as true');
  });

  test('an unknown unit yields "unknown", never "sound"', () => {
    // The failure this pins: a checker that reports a pass when it could not
    // check is worse than no checker, because everything downstream then
    // believes the claim survived a test.
    const unchecked = checkUnits({ left: qty('apples', dimensionOfNoun('apple')), right: qty('mass', MASS) });
    expect(unchecked.verdict).toBe('unknown');
    expect(unchecked.verdict === 'unknown' && unchecked.reason).toContain('names no unit');
  });

  test('but a real mismatch beats an unknown: nonsense is reported before ignorance', () => {
    const both = checkUnits({
      left: add(qty('length', LENGTH), qty('time', TIME)),
      right: qty('apples', dimensionOfNoun('apple'))
    });
    expect(both.verdict).toBe('refuted');
  });

  test('the dimension of an expression is available on its own, for traces', () => {
    const speed = dimensionOf(div(qty('distance', LENGTH), qty('duration', TIME)));
    expect(speed.ok && dimEqual(speed.dimension, SPEED)).toBe(true);
  });
});
