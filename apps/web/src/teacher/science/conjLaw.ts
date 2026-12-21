/**
 * `conj.law` — fitting an EXACT law to a table, and `check.limits`, the
 * refuter that asks what the law says at the edges
 * (docs/SCIENCE_OPERATORS.md §1 and §2).
 *
 * THE RULE THAT MAKES THIS DIFFERENT FROM CURVE-FITTING: propose only on an
 * exact fit, or inside a stated measurement error. A float-fitted curve is
 * not a conjecture, it is a shrug — with enough parameters something always
 * fits, and a system that reports the best fit it found has said nothing
 * about the world. Here the arithmetic is rational throughout, so "the same
 * constant for every row" is a fact rather than a threshold.
 *
 * ROOTS ARE AVOIDED, NOT APPROXIMATED. Kepler's third law is T² ∝ a³, and
 * writing it as T ∝ a^1.5 would need the square root of a rational, which
 * usually is not one. So the search fits **yᑫ = k·xᵖ** for small integers p
 * and q instead: every quantity in that equation stays rational, the test is
 * "is y^q / x^p the same for every row", and the answer is exact. The
 * proposal is then SAID as a power law — "the period squared is proportional
 * to the distance cubed" — which is how the science says it anyway.
 *
 * TOLERANCE IS OPT-IN AND IS A STATED MEASUREMENT ERROR, not a fitting
 * knob. Real orbital data is not exact, so a caller may pass a relative
 * tolerance; the proposal then records what tolerance it needed, because a
 * law that only holds to 2% and a law that holds exactly are different
 * claims and must not be reported in the same words.
 *
 * `check.limits` is the physicist's reflex: what happens at zero, at
 * infinity, and does the data contain a point the law cannot even evaluate?
 * That last one is a genuine refutation — a law with a negative exponent
 * that is asked about x = 0 is not approximately wrong, it is undefined —
 * and it is cheap, which is the property the plan wants from a refuter.
 */

import { rational, ratAdd, ratDiv, ratMul, ratSub, rationalFromDecimal, ratToNumber, sayRational, type Rational } from '../rules/rat';
import { evaluateEmpiricalLawFirewall } from '../mdl';

/** One measured pair. Labels are the caller's; the arithmetic is exact. */
export interface LawRow {
  x: Rational;
  y: Rational;
  /** What was measured — a planet's name, a trial number. For the report. */
  label?: string;
}

export interface LawNames {
  x: string;
  y: string;
}

export interface LawOptions {
  /**
   * Relative tolerance, as a stated measurement error. Absent means EXACT,
   * which is the default and the only setting under which the proposal is
   * reported without a caveat.
   */
  tolerance?: Rational;
  /** How far the exponent search runs. Small on purpose. */
  maxPower?: number;
  /**
   * Phase 13B: Popperian Look-Elsewhere (`p_LEE <= leeAlpha`) + `+32-bit`
   * IEEE-754 float parameter MDL firewall on noisy tolerance fits (default `true`;
   * set `false` only to measure the unpenalized curve-fitting null control).
   */
  popperianFirewall?: boolean;
  /** Family-wise Look-Elsewhere significance threshold `alpha` (default `0.01`). */
  leeAlpha?: number;
}

export type LawProposal =
  /** y = k·x + c, with k ≠ 0. */
  | { form: 'linear'; k: Rational; c: Rational; text: string; tolerance: Rational | null }
  /** yᑫ = k·xᵖ — said as a power law. */
  | { form: 'power'; p: number; q: number; k: Rational; text: string; tolerance: Rational | null }
  /** y never moves. A law, and a dull one, but it must not be dressed up. */
  | { form: 'constant'; value: Rational; text: string; tolerance: Rational | null }
  /** Nothing exact fits. Saying so is the honest outcome, not a failure. */
  | { form: 'none'; reason: string };

const isZero = (value: Rational): boolean => value.numerator === 0;

const equal = (left: Rational, right: Rational): boolean =>
  left.numerator === right.numerator && left.denominator === right.denominator;

