/**
 * THE EPISTEMIC OPERATORS (docs/SCIENCE_OPERATORS.md §3): a claim put
 * forward AS a claim.
 *
 * The three properties pinned here are the ones that make this different
 * from hedged wording:
 *   - a conjecture that cannot name a falsifier is LABELLED unfalsifiable
 *     rather than quietly asserted;
 *   - a refutation is terminal and is KEPT, exactly as a refuted induced
 *     rule is stopped rather than deleted;
 *   - the falsifier that comes out of `conj.dim` is an experiment someone
 *     could actually run, not a restatement of the claim.
 */
import { describe, expect, test } from '@jest/globals';
import { rational } from '../rules/rat';
import { checkUnits, mul, pow, qty } from './checkUnits';
import { conjDim } from './conjDim';
import { dimension, type NamedQuantity } from './dimensions';
import {
  conjecture,
  conjectureFromDimensional,
  isFalsifiable,
  promote,
  recordAttempt,
  retire,
  sayConjecture,
  sayFalsifier,
  scalingTest
} from './conjecture';

const LENGTH = dimension({ length: 1 });
const MASS = dimension({ mass: 1 });
const TIME = dimension({ time: 1 });
const ACCELERATION = dimension({ length: 1, time: -2 });

const PENDULUM: NamedQuantity[] = [
  { name: 'length', dimension: LENGTH, symbol: 'L' },
  { name: 'mass', dimension: MASS, symbol: 'm' },
  { name: 'gravity', dimension: ACCELERATION, symbol: 'g' }
];

const OPEN = conjecture({
  id: 'test:birds',
  claim: 'every bird can fly',
  generator: 'conj.inherit',
  from: ['robin', 'sparrow', 'crow'],
  falsifier: 'I find a bird that cannot fly'
});

describe('a claim that cannot be wrong is not a scientific claim', () => {
  test('no falsifier means unfalsifiable, and the observer says so', () => {
    const vague = conjecture({ id: 'test:vague', claim: 'things tend to work out', generator: 'conj.analogy', from: ['experience'], falsifier: null });
    expect(vague.status).toBe('unfalsifiable');
    expect(isFalsifiable(vague)).toBe(false);
    expect(sayFalsifier(vague)).toContain('not a scientific claim');
    // And it is never spoken as "I conjecture" — it gets the weaker verb.
    expect(sayConjecture(vague).startsWith('It looks to me as though')).toBe(true);
  });

  test('a falsifier makes it open, and the speech act names all three things', () => {
    expect(OPEN.status).toBe('open');
    const said = sayConjecture(OPEN);
    expect(said).toContain('I conjecture that every bird can fly');
    expect(said).toContain('I have not established it');
    expect(said).toContain('generalising from robin, sparrow, crow');
    expect(said).toContain('This would be wrong if I find a bird that cannot fly');
  });
});

describe('the record moves only where the evidence pushes it', () => {
  test('surviving a refuter makes it supported, and the refuters are named', () => {
    const tried = recordAttempt(OPEN, { operator: 'check.units', verdict: 'survived', detail: 'no units involved' });
    expect(tried.status).toBe('supported');
    expect(sayConjecture(tried)).toContain('survived 1 attempt to refute it: check.units');
  });

  test('an "unknown" verdict changes nothing — a test that did not run is not a pass', () => {
    const tried = recordAttempt(OPEN, { operator: 'check.counter', verdict: 'unknown', detail: 'no instances stored' });
    expect(tried.status).toBe('open');
    expect(tried.attempts).toHaveLength(1);
  });

  test('a counterexample is terminal, and it is kept', () => {
    const dead = recordAttempt(OPEN, { operator: 'check.counter', verdict: 'refuted', detail: 'a penguin is a bird and cannot fly' });
    expect(dead.status).toBe('refuted');
    expect(dead.refutation).toEqual({ by: 'check.counter', detail: 'a penguin is a bird and cannot fly' });
    // Nothing is deleted: the claim and the counterexample are both spoken.
    const said = sayConjecture(dead);
    expect(said).toContain('I conjectured that every bird can fly');
    expect(said).toContain('a penguin is a bird and cannot fly');
    // And no later evidence resurrects it.
    const later = recordAttempt(dead, { operator: 'check.units', verdict: 'survived', detail: 'still dimensionally fine' });
    expect(later.status).toBe('refuted');
    expect(later.attempts).toHaveLength(2);
  });

  test('promotion says it was never a conjecture, and refuted claims cannot be promoted', () => {
    const proved = promote(OPEN, 'check.derive', ['rule-1', 'rule-2']);
    expect(proved.status).toBe('promoted');
    expect(sayConjecture(proved)).toContain('no longer conjecture');
    const dead = retire(OPEN, 'check.counter', 'a penguin');
    expect(promote(dead, 'check.derive', []).status).toBe('refuted');
  });
});

