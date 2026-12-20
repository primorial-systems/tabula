/**
 * `check.magnitude` — is the number the right SIZE?
 * (docs/SCIENCE_OPERATORS.md §2).
 *
 * This is the refuter that catches what every other one misses. A unit slip
 * passes `check.units` — grams and kilograms have the same dimension — and
 * an arithmetic error three orders of magnitude out is still dimensionally
 * perfect. What catches both is knowing that a person does not have a mass
 * of seventy thousand kilograms.
 *
 * IT HOLDS NO TABLE OF ITS OWN, and that is the point of this version. The
 * first cut carried twelve curated ranges as a constant in this file, which
 * made it an external authority; validation in this project is against the
 * observer's own ingested graph, so the ranges live in `magnitudes.ts` —
 * some taught (curriculum, which is ingestion), some induced from quantities
 * the observer has actually read — and arrive here through a `BoundSource`
 * the caller supplies. What this operator contributes is the judgement, not
 * the knowledge.
 *
 * THREE VERDICTS, and the third is what keeps it honest. A quantity the
 * observer holds no bound for gets `unknown` — it has no opinion about the
 * mass of a neutron star, and inventing a range would make every later claim
 * look tested when it was not. The same `unknown` covers a value given in a
 * unit whose size the observer has not learned: it cannot compare 70,000
 * grams to anything until it knows what a gram is.
 *
 * WHEN IT REFUTES, IT GUESSES WHY. A value out by a factor of ten or more is
 * a unit slip, not a measurement; saying so turns a rejection into a repair,
 * and it is the single most common mistake in every quantitative subject
 * there is.
 *
 * AND WHEN ITS SOURCES DISAGREE, IT SAYS SO. If a taught range excludes a
 * value the observer has repeatedly seen, that is a finding about the
 * teaching, not noise to be averaged away.
 */

import { ratToNumber, type Rational } from '../rules/rat';
import { DEFINITIONAL_ONLY, dimEqual, formatDimension, inBaseUnits, unitFor, type LearnedScales, type Measured } from './dimensions';
import { NO_BOUNDS, type BoundSource, type MagnitudeBound } from './magnitudes';

export type MagnitudeVerdict =
  | { verdict: 'survived'; detail: string; sources: readonly string[] }
  | { verdict: 'refuted'; reason: string; likelySlip: string | null; sources: readonly string[]; tension: string | null }
  | { verdict: 'unknown'; reason: string };

/**
 * A miss so large it is not a measurement.
 *
 * Being 20% outside a range is an argument about the range. Being a hundred
 * times outside it is somebody writing grams into a kilogram field, and
 * saying so turns a rejection into a repair. The factor is reported to one
 * significant figure, because the exact number is not the point and
 * pretending to know the intended value would be a guess.
 */
function slipFor(value: number, low: number, high: number): string | null {
  if (value === 0 || !Number.isFinite(value)) return null;
  const big = value > high && high > 0 ? value / high : null;
  const small = value < low && value > 0 ? low / value : null;
  const factor = big ?? small;
  if (factor === null || factor < 10) return null;
  const rounded = Number(factor.toPrecision(1));
  return big !== null
    ? `it is about ${rounded} times the largest value I know for one — that is the size of a unit slip, not of a measurement`
    : `it is about ${rounded} times smaller than the smallest value I know for one — that is the size of a unit slip, not of a measurement`;
}

/** How a bound names itself in a report. */
const describe = (bound: MagnitudeBound): string =>
  bound.source === 'taught' ? `taught: ${bound.says} (${bound.note})` : `seen: ${bound.says} (${bound.note})`;

/**
 * Is this value a plausible size for this kind of quantity?
 *
 * The verdict is taken against the WIDEST envelope of everything the
 * observer knows about this kind of quantity. Narrowing to the strictest
 * source would let one range the observer half-remembers refute a value
 * another part of its knowledge accepts, and a refuter has to be sure.
 */
export function checkMagnitude(
  what: string,
  measured: Measured,
  bounds: BoundSource = NO_BOUNDS,
  scales: LearnedScales = DEFINITIONAL_ONLY
): MagnitudeVerdict {
  const known = bounds.boundsFor(what);
  if (known.length === 0) {
    return { verdict: 'unknown', reason: `I hold no range for a ${what}, so I have no opinion about its size` };
  }
  const wrongKind = known.filter((bound) => !dimEqual(bound.dimension, measured.unit.dimension));
  if (wrongKind.length === known.length) {
    return {
      verdict: 'refuted',
      reason: `a ${what} is ${formatDimension(known[0].dimension)}, and this is ${formatDimension(measured.unit.dimension)}`,
      likelySlip: null,
      sources: known.map(describe),
      tension: null
    };
  }
  const usable = known.filter((bound) => dimEqual(bound.dimension, measured.unit.dimension));
  const base = inBaseUnits(measured, scales);
  if (base === null) {
    return {
      verdict: 'unknown',
      reason: `I have not learned how big a ${measured.unit.name} is, so I cannot compare this to anything`
    };
  }
  const value = ratToNumber(base);
  const low = Math.min(...usable.map((bound) => bound.low));
  const high = Math.max(...usable.map((bound) => bound.high));
  const sources = usable.map(describe);

  if (value >= low && value <= high) {
    const excluded = usable.filter((bound) => value < bound.low || value > bound.high);
    const note =
      excluded.length === 0
        ? ''
        : ` — though ${excluded.map((bound) => bound.source).join(' and ')} would have excluded it, which is worth knowing`;
    return { verdict: 'survived', detail: `${value} is inside what I know about a ${what}${note}`, sources };
  }
  // A value outside everything the observer holds. If what it has SEEN
  // disagrees with what it was TAUGHT, that is a finding about the teaching.
  const taught = usable.filter((bound) => bound.source === 'taught');
  const observed = usable.filter((bound) => bound.source === 'observed');
  const tension =
    taught.length > 0 && observed.length > 0 && observed.some((bound) => bound.low < Math.min(...taught.map((t) => t.low)) || bound.high > Math.max(...taught.map((t) => t.high)))
      ? 'what I have seen already reaches outside what I was taught, so the taught range may be the thing that is wrong'
      : null;
  return {
    verdict: 'refuted',
    reason: `I know a ${what} to be ${low} to ${high} in base units, and this is ${value}`,
    likelySlip: slipFor(value, low, high),
    sources,
    tension
  };
}

/** The same check from a plain number and a unit name, for callers with text. */
export function checkMagnitudeOf(
  what: string,
  value: Rational,
  unitName: string,
  bounds: BoundSource = NO_BOUNDS,
  scales: LearnedScales = DEFINITIONAL_ONLY
): MagnitudeVerdict {
  const unit = unitFor(unitName);
  if (unit === null) return { verdict: 'unknown', reason: `"${unitName}" names no unit I know` };
  return checkMagnitude(what, { value, unit }, bounds, scales);
}