/** Equal, or equal inside a stated relative error. */
function close(left: Rational, right: Rational, tolerance: Rational | undefined): boolean {
  if (equal(left, right)) return true;
  if (tolerance === undefined || isZero(tolerance)) return false;
  const reference = Math.abs(ratToNumber(right));
  const gap = Math.abs(ratToNumber(left) - ratToNumber(right));
  if (reference === 0) return gap === 0;
  return gap / reference <= Math.abs(ratToNumber(tolerance));
}

/** A rational to an integer power. Null when it would leave exact range. */
function power(base: Rational, exponent: number): Rational | null {
  if (exponent === 0) return rational(1);
  const negative = exponent < 0;
  if (negative && isZero(base)) return null;
  let numerator = 1;
  let denominator = 1;
  for (let step = 0; step < Math.abs(exponent); step += 1) {
    numerator *= base.numerator;
    denominator *= base.denominator;
    if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator)) return null;
  }
  return negative ? rational(denominator, numerator) : rational(numerator, denominator);
}

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));

/**
 * y^q / x^p for one row — exactly when the integers stay inside safe range,
 * and as a float when they do not.
 *
 * WHY BOTH. Real orbital data at six significant figures cubes into
 * eighteen-digit numerators, and a product past 2⁵³ is silently wrong rather
 * than loudly wrong: exactly the failure this whole file exists to avoid. So
 * when the exact route overflows, the ratio is marked inexact — and an
 * inexact ratio can never establish an EXACT fit. It is usable only when the
 * caller has stated a measurement error, which is the only setting in which
 * an approximate answer was ever going to be honest.
 */
interface Ratio {
  exact: Rational | null;
  value: number;
}

function ratioOf(row: LawRow, p: number, q: number): Ratio | null {
  const value = ratToNumber(row.y) ** q / ratToNumber(row.x) ** p;
  if (!Number.isFinite(value)) return null;
  const top = power(row.y, q);
  const bottom = power(row.x, p);
  if (top === null || bottom === null || isZero(bottom)) return { exact: null, value };
  const safe = Number.isSafeInteger(top.numerator * bottom.denominator) && Number.isSafeInteger(top.denominator * bottom.numerator);
  const exact = safe ? ratDiv(top, bottom) : null;
  return { exact, value };
}

/** Two ratios agree — exactly, or inside the stated measurement error. */
function sameRatio(left: Ratio, right: Ratio, tolerance: Rational | undefined): boolean {
  if (left.exact !== null && right.exact !== null) return close(left.exact, right.exact, tolerance);
  if (tolerance === undefined || isZero(tolerance)) return false;
  const reference = Math.abs(right.value);
  if (reference === 0) return left.value === 0;
  return Math.abs(left.value - right.value) / reference <= Math.abs(ratToNumber(tolerance));
}

/** A constant that had to be measured rather than derived, said as a number. */
function approxRational(value: number): Rational {
  const parsed = rationalFromDecimal(Math.abs(value).toFixed(6));
  if (parsed === null) return rational(Math.round(value));
  return value < 0 ? rational(-parsed.numerator, parsed.denominator) : parsed;
}

/** "squared", "cubed", "to the power 4". */
function powerWord(exponent: number): string | null {
  if (exponent === 1) return null;
  if (exponent === 2) return 'squared';
  if (exponent === 3) return 'cubed';
  return `to the power ${exponent}`;
}

const withPower = (name: string, exponent: number): string => {
  const word = powerWord(exponent);
  return word === null ? name : `${name} ${word}`;
};

/**
 * The law the table supports, or `none`.
 *
 * Order of attempts is simplest-first, and that ordering is the whole of the
 * MDL argument at this scale: a constant beats a line, a line beats a power
 * law, and the first exact fit wins rather than the best-scoring one.
 */