describe('conj.dim hands over a conjecture with a real experiment attached', () => {
  const proposal = conjDim(TIME, PENDULUM);
  const pendulum = conjectureFromDimensional('the period', proposal);

  test('the claim is the proportionality, never an equation', () => {
    expect(pendulum).not.toBeNull();
    if (pendulum === null) return;
    expect(pendulum.claim).toBe('the period is proportional to the square root of length divided by gravity');
    expect(pendulum.generator).toBe('conj.dim');
    expect(pendulum.status).toBe('open');
  });

  test('the falsifier is a measurement, not a restatement', () => {
    if (pendulum === null) throw new Error('expected a conjecture');
    // An exponent of one half says: quadruple the length, the period doubles.
    expect(pendulum.falsifier).toContain('multiplying length by 4 while holding gravity fixed does not leave the period multiplied by 2');
    // And the zero exponent on the mass is its own experiment — the
    // interesting half of the result, and the easiest one to run.
    expect(pendulum.falsifier).toContain('changing mass alone changes the period');
  });

  test('the scope says where it is not claimed', () => {
    if (pendulum === null) throw new Error('expected a conjecture');
    expect(pendulum.scope?.outside).toBe('where some other quantity enters');
    expect(sayConjecture(pendulum)).toContain('I am not claiming it where some other quantity enters');
  });

  test('a family or an impossibility yields no conjecture at all', () => {
    const family = conjDim(LENGTH, [
      { name: 'speed', dimension: dimension({ length: 1, time: -1 }), symbol: 'v' },
      { name: 'length', dimension: LENGTH, symbol: 'L' },
      { name: 'time', dimension: TIME, symbol: 't' }
    ]);
    expect(conjectureFromDimensional('the distance', family)).toBe(null);
    expect(conjectureFromDimensional('the mass', conjDim(MASS, [{ name: 'time', dimension: TIME, symbol: 't' }]))).toBe(null);
  });

  test('generator and refuter close the loop: the proposal is checked, then recorded', () => {
    if (pendulum === null) throw new Error('expected a conjecture');
    const verdict = checkUnits({
      left: qty('the period', TIME),
      right: mul(pow(qty('length', LENGTH), rational(1, 2)), pow(qty('gravity', ACCELERATION), rational(-1, 2)))
    });
    expect(verdict.verdict).toBe('sound');
    const checked = recordAttempt(pendulum, {
      operator: 'check.units',
      verdict: verdict.verdict === 'sound' ? 'survived' : 'refuted',
      detail: verdict.verdict === 'sound' ? verdict.note : 'dimensions disagree'
    });
    expect(checked.status).toBe('supported');
    // Surviving the cheapest refuter is not evidence the law is true, and
    // the spoken form must not start sounding like it is.
    expect(sayConjecture(checked)).toContain('I have not established it');
  });
});

describe('the scaling test turns an exponent into something measurable', () => {
  test('halves, wholes and reciprocals all become a factor someone can apply', () => {
    expect(scalingTest({ name: 'x', symbol: 'x', exponent: rational(1, 2) })).toEqual({ inputFactor: 4, outputFactor: { numerator: 2, denominator: 1 } });
    expect(scalingTest({ name: 'x', symbol: 'x', exponent: rational(1) })).toEqual({ inputFactor: 2, outputFactor: { numerator: 2, denominator: 1 } });
    expect(scalingTest({ name: 'x', symbol: 'x', exponent: rational(2) })).toEqual({ inputFactor: 2, outputFactor: { numerator: 4, denominator: 1 } });
    expect(scalingTest({ name: 'x', symbol: 'x', exponent: rational(-1, 2) })).toEqual({ inputFactor: 4, outputFactor: { numerator: 1, denominator: 2 } });
  });

  test('and it refuses exponents too awkward to state honestly', () => {
    expect(scalingTest({ name: 'x', symbol: 'x', exponent: rational(3, 7) })).toBe(null);
    expect(scalingTest({ name: 'x', symbol: 'x', exponent: rational(0) })).toBe(null);
  });
});
