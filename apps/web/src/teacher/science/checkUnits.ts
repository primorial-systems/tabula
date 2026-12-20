/**
 * `check.units` — the refuter that costs nothing and kills the most
 * (docs/SCIENCE_OPERATORS.md §2).
 *
 * An equation whose two sides have different dimensions is not a slightly
 * wrong equation; it is not an equation at all. That makes this the one
 * validator that needs no data, no experiment and no opinion: it is
 * arithmetic on exponent tuples, it always terminates, and it runs before
 * anything expensive.
 *
 * It refuses three things:
 *   - a sum of unlike quantities (a length plus a time),
 *   - an equation whose sides differ (energy = force),
 *   - a power whose base is dimensional and whose exponent is not a number.
 *
 * AND IT SAYS "I DO NOT KNOW" OUT LOUD. A quantity whose noun names no unit
 * — "5 apples" — has no dimension, and this checker reports `unknown`
 * rather than `sound`. That distinction is the whole reason
 * `dimensionOfNoun` returns null instead of dimensionless: a checker that
 * treats "I could not tell" as "it passed" is worse than no checker,
 * because everything downstream then believes the claim was tested.
 *
 * The verdict carries the two dimensions it compared, so a refutation can
 * be reported to the user in the form that makes it obvious — "the left
 * side is L·M·T⁻² and the right side is L²·M·T⁻²" — rather than as a bare
 * rejection.
 */

import type { Rational } from '../rules/rat';
import { DIMENSIONLESS, dimDiv, dimEqual, dimMul, dimPow, formatDimension, isDimensionless, type Dimension } from './dimensions';

/**
 * An expression over quantities, for dimensional purposes only. There are no
 * numeric values here: `check.units` decides a SHAPE, and a shape needs the
 * dimensions and the operations, not the magnitudes.
 */
export type DimExpr =
  /** A named quantity. `dimension: null` means the name carries no unit. */
  | { kind: 'quantity'; name: string; dimension: Dimension | null }
  /** A pure number: 2, π, ½. Dimensionless by construction. */
  | { kind: 'number'; text: string }
  | { kind: 'add'; left: DimExpr; right: DimExpr }
  | { kind: 'sub'; left: DimExpr; right: DimExpr }
  | { kind: 'mul'; left: DimExpr; right: DimExpr }
  | { kind: 'div'; left: DimExpr; right: DimExpr }
  | { kind: 'pow'; base: DimExpr; exponent: Rational };

export const qty = (name: string, dimension: Dimension | null): DimExpr => ({ kind: 'quantity', name, dimension });
export const num = (text: string): DimExpr => ({ kind: 'number', text });
export const add = (left: DimExpr, right: DimExpr): DimExpr => ({ kind: 'add', left, right });
export const sub = (left: DimExpr, right: DimExpr): DimExpr => ({ kind: 'sub', left, right });
export const mul = (left: DimExpr, right: DimExpr): DimExpr => ({ kind: 'mul', left, right });
export const div = (left: DimExpr, right: DimExpr): DimExpr => ({ kind: 'div', left, right });
export const pow = (base: DimExpr, exponent: Rational): DimExpr => ({ kind: 'pow', base, exponent });

/** What one side of an equation came to. */
export type DimensionOf =
  | { ok: true; dimension: Dimension }
  /** The expression is dimensionally broken — a sum of unlike things. */
  | { ok: false; fault: 'mismatch'; reason: string }
  /** A name whose unit is not known: honest ignorance, not a failure. */
  | { ok: false; fault: 'unknown'; reason: string };

/** The dimension of an expression, or the first reason there is not one. */
export function dimensionOf(expr: DimExpr): DimensionOf {
  switch (expr.kind) {
    case 'number':
      return { ok: true, dimension: DIMENSIONLESS };
    case 'quantity':
      return expr.dimension === null
        ? { ok: false, fault: 'unknown', reason: `"${expr.name}" names no unit I know, so I cannot check it` }
        : { ok: true, dimension: expr.dimension };
    case 'add':
    case 'sub': {
      const left = dimensionOf(expr.left);
      if (!left.ok) return left;
      const right = dimensionOf(expr.right);
      if (!right.ok) return right;
      if (!dimEqual(left.dimension, right.dimension)) {
        const verb = expr.kind === 'add' ? 'added to' : 'subtracted from';
        return {
          ok: false,
          fault: 'mismatch',
          reason: `${formatDimension(left.dimension)} cannot be ${verb} ${formatDimension(right.dimension)}`
        };
      }
      return { ok: true, dimension: left.dimension };
    }
    case 'mul':
    case 'div': {
      const left = dimensionOf(expr.left);
      if (!left.ok) return left;
      const right = dimensionOf(expr.right);
      if (!right.ok) return right;
      return { ok: true, dimension: expr.kind === 'mul' ? dimMul(left.dimension, right.dimension) : dimDiv(left.dimension, right.dimension) };
    }
    case 'pow': {
      const base = dimensionOf(expr.base);
      if (!base.ok) return base;
      return { ok: true, dimension: dimPow(base.dimension, expr.exponent) };
    }
  }
}

/** An equation, as `check.units` is given it. */
export interface Equation {
  /** How the claim reads, for the report: "F = m·a". */
  text?: string;
  left: DimExpr;
  right: DimExpr;
}

export type UnitsVerdict =
  /** Both sides have the same dimension. Not proof — only that it is not nonsense. */
  | { verdict: 'sound'; dimension: Dimension; note: string }
  /** The sides differ, or one side is internally broken. The claim is dead. */
  | { verdict: 'refuted'; reason: string }
  /** Something had no known unit, so nothing was decided. */
  | { verdict: 'unknown'; reason: string };

/**
 * The refuter. A `sound` verdict is weak on purpose: passing says only that
 * the claim is dimensionally possible, and the operator plan is explicit
 * that a generator's proposal still has to survive the other refuters. A
 * `refuted` verdict, by contrast, is final — no amount of evidence rescues
 * an equation whose sides are different kinds of thing.
 */
export function checkUnits(equation: Equation): UnitsVerdict {
  const left = dimensionOf(equation.left);
  const right = dimensionOf(equation.right);
  for (const side of [left, right]) {
    if (!side.ok && side.fault === 'mismatch') return { verdict: 'refuted', reason: side.reason };
  }
  for (const side of [left, right]) {
    if (!side.ok) return { verdict: 'unknown', reason: side.reason };
  }
  if (!left.ok || !right.ok) return { verdict: 'unknown', reason: 'no dimension' };
  if (!dimEqual(left.dimension, right.dimension)) {
    return {
      verdict: 'refuted',
      reason: `the left side is ${formatDimension(left.dimension)} and the right side is ${formatDimension(right.dimension)}`
    };
  }
  return {
    verdict: 'sound',
    dimension: left.dimension,
    note: isDimensionless(left.dimension)
      ? 'both sides are pure numbers'
      : `both sides are ${formatDimension(left.dimension)} — dimensionally possible, which is not the same as true`
  };
}
