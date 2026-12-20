/**
 * DIMENSIONS (docs/SCIENCE_OPERATORS.md §0) — the prerequisite.
 *
 * What is pinned here is not that the arithmetic works but that the model
 * is HONEST at its edges: a noun that names no unit has no dimension rather
 * than a dimensionless one, a conversion between unlike kinds is refused
 * rather than computed, an exponent of one half is an exact rational, and —
 * the one that took a second pass to get right — **the deck states what a
 * unit measures and refuses to state how big it is**, because that number is
 * something the observer learns.
 */
import { describe, expect, test } from '@jest/globals';
import { rational } from '../rules/rat';
import {
  BASE_DIMENSIONS,
  DEFINITIONAL_ONLY,
  DIMENSIONLESS,
  UNITS,
  convert,
  dimDiv,
  dimEqual,
  dimMul,
  dimPow,
  dimension,
  dimensionOfNoun,
  formatDimension,
  inBaseUnits,
  isDimensionless,
  learnedScales,
  quantitiesFromGraph,
  quantityNamed,
  sayDimension,
  unitFor
} from './dimensions';

const LENGTH = dimension({ length: 1 });
const TIME = dimension({ time: 1 });
const SPEED = dimension({ length: 1, time: -1 });
const GRAVITY = dimension({ length: 1, time: -2 });
const FORCE = dimension({ length: 1, mass: 1, time: -2 });

/** An observer that has done its conversion drills. */
const TRAINED = learnedScales({
  gram: rational(1, 1000),
  minute: 60,
  kilometer: 1000,
  mile: rational(1_609_344, 1000),
  year: 31_557_600,
  day: 86_400
});

describe('a dimension is an exponent tuple, and the exponents are exact', () => {
  test('multiplying adds exponents, dividing subtracts them', () => {
    expect(dimEqual(dimDiv(LENGTH, TIME), SPEED)).toBe(true);
    expect(dimEqual(dimMul(SPEED, TIME), LENGTH)).toBe(true);
    expect(dimEqual(dimMul(SPEED, TIME), TIME)).toBe(false);
  });

  test('the square root of length over gravity is a time — exactly', () => {
    // The reason the exponents had to wait for the rationals: a half is a
    // half, not 0.5, so the cancellation is decided rather than rounded.
    const root = dimPow(dimDiv(LENGTH, GRAVITY), rational(1, 2));
    expect(dimEqual(root, TIME)).toBe(true);
    expect(root.time).toEqual({ numerator: 1, denominator: 1 });
    expect(root.length).toEqual({ numerator: 0, denominator: 1 });
  });

  test('dimensionless is a value, and it prints as one', () => {
    expect(isDimensionless(DIMENSIONLESS)).toBe(true);
    expect(isDimensionless(dimDiv(SPEED, SPEED))).toBe(true);
    expect(formatDimension(DIMENSIONLESS)).toBe('1 (dimensionless)');
    expect(formatDimension(SPEED)).toBe('L·T^-1');
    expect(formatDimension(dimPow(LENGTH, rational(1, 2)))).toBe('L^0.5');
  });

  test('and it can be said out loud, which is how the observer explains itself', () => {
    expect(sayDimension(SPEED)).toBe('length divided by time');
    expect(sayDimension(dimension({ length: 2 }))).toBe('length squared');
    expect(sayDimension(dimPow(LENGTH, rational(1, 2)))).toBe('square root of length');
    expect(sayDimension(DIMENSIONLESS)).toBe('a pure number');
  });

  test('every base dimension is present in every tuple, zeroed', () => {
    const empty = dimension();
    expect(BASE_DIMENSIONS.every((base) => empty[base].numerator === 0)).toBe(true);
  });
});

