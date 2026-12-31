/**
 * DIMENSIONS — the prerequisite for doing science with quantities
 * (docs/SCIENCE_OPERATORS.md §0).
 *
 * Until this file a quantity was a number and a noun. "5 kilograms" and "5
 * apples" had the same shape, so nothing in the system could tell that
 * adding a length to a mass is not a slightly wrong answer but a
 * meaningless one. Half the refuters in the operator plan — `check.units`
 * above all — are impossible without a dimension, and so is `conj.dim`,
 * which is the one generator whose proposals can be checked by arithmetic
 * rather than by opinion.
 *
 * A DIMENSION IS AN EXPONENT TUPLE over six base dimensions: length, mass,
 * time, current, temperature, amount. Speed is L·T⁻¹; force is L·M·T⁻²; a
 * count of apples is none of them. Composition is addition of exponents, so
 * the whole algebra is vector arithmetic and every question about it is
 * decidable.
 *
 * THE EXPONENTS ARE RATIONALS, NOT INTEGERS, and that is the reason this
 * file waited for the rationals deck (#67). The period of a pendulum is
 * √(L/g) — an exponent of one half — and an integer-only tuple cannot say
 * it. `Rational` is exact, so `dimEqual` is exact: two dimensions are the
 * same or they are not, with no tolerance and no float drift.
 *
 * A UNIT IS A DIMENSION, AND — SEPARATELY — A SIZE. The deck authors the
 * dimension, because "a kilometre measures length" is the language of
 * measurement rather than a finding about the world. It does NOT author the
 * size: how many metres are in a kilometre is a conversion factor, and
 * `technical/drill.ts` says in as many words that those multipliers are
 * learned from graded instances. Writing them here would hand the observer
 * the answer to its own exercise, which is what authoring `nat.gcd` did
 * (TASKS #93). Sizes come from `LearnedScales`; a unit whose factor has not
 * been learned makes every operation that needs it decline.
 *
 * WHAT THIS FILE REFUSES TO GUESS. `dimensionOfNoun('apple')` is null, not
 * dimensionless. A count and a dimensionless ratio are different things,
 * and pretending a bag of apples is a pure number would let `check.units`
 * bless "5 apples + 3 kilograms" by calling both of them nothing. Null
 * means "this is not a measured quantity", and the callers treat it as an
 * honest unknown rather than as a pass.
 *
 * Degrees Celsius and Fahrenheit are deliberately absent: they are offset
 * scales, not multiples, so they do not compose under multiplication. Kelvin
 * is the temperature unit here.
 */

import { rational, ratAdd, ratMul, ratSub, sayRational, type Rational } from '../rules/rat';

/** The six base dimensions. Everything measurable is a product of these. */
export const BASE_DIMENSIONS = ['length', 'mass', 'time', 'current', 'temperature', 'amount'] as const;

export type BaseDimension = (typeof BASE_DIMENSIONS)[number];

/** The exponent of each base dimension. Speed is { length: 1, time: -1 }. */
export type Dimension = Readonly<Record<BaseDimension, Rational>>;

/** The single-letter names physicists write: L, M, T, I, Θ, N. */
const SYMBOL: Record<BaseDimension, string> = {
  length: 'L',
  mass: 'M',
  time: 'T',
  current: 'I',
  temperature: 'Θ',
  amount: 'N'
};

const ZERO: Rational = { numerator: 0, denominator: 1 };
const ONE: Rational = { numerator: 1, denominator: 1 };

/** A dimension from the exponents that are not zero. */
export function dimension(exponents: Partial<Record<BaseDimension, Rational | number>> = {}): Dimension {
  const out = {} as Record<BaseDimension, Rational>;
  for (const base of BASE_DIMENSIONS) {
    const given = exponents[base];
    out[base] = given === undefined ? ZERO : typeof given === 'number' ? rational(given) : rational(given.numerator, given.denominator);
  }
  return out;
}

/** No dimension at all: a ratio, an angle, a plain number. */
export const DIMENSIONLESS: Dimension = dimension();

export const isDimensionless = (value: Dimension): boolean => BASE_DIMENSIONS.every((base) => value[base].numerator === 0);

/** Exact equality — the exponents are rationals, so there is no tolerance. */
export const dimEqual = (left: Dimension, right: Dimension): boolean =>
  BASE_DIMENSIONS.every((base) => left[base].numerator === right[base].numerator && left[base].denominator === right[base].denominator);

