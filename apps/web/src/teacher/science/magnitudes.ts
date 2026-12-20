/**
 * WHERE `check.magnitude` GETS ITS BOUNDS — and why they are not in the
 * operator any more.
 *
 * The first cut of `check.magnitude` carried twelve ranges as a constant
 * inside the refuter: a human mass is 1 to 300 kilograms, and so on. That is
 * an external oracle, and the rule for this project is that validation is
 * against THE OBSERVER'S OWN INGESTED GRAPH. A bound on human mass is not a
 * definition like "a metre measures length" — it is an empirical claim about
 * the world, and the observer should hold it the way it holds every other
 * empirical claim: because it was taught it, or because it read it, with
 * provenance either way.
 *
 * So there are two sources here and the operator knows about neither:
 *
 *   TAUGHT — `TAUGHT_MAGNITUDES` is curriculum. Each row is a sentence a
 *   teacher says, and teaching IS ingestion: a taught bound is in the
 *   observer's graph exactly as a taught definition is. The rows carry the
 *   sentence rather than only the numbers, so the same table can feed the
 *   classroom and the refuter without the two drifting apart.
 *
 *   OBSERVED — `observedBounds` induces a range from quantity values the
 *   observer has actually seen. "I have never seen a human mass outside 3
 *   to 120 kilograms" is a statement about its own experience and is
 *   falsifiable by the next thing it reads, which is the right shape for a
 *   claim in this system. Three sightings is the bar, the same one
 *   `conj.inherit` uses.
 *
 * NOTHING IS STATED IN BASE UNITS. A row says "1 to 300 kilograms", and
 * turning that into a number the refuter can compare needs the unit's scale
 * — which, for anything that is not an SI base unit, is a conversion factor
 * the observer has to have LEARNED (see dimensions.ts). So a bound stated in
 * years is unusable until the observer knows how many seconds a year is.
 * That is not an inconvenience to route around; it is the rule working.
 */

import { ratToNumber, rational, type Rational } from '../rules/rat';
import { DEFINITIONAL_ONLY, inBaseUnits, unitFor, type Dimension, type LearnedScales } from './dimensions';

/** A range the observer has been taught, in the unit the teacher used. */
export interface TaughtMagnitude {
  what: string;
  /** The sentence the classroom says. This is the thing that gets ingested. */
  sentence: string;
  unit: string;
  low: number;
  high: number;
  /** Where the range comes from, so it can be argued with. */
  note: string;
}

/**
 * The curriculum's magnitude facts. Short on purpose, and every line is an
 * ordinary claim someone can dispute — which is the right property for
 * something the observer is going to be taught rather than handed.
 *
 * NOT YET WIRED INTO THE TEACHING LOOP (TASKS #102): these are read by
 * `taughtBounds` today, and the sentences are here so that when they are
 * taught, the refuter and the classroom are quoting the same source.
 */
export const TAUGHT_MAGNITUDES: readonly TaughtMagnitude[] = [
  { what: 'human mass', sentence: 'A person has a mass between 1 and 300 kilograms.', unit: 'kilogram', low: 1, high: 300, note: 'a newborn to the heaviest recorded adult' },
  { what: 'human height', sentence: 'A person is between 0.3 and 2.5 meters tall.', unit: 'meter', low: 0.3, high: 2.5, note: 'a newborn to the tallest recorded adult' },
  { what: 'walking speed', sentence: 'A person walks between 0.3 and 3 meters per second.', unit: 'meter per second', low: 0.3, high: 3, note: 'a slow stroll to a fast walk' },
  { what: 'car speed', sentence: 'A car travels between 0 and 120 meters per second.', unit: 'meter per second', low: 0, high: 120, note: 'stopped to well past any road limit' },
  { what: 'surface gravity on earth', sentence: 'Gravity at the surface of the earth is between 9.7 and 9.9 meters per second squared.', unit: 'meter per second squared', low: 9.7, high: 9.9, note: 'poles to equator' },
  { what: 'room temperature', sentence: 'A room is between 273 and 313 kelvin.', unit: 'kelvin', low: 273, high: 313, note: 'freezing to uncomfortably hot' },
  { what: 'water density', sentence: 'Water has a density between 950 and 1010 kilograms per cubic meter.', unit: 'kilogram per cubic meter', low: 950, high: 1010, note: 'across the liquid range' },
  { what: 'atmospheric pressure', sentence: 'The air presses between 80000 and 110000 pascals.', unit: 'pascal', low: 80_000, high: 110_000, note: 'a high mountain to a storm at sea level' },
  { what: 'household appliance power', sentence: 'A household appliance uses between 1 and 5000 watts.', unit: 'watt', low: 1, high: 5000, note: 'a phone charger to an electric shower' },
  { what: 'pendulum length', sentence: 'A pendulum is between 0.01 and 100 meters long.', unit: 'meter', low: 0.01, high: 100, note: 'a laboratory pendulum to the longest built' },
  // Stated in years and in days on purpose: both are unusable until the
  // observer has learned the conversion, which is the rule working.
  { what: 'human lifetime', sentence: 'A person lives up to about 130 years.', unit: 'year', low: 0, high: 130, note: 'the longest verified life' },
  { what: 'everyday duration', sentence: 'A thing a person times by hand lasts between 0.001 and 1 day.', unit: 'day', low: 0.001, high: 1, note: 'the range a person measures by hand' }
];

