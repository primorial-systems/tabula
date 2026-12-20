/**
 * DIGITS — positional digit-string arithmetic as rewrite rules.
 *
 * Numbers are least-significant-first lists of nat numerals
 * (`list.cons(digit, rest)` / `list.nil`), so column arithmetic happens on
 * the symbols humans use: addition with carry, borrowing subtraction,
 * schoolbook multiplication. Single digits combine through the nat deck's
 * add/sub/ge/eq rules and the constant `nat.ten` — the engine's only
 * natives are matching, substitution, ite, and fuel, so even the carry is
 * a rule.
 *
 * Registration order is the priority order: the base and normalization
 * cases precede the recursive column rules. Sub is only defined for x >= y;
 * an underflow is simply stuck (no rule matches) — decline, never wrong.
 */

import { natFromDecimal, natToDecimal } from './peano';
import { tLit, tSym, termBits, tVar, type Term } from './terms';
import type { RewriteRule } from './types';

const z = tSym('nat.z');
const s = (t: Term): Term => tSym('nat.s', [t]);
const nil = tSym('list.nil');
const cons = (d: Term, rest: Term): Term => tSym('list.cons', [d, rest]);
const TEN = s(s(s(s(s(s(s(s(s(s(z)))))))))); // s^10(z)

const x = tVar('x');
const y = tVar('y');
const a = tVar('a');
const b = tVar('b');
const c = tVar('c');
const qHi = tVar('qHi');
const rHi = tVar('rHi');
const q0 = tVar('q0');
const r0 = tVar('r0');

/** Undecodable normal form for division/modulo by zero (decline, never guess). */
export const DIG_UNDEFINED = tSym('dig.undefined');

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

const colSum = (a: Term, b: Term, c: Term): Term => tSym('nat.add', [tSym('nat.add', [a, b]), c]);
const colSumNoCarry = (a: Term, b: Term, c: Term): Term => tSym('nat.sub', [colSum(a, b, c), TEN]);

