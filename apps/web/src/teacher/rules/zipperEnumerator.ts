/**
 * Zipper-Annealed Signature Term Enumerator (Phase 13C).
 *
 * Replaces ad-hoc fixed template lists for algebraic/arithmetic expression synthesis
 * with a Huet-style AST Zipper frontier over `Rigid` corroborated library operators
 * (`nat.add`, `nat.mul`, `nat.sub`, `nat.mod`) ordered strictly by honest MDL
 * description length (`termBits(lhs) + termBits(rhs)`), so simpler expressions
 * are always tested and accepted before any complex overfitted polynomial.
 */

import { substitute, tSym, tVar, termBits, termToString, type Term } from './terms';
import { reduce } from './engine';
import { RuleStore, type RewriteRule } from './types';
import { natFromDecimal } from './peano';
import type { InduceRuleSetOptions, InductionInstance } from './induction';

/** An AST node annotated as either a locked `Rigid` corroborated subterm or an open `Zipper` hole. */
export type ZipperPattern =
  | { readonly kind: 'rigid'; readonly term: Term }
  | { readonly kind: 'hole'; readonly id: number }
  | { readonly kind: 'app'; readonly head: string; readonly args: readonly ZipperPattern[] };

/** Plug a single open `hole` in a `ZipperPattern` with `replacement`. */
export function plugZipperHole(pattern: ZipperPattern, holeId: number, replacement: ZipperPattern): ZipperPattern {
  if (pattern.kind === 'rigid') return pattern;
  if (pattern.kind === 'hole') return pattern.id === holeId ? replacement : pattern;
  return {
    kind: 'app',
    head: pattern.head,
    args: pattern.args.map((arg) => plugZipperHole(arg, holeId, replacement))
  };
}

/** Materialize a closed `ZipperPattern` (zero remaining holes) into a concrete `Term`. */
export function materializeZipperTerm(pattern: ZipperPattern): Term | null {
  if (pattern.kind === 'rigid') return pattern.term;
  if (pattern.kind === 'hole') return null;
  const args: Term[] = [];
  for (const a of pattern.args) {
    const t = materializeZipperTerm(a);
    if (t === null) return null;
    args.push(t);
  }
  return tSym(pattern.head, args);
}

function isPeanoNumeral(term: Term): boolean {
  let cur = term;
  for (;;) {
    if (cur.t === 'sym' && cur.head === 'nat.z' && cur.args.length === 0) return true;
    if (cur.t !== 'sym' || cur.head !== 'nat.s' || cur.args.length !== 1) return false;
    cur = cur.args[0];
  }
}

/**
 * Enumerate MDL-sorted closed algebraic RHS terms over input variables `x_0 .. x_{arity-1}`
 * and small corroborated library operators (`nat.add`, `nat.mul`, `nat.sub`) via a 2-level
 * Zipper hole expansion, returning the unique lowest-bit rule consistent with `train`
 * and strictly compressing `options.instanceBits`.
 */
