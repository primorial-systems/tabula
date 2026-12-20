/**
 * `check.magnitude` (docs/SCIENCE_OPERATORS.md §2), after the ruling that
 * validation is against the observer's OWN ingested graph.
 *
 * The operator holds no table any more. Its ranges are taught (curriculum is
 * ingestion) or induced from quantities it has actually read, and both
 * arrive through a source the caller supplies. What is tested here is that
 * the judgement survived the move — a unit slip is still caught and still
 * named — and three things the new shape makes possible: the observer can
 * hold no opinion, it can be blocked by a conversion it has not learned, and
 * it can notice that what it has SEEN disagrees with what it was TAUGHT.
 */
import { describe, expect, test } from '@jest/globals';
import { rational } from '../rules/rat';
import { checkMagnitude, checkMagnitudeOf } from './checkMagnitude';
import { dimension, learnedScales, unitFor } from './dimensions';
import { NO_BOUNDS, TAUGHT_MAGNITUDES, boundsFrom, observedBounds, taughtBounds } from './magnitudes';

const MASS = dimension({ mass: 1 });

/** An observer that has been taught the curriculum's ranges. */
const TAUGHT = boundsFrom(taughtBounds());

/** …and has also done its conversion drills. */
const TRAINED = learnedScales({ gram: rational(1, 1000), year: 31_557_600, day: 86_400 });

describe('the judgement survived the move out of the operator', () => {
  test('a person weighing seventy thousand kilograms is refuted, and the slip is named', () => {
    // Dimensionally perfect, arithmetically consistent, and wrong by exactly
    // the factor that says someone typed grams into a kilogram field.
    const verdict = checkMagnitudeOf('human mass', rational(70_000), 'kilogram', TAUGHT);
    expect(verdict.verdict).toBe('refuted');
    expect(verdict.verdict === 'refuted' && verdict.likelySlip).toContain('unit slip');
    expect(verdict.verdict === 'refuted' && verdict.sources[0]).toContain('taught:');
    expect(checkMagnitudeOf('human mass', rational(70), 'kilogram', TAUGHT).verdict).toBe('survived');
  });

  test('a mass measured in seconds is not an out-of-range mass', () => {
    const verdict = checkMagnitude('human mass', { value: rational(70), unit: unitFor('second')! }, TAUGHT);
    expect(verdict.verdict).toBe('refuted');
    expect(verdict.verdict === 'refuted' && verdict.reason).toContain('is M, and this is T');
    expect(verdict.verdict === 'refuted' && verdict.likelySlip).toBe(null);
  });
});

describe('it holds no opinion it was not given', () => {
  test('an observer taught nothing refuses to judge anything', () => {
    const verdict = checkMagnitude('human mass', { value: rational(70_000), unit: unitFor('kilogram')! }, NO_BOUNDS);
    expect(verdict.verdict).toBe('unknown');
    expect(verdict.verdict === 'unknown' && verdict.reason).toContain('no range for a human mass');
  });

  test('and a taught observer still has no opinion about a neutron star', () => {
    expect(checkMagnitude('mass of a neutron star', { value: rational(4), unit: unitFor('kilogram')! }, TAUGHT).verdict).toBe('unknown');
  });
});

describe('a bound it cannot evaluate is not a bound it holds', () => {
  test('the lifetime range is stated in years, so it needs the conversion first', () => {
    // Deliberate: the curriculum says "up to about 130 years", and until the
    // observer knows how many seconds a year is, that sentence tells it
    // nothing it can compare a number against.
    expect(taughtBounds().some((bound) => bound.what === 'human lifetime')).toBe(false);
    expect(taughtBounds(TAUGHT_MAGNITUDES, TRAINED).some((bound) => bound.what === 'human lifetime')).toBe(true);
  });

  test('a value in a unit it cannot size is unknown, not refuted', () => {
    const untrained = checkMagnitudeOf('human mass', rational(70_000), 'gram', TAUGHT);
    expect(untrained.verdict).toBe('unknown');
    expect(untrained.verdict === 'unknown' && untrained.reason).toContain('how big a gram is');
    // With the drill done, the same reading is a perfectly ordinary person.
    expect(checkMagnitudeOf('human mass', rational(70_000), 'gram', TAUGHT, TRAINED).verdict).toBe('survived');
  });
});

describe('ranges it induced from what it read', () => {
  const seen = [62, 78, 91, 104].map((value) => ({ what: 'human mass', value, dimension: MASS }));

  test('three sightings make a range; two do not', () => {
    expect(observedBounds(seen.slice(0, 2))).toEqual([]);
    const [bound] = observedBounds(seen);
    expect([bound.low, bound.high]).toEqual([62, 104]);
    expect(bound.source).toBe('observed');
    expect(bound.note).toBe('the 4 I have seen');
  });

  test('the verdict is taken against everything it knows, not the strictest part', () => {
    const both = boundsFrom(taughtBounds(), observedBounds(seen));
    // Inside the observed range and inside the taught one: nothing to say.
    expect(checkMagnitudeOf('human mass', rational(80), 'kilogram', both).verdict).toBe('survived');
    // Inside the taught range but outside what it has seen — still fine, and
    // it mentions that one of its sources would have excluded it.
    const wide = checkMagnitudeOf('human mass', rational(250), 'kilogram', both);
    expect(wide.verdict).toBe('survived');
    expect(wide.verdict === 'survived' && wide.detail).toContain('observed would have excluded it');
  });

  test('when what it has seen reaches past what it was taught, it says so', () => {
    // A reading outside everything, from an observer whose own sightings
    // already exceed the taught ceiling. The taught range is then the thing
    // most likely to be wrong, and a refuter that hid that would be teaching
    // the observer to trust its curriculum over its eyes.
    const heavy = [310, 340, 380].map((value) => ({ what: 'human mass', value, dimension: MASS }));
    const both = boundsFrom(taughtBounds(), observedBounds(heavy));
    const verdict = checkMagnitudeOf('human mass', rational(900), 'kilogram', both);
    expect(verdict.verdict).toBe('refuted');
    expect(verdict.verdict === 'refuted' && verdict.tension).toContain('taught range may be the thing that is wrong');
  });
});