/** Multiplying quantities adds their exponents. */
export const dimMul = (left: Dimension, right: Dimension): Dimension =>
  dimension(Object.fromEntries(BASE_DIMENSIONS.map((base) => [base, ratAdd(left[base], right[base])])) as Record<BaseDimension, Rational>);

export const dimDiv = (left: Dimension, right: Dimension): Dimension =>
  dimension(Object.fromEntries(BASE_DIMENSIONS.map((base) => [base, ratSub(left[base], right[base])])) as Record<BaseDimension, Rational>);

/** Raising to a power multiplies the exponents — this is where halves arrive. */
export const dimPow = (value: Dimension, exponent: Rational): Dimension =>
  dimension(Object.fromEntries(BASE_DIMENSIONS.map((base) => [base, ratMul(value[base], exponent)])) as Record<BaseDimension, Rational>);

/** L·T⁻¹ style, for a trace. Dimensionless says so rather than printing nothing. */
export function formatDimension(value: Dimension): string {
  const parts = BASE_DIMENSIONS.filter((base) => value[base].numerator !== 0).map((base) => {
    const exponent = value[base];
    if (exponent.denominator === 1 && exponent.numerator === 1) return SYMBOL[base];
    return `${SYMBOL[base]}^${sayRational(exponent)}`;
  });
  return parts.length === 0 ? '1 (dimensionless)' : parts.join('·');
}

/** How the observer SAYS a dimension, when it is explaining itself. */
export function sayDimension(value: Dimension): string {
  const over: string[] = [];
  const under: string[] = [];
  for (const base of BASE_DIMENSIONS) {
    const exponent = value[base];
    if (exponent.numerator === 0) continue;
    const magnitude = rational(Math.abs(exponent.numerator), exponent.denominator);
    const power =
      magnitude.denominator === 2 && magnitude.numerator === 1
        ? `square root of ${base}`
        : magnitude.denominator !== 1
          ? `${base} to the power ${sayRational(magnitude)}`
          : magnitude.numerator === 1
            ? base
            : magnitude.numerator === 2
              ? `${base} squared`
              : magnitude.numerator === 3
                ? `${base} cubed`
                : `${base} to the power ${magnitude.numerator}`;
    (exponent.numerator > 0 ? over : under).push(power);
  }
  if (over.length === 0 && under.length === 0) return 'a pure number';
  const top = over.length === 0 ? '1' : over.join(' times ');
  return under.length === 0 ? top : `${top} divided by ${under.join(' times ')}`;
}

// ── Units ────────────────────────────────────────────────────────────────

export interface Unit {
  /** The singular name, as the observer would say it. */
  name: string;
  dimension: Dimension;
  /**
   * 1 when this unit IS the SI base combination — the metre, the second, the
   * newton — and **null when it is not**.
   *
   * A NON-UNIT SCALE IS A CONVERSION FACTOR, AND CONVERSION FACTORS ARE AN
   * INDUCTION TARGET. `technical/drill.ts` is explicit: "the multiplier is
   * learned from the instances (convert-time: ×60, mass: ×1000, volume:
   * ×1000)". Writing 60 into this table would hand the observer the answer to
   * an exercise it is supposed to work out — the same mistake as authoring
   * `nat.gcd` (TASKS #93), which deleted a capability claim and took seven
   * tests to catch.
   *
   * So the deck says what a unit IS — a kilometre measures length — and says
   * nothing about how many metres are in one. That number comes from
   * `LearnedScales`, and when the observer has not learned it, every
   * operation that needs it declines.
   */
  definitionalScale: Rational | null;
  /** Other spellings and abbreviations that mean the same unit. */
  aliases: readonly string[];
}

/**
 * What the observer has worked out about conversion factors — how many of
 * the SI base combination one of a unit is.
 *
 * This is a PORT, not a table: the science operators ask, and something that
 * holds the observer's induced conversion rules answers. `DEFINITIONAL_ONLY`
 * is the honest floor — it knows the base units are themselves and nothing
 * else, which is exactly what an observer that has done no conversion drills
 * knows.
 */
export interface LearnedScales {
  scaleOf(unit: Unit): Rational | null;
}

export const DEFINITIONAL_ONLY: LearnedScales = { scaleOf: (entry) => entry.definitionalScale };

