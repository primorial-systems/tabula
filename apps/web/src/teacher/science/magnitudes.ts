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
  { what: 'everyday duration', sentence: 'A thing a person times by hand lasts between 0.001 and 1 day.', unit: 'day', low: 0.001, high: 1, note: 'the range a person measures by hand' },
  // ── Physics, Continuum Mechanics & Engineering Materials Envelopes ──────
  { what: 'speed of light', sentence: 'The speed of light in vacuum is between 299792000 and 299793000 meters per second.', unit: 'meter per second', low: 299_792_000, high: 299_793_000, note: 'SI exact constant c = 299,792,458 m/s' },
  { what: 'speed of sound in air', sentence: 'The speed of sound in air is between 310 and 360 meters per second.', unit: 'meter per second', low: 310, high: 360, note: 'dry air across terrestrial ambient temperatures' },
  { what: 'steel elastic modulus', sentence: 'Steel elastic modulus lies between 190 and 220 gigapascals.', unit: 'gigapascal', low: 190, high: 220, note: 'structural and stainless steels at 300 K' },
  { what: 'aluminum elastic modulus', sentence: 'Aluminum elastic modulus lies between 68 and 75 gigapascals.', unit: 'gigapascal', low: 68, high: 75, note: 'wrought aluminum alloys' },
  { what: 'titanium elastic modulus', sentence: 'Titanium elastic modulus lies between 100 and 125 gigapascals.', unit: 'gigapascal', low: 100, high: 125, note: 'commercially pure titanium and Ti-6Al-4V' },
  { what: 'silicon carbide elastic modulus', sentence: 'Silicon carbide elastic modulus lies between 400 and 460 gigapascals.', unit: 'gigapascal', low: 400, high: 460, note: 'sintered and CVD SiC technical ceramic' },
  { what: 'polymer elastic modulus', sentence: 'Polymer elastic modulus lies between 0.1 and 10 gigapascals.', unit: 'gigapascal', low: 0.1, high: 10, note: 'unreinforced thermoplastics and thermosets' },
  { what: 'titanium yield strength', sentence: 'Titanium yield strength lies between 240 and 1150 megapascals.', unit: 'megapascal', low: 240, high: 1150, note: 'CP Grade 1 through solution-treated Ti-6Al-4V' },
  { what: 'steel yield strength', sentence: 'Steel yield strength lies between 200 and 2000 megapascals.', unit: 'megapascal', low: 200, high: 2000, note: 'mild structural steel to maraging steel' },
  { what: 'aluminum density', sentence: 'Aluminum density lies between 2650 and 2850 kilograms per cubic meter.', unit: 'kilogram per cubic meter', low: 2650, high: 2850, note: '1xxx through 7xxx series aluminum alloys' },
  { what: 'steel density', sentence: 'Steel density lies between 7700 and 8100 kilograms per cubic meter.', unit: 'kilogram per cubic meter', low: 7700, high: 8100, note: 'carbon, alloy, and austenitic stainless steels' },
  { what: 'titanium density', sentence: 'Titanium density lies between 4400 and 4550 kilograms per cubic meter.', unit: 'kilogram per cubic meter', low: 4400, high: 4550, note: 'pure titanium and alpha-beta alloys' },
  { what: 'copper thermal conductivity', sentence: 'Copper thermal conductivity lies between 380 and 405 watts per meter kelvin.', unit: 'watt per meter kelvin', low: 380, high: 405, note: 'high-purity copper near 300 K' },
  { what: 'fused silica thermal conductivity', sentence: 'Fused silica thermal conductivity lies between 1.3 and 1.5 watts per meter kelvin.', unit: 'watt per meter kelvin', low: 1.3, high: 1.5, note: 'amorphous SiO2 at 300 K' },
  { what: 'water dynamic viscosity', sentence: 'Water dynamic viscosity lies between 0.00028 and 0.0018 pascal seconds.', unit: 'pascal second', low: 0.00028, high: 0.0018, note: 'liquid water from 273 K to 373 K' },
  { what: 'silicon bandgap', sentence: 'Silicon bandgap lies between 1.1 and 1.17 electronvolts.', unit: 'electronvolt', low: 1.1, high: 1.17, note: 'crystalline silicon from 300 K down to 0 K' },
  // ── Broad Material-Class & Conservation Physical Envelopes (Track A1/B2) ──
  { what: 'ceramic elastic modulus', sentence: 'Ceramic elastic modulus lies between 50 and 1100 gigapascals.', unit: 'gigapascal', low: 50, high: 1100, note: 'porous ceramics through CVD diamond' },
  { what: 'elastomer elastic modulus', sentence: 'Elastomer elastic modulus lies between 0.0005 and 0.1 gigapascals.', unit: 'gigapascal', low: 0.0005, high: 0.1, note: 'soft silicone rubber to filled polyurethane' },
  { what: 'alloy elastic modulus', sentence: 'Alloy elastic modulus lies between 15 and 450 gigapascals.', unit: 'gigapascal', low: 15, high: 450, note: 'lead-tin solder to tungsten heavy alloys' },
  { what: 'polymer thermal conductivity', sentence: 'Polymer thermal conductivity lies between 0.02 and 1.0 watts per meter kelvin.', unit: 'watt per meter kelvin', low: 0.02, high: 1.0, note: 'unfilled bulk polymers and foams at 300 K' },
  { what: 'oxide glass thermal conductivity', sentence: 'Oxide glass thermal conductivity lies between 0.7 and 2.5 watts per meter kelvin.', unit: 'watt per meter kelvin', low: 0.7, high: 2.5, note: 'silicate, borosilicate, and fused quartz glasses' },
  { what: 'thermal efficiency', sentence: 'Thermal efficiency lies between 0 and 100 percent.', unit: 'percent', low: 0, high: 100, note: 'First and Second Laws of Thermodynamics' },
  { what: 'isotropic poisson ratio', sentence: 'Isotropic Poisson ratio lies between -1 and 0.5 dimensionless.', unit: 'dimensionless', low: -1, high: 0.5, note: 'positive-definite strain energy in isotropic 3D linear elasticity' }
];