export function conjLaw(rows: readonly LawRow[], names: LawNames, options: LawOptions = {}): LawProposal {
  if (rows.length < 3) return { form: 'none', reason: 'three rows is the fewest that can rule anything out' };
  const tolerance = options.tolerance;
  const recorded = tolerance === undefined || isZero(tolerance) ? null : tolerance;
  const useFirewall = recorded !== null && (options.popperianFirewall ?? true);
  const leeAlpha = options.leeAlpha ?? 0.01;
  const limitForCount = options.maxPower ?? 4;
  // Total candidate laws searched across constant + linear + power lattice (`N_trials`):
  let totalSearchTrials = 2;
  for (let q = 1; q <= 3; q += 1) {
    for (let p = -limitForCount; p <= limitForCount; p += 1) {
      if (p !== 0 && !(q === 1 && p === 1) && gcd(Math.abs(p), q) === 1) totalSearchTrials += 1;
    }
  }
  const logRangeY = (() => {
    let yMin = Infinity;
    let yMax = 0;
    let xMin = Infinity;
    let xMax = 0;
    for (const r of rows) {
      const ay = Math.abs(ratToNumber(r.y));
      if (ay > 0 && ay < yMin) yMin = ay;
      if (ay > yMax) yMax = ay;
      const ax = Math.abs(ratToNumber(r.x));
      if (ax > 0 && ax < xMin) xMin = ax;
      if (ax > xMax) xMax = ax;
    }
    const ySpan = yMin < Infinity && yMax > yMin ? Math.log(yMax / yMin) : 0;
    const xSpan = xMin < Infinity && xMax > xMin ? Math.log(xMax / xMin) : 0;
    return Math.max(1.0, ySpan, 0.5 * xSpan);
  })();
  const passesNoisyFirewall = (df: number, predictY: (xVal: number) => number): boolean => {
    if (!useFirewall) return true;
    let maxRelErr = 0;
    for (const r of rows) {
      const yTrue = ratToNumber(r.y);
      const yHat = predictY(ratToNumber(r.x));
      const rel = Math.abs(yTrue) > 1e-15 ? Math.abs(yTrue - yHat) / Math.abs(yTrue) : Math.abs(yTrue - yHat);
      if (rel > maxRelErr) maxRelErr = rel;
    }
    return evaluateEmpiricalLawFirewall({
      rowCount: rows.length,
      numFloatParams: df,
      numTrials: totalSearchTrials,
      logRangeY,
      maxRelativeError: maxRelErr,
      maxAllowedLeePValue: leeAlpha
    }).passesFirewall;
  };

  // ── constant ──────────────────────────────────────────────────────────
  const [first, ...rest] = rows;
  if (rest.every((row) => close(row.y, first.y, tolerance))) {
    const cVal = ratToNumber(first.y);
    if (passesNoisyFirewall(1, () => cVal)) {
      return {
        form: 'constant',
        value: first.y,
        text: `${names.y} does not change with ${names.x}`,
        tolerance: recorded
      };
    }
  }

  // ── linear: y = k·x + c, fixed by the first two rows that differ in x ──
  const anchor = rows.find((row) => !equal(row.x, first.x));
  if (anchor !== undefined) {
    const slope = ratDiv(ratSub(anchor.y, first.y), ratSub(anchor.x, first.x));
    if (slope !== null) {
      const intercept = ratSub(first.y, ratMul(slope, first.x));
      const holds = rows.every((row) => close(row.y, ratAdd(ratMul(slope, row.x), intercept), tolerance));
      if (holds && !isZero(slope)) {
        const slopeNum = ratToNumber(slope);
        const intNum = ratToNumber(intercept);
        const df = isZero(intercept) ? 1 : 2;
        if (passesNoisyFirewall(df, (xVal) => slopeNum * xVal + intNum)) {
          const text = isZero(intercept)
            ? `${names.y} is proportional to ${names.x}`
            : `${names.y} is ${sayRational(slope)} times ${names.x} plus ${sayRational(intercept)}`;
          return { form: 'linear', k: slope, c: intercept, text, tolerance: recorded };
        }
      }
    }
  }

  // ── power: yᑫ = k·xᵖ ───────────────────────────────────────────────────
  // Only over strictly positive data: a power law through zero or through a
  // negative magnitude is a different claim, and guessing which is exactly
  // the kind of thing this operator must not do.
  if (rows.every((row) => row.x.numerator > 0 && row.y.numerator > 0)) {
    const limit = options.maxPower ?? 4;
    const candidates: Array<{ p: number; q: number }> = [];
    for (let q = 1; q <= 3; q += 1) {
      for (let p = -limit; p <= limit; p += 1) {
        if (p === 0) continue;
        if (q === 1 && p === 1) continue; // the line through the origin, already tried
        if (gcd(Math.abs(p), q) !== 1) continue;
        candidates.push({ p, q });
      }
    }
    candidates.sort((left, right) => Math.abs(left.p) + left.q - (Math.abs(right.p) + right.q) || left.q - right.q);

    for (const { p, q } of candidates) {
      let constant: Ratio | null = null;
      let fits = true;
      for (const row of rows) {
        const k = ratioOf(row, p, q);
        if (k === null) {
          fits = false;
          break;
        }
        if (constant === null) constant = k;
        else if (!sameRatio(k, constant, tolerance)) {
          fits = false;
          break;
        }
      }
      if (fits && constant !== null) {
        const kVal = constant.value;
        if (
          passesNoisyFirewall(1, (xVal) => Math.pow(Math.max(0, kVal * Math.pow(xVal, p)), 1 / q))
        ) {
          const left = withPower(names.y, q);
          const right = withPower(names.x, p > 0 ? p : -p);
          const text =
            p > 0
              ? `${left} is proportional to ${right}`
              : `${left} is inversely proportional to ${right}`;
          return { form: 'power', p, q, k: constant.exact ?? approxRational(constant.value), text, tolerance: recorded };
        }
      }
    }
  }

  return { form: 'none', reason: `no exact law of the forms I can fit holds across all ${rows.length} rows` };
}