/**
 * The scales an observer has learned, over the definitional ones. Keys are
 * unit names or any of their spellings; values are how many of the base
 * combination one of that unit is.
 */
export function learnedScales(known: Readonly<Record<string, Rational | number>>): LearnedScales {
  const table = new Map<string, Rational>();
  for (const [name, value] of Object.entries(known)) {
    const found = unitFor(name);
    if (found === null) continue;
    table.set(found.name, typeof value === 'number' ? rational(value) : value);
  }
  return {
    scaleOf: (entry) => entry.definitionalScale ?? table.get(entry.name) ?? null
  };
}

const L = dimension({ length: 1 });
const M = dimension({ mass: 1 });
const T = dimension({ time: 1 });
const AREA = dimension({ length: 2 });
const VOLUME = dimension({ length: 3 });
const SPEED = dimension({ length: 1, time: -1 });
const ACCELERATION = dimension({ length: 1, time: -2 });
const FORCE = dimension({ length: 1, mass: 1, time: -2 });
const ENERGY = dimension({ length: 2, mass: 1, time: -2 });
const POWER = dimension({ length: 2, mass: 1, time: -3 });
const PRESSURE = dimension({ length: -1, mass: 1, time: -2 });
const FREQUENCY = dimension({ time: -1 });
const DENSITY = dimension({ length: -3, mass: 1 });
const CHARGE = dimension({ time: 1, current: 1 });
const VOLTAGE = dimension({ length: 2, mass: 1, time: -3, current: -1 });
const RESISTANCE = dimension({ length: 2, mass: 1, time: -3, current: -2 });
const STIFFNESS = dimension({ mass: 1, time: -2 });
const MOMENTUM = dimension({ length: 1, mass: 1, time: -1 });
const DYNAMIC_VISCOSITY = dimension({ length: -1, mass: 1, time: -1 });
const DIFFUSIVITY = dimension({ length: 2, time: -1 });
const HEAT_CAPACITY = dimension({ length: 2, mass: 1, time: -2, temperature: -1 });
const SPECIFIC_HEAT = dimension({ length: 2, time: -2, temperature: -1 });
const MOLAR_HEAT = dimension({ length: 2, mass: 1, time: -2, temperature: -1, amount: -1 });
const THERMAL_CONDUCTIVITY = dimension({ length: 1, mass: 1, time: -3, temperature: -1 });
const HEAT_FLUX = dimension({ mass: 1, time: -3 });
const HEAT_TRANSFER_COEFF = dimension({ mass: 1, time: -3, temperature: -1 });
const THERMAL_EXPANSION = dimension({ temperature: -1 });
const CAPACITANCE = dimension({ length: -2, mass: -1, time: 4, current: 2 });
const INDUCTANCE = dimension({ length: 2, mass: 1, time: -2, current: -2 });
const MAGNETIC_FLUX_DENSITY = dimension({ mass: 1, time: -2, current: -1 });
const MAGNETIC_FLUX = dimension({ length: 2, mass: 1, time: -2, current: -1 });
const RESISTIVITY = dimension({ length: 3, mass: 1, time: -3, current: -2 });
const CONDUCTANCE = dimension({ length: -2, mass: -1, time: 3, current: 2 });
const ELECTRICAL_CONDUCTIVITY = dimension({ length: -3, mass: -1, time: 3, current: 2 });
const PERMITTIVITY = dimension({ length: -3, mass: -1, time: 4, current: 2 });
const PERMEABILITY = dimension({ length: 1, mass: 1, time: -2, current: -2 });
const ELECTRIC_FIELD = dimension({ length: 1, mass: 1, time: -3, current: -1 });
const ACOUSTIC_IMPEDANCE = dimension({ length: -2, mass: 1, time: -1 });
const VOLUMETRIC_FLOW = dimension({ length: 3, time: -1 });
const MASS_FLOW = dimension({ mass: 1, time: -1 });
const MOLAR_CONCENTRATION = dimension({ length: -3, amount: 1 });
const FRACTURE_TOUGHNESS = dimension({ length: rational(-1, 2), mass: 1, time: -2 });
const MAGNETIC_FIELD_STRENGTH = dimension({ length: -1, current: 1 });
const MOLAR_MASS = dimension({ mass: 1, amount: -1 });
const WAVENUMBER = dimension({ length: -1 });
const ACTION = dimension({ length: 2, mass: 1, time: -1 });
const GRAVITATIONAL_CONST_DIM = dimension({ length: 3, mass: -1, time: -2 });
const STEFAN_BOLTZMANN_DIM = dimension({ mass: 1, time: -3, temperature: -4 });
const MOLAR_CHARGE = dimension({ time: 1, current: 1, amount: -1 });