export function induceZipperAlgebraicRule(
  store: RuleStore,
  name: string,
  train: readonly InductionInstance[],
  options: InduceRuleSetOptions,
  fuel = 5_000
): RewriteRule[] | null {
  if (train.length < 3) return null;
  const arity = train[0].args.length;
  if (arity < 1 || arity > 3) return null;
  if (!train.every((inst) => inst.args.length === arity && inst.args.every(isPeanoNumeral) && isPeanoNumeral(inst.answer))) {
    return null;
  }

  const vars = Array.from({ length: arity }, (_, i) => tVar(`x${i}`));
  const zeroTerm = natFromDecimal(0);
  const oneTerm = natFromDecimal(1);
  const nonZeroConsts = [1, 2, 3, 4, 5].map((c) => natFromDecimal(c));
  const nonZeroAtoms: ZipperPattern[] = [
    ...vars.map((v): ZipperPattern => ({ kind: 'rigid', term: v })),
    ...nonZeroConsts.map((c): ZipperPattern => ({ kind: 'rigid', term: c }))
  ];

  // Signature-selected corroborated binary heads present in `store`:
  const availableHeads = new Set(store.all().map((r) => r.name));
  const binOps = ['nat.add', 'nat.mul', 'nat.sub'].filter((op) => availableHeads.has(op));
  if (binOps.length === 0) return null;

  const closedTerms = new Map<string, Term>();
  const recordTerm = (pat: ZipperPattern): Term | null => {
    const t = materializeZipperTerm(pat);
    if (t !== null) {
      const key = termToString(t);
      if (!closedTerms.has(key)) closedTerms.set(key, t);
    }
    return t;
  };

  const rootHole: ZipperPattern = { kind: 'hole', id: 0 };
  recordTerm(plugZipperHole(rootHole, 0, { kind: 'rigid', term: zeroTerm }));
  for (const atom of nonZeroAtoms) {
    recordTerm(plugZipperHole(rootHole, 0, atom));
  }

  const oneKey = termToString(oneTerm);
  const level1Rigids: Array<{ pat: ZipperPattern; key: string }> = [];
  for (const op of binOps) {
    const commutative = op === 'nat.add' || op === 'nat.mul';
    const skel: ZipperPattern = { kind: 'app', head: op, args: [{ kind: 'hole', id: 1 }, { kind: 'hole', id: 2 }] };
    for (let i = 0; i < nonZeroAtoms.length; i += 1) {
      const left = nonZeroAtoms[i];
      const leftTerm = (left as { kind: 'rigid'; term: Term }).term;
      const leftKey = termToString(leftTerm);
      const jStart = commutative ? i : 0;
      for (let j = jStart; j < nonZeroAtoms.length; j += 1) {
        const right = nonZeroAtoms[j];
        const rightTerm = (right as { kind: 'rigid'; term: Term }).term;
        const rightKey = termToString(rightTerm);
        if (leftTerm.t !== 'var' && rightTerm.t !== 'var') continue;
        // Skip trivial unit multiplications `mul(x, 1)` and self-subtractions `sub(x, x)`
        if (op === 'nat.mul' && (leftKey === oneKey || rightKey === oneKey)) continue;
        if (op === 'nat.sub' && leftKey === rightKey) continue;
        const closed = plugZipperHole(plugZipperHole(skel, 1, left), 2, right);
        const mat = recordTerm(closed);
        if (mat !== null && termBits(mat) <= 28) {
          level1Rigids.push({ pat: { kind: 'rigid', term: mat }, key: termToString(mat) });
        }
      }
    }
  }

  // Level 2 Zipper frontier: lock one Level-1 Rigid subterm + one open hole `H2` filled by a non-trivial atom
  for (const outerOp of binOps) {
    const skel: ZipperPattern = { kind: 'app', head: outerOp, args: [{ kind: 'hole', id: 1 }, { kind: 'hole', id: 2 }] };
    for (const lockedSub of level1Rigids) {
      const withLockedLeft = plugZipperHole(skel, 1, lockedSub.pat);
      for (const rightAtom of nonZeroAtoms) {
        const rTerm = (rightAtom as { kind: 'rigid'; term: Term }).term;
        const rKey = termToString(rTerm);
        if (outerOp === 'nat.mul' && rKey === oneKey) continue;
        recordTerm(plugZipperHole(withLockedLeft, 2, rightAtom));
      }
    }
  }

  // Sort strictly by honest MDL description length `termBits(lhs) + termBits(rhs)` (ties deterministic lexicographic)
  const lhs = tSym(name, vars);
  const lhsBits = termBits(lhs);
  const sortedCandidates = [...closedTerms.values()]
    .map((rhs) => ({ rhs, bits: lhsBits + termBits(rhs), key: termToString(rhs) }))
    .filter((c) => c.bits < options.instanceBits)
    .sort((a, b) => a.bits - b.bits || (a.key < b.key ? -1 : 1));

  // Test highest-leverage last instance first (`x = 4` eliminates >98% of candidates immediately vs `x = 0`),
  // and reduce `substitute(cand.rhs, bindings)` directly against `store` with ZERO `new RuleStore(...)` allocations!
  const testOrder = [...train].reverse().map((inst) => {
    const bindings = new Map<string, Term>();
    for (let i = 0; i < arity; i += 1) bindings.set(`x${i}`, inst.args[i]);
    return { bindings, expectedKey: termToString(inst.answer) };
  });

  for (const cand of sortedCandidates) {
    let allMatch = true;
    for (const item of testOrder) {
      const instantiated = substitute(cand.rhs, item.bindings);
      const { outcome } = reduce(store, instantiated, { fuel });
      if (outcome.status !== 'normal' || termToString(outcome.term) !== item.expectedKey) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      return [
        {
          id: `induced-${name}-0`,
          name,
          lhs,
          rhs: cand.rhs,
          origin: 'induced',
          strength: 1,
          sourceClasses: [],
          bits: cand.bits,
          evidence: train.length,
          schema: 'scalar',
          active: true,
          createdAt: Date.now(),
          useCount: 0
        }
      ];
    }
  }

  return null;
}
