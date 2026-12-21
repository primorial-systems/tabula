/**
 * ALG — inverse-operation equations (R15).
 *
 * An equation is built from INERT constructors (eq.rel / eq.plus /
 * eq.times / eq.minus) wrapping the unknown `var.x` and numerals. The
 * constructors have no rules — under call-by-value an equation component
 * built from nat.add/nat.mul would be eagerly REDUCED (mixing the unknown
 * into computations) before alg.solve could ever see the equation's shape.
 * Inertness is what keeps the equation intact for the inverse-operation
 * rules:
 *
 *   x + c = r  ->  x = r − c        (plus, both orders)
 *   c × x = r  ->  x = r ÷ c        (times, both orders)
 *   x − c = r  ->  x = r + c        (minus)
 *
 * Shapes with no rule — x on both sides, x under an operation — are stuck:
 * decline, never a guess.
 */

import { tSym, termBits, tVar, type Term } from './terms';
import type { RewriteRule } from './types';

const X = tSym('var.x');
const a = tVar('a');
const b = tVar('b');
const c = tVar('c');
const d = tVar('d');
const e = tVar('e');
const r = tVar('r');
const rel = (lhs: Term, rhs: Term): Term => tSym('eq.rel', [lhs, rhs]);
const plus = (lhs: Term, rhs: Term): Term => tSym('eq.plus', [lhs, rhs]);
const times = (lhs: Term, rhs: Term): Term => tSym('eq.times', [lhs, rhs]);
const minus = (lhs: Term, rhs: Term): Term => tSym('eq.minus', [lhs, rhs]);
const dplus = (lhs: Term, rhs: Term): Term => tSym('eq.dplus', [lhs, rhs]);
const dminus = (lhs: Term, rhs: Term): Term => tSym('eq.dminus', [lhs, rhs]);
const dtimes = (lhs: Term, rhs: Term): Term => tSym('eq.dtimes', [lhs, rhs]);
const rlinear = (slope: Term, offset: Term): Term => tSym('eq.rlinear', [slope, offset]);
const rlinearSub = (slope: Term, offset: Term): Term => tSym('eq.rlinearsub', [slope, offset]);
const solve = (equation: Term): Term => tSym('alg.solve', [equation]);

const rule = (id: string, lhs: Term, rhs: Term): RewriteRule => ({
  id,
  name: lhs.t === 'sym' ? lhs.head : id,
  lhs,
  rhs,
  origin: 'authored',
  strength: 1,
  sourceClasses: ['curriculum'],
  bits: termBits(lhs) + termBits(rhs),
  active: true,
  createdAt: 0,
  useCount: 0
});

export const ALG_RULES: RewriteRule[] = [
  // x + c = r  ->  x = r − c
  rule('alg.solve-plus-l', solve(rel(plus(X, c), r)), tSym('nat.sub', [r, c])),
  // c + x = r  ->  x = r − c  (the commuted form)
  rule('alg.solve-plus-r', solve(rel(plus(c, X), r)), tSym('nat.sub', [r, c])),
  // c × x = r  ->  x = r ÷ c
  rule('alg.solve-times-l', solve(rel(times(c, X), r)), tSym('nat.div', [r, c])),
  // x × c = r  ->  x = r ÷ c
  rule('alg.solve-times-r', solve(rel(times(X, c), r)), tSym('nat.div', [r, c])),
  // x − c = r  ->  x = r + c
  rule('alg.solve-minus', solve(rel(minus(X, c), r)), tSym('nat.add', [r, c])),
  // Phase 6A positional digit equations (> 100): still cite `alg.solve-*`!
  rule('alg.solve-dplus-l', solve(rel(dplus(X, c), r)), tSym('dig.sub', [r, c])),
  rule('alg.solve-dplus-r', solve(rel(dplus(c, X), r)), tSym('dig.sub', [r, c])),
  rule('alg.solve-dminus', solve(rel(dminus(X, c), r)), tSym('dig.add', [r, c])),
  rule('alg.solve-dtimes-l', solve(rel(dtimes(c, X), r)), tSym('dig.div', [r, c])),
  rule('alg.solve-dtimes-r', solve(rel(dtimes(X, c), r)), tSym('dig.div', [r, c])),
  // Phase 16D: Two-step & both-sides linear equations (`a·x + b = d·x + e` MUST precede wildcard `r`!):
  rule('alg.solve-both-pp', solve(rel(dplus(dtimes(a, X), b), dplus(dtimes(d, X), e))), tSym('dig.div', [tSym('dig.sub', [e, b]), tSym('dig.sub', [a, d])])),
  rule('alg.solve-linear-plus', solve(rel(dplus(dtimes(a, X), b), r)), tSym('dig.div', [tSym('dig.sub', [r, b]), a])),
  rule('alg.solve-linear-minus', solve(rel(dminus(dtimes(a, X), b), r)), tSym('dig.div', [tSym('dig.add', [r, b]), a])),
  rule('alg.solve-linear-neg', solve(rel(tSym('eq.dplusneg', [dtimes(a, X), b]), r)), tSym('int.neg', [tSym('dig.div', [tSym('dig.sub', [b, r]), a])])),
  rule('alg.solve-rat-linear-plus', solve(rel(rlinear(a, b), r)), tSym('rat.div', [tSym('rat.sub', [r, b]), a])),
  rule('alg.solve-rat-linear-minus', solve(rel(rlinearSub(a, b), r)), tSym('rat.div', [tSym('rat.add', [r, b]), a]))
];