/** A unit that IS the base combination: its scale is 1 by definition. */
const base = (name: string, dim: Dimension, aliases: readonly string[] = []): Unit => ({
  name,
  dimension: dim,
  definitionalScale: rational(1),
  aliases
});

/**
 * A unit whose size is a conversion away from the base one. The deck knows
 * WHAT it measures and refuses to state HOW MANY — see `definitionalScale`.
 */
const derived = (name: string, dim: Dimension, aliases: readonly string[] = []): Unit => ({
  name,
  dimension: dim,
  definitionalScale: null,
  aliases
});

/**
 * The units the observer knows. Not a complete SI table — a curated one, as
 * the operator plan's first warning asks for: a small set that carries units
 * beats a large set that carries names.
 */
export const UNITS: readonly Unit[] = [
  // dimensionless & ratios
  base('dimensionless', DIMENSIONLESS, ['rad', 'radian', 'steradian', 'sr']),
  derived('percent', DIMENSIONLESS, ['%']),
  derived('parts per million', DIMENSIONLESS, ['ppm']),
  // length
  base('meter', L, ['metre', 'm']),
  derived('kilometer', L, ['kilometre', 'km']),
  derived('centimeter', L, ['centimetre', 'cm']),
  derived('millimeter', L, ['millimetre', 'mm']),
  derived('micrometer', L, ['micrometre', 'um', 'μm', 'micron']),
  derived('nanometer', L, ['nanometre', 'nm']),
  derived('angstrom', L, ['å']),
  derived('picometer', L, ['picometre', 'pm']),
  derived('inch', L, ['in']),
  derived('foot', L, ['feet', 'ft']),
  derived('yard', L, ['yd']),
  derived('mile', L, ['mi']),
  base('inverse meter', WAVENUMBER, ['inverse metre', 'per meter', '1/m', 'm^-1']),
  derived('inverse centimeter', WAVENUMBER, ['inverse centimetre', 'cm^-1', '1/cm']),
  // mass — the base is the KILOgram, which is why the gram is derived
  base('kilogram', M, ['kilogramme', 'kg']),
  derived('gram', M, ['gramme', 'g']),
  derived('milligram', M, ['mg']),
  derived('tonne', M, ['metric ton', 't']),
  derived('pound', M, ['lb', 'lbs']),
  derived('ounce', M, ['oz']),
  // time
  base('second', T, ['sec', 's']),
  derived('millisecond', T, ['ms']),
  derived('microsecond', T, ['μs', 'µs']),
  derived('nanosecond', T, ['ns']),
  derived('picosecond', T, ['ps']),
  derived('femtosecond', T, ['fs']),
  derived('minute', T, ['min']),
  derived('hour', T, ['hr', 'h']),
  derived('day', T, []),
  derived('week', T, []),
  derived('year', T, ['yr']),
  // area and volume
  base('square meter', AREA, ['square metre', 'm^2', 'm2']),
  derived('square centimeter', AREA, ['square centimetre', 'cm^2', 'cm2']),
  derived('square millimeter', AREA, ['square millimetre', 'mm^2', 'mm2']),
  derived('hectare', AREA, ['ha']),
  derived('acre', AREA, []),
  base('cubic meter', VOLUME, ['cubic metre', 'm^3', 'm3']),
  derived('cubic centimeter', VOLUME, ['cubic centimetre', 'cm^3', 'cm3', 'cc']),
  derived('liter', VOLUME, ['litre', 'l']),
  derived('milliliter', VOLUME, ['millilitre', 'ml']),
  // motion
  base('meter per second', SPEED, ['m/s', 'metre per second']),
  derived('kilometer per hour', SPEED, ['km/h', 'kph', 'kilometre per hour']),
  derived('mile per hour', SPEED, ['mph']),
  base('meter per second squared', ACCELERATION, ['m/s^2', 'm/s2']),
  // the rest of the mechanical family — all SI, all scale 1 by definition
  base('newton', FORCE, ['n']),
  derived('kilonewton', FORCE, ['kn']),
  base('newton meter', ENERGY, ['newton metre', 'n*m', 'n·m']),
  base('newton per meter', STIFFNESS, ['newton per metre', 'n/m']),
  base('kilogram meter per second', MOMENTUM, ['kg*m/s', 'kg·m/s']),
  base('joule', ENERGY, ['j']),
  derived('kilojoule', ENERGY, ['kj']),
  derived('megajoule', ENERGY, ['mj']),
  derived('gigajoule', ENERGY, ['gj']),
  derived('calorie', ENERGY, ['cal']),
  derived('electronvolt', ENERGY, ['ev', 'electron volt']),
  derived('kiloelectronvolt', ENERGY, ['kev']),
  derived('megaelectronvolt', ENERGY, ['mev']),
  base('joule second', ACTION, ['j*s', 'j·s']),
  base('watt', POWER, ['w']),
  derived('milliwatt', POWER, []),
  derived('kilowatt', POWER, ['kw']),
  derived('megawatt', POWER, ['mw']),
  base('pascal', PRESSURE, ['pa']),
  derived('kilopascal', PRESSURE, ['kpa']),
  derived('megapascal', PRESSURE, ['mpa']),
  derived('gigapascal', PRESSURE, ['gpa']),
  derived('terapascal', PRESSURE, ['tpa']),
  derived('bar', PRESSURE, []),
  derived('atmosphere', PRESSURE, ['atm']),
  base('pascal root meter', FRACTURE_TOUGHNESS, ['pascal root metre', 'pa*m^0.5', 'pa·m^0.5', 'pa*sqrt(m)']),
  derived('megapascal root meter', FRACTURE_TOUGHNESS, ['megapascal root metre', 'mpa*m^0.5', 'mpa·m^0.5', 'mpa*sqrt(m)']),
  base('pascal second', DYNAMIC_VISCOSITY, ['pa*s', 'pa·s']),
  derived('millipascal second', DYNAMIC_VISCOSITY, ['mpa*s', 'mpa·s', 'centipoise', 'cp']),
  base('square meter per second', DIFFUSIVITY, ['square metre per second', 'm^2/s', 'm2/s']),
  base('pascal second per meter', ACOUSTIC_IMPEDANCE, ['pascal second per metre', 'pa*s/m', 'pa·s/m', 'rayl']),
  base('cubic meter per second', VOLUMETRIC_FLOW, ['cubic metre per second', 'm^3/s', 'm3/s']),
  base('kilogram per second', MASS_FLOW, ['kg/s']),
  base('cubic meter per kilogram second squared', GRAVITATIONAL_CONST_DIM, ['m^3/(kg*s^2)', 'm^3/(kg·s^2)', 'n*m^2/kg^2']),
  base('hertz', FREQUENCY, ['hz']),
  derived('kilohertz', FREQUENCY, ['khz']),
  derived('megahertz', FREQUENCY, ['mhz']),
  derived('gigahertz', FREQUENCY, ['ghz']),
  derived('terahertz', FREQUENCY, ['thz']),
  base('radian per second', FREQUENCY, ['rad/s']),
  base('kilogram per cubic meter', DENSITY, ['kg/m^3', 'kg/m3']),
  // thermal transport & thermodynamics
  base('joule per kelvin', HEAT_CAPACITY, ['j/k']),
  base('joule per kilogram kelvin', SPECIFIC_HEAT, ['j/(kg*k)', 'j/(kg·k)', 'j/kg/k']),
  base('joule per mole kelvin', MOLAR_HEAT, ['j/(mol*k)', 'j/(mol·k)', 'j/mol/k']),
  base('watt per meter kelvin', THERMAL_CONDUCTIVITY, ['watt per metre kelvin', 'w/(m*k)', 'w/(m·k)', 'w/m/k']),
  base('watt per square meter', HEAT_FLUX, ['watt per square metre', 'w/m^2', 'w/m2']),
  base('watt per square meter kelvin', HEAT_TRANSFER_COEFF, ['watt per square metre kelvin', 'w/(m^2*k)', 'w/(m^2·k)', 'w/m2/k']),
  base('watt per square meter kelvin to the fourth', STEFAN_BOLTZMANN_DIM, ['w/(m^2*k^4)', 'w/(m^2·k^4)', 'w/m2/k4']),
  base('inverse kelvin', THERMAL_EXPANSION, ['per kelvin', '1/k', 'k^-1']),
  // electricity & electromagnetism
  base('ampere', dimension({ current: 1 }), ['amp', 'a']),
  derived('milliampere', dimension({ current: 1 }), ['milliamp', 'ma']),
  derived('microampere', dimension({ current: 1 }), ['microamp', 'ua', 'μa']),
  derived('nanoampere', dimension({ current: 1 }), ['nanoamp', 'na']),
  base('ampere per meter', MAGNETIC_FIELD_STRENGTH, ['ampere per metre', 'a/m']),
  base('coulomb', CHARGE, ['c']),
  base('coulomb per mole', MOLAR_CHARGE, ['c/mol']),
  base('volt', VOLTAGE, ['v']),
  derived('millivolt', VOLTAGE, ['mv']),
  derived('kilovolt', VOLTAGE, ['kv']),
  base('volt per meter', ELECTRIC_FIELD, ['volt per metre', 'v/m']),
  base('ohm', RESISTANCE, []),
  derived('kilohm', RESISTANCE, ['kiloohm', 'kohm']),
  derived('megaohm', RESISTANCE, ['megohm']),
  base('ohm meter', RESISTIVITY, ['ohm metre', 'ohm*m', 'ohm·m']),
  base('siemens', CONDUCTANCE, []),
  base('siemens per meter', ELECTRICAL_CONDUCTIVITY, ['siemens per metre', 's/m']),
  base('farad', CAPACITANCE, ['f']),
  derived('microfarad', CAPACITANCE, ['uf', 'μf']),
  derived('nanofarad', CAPACITANCE, ['nf']),
  derived('picofarad', CAPACITANCE, ['pf']),
  base('farad per meter', PERMITTIVITY, ['farad per metre', 'f/m']),
  base('henry', INDUCTANCE, ['henries']),
  derived('millihenry', INDUCTANCE, ['mh', 'millihenries']),
  derived('microhenry', INDUCTANCE, ['μh', 'µh', 'microhenries']),
  base('henry per meter', PERMEABILITY, ['henry per metre', 'h/m']),
  base('tesla', MAGNETIC_FLUX_DENSITY, []),
  derived('millitesla', MAGNETIC_FLUX_DENSITY, ['mt']),
  base('weber', MAGNETIC_FLUX, ['wb']),
  // the remaining bases & molar concentration
  base('kelvin', dimension({ temperature: 1 }), ['k']),
  base('mole', dimension({ amount: 1 }), ['mol']),
  base('kilogram per mole', MOLAR_MASS, ['kg/mol']),
  derived('gram per mole', MOLAR_MASS, ['g/mol']),
  base('mole per cubic meter', MOLAR_CONCENTRATION, ['mol/m^3', 'mol/m3'])
];

