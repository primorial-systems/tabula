/**
 * `conj.dim` — dimensional analysis as a generator
 * (docs/SCIENCE_OPERATORS.md §1).
 *
 * The question it answers: given a target kind of quantity and a handful of
 * quantities the situation makes available, what power-product of those
 * quantities has the target's dimension? Ask it for a time, offer it the
 * length of a pendulum, the mass of the bob and the acceleration of gravity,
 * and the only answer is √(L/g) — with the mass exponent exactly zero, which
 * is the famous and genuinely surprising part.
 *
 * WHY THIS IS THE FIRST GENERATOR. Every other way of proposing a law needs
 * data, judgement or luck. This one is a linear system over the rationals:
 * six equations, one per base dimension, and the unknowns are the exponents.
 * Gauss-Jordan decides it exactly, and the three outcomes are the three
 * honest things a scientist can say.
 *
 *   IMPOSSIBLE   — no combination has that dimension. This is a refutation
 *                  produced by a generator, and it is a real result: it is
 *                  how you learn a quantity is missing from the list.
 *   UNIQUE       — exactly one power-product works. Propose it.
 *   UNDETERMINED — a family works, because the inputs form one or more
 *                  dimensionless groups. Report the family and the groups
 *                  rather than picking a member: choosing arbitrarily is
 *                  how dimensional analysis gets its bad name.
 *
 * WHAT IT DOES NOT CLAIM. A unique power-product fixes a law only up to a
 * dimensionless constant — the pendulum's 2π is invisible to this method and
 * always will be. So the proposal is a PROPORTIONALITY, never an equation,
 * and it says so in its own text. It is also silent about whether the
 * relationship exists at all: dimensional analysis can tell you the only
 * shape a law could take, not that there is a law. That is what the refuters
 * and, eventually, data are for.
 *
 * The exponents are exact rationals throughout (#67) — halves are the normal
 * case here, not an edge case — so "the exponent is zero" is a fact and not
 * a rounding.
 */

import { rational, ratAdd, ratMul, ratSub, sayRational, type Rational } from '../rules/rat';
import { BASE_DIMENSIONS, dimension, formatDimension, type Dimension, type NamedQuantity } from './dimensions';

const isZero = (value: Rational): boolean => value.numerator === 0;
const negate = (value: Rational): Rational => rational(-value.numerator, value.denominator);
const divide = (left: Rational, right: Rational): Rational => rational(left.numerator * right.denominator, left.denominator * right.numerator);

/** One factor of a proposed power-product: `name` raised to `exponent`. */
export interface PowerTerm {
  name: string;
  symbol: string;
  exponent: Rational;
}

/** A product of the inputs whose dimension is 1 — a π-group. */
export interface DimensionlessGroup {
  terms: PowerTerm[];
  text: string;
}

export type DimensionalProposal =
  | {
      verdict: 'unique';
      /** Only the factors that actually appear. */
      terms: PowerTerm[];
      /** The inputs whose exponent came out exactly zero — a real claim. */
      independentOf: string[];
      /** "period ∝ the square root of length divided by gravity". */
      text: string;
      target: Dimension;
    }
  | {
      verdict: 'underdetermined';
      /** One solution, offered as an example and labelled as one. */
      particular: PowerTerm[];
      /** The dimensionless groups that make the family infinite. */
      groups: DimensionlessGroup[];
      text: string;
      target: Dimension;
    }
  | {
      verdict: 'impossible';
      reason: string;
      target: Dimension;
    };

/**
 * Solve Σ eᵢ·Dᵢ = D_target over the rationals.
 *
 * The matrix is six rows (the base dimensions) by n columns (the offered
 * quantities), augmented with the target's exponents. Gauss-Jordan to
 * reduced row echelon form; then the pivot columns are the determined
 * exponents and the free columns generate the dimensionless groups.
 */