/** A range the observer holds, normalised to SI base units. */
export interface MagnitudeBound {
  what: string;
  dimension: Dimension;
  /** In SI base units. */
  low: number;
  high: number;
  says: string;
  source: 'taught' | 'observed';
  note: string;
}

/** What the observer knows about how big things of a kind are. */
export interface BoundSource {
  boundsFor(what: string): readonly MagnitudeBound[];
}

/** No bounds at all — an observer that has been taught nothing yet. */
export const NO_BOUNDS: BoundSource = { boundsFor: () => [] };

/**
 * The taught rows as bounds, dropping any whose unit the observer cannot
 * yet size. That dropping is deliberate: a bound it cannot evaluate is not
 * a bound it holds.
 */
export function taughtBounds(
  rows: readonly TaughtMagnitude[] = TAUGHT_MAGNITUDES,
  scales: LearnedScales = DEFINITIONAL_ONLY
): MagnitudeBound[] {
  const out: MagnitudeBound[] = [];
  for (const row of rows) {
    const unit = unitFor(row.unit);
    if (unit === null) continue;
    const low = inBaseUnits({ value: fromNumber(row.low), unit }, scales);
    const high = inBaseUnits({ value: fromNumber(row.high), unit }, scales);
    if (low === null || high === null) continue;
    out.push({
      what: row.what,
      dimension: unit.dimension,
      low: ratToNumber(low),
      high: ratToNumber(high),
      says: `${row.low} to ${row.high} ${row.unit}${row.high === 1 ? '' : 's'}`,
      source: 'taught',
      note: row.note
    });
  }
  return out;
}

/** One quantity the observer has actually read, already in base units. */
export interface SeenQuantity {
  what: string;
  /** The value in SI base units. */
  value: number;
  dimension: Dimension;
}

/** How many sightings make a range — the same bar `conj.inherit` uses. */
export const MIN_SIGHTINGS = 3;

/**
 * Ranges induced from what the observer has seen. Below `MIN_SIGHTINGS` it
 * produces nothing: two readings are not a range, they are two readings.
 */
export function observedBounds(seen: readonly SeenQuantity[], minSightings = MIN_SIGHTINGS): MagnitudeBound[] {
  const byWhat = new Map<string, SeenQuantity[]>();
  for (const entry of seen) {
    const key = entry.what.trim().toLowerCase();
    byWhat.set(key, [...(byWhat.get(key) ?? []), entry]);
  }
  const out: MagnitudeBound[] = [];
  for (const [what, entries] of byWhat) {
    if (entries.length < minSightings) continue;
    const values = entries.map((entry) => entry.value);
    const low = Math.min(...values);
    const high = Math.max(...values);
    out.push({
      what,
      dimension: entries[0].dimension,
      low,
      high,
      says: `${low} to ${high} in base units`,
      source: 'observed',
      note: `the ${entries.length} I have seen`
    });
  }
  return out;
}

/** Several sources as one, for an observer that was taught AND has read. */
export function boundsFrom(...lists: ReadonlyArray<readonly MagnitudeBound[]>): BoundSource {
  const all = lists.flat();
  return {
    boundsFor: (what) => {
      const wanted = what.trim().toLowerCase();
      return all.filter((bound) => bound.what.toLowerCase() === wanted);
    }
  };
}

/** An exact rational from a decimal number, for the curriculum's figures. */
function fromNumber(value: number): Rational {
  if (Number.isInteger(value)) return rational(value);
  const text = String(value);
  const point = text.indexOf('.');
  const places = point === -1 ? 0 : text.length - point - 1;
  const scale = 10 ** places;
  return rational(Math.round(value * scale), scale);
}