/** Every spelling that names a unit, built once. */
const BY_NAME = new Map<string, Unit>();
for (const entry of UNITS) {
  for (const spelling of [entry.name, ...entry.aliases]) BY_NAME.set(spelling.toLowerCase(), entry);
}

/**
 * The unit a word names, or null when the word names no unit. Plurals are
 * tried by stripping a trailing "s" — but only after the written spellings
 * have missed, so "s" (second) and "ms" are never mistaken for plurals.
 */
export function unitFor(text: string): Unit | null {
  const word = text.trim().toLowerCase();
  if (word.length === 0) return null;
  const direct = BY_NAME.get(word);
  if (direct !== undefined) return direct;
  if (word.endsWith('ies') && word.length > 4) {
    const singular = BY_NAME.get(`${word.slice(0, -3)}y`);
    if (singular !== undefined) return singular;
  }
  if (word.endsWith('es')) {
    const singular = BY_NAME.get(word.slice(0, -2));
    if (singular !== undefined) return singular;
  }
  if (word.endsWith('s')) {
    const singular = BY_NAME.get(word.slice(0, -1));
    if (singular !== undefined) return singular;
  }
  if (word.includes(' per ')) {
    const normalized = word.replace(/s(\s+per\s+)/, '$1').replace(/\b(meter|metre|second|kelvin|mole|pascal|watt|joule|newton|ampere|volt|ohm|farad|henry|siemens)s\b/g, '$1');
    const compound = BY_NAME.get(normalized);
    if (compound !== undefined) return compound;
  }
  return null;
}