export interface TaughtUnitScale {
  fromUnit: string;
  toUnit: string;
  factor: string;
  sentence: string;
}

/**
 * Curriculum unit-equivalence lessons so `liveLearnedScales` derives non-base
 * engineering prefix scales purely from taught traces (zero authored scales in
 * `UNITS`, preserving `TASKS #93`).
 */
export const ENGINEERING_UNIT_SCALES: readonly TaughtUnitScale[] = [
  { fromUnit: 'kilometer', toUnit: 'meter', factor: '1000', sentence: '1 kilometer is 1000 meters.' },
  { fromUnit: 'meter', toUnit: 'centimeter', factor: '100', sentence: '1 meter is 100 centimeters.' },
  { fromUnit: 'meter', toUnit: 'millimeter', factor: '1000', sentence: '1 meter is 1000 millimeters.' },
  { fromUnit: 'millimeter', toUnit: 'micrometer', factor: '1000', sentence: '1 millimeter is 1000 micrometers.' },
  { fromUnit: 'micrometer', toUnit: 'nanometer', factor: '1000', sentence: '1 micrometer is 1000 nanometers.' },
  { fromUnit: 'tonne', toUnit: 'kilogram', factor: '1000', sentence: '1 tonne is 1000 kilograms.' },
  { fromUnit: 'kilogram', toUnit: 'gram', factor: '1000', sentence: '1 kilogram is 1000 grams.' },
  { fromUnit: 'gram', toUnit: 'milligram', factor: '1000', sentence: '1 gram is 1000 milligrams.' },
  { fromUnit: 'second', toUnit: 'millisecond', factor: '1000', sentence: '1 second is 1000 milliseconds.' },
  { fromUnit: 'millisecond', toUnit: 'microsecond', factor: '1000', sentence: '1 millisecond is 1000 microseconds.' },
  { fromUnit: 'microsecond', toUnit: 'nanosecond', factor: '1000', sentence: '1 microsecond is 1000 nanoseconds.' },
  { fromUnit: 'minute', toUnit: 'second', factor: '60', sentence: '1 minute is 60 seconds.' },
  { fromUnit: 'hour', toUnit: 'minute', factor: '60', sentence: '1 hour is 60 minutes.' },
  { fromUnit: 'day', toUnit: 'hour', factor: '24', sentence: '1 day is 24 hours.' },
  { fromUnit: 'year', toUnit: 'day', factor: '365.25', sentence: '1 year is 365.25 days.' },
  { fromUnit: 'cubic meter', toUnit: 'liter', factor: '1000', sentence: '1 cubic meter is 1000 liters.' },
  { fromUnit: 'liter', toUnit: 'milliliter', factor: '1000', sentence: '1 liter is 1000 milliliters.' },
  { fromUnit: 'kilonewton', toUnit: 'newton', factor: '1000', sentence: '1 kilonewton is 1000 newtons.' },
  { fromUnit: 'kilojoule', toUnit: 'joule', factor: '1000', sentence: '1 kilojoule is 1000 joules.' },
  { fromUnit: 'megajoule', toUnit: 'kilojoule', factor: '1000', sentence: '1 megajoule is 1000 kilojoules.' },
  { fromUnit: 'joule', toUnit: 'electronvolt', factor: '6.241509e18', sentence: '1 electronvolt is 1.6021766e-19 joules.' },
  { fromUnit: 'electronvolt', toUnit: 'joule', factor: '1.6021766e-19', sentence: '1 electronvolt is 1.6021766e-19 joules.' },
  { fromUnit: 'watt', toUnit: 'milliwatt', factor: '1000', sentence: '1 watt is 1000 milliwatts.' },
  { fromUnit: 'kilowatt', toUnit: 'watt', factor: '1000', sentence: '1 kilowatt is 1000 watts.' },
  { fromUnit: 'megawatt', toUnit: 'kilowatt', factor: '1000', sentence: '1 megawatt is 1000 kilowatts.' },
  { fromUnit: 'kilopascal', toUnit: 'pascal', factor: '1000', sentence: '1 kilopascal is 1000 pascals.' },
  { fromUnit: 'megapascal', toUnit: 'kilopascal', factor: '1000', sentence: '1 megapascal is 1000 kilopascals.' },
  { fromUnit: 'gigapascal', toUnit: 'megapascal', factor: '1000', sentence: '1 gigapascal is 1000 megapascals.' },
  { fromUnit: 'bar', toUnit: 'kilopascal', factor: '100', sentence: '1 bar is 100 kilopascals.' },
  { fromUnit: 'atmosphere', toUnit: 'pascal', factor: '101325', sentence: '1 atmosphere is 101325 pascals.' },
  { fromUnit: 'kilohertz', toUnit: 'hertz', factor: '1000', sentence: '1 kilohertz is 1000 hertz.' },
  { fromUnit: 'megahertz', toUnit: 'kilohertz', factor: '1000', sentence: '1 megahertz is 1000 kilohertz.' },
  { fromUnit: 'gigahertz', toUnit: 'megahertz', factor: '1000', sentence: '1 gigahertz is 1000 megahertz.' },
  { fromUnit: 'ampere', toUnit: 'milliampere', factor: '1000', sentence: '1 ampere is 1000 milliamperes.' },
  { fromUnit: 'volt', toUnit: 'millivolt', factor: '1000', sentence: '1 volt is 1000 millivolts.' },
  { fromUnit: 'kilovolt', toUnit: 'volt', factor: '1000', sentence: '1 kilovolt is 1000 volts.' },
  { fromUnit: 'kilohm', toUnit: 'ohm', factor: '1000', sentence: '1 kilohm is 1000 ohms.' },
  { fromUnit: 'farad', toUnit: 'microfarad', factor: '1000000', sentence: '1 farad is 1000000 microfarads.' },
  { fromUnit: 'microfarad', toUnit: 'nanofarad', factor: '1000', sentence: '1 microfarad is 1000 nanofarads.' },
  { fromUnit: 'nanofarad', toUnit: 'picofarad', factor: '1000', sentence: '1 nanofarad is 1000 picofarads.' },
  { fromUnit: 'tesla', toUnit: 'millitesla', factor: '1000', sentence: '1 tesla is 1000 milliteslas.' },
  { fromUnit: 'dimensionless', toUnit: 'percent', factor: '100', sentence: '1 dimensionless is 100 percent.' },
  { fromUnit: 'dimensionless', toUnit: 'parts per million', factor: '1000000', sentence: '1 dimensionless is 1000000 parts per million.' },
  { fromUnit: 'nanometer', toUnit: 'angstrom', factor: '10', sentence: '1 nanometer is 10 angstroms.' },
  { fromUnit: 'nanometer', toUnit: 'picometer', factor: '1000', sentence: '1 nanometer is 1000 picometers.' },
  { fromUnit: 'inverse centimeter', toUnit: 'inverse meter', factor: '100', sentence: '1 inverse centimeter is 100 inverse meters.' },
  { fromUnit: 'nanosecond', toUnit: 'picosecond', factor: '1000', sentence: '1 nanosecond is 1000 picoseconds.' },
  { fromUnit: 'picosecond', toUnit: 'femtosecond', factor: '1000', sentence: '1 picosecond is 1000 femtoseconds.' },
  { fromUnit: 'square meter', toUnit: 'square centimeter', factor: '10000', sentence: '1 square meter is 10000 square centimeters.' },
  { fromUnit: 'square centimeter', toUnit: 'square millimeter', factor: '100', sentence: '1 square centimeter is 100 square millimeters.' },
  { fromUnit: 'liter', toUnit: 'cubic centimeter', factor: '1000', sentence: '1 liter is 1000 cubic centimeters.' },
  { fromUnit: 'gigajoule', toUnit: 'megajoule', factor: '1000', sentence: '1 gigajoule is 1000 megajoules.' },
  { fromUnit: 'kiloelectronvolt', toUnit: 'electronvolt', factor: '1000', sentence: '1 kiloelectronvolt is 1000 electronvolts.' },
  { fromUnit: 'megaelectronvolt', toUnit: 'kiloelectronvolt', factor: '1000', sentence: '1 megaelectronvolt is 1000 kiloelectronvolts.' },
  { fromUnit: 'terapascal', toUnit: 'gigapascal', factor: '1000', sentence: '1 terapascal is 1000 gigapascals.' },
  { fromUnit: 'megapascal root meter', toUnit: 'pascal root meter', factor: '1000000', sentence: '1 megapascal root meter is 1000000 pascal root meters.' },
  { fromUnit: 'pascal second', toUnit: 'millipascal second', factor: '1000', sentence: '1 pascal second is 1000 millipascal seconds.' },
  { fromUnit: 'terahertz', toUnit: 'gigahertz', factor: '1000', sentence: '1 terahertz is 1000 gigahertz.' },
  { fromUnit: 'milliampere', toUnit: 'microampere', factor: '1000', sentence: '1 milliampere is 1000 microamperes.' },
  { fromUnit: 'microampere', toUnit: 'nanoampere', factor: '1000', sentence: '1 microampere is 1000 nanoamperes.' },
  { fromUnit: 'megaohm', toUnit: 'kilohm', factor: '1000', sentence: '1 megaohm is 1000 kilohms.' },
  { fromUnit: 'henry', toUnit: 'millihenry', factor: '1000', sentence: '1 henry is 1000 millihenries.' },
  { fromUnit: 'millihenry', toUnit: 'microhenry', factor: '1000', sentence: '1 millihenry is 1000 microhenries.' },
  { fromUnit: 'kilogram per mole', toUnit: 'gram per mole', factor: '1000', sentence: '1 kilogram per mole is 1000 grams per mole.' }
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