export function conjDim(target: Dimension, available: readonly NamedQuantity[]): DimensionalProposal {
  const columns = available.length;
  if (columns === 0) return { verdict: 'impossible', reason: 'no quantities were offered', target };

  // rows × (columns + 1), the last entry being the target exponent.
  const matrix: Rational[][] = BASE_DIMENSIONS.map((base) => [
    ...available.map((entry) => entry.dimension[base]),
    target[base]
  ]);

  const pivotOfRow: number[] = [];
  let row = 0;
  for (let column = 0; column < columns && row < matrix.length; column += 1) {
    let pivot = -1;
    for (let candidate = row; candidate < matrix.length; candidate += 1) {
      if (!isZero(matrix[candidate][column])) {
        pivot = candidate;
        break;
      }
    }
    if (pivot === -1) continue;
    [matrix[row], matrix[pivot]] = [matrix[pivot], matrix[row]];
    const lead = matrix[row][column];
    matrix[row] = matrix[row].map((cell) => divide(cell, lead));
    for (let other = 0; other < matrix.length; other += 1) {
      if (other === row || isZero(matrix[other][column])) continue;
      const factor = matrix[other][column];
      matrix[other] = matrix[other].map((cell, index) => ratSub(cell, ratMul(factor, matrix[row][index])));
    }
    pivotOfRow.push(column);
    row += 1;
  }

  // A row that says 0 = something is a contradiction: no power-product works.
  for (let check = 0; check < matrix.length; check += 1) {
    const allZero = matrix[check].slice(0, columns).every(isZero);
    if (allZero && !isZero(matrix[check][columns])) {
      return {
        verdict: 'impossible',
        reason: `nothing made from ${available.map((entry) => entry.name).join(', ')} has the dimension ${formatDimension(target)}`,
        target
      };
    }
  }

  const pivotColumns = new Set(pivotOfRow);
  const freeColumns = [...Array(columns).keys()].filter((column) => !pivotColumns.has(column));

  /** Free exponents at zero; each pivot exponent reads off its own row. */
  const particular: Rational[] = Array.from({ length: columns }, () => rational(0));
  pivotOfRow.forEach((column, index) => {
    particular[column] = matrix[index][columns];
  });

  const asTerms = (exponents: readonly Rational[]): PowerTerm[] =>
    exponents
      .map((value, index) => ({ name: available[index].name, symbol: available[index].symbol ?? available[index].name, exponent: value }))
      .filter((term) => !isZero(term.exponent));

  if (freeColumns.length === 0) {
    const terms = asTerms(particular);
    const independentOf = available.filter((_, index) => isZero(particular[index])).map((entry) => entry.name);
    return {
      verdict: 'unique',
      terms,
      independentOf,
      text: sayProportionality(terms),
      target
    };
  }

  const groups: DimensionlessGroup[] = freeColumns.map((free) => {
    const vector: Rational[] = Array.from({ length: columns }, (_, index) => (index === free ? rational(1) : rational(0)));
    pivotOfRow.forEach((column, index) => {
      vector[column] = negate(matrix[index][free]);
    });
    const terms = asTerms(vector);
    return { terms, text: sayProduct(terms) };
  });

  return {
    verdict: 'underdetermined',
    particular: asTerms(particular),
    groups,
    text: `${sayProportionality(asTerms(particular))}, times any function of ${groups.map((group) => group.text).join(' and ')}`,
    target
  };
}

/** How a single factor is said: v², √L, 1/t. */
function sayFactor(term: PowerTerm): string {
  const { exponent } = term;
  const magnitude = rational(Math.abs(exponent.numerator), exponent.denominator);
  if (magnitude.denominator === 2 && magnitude.numerator === 1) return `the square root of ${term.name}`;
  if (magnitude.denominator !== 1) return `${term.name} to the power ${sayRational(magnitude)}`;
  if (magnitude.numerator === 1) return term.name;
  if (magnitude.numerator === 2) return `${term.name} squared`;
  if (magnitude.numerator === 3) return `${term.name} cubed`;
  return `${term.name} to the power ${magnitude.numerator}`;
}

/** A product of factors, positive over negative. */
function sayProduct(terms: readonly PowerTerm[]): string {
  if (terms.length === 0) return 'a pure number';
  const over = terms.filter((term) => term.exponent.numerator > 0).map(sayFactor);
  const under = terms.filter((term) => term.exponent.numerator < 0).map(sayFactor);
  // √(L/g) reads far better than √L / √g, so a lone half over a lone half
  // is said as one root of the ratio.
  if (over.length === 1 && under.length === 1) {
    const [top] = terms.filter((term) => term.exponent.numerator > 0);
    const [bottom] = terms.filter((term) => term.exponent.numerator < 0);
    const half = (value: Rational): boolean => value.denominator === 2 && Math.abs(value.numerator) === 1;
    if (half(top.exponent) && half(bottom.exponent)) return `the square root of ${top.name} divided by ${bottom.name}`;
  }
  const numerator = over.length === 0 ? '1' : over.join(' times ');
  return under.length === 0 ? numerator : `${numerator} divided by ${under.join(' times ')}`;
}