/**
 * The dimension a noun carries — null when the noun is not a measurement.
 * This is the function the story engine's quantities use: "2.5 liters" has a
 * volume, "5 apples" has no dimension at all, and the difference is what
 * lets `check.units` refuse a nonsense equation without also refusing every
 * word problem about fruit.
 */
export function dimensionOfNoun(noun: string | null): Dimension | null {
  if (noun === null) return null;
  const found = unitFor(noun);
  return found === null ? null : found.dimension;
}

/** A measured amount: how many, of what unit. The value stays exact. */
export interface Measured {
  value: Rational;
  unit: Unit;
}

/**
 * The same amount in SI base units, or null when the observer has not
 * learned the conversion. `DEFINITIONAL_ONLY` knows only that a metre is a
 * metre, which is exactly what an observer that has done no conversion
 * drills knows — and returning null there is the whole point.
 */
export function inBaseUnits(measured: Measured, scales: LearnedScales = DEFINITIONAL_ONLY): Rational | null {
  const scale = scales.scaleOf(measured.unit);
  return scale === null ? null : ratMul(measured.value, scale);
}

/**
 * Convert, or refuse — and there are now two different refusals.
 *
 * Two units convert only when their DIMENSIONS are equal: kilometres to
 * miles yes, kilograms to seconds never. That refusal is permanent. The
 * other one is temporary and is new: the observer may simply not have
 * learned how many metres are in a kilometre yet, and a converter that
 * invents the factor would be a machine for producing confident nonsense.
 */