export const DIGITS_RULES: RewriteRule[] = [
  rule('dig.add', tSym('dig.add', [x, y]), tSym('dig.addc', [x, y, z])),
  // addc: (nil, nil) — done; spill a final carry as a new digit.
  rule('dig.addc-nn', tSym('dig.addc', [nil, nil, c]), tSym('ite', [tSym('nat.eq', [c, z]), nil, cons(s(z), nil)])),
  // addc: (nil, y) — normalize to (y, nil).
  rule('dig.addc-ny', tSym('dig.addc', [nil, y, c]), tSym('dig.addc', [y, nil, c])),
  // addc: (cons, nil) — the right side has no digit (treat as zero).
  rule(
    'dig.addc-cn',
    tSym('dig.addc', [cons(a, x), nil, c]),
    tSym('ite', [
      tSym('nat.ge', [colSum(a, z, c), TEN]),
      cons(colSumNoCarry(a, z, c), tSym('dig.addc', [x, nil, s(z)])),
      cons(colSum(a, z, c), tSym('dig.addc', [x, nil, z]))
    ])
  ),
  // addc: (cons, cons) — the column: a + b + carry, spill 10 as the carry.
  rule(
    'dig.addc-cc',
    tSym('dig.addc', [cons(a, x), cons(b, y), c]),
    tSym('ite', [
      tSym('nat.ge', [colSum(a, b, c), TEN]),
      cons(colSumNoCarry(a, b, c), tSym('dig.addc', [x, y, s(z)])),
      cons(colSum(a, b, c), tSym('dig.addc', [x, y, z]))
    ])
  ),
  // sub: borrow c in {z, s(z)}; an underflow (x < y) has no rule — stuck.
  // Trimming inputs first prevents trailing high-order zeros on y from getting
  // stuck at (nil, cons(z, nil), z), while trimming output keeps representations canonical.
  rule(
    'dig.sub',
    tSym('dig.sub', [x, y]),
    tSym('dig.nonEmpty', [tSym('dig.trim', [tSym('dig.subc', [tSym('dig.trim', [x]), tSym('dig.trim', [y]), z])])])
  ),
  rule(
    'dig.subc-cc',
    tSym('dig.subc', [cons(a, x), cons(b, y), c]),
    tSym('ite', [
      tSym('nat.lt', [a, tSym('nat.add', [b, c])]),
      cons(
        tSym('nat.sub', [tSym('nat.sub', [tSym('nat.add', [TEN, a]), b]), c]),
        tSym('dig.subc', [x, y, s(z)])
      ),
      cons(tSym('nat.sub', [tSym('nat.sub', [a, b]), c]), tSym('dig.subc', [x, y, z]))
    ])
  ),
  rule(
    'dig.subc-cn',
    tSym('dig.subc', [cons(a, x), nil, c]),
    tSym('ite', [
      tSym('nat.lt', [a, c]),
      cons(tSym('nat.sub', [tSym('nat.add', [TEN, a]), c]), tSym('dig.subc', [x, nil, s(z)])),
      cons(tSym('nat.sub', [a, c]), tSym('dig.subc', [x, nil, z]))
    ])
  ),
  // subc(nil, nil, z) is done; a leftover borrow (the result went
  // negative) has NO rule — stuck, never a wrong answer.
  rule('dig.subc-nn', tSym('dig.subc', [nil, nil, z]), nil),
  // mul: schoolbook — x * (10y + b) = 10*(x*y) + x*b.
  rule('dig.mul-nil', tSym('dig.mul', [x, nil]), nil),
  rule(
    'dig.mul-cons',
    tSym('dig.mul', [x, cons(b, y)]),
    tSym('dig.add', [tSym('dig.shift1', [tSym('dig.mul', [x, y])]), tSym('dig.mul1', [x, b])])
  ),
  // mul1: x*b by counting the digit b down — the recursion terminates
  // because b shrinks structurally.
  rule('dig.mul1-z', tSym('dig.mul1', [x, z]), nil),
  rule('dig.mul1-s', tSym('dig.mul1', [x, s(b)]), tSym('dig.add', [x, tSym('dig.mul1', [x, b])])),
  rule('dig.shift1', tSym('dig.shift1', [x]), cons(z, x)),

  // ── canonical trim & zero checks (LSF leading-zero stripping) ─────────
  rule('dig.trim-nil', tSym('dig.trim', [nil]), nil),
  rule('dig.trim-cons', tSym('dig.trim', [cons(a, x)]), tSym('dig.trimCons', [a, tSym('dig.trim', [x])])),
  rule('dig.trimCons-zn', tSym('dig.trimCons', [z, nil]), nil),
  rule('dig.trimCons-ax', tSym('dig.trimCons', [a, x]), cons(a, x)),

  rule('dig.nonEmpty-nil', tSym('dig.nonEmpty', [nil]), cons(z, nil)),
  rule('dig.nonEmpty-cons', tSym('dig.nonEmpty', [cons(a, x)]), cons(a, x)),

  rule('dig.bring-zn', tSym('dig.bring', [z, nil]), nil),
  rule('dig.bring-ax', tSym('dig.bring', [a, x]), cons(a, x)),

  rule('dig.isZero', tSym('dig.isZero', [x]), tSym('dig.isZeroT', [tSym('dig.trim', [x])])),
  rule('dig.isZeroT-nil', tSym('dig.isZeroT', [nil]), tLit(true)),
  rule('dig.isZeroT-cons', tSym('dig.isZeroT', [cons(a, x)]), tLit(false)),

  // ── positional comparison (single LSF pass over trimmed lists) ────────
  rule('dig.lt', tSym('dig.lt', [x, y]), tSym('dig.cmpLt', [tSym('dig.trim', [x]), tSym('dig.trim', [y]), tLit(false)])),
  rule('dig.cmpLt-nn', tSym('dig.cmpLt', [nil, nil, c]), c),
  rule('dig.cmpLt-nc', tSym('dig.cmpLt', [nil, cons(b, y), c]), tLit(true)),
  rule('dig.cmpLt-cn', tSym('dig.cmpLt', [cons(a, x), nil, c]), tLit(false)),
  rule(
    'dig.cmpLt-cc',
    tSym('dig.cmpLt', [cons(a, x), cons(b, y), c]),
    tSym('ite', [
      tSym('nat.eq', [a, b]),
      tSym('dig.cmpLt', [x, y, c]),
      tSym('dig.cmpLt', [x, y, tSym('nat.lt', [a, b])])
    ])
  ),

  rule('dig.eq', tSym('dig.eq', [x, y]), tSym('dig.eqT', [tSym('dig.trim', [x]), tSym('dig.trim', [y])])),
  rule('dig.eqT-nn', tSym('dig.eqT', [nil, nil]), tLit(true)),
  rule('dig.eqT-nc', tSym('dig.eqT', [nil, cons(b, y)]), tLit(false)),
  rule('dig.eqT-cn', tSym('dig.eqT', [cons(a, x), nil]), tLit(false)),
  rule(
    'dig.eqT-cc',
    tSym('dig.eqT', [cons(a, x), cons(b, y)]),
    tSym('ite', [tSym('nat.eq', [a, b]), tSym('dig.eqT', [x, y]), tLit(false)])
  ),

  // ── schoolbook positional long division (TASKS #69 & #81) ─────────────
  // Structural recursion on LSF dividend x: at most 9 subtractions per decimal
  // place. Division by zero reduces to `dig.undefined` (stuck decline).
  rule('dig.fst', tSym('dig.fst', [tSym('dig.pair', [a, b])]), a),
  rule('dig.snd', tSym('dig.snd', [tSym('dig.pair', [a, b])]), b),
  rule(
    'dig.div',
    tSym('dig.div', [x, y]),
    tSym('ite', [
      tSym('dig.isZero', [y]),
      DIG_UNDEFINED,
      tSym('dig.nonEmpty', [tSym('dig.fst', [tSym('dig.dm', [tSym('dig.trim', [x]), tSym('dig.trim', [y])])])])
    ])
  ),
  rule(
    'dig.mod',
    tSym('dig.mod', [x, y]),
    tSym('ite', [
      tSym('dig.isZero', [y]),
      DIG_UNDEFINED,
      tSym('dig.nonEmpty', [tSym('dig.snd', [tSym('dig.dm', [tSym('dig.trim', [x]), tSym('dig.trim', [y])])])])
    ])
  ),
  rule('dig.dm-nil', tSym('dig.dm', [nil, y]), tSym('dig.pair', [nil, nil])),
  rule(
    'dig.dm-cons',
    tSym('dig.dm', [cons(a, x), y]),
    tSym('dig.dmCombine', [a, y, tSym('dig.dm', [x, y])])
  ),
  rule(
    'dig.dmCombine',
    tSym('dig.dmCombine', [a, y, tSym('dig.pair', [qHi, rHi])]),
    tSym('dig.dmFinish', [qHi, tSym('dig.dmStep', [tSym('dig.bring', [a, rHi]), y, z])])
  ),
  rule(
    'dig.dmFinish',
    tSym('dig.dmFinish', [qHi, tSym('dig.pair', [q0, r0])]),
    tSym('dig.pair', [tSym('dig.bring', [q0, qHi]), r0])
  ),
  rule(
    'dig.dmStep',
    tSym('dig.dmStep', [x, y, c]),
    tSym('ite', [
      tSym('dig.lt', [x, y]),
      tSym('dig.pair', [c, x]),
      tSym('dig.dmStep', [tSym('dig.trim', [tSym('dig.sub', [x, y])]), y, s(c)])
    ])
  )
];