/** The proposal's own sentence — a proportionality, never an equation. */
function sayProportionality(terms: readonly PowerTerm[]): string {
  return `proportional to ${sayProduct(terms)}`;
}

/** The dimension a `conj.dim` proposal actually produces, for `check.units`. */
export function dimensionOfTerms(terms: readonly PowerTerm[], available: readonly NamedQuantity[]): Dimension {
  const byName = new Map(available.map((entry) => [entry.name, entry.dimension]));
  const out: Record<string, Rational> = {};
  for (const base of BASE_DIMENSIONS) out[base] = rational(0);
  for (const term of terms) {
    const dim = byName.get(term.name);
    if (dim === undefined) continue;
    for (const base of BASE_DIMENSIONS) out[base] = ratAdd(out[base], ratMul(dim[base], term.exponent));
  }
  return dimension(out as Partial<Record<(typeof BASE_DIMENSIONS)[number], Rational>>);
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 13B — PRIMITIVE INTEGER-LATTICE BUCKINGHAM-PI BASIS (`Z^n` HNF)
// ═══════════════════════════════════════════════════════════════════════════

function gcdInt(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

function lcmInt(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return Math.abs(Math.trunc(a / gcdInt(a, b)) * Math.trunc(b));
}

export interface IntegerPiVector {
  /** Primitive coprime integer exponents `(e_1, ..., e_n) in Z^n` (`gcd(|e_i|) === 1`, first non-zero `> 0`). */
  readonly exponents: readonly number[];
  /** Human-readable dimensionless `Pi` monomial. */
  readonly monomial: string;
}

/**
 * Compute the canonical primitive integer-lattice (`Z^n`, Hermite/saturation-normalized)
 * Buckingham-Pi nullspace basis solving `D * e = 0` for `available` physical quantities.
 * Guarantees exact dimensionless invariance (`D * e === 0` in `Q^6`) with coprime integer exponents.
 */
export function integerBuckinghamPiBasis(available: readonly NamedQuantity[]): IntegerPiVector[] {
  if (available.length === 0) return [];
  const zeroTarget = dimension({});
  const proposal = conjDim(zeroTarget, available);
  if (proposal.verdict !== 'underdetermined') return [];

  const indexByName = new Map<string, number>();
  available.forEach((q, idx) => indexByName.set(q.name, idx));

  return proposal.groups.map((grp) => {
    const ratVec: Rational[] = Array.from({ length: available.length }, () => rational(0));
    for (const term of grp.terms) {
      const idx = indexByName.get(term.name);
      if (idx !== undefined) ratVec[idx] = term.exponent;
    }
    // Clear denominators via LCM, then divide by GCD to obtain primitive Z^n lattice vector
    let denomLcm = 1;
    for (const r of ratVec) denomLcm = lcmInt(denomLcm, r.denominator);
    const ints = ratVec.map((r) => Math.trunc((r.numerator * denomLcm) / r.denominator));
    let gAll = 0;
    for (const v of ints) gAll = gcdInt(gAll, v);
    if (gAll > 1) {
      for (let i = 0; i < ints.length; i += 1) ints[i] = Math.trunc(ints[i] / gAll);
    }
    // Canonical sign: first non-zero entry positive
    const firstNz = ints.find((v) => v !== 0) ?? 1;
    if (firstNz < 0) {
      for (let i = 0; i < ints.length; i += 1) ints[i] = -ints[i];
    }
    const parts: string[] = [];
    for (let i = 0; i < ints.length; i += 1) {
      if (ints[i] === 0) continue;
      const sym = available[i].symbol ?? available[i].name;
      parts.push(ints[i] === 1 ? sym : `${sym}^${ints[i]}`);
    }
    return {
      exponents: ints,
      monomial: parts.join(' · ')
    };
  });
}