export function convert(measured: Measured, target: Unit, scales: LearnedScales = DEFINITIONAL_ONLY): Rational | null {
  if (!dimEqual(measured.unit.dimension, target.dimension)) return null;
  const base = inBaseUnits(measured, scales);
  const targetScale = scales.scaleOf(target);
  if (base === null || targetScale === null || targetScale.numerator === 0) return null;
  return ratMul(base, rational(targetScale.denominator, targetScale.numerator));
}

/** A quantity the observer can reason about: a name and what kind it is. */
export interface NamedQuantity {
  name: string;
  dimension: Dimension;
  /** A symbol, when the science writes one ("g", "c"). */
  symbol?: string;
}

/** One `measured-in` edge: a quantity, and the unit it is measured in. */
export interface MeasuredInEdge {
  subject: string;
  object: string;
}

/**
 * The quantities `conj.dim` may reason about, READ OUT OF THE OBSERVER'S OWN
 * GRAPH rather than listed here.
 *
 * This file used to hold a `COMMON_QUANTITIES` constant — length, mass,
 * force, energy and the rest, with their dimensions written in. That was an
 * external oracle, and it duplicated something the observer already knows:
 * the curriculum teaches `length measured-in meter`, `weight measured-in
 * newton`, `work measured-in joule` as ordinary relations, and the unit
 * table says what a metre and a newton measure. Composing the two gives the
 * dimension of every quantity the observer has been taught — and the list
 * GROWS as it reads, which a constant never could.
 *
 * A quantity measured in a unit this deck does not know is dropped rather
 * than guessed at.
 */
export function quantitiesFromGraph(edges: readonly MeasuredInEdge[]): NamedQuantity[] {
  const byName = new Map<string, NamedQuantity>();
  for (const edge of edges) {
    const found = unitFor(edge.object);
    if (found === null) continue;
    const name = edge.subject.trim().toLowerCase();
    if (name.length === 0 || byName.has(name)) continue;
    byName.set(name, { name, dimension: found.dimension, symbol: name });
  }
  return [...byName.values()].sort((left, right) => left.name.localeCompare(right.name));
}

/** Look one up by name, in a list the caller derived from the graph. */
export function quantityNamed(quantities: readonly NamedQuantity[], name: string): NamedQuantity | null {
  const wanted = name.trim().toLowerCase();
  return quantities.find((entry) => entry.name === wanted || entry.symbol === name.trim()) ?? null;
}

/** Exposed for the operators that need to build their own exponents. */
export const exponent = (numerator: number, denominator = 1): Rational => rational(numerator, denominator);

export { ONE as UNIT_EXPONENT, ZERO as ZERO_EXPONENT };