/** The digit list for a non-negative integer (least-significant first). */
export function digitsFromDecimal(n: number): Term {
  if (!Number.isInteger(n) || n < 0) throw new Error(`digitsFromDecimal: expected a non-negative integer, got ${n}`);
  if (n === 0) return cons(z, nil);
  const digits: Term[] = [];
  let value = n;
  while (value > 0) {
    digits.push(natFromDecimal(value % 10));
    value = Math.floor(value / 10);
  }
  // digits[0] is the units digit — build the least-significant-first list
  // from the tail so the first cons carries the units.
  let rest: Term = nil;
  for (let i = digits.length - 1; i >= 0; i -= 1) rest = cons(digits[i], rest);
  return rest;
}

/** The integer a digit list denotes (leading zeros allowed), or null. */
export function digitsToDecimal(term: Term): number | null {
  let value = 0;
  let place = 1;
  let node: Term = term;
  for (;;) {
    if (node.t === 'sym' && node.head === 'list.nil' && node.args.length === 0) return value;
    if (node.t !== 'sym' || node.head !== 'list.cons' || node.args.length !== 2) return null;
    const digit = natToDecimal(node.args[0]);
    if (digit === null || digit > 9) return null;
    value += digit * place;
    place *= 10;
    node = node.args[1];
  }
}