/** How the proposal reads when it is spoken, tolerance and all. */
export function sayLaw(proposal: LawProposal): string {
  if (proposal.form === 'none') return proposal.reason;
  if (proposal.tolerance === null) return `${proposal.text}, exactly`;
  return `${proposal.text}, to within ${sayRational(proposal.tolerance)} of the measured values`;
}

// ── check.limits ─────────────────────────────────────────────────────────

export type LimitsVerdict =
  | { verdict: 'refuted'; reason: string }
  | { verdict: 'survived'; atZero: string; atInfinity: string }
  | { verdict: 'unknown'; reason: string };

/**
 * `check.limits` — what the law says at zero and at infinity, and whether
 * the data contains a point it cannot even evaluate.
 *
 * The refutation it can produce is sharp: a law with a negative exponent is
 * not approximately wrong at x = 0, it is undefined there, so a table
 * containing x = 0 refutes it outright. The rest is description — useful
 * description, because "it goes to infinity as the separation goes to zero"
 * is the sentence that tells a physicist which law they are looking at.
 *
 * A SYMMETRY SWAP is the third limit the plan asks for, and it is not here:
 * it needs a law of two variables and this operator fits one. Saying so is
 * better than pretending a single-variable law passed a test that was never
 * run.
 */
export function checkLimits(proposal: LawProposal, rows: readonly LawRow[]): LimitsVerdict {
  if (proposal.form === 'none') return { verdict: 'unknown', reason: 'there is no law to take a limit of' };
  if (proposal.form === 'constant') {
    return { verdict: 'survived', atZero: 'it is the same everywhere, including at zero', atInfinity: 'it is the same everywhere' };
  }
  if (proposal.form === 'linear') {
    const atZero = isZero(proposal.c) ? 'it passes through the origin' : `at zero it is ${sayRational(proposal.c)}`;
    const direction = proposal.k.numerator > 0 ? 'grows without bound' : 'falls without bound';
    return { verdict: 'survived', atZero, atInfinity: `it ${direction}` };
  }
  const zeroRow = rows.find((row) => isZero(row.x));
  if (proposal.p < 0) {
    if (zeroRow !== undefined) {
      return {
        verdict: 'refuted',
        reason: `the law is undefined at zero, and the table has a measurement there${zeroRow.label === undefined ? '' : ` (${zeroRow.label})`}`
      };
    }
    return { verdict: 'survived', atZero: 'it grows without bound as the input approaches zero', atInfinity: 'it falls towards zero' };
  }
  if (zeroRow !== undefined && !isZero(zeroRow.y)) {
    return {
      verdict: 'refuted',
      reason: 'the law says the output is zero when the input is zero, and the table says otherwise'
    };
  }
  return { verdict: 'survived', atZero: 'the output is zero when the input is zero', atInfinity: 'it grows without bound' };
}