describe('the deck says what a unit measures, and not how big it is', () => {
  test('spellings, abbreviations and plurals all find the same unit', () => {
    expect(unitFor('meters')?.name).toBe('meter');
    expect(unitFor('metre')?.name).toBe('meter');
    expect(unitFor('KM')?.name).toBe('kilometer');
    expect(unitFor('feet')?.name).toBe('foot');
    expect(unitFor('inches')?.name).toBe('inch');
    // "s" is the second, and must not be read as a plural of nothing.
    expect(unitFor('s')?.name).toBe('second');
  });

  test('THE REGRESSION: no conversion factor is authored anywhere in the table', () => {
    // The mistake this pins is the one that cost seven tests in #93. The
    // convert-time, convert-mass and convert-volume drills exist so the
    // observer INDUCES ×60 and ×1000 from graded instances; writing those
    // numbers into the unit table hands it the answer to its own exercise.
    // The only scale the deck may author is 1 — a base unit being itself.
    for (const unit of UNITS) {
      if (unit.definitionalScale === null) continue;
      expect([unit.definitionalScale.numerator, unit.definitionalScale.denominator]).toEqual([1, 1]);
    }
    expect(unitFor('minute')?.definitionalScale).toBe(null);
    expect(unitFor('gram')?.definitionalScale).toBe(null);
    expect(unitFor('liter')?.definitionalScale).toBe(null);
    expect(unitFor('kilometer')?.definitionalScale).toBe(null);
    // …while a metre, a second and a newton are 1 by definition.
    expect(unitFor('meter')?.definitionalScale).toEqual({ numerator: 1, denominator: 1 });
    expect(unitFor('newton')?.definitionalScale).toEqual({ numerator: 1, denominator: 1 });
  });

  test('an observer that has learned nothing can still use the base units', () => {
    expect(inBaseUnits({ value: rational(5), unit: unitFor('meter')! })).toEqual({ numerator: 5, denominator: 1 });
    // …and cannot use anything else, which is the honest answer rather than
    // an inconvenience to route around.
    expect(inBaseUnits({ value: rational(1), unit: unitFor('gram')! })).toBe(null);
    expect(inBaseUnits({ value: rational(90), unit: unitFor('minute')! })).toBe(null);
  });

  test('once it has done the drills, the factors are its own', () => {
    expect(inBaseUnits({ value: rational(1), unit: unitFor('gram')! }, TRAINED)).toEqual({ numerator: 1, denominator: 1000 });
    expect(inBaseUnits({ value: rational(90), unit: unitFor('minutes')! }, TRAINED)).toEqual({ numerator: 5400, denominator: 1 });
  });

  test('a conversion round trip is the identity, not nearly the identity', () => {
    const mile = unitFor('mile')!;
    const kilometer = unitFor('km')!;
    const asKm = convert({ value: rational(3), unit: mile }, kilometer, TRAINED)!;
    expect(convert({ value: asKm, unit: kilometer }, mile, TRAINED)).toEqual({ numerator: 3, denominator: 1 });
  });

  test('two refusals, and they mean different things', () => {
    // Permanent: kilograms are not seconds and never will be.
    expect(convert({ value: rational(5), unit: unitFor('kilogram')! }, unitFor('second')!, TRAINED)).toBe(null);
    // Temporary: the observer has not learned what a foot is yet.
    expect(convert({ value: rational(5), unit: unitFor('foot')! }, unitFor('meter')!, TRAINED)).toBe(null);
    expect(convert({ value: rational(5), unit: unitFor('kilometer')! }, unitFor('meter')!, TRAINED)).toEqual({ numerator: 5000, denominator: 1 });
  });
});

describe('the quantities come out of the graph, not out of a list here', () => {
  test('a measured-in edge plus the unit table gives the dimension', () => {
    // The curriculum already teaches these as ordinary relations
    // (technical/measurement.ts, technical/science.ts). Composing them with
    // the unit table is what a hardcoded COMMON_QUANTITIES used to do by
    // hand — and this version grows as the observer reads.
    const quantities = quantitiesFromGraph([
      { subject: 'length', object: 'meter' },
      { subject: 'weight', object: 'newton' },
      { subject: 'work', object: 'joule' },
      { subject: 'happiness', object: 'smile' }
    ]);
    expect(quantities.map((entry) => entry.name)).toEqual(['length', 'weight', 'work']);
    expect(dimEqual(quantityNamed(quantities, 'weight')!.dimension, FORCE)).toBe(true);
    // A quantity measured in something the deck cannot size is dropped, not
    // guessed at.
    expect(quantityNamed(quantities, 'happiness')).toBe(null);
  });

  test('an observer taught nothing has no quantities to reason about', () => {
    expect(quantitiesFromGraph([])).toEqual([]);
  });
});

describe('a noun without a unit has no dimension — not a dimensionless one', () => {
  test('measurement nouns resolve; counted things do not', () => {
    expect(dimEqual(dimensionOfNoun('liter')!, dimension({ length: 3 }))).toBe(true);
    expect(dimEqual(dimensionOfNoun('hours')!, TIME)).toBe(true);
    expect(dimEqual(dimensionOfNoun('pound')!, dimension({ mass: 1 }))).toBe(true);
    // The distinction the whole file exists for: if apples were
    // dimensionless, `check.units` would happily bless "5 apples + 3
    // kilograms" on the grounds that it had checked both sides.
    expect(dimensionOfNoun('apple')).toBe(null);
    expect(dimensionOfNoun('dollar')).toBe(null);
    expect(dimensionOfNoun(null)).toBe(null);
  });

  test('and the dimension is available even when the size is not', () => {
    // A gram's factor is unlearned, but "a gram measures mass" is
    // definitional and always available — which is what lets `check.units`
    // work on an observer that has done no conversion drills at all.
    expect(DEFINITIONAL_ONLY.scaleOf(unitFor('gram')!)).toBe(null);
    expect(dimEqual(dimensionOfNoun('gram')!, dimension({ mass: 1 }))).toBe(true);
  });
});
