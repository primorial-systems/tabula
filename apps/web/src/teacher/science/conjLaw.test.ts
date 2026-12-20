/**
 * `conj.law` + `check.limits`
 * (docs/SCIENCE_OPERATORS.md, build order step 5).
 *
 * The line this suite defends: **propose only on an exact fit, or inside a
 * stated measurement error.** With enough parameters something always fits,
 * so a system that reports the best curve it found has said nothing. What is
 * tested here is mostly what the operator REFUSES — three unrelated points,
 * a law nobody stated a tolerance for, a table containing a point the law
 * cannot evaluate. `check.magnitude` has its own suite next door.
 */
import { describe, expect, test } from '@jest/globals';
import { rational, rationalFromDecimal } from '../rules/rat';
import { checkLimits, conjLaw, sayLaw, type LawRow } from './conjLaw';

const row = (x: number, y: number, label?: string): LawRow => ({ x: rational(x), y: rational(y), label });
const decimal = (x: string, y: string, label?: string): LawRow => ({
  x: rationalFromDecimal(x)!,
  y: rationalFromDecimal(y)!,
  label
});

describe('conj.law fits only what is exactly there', () => {
  test('a straight line, with its intercept', () => {
    const law = conjLaw([row(1, 5), row(2, 8), row(3, 11)], { x: 'the time', y: 'the distance' });
    expect(law.form).toBe('linear');
    if (law.form !== 'linear') return;
    expect(law.k).toEqual({ numerator: 3, denominator: 1 });
    expect(law.c).toEqual({ numerator: 2, denominator: 1 });
    expect(sayLaw(law)).toBe('the distance is 3 times the time plus 2, exactly');
  });

  test('a proportionality says so rather than naming a zero intercept', () => {
    const law = conjLaw([row(1, 2), row(2, 4), row(5, 10)], { x: 'the time', y: 'the distance' });
    expect(law.form === 'linear' && law.text).toBe('the distance is proportional to the time');
  });

  test('Kepler: the period squared is proportional to the distance cubed', () => {
    // Exact data first, to prove the search finds the 3/2 power without ever
    // taking a square root: the fit is on T² and a³, both rational.
    const law = conjLaw([row(1, 1), row(4, 8), row(9, 27)], { x: 'the distance', y: 'the period' });
    expect(law.form).toBe('power');
    if (law.form !== 'power') return;
    expect([law.p, law.q]).toEqual([3, 2]);
    expect(law.text).toBe('the period squared is proportional to the distance cubed');
    expect(law.tolerance).toBe(null);
  });

  test('an inverse square, and it is said as one', () => {
    const law = conjLaw([row(1, 36), row(2, 9), row(3, 4)], { x: 'the distance', y: 'the force' });
    expect(law.form === 'power' && law.text).toBe('the force is inversely proportional to the distance squared');
  });

  test('a quantity that does not move is reported as not moving', () => {
    const law = conjLaw([row(1, 7), row(2, 7), row(9, 7)], { x: 'the mass', y: 'the period' });
    expect(law.form === 'constant' && law.text).toBe('the period does not change with the mass');
  });

  test('three unrelated points get nothing — which is the point', () => {
    const law = conjLaw([row(1, 1), row(2, 5), row(3, 2)], { x: 'x', y: 'y' });
    expect(law.form).toBe('none');
    expect(law.form === 'none' && law.reason).toContain('no exact law');
  });

  test('two rows are never enough', () => {
    expect(conjLaw([row(1, 2), row(2, 4)], { x: 'x', y: 'y' }).form).toBe('none');
  });
});

describe('a tolerance is a stated measurement error, and it is recorded as one', () => {
  // The real orbits, to four figures. Nothing here is exact, so without a
  // stated error the honest answer is that no law fits.
  const PLANETS: LawRow[] = [
    decimal('1', '1', 'Earth'),
    decimal('1.524', '1.881', 'Mars'),
    decimal('5.203', '11.862', 'Jupiter'),
    decimal('9.537', '29.457', 'Saturn')
  ];

  test('without one, measured data fits nothing exactly', () => {
    expect(conjLaw(PLANETS, { x: 'the distance', y: 'the period' }).form).toBe('none');
  });

  test('with one, Kepler appears — and the claim says how well it holds', () => {
    const law = conjLaw(PLANETS, { x: 'the distance', y: 'the period' }, { tolerance: rational(1, 100) });
    expect(law.form).toBe('power');
    if (law.form !== 'power') return;
    expect([law.p, law.q]).toEqual([3, 2]);
    expect(law.tolerance).toEqual({ numerator: 1, denominator: 100 });
    // A law that holds to one part in a hundred and a law that holds exactly
    // are different claims, and must never be reported in the same words.
    expect(sayLaw(law)).toContain('to within 0.01 of the measured values');
  });
});

describe('check.limits asks what the law says at the edges', () => {
  test('a table containing a point the law cannot evaluate refutes it', () => {
    const rows = [row(1, 36), row(2, 9), row(3, 4)];
    const law = conjLaw(rows, { x: 'the distance', y: 'the force' });
    expect(checkLimits(law, rows).verdict).toBe('survived');
    // Now the same law, asked about a measurement at zero separation.
    const withZero = [...rows, row(0, 5, 'the contact reading')];
    const verdict = checkLimits(law, withZero);
    expect(verdict.verdict).toBe('refuted');
    expect(verdict.verdict === 'refuted' && verdict.reason).toContain('undefined at zero');
  });

  test('and otherwise it describes the behaviour, which is what names the law', () => {
    const rows = [row(1, 36), row(2, 9), row(3, 4)];
    const verdict = checkLimits(conjLaw(rows, { x: 'the distance', y: 'the force' }), rows);
    expect(verdict.verdict === 'survived' && verdict.atZero).toContain('grows without bound');
    expect(verdict.verdict === 'survived' && verdict.atInfinity).toContain('falls towards zero');
  });

  test('a growing power law must pass through the origin, and the data may say it does not', () => {
    const rows = [row(1, 1), row(4, 8), row(9, 27)];
    const law = conjLaw(rows, { x: 'the distance', y: 'the period' });
    expect(checkLimits(law, [...rows, row(0, 4)]).verdict).toBe('refuted');
    expect(checkLimits(law, [...rows, row(0, 0)]).verdict).toBe('survived');
  });

  test('with no law there is no limit to take', () => {
    expect(checkLimits({ form: 'none', reason: 'nothing fits' }, []).verdict).toBe('unknown');
  });
});
