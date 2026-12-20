/**
 * THE APPLICATOR — bounded small-step term rewriting.
 *
 * Semantics:
 *  - CALL-BY-VALUE: arguments normalize left-to-right before any rule
 *    fires (first matching rule in priority order, no backtracking), so a
 *    rule never re-nests an unreduced computation — the property that
 *    makes recursive procedures like Euclidean gcd terminate.
 *  - `ite` is a NATIVE lazy special form: its condition is reduced to a
 *    literal boolean first, both branches untouched until it selects one.
 *    Laziness is not an optimization — an eager strategy would reduce the
 *    recursive branch of `gcd(a,b) -> ite(eq(b,z), a, gcd(b, mod(a,b)))`
 *    even when b = z and diverge on exactly the rules this engine exists to
 *    run.
 *  - The only natives are matching, substitution, `ite`, and the fuel
 *    counter. Everything else must be rules.
 *
 * Termination is a three-layer contract: a hard fuel budget, a cycle
 * short-circuit over recent whole-term states, and the map of `exhausted`
 * to decline/ASK — never a confident answer.
 */

import { isLiteral, matchPattern, substitute, hashTerm, prettyTerm, tSym, type Term } from './terms';
import type { DerivationStep, RewriteOutcome, RuleStore } from './types';

export const RULE_DEFAULT_FUEL = 10_000;
export const RULE_CYCLE_MEMO = 1024;
export const RULE_CYCLE_HASH_STEPS = 4096;
export const RULE_MAX_TRACE = 200;
export const ITE = 'ite';
const mathImul = Math.imul;

export interface EngineOptions {
  /** Hard rewrite-step budget per query. */
  fuel?: number;
  /** How many recent whole-term states the cycle memo holds. */
  cycleMemo?: number;
  /** Derivation steps retained for provenance (the first N). */
  maxTrace?: number;
}

export interface Reduction {
  outcome: RewriteOutcome;
  /** The distinct rules applied (grade weakening targets them, never ite). */
  ruleIds: string[];
  /** Total rewrite steps consumed (native ite included). */
  steps: number;
}

type RewriteOnce =
  | { status: 'rewrote'; next: Term; ruleId?: string }
  | { status: 'stuck' }
  | { status: 'none' };

interface WalkFrame {
  node: Term;
  /** Index of `node` inside its parent symbol's `args` (-1 for root). */
  childIndex: number;
  /** The next argument index to descend into. */
  nextArg: number;
}

/**
 * One rewrite, CALL-BY-VALUE with lazy `ite` — the strategy that makes the
 * flagship rules terminate:
 *
 *  - Arguments normalize left-to-right BEFORE any rule fires, so a rule
 *    never sees (or re-nests) an unreduced computation. This is what keeps
 *    `gcd(a, b) -> ite(eq(b, z), a, gcd(b, mod(a, b)))` terminating: under
 *    pure leftmost-outermost the gcd rule matches ANY arguments (they are
 *    variables), fires on unreduced `mod(...)` terms, and each recursion
 *    level re-nests the mod computations — a measured divergence. With
 *    call-by-value, `mod(a, b)` normalizes once per occurrence and the
 *    recursion proceeds on numerals.
 *  - `ite` stays a lazy special form: its condition normalizes, both
 *    branches untouched until one is selected. This is not an optimization
 *    — an eager strategy would reduce the recursive branch of gcd even
 *    when b = z and diverge on exactly the rules this engine exists to run.
 *
 * The walk is ITERATIVE (an explicit stack, no recursion): percent's
 * derivation builds 30,000-deep Peano numerals, and a recursive descent
 * through them blows the call stack. Returns the WHOLE new term after one
 * rewrite. `stuck` = a conditional whose condition can never select a
 * branch. `none` = no redex anywhere (an irreducible normal form — the
 * caller's decoder decides whether it is an answer).
 */
function rewriteOnce(
  store: RuleStore,
  term: Term,
  normalMemo: Set<Term>,
  stack: WalkFrame[],
  scratchBindings: Map<string, Term>
): RewriteOnce {
  stack.length = 0;
  stack.push({ node: term, childIndex: -1, nextArg: 0 });
  for (;;) {
    const frame = stack[stack.length - 1];
    const node = frame.node;
    // A subtree validated normal earlier in this reduction is skipped by
    // object identity — deep numerals are var-bound (shared objects across
    // steps), so the walk never re-descends them (the quadratic that made
    // percent's 30,000-step derivations crawl).
    if (normalMemo.has(node)) {
      stack.pop();
      if (stack.length === 0) return { status: 'none' };
      continue;
    }
    if (node.t === 'sym') {
      if (node.head === ITE && node.args.length === 3) {
        const [cond, a, b] = node.args;
        if (isLiteral(cond)) {
          if (cond.value === true) return rebuild(stack, frame, a);
          if (cond.value === false) return rebuild(stack, frame, b);
          return { status: 'stuck' };
        }
        // Lazy: only the condition may reduce; branches stay untouched.
        if (frame.nextArg === 0) {
          frame.nextArg = 1;
          stack.push({ node: cond, childIndex: 0, nextArg: 0 });
          continue;
        }
        // The condition is irreducible — the ite can never select.
        return { status: 'stuck' };
      }
      // CALL-BY-VALUE: descend into the arguments first — a rule fires only
      // once every argument is a normal form.
      if (frame.nextArg < node.args.length) {
        const index = frame.nextArg;
        frame.nextArg += 1;
        stack.push({ node: node.args[index], childIndex: index, nextArg: 0 });
        continue;
      }
      // Every argument is a normal form — the rules may fire (first match
      // in priority order).
      const candidates = store.bySymbol(node.head);
      for (let r = 0; r < candidates.length; r += 1) {
        const rule = candidates[r];
        scratchBindings.clear();
        const bindings = matchPattern(rule.lhs, node, scratchBindings);
        if (bindings !== null) {
          return rewriteAt(stack, frame, substitute(rule.rhs, bindings), rule.id);
        }
      }
    }
    // Leaf, or all arguments normal with no rule firing: this subtree is an
    // irreducible normal form — remember it and return to the parent.
    normalMemo.add(node);
    stack.pop();
    if (stack.length === 0) return { status: 'none' };
  }
}

/** Replace the redex at `frame` and rebuild the term along its ancestors. */
function rebuild(stack: WalkFrame[], frame: WalkFrame, replacement: Term, ruleId?: string): RewriteOnce {
  while (stack[stack.length - 1] !== frame) stack.pop();
  let built = replacement;
  for (let depth = stack.length - 1; depth >= 1; depth -= 1) {
    const childIdx = stack[depth].childIndex;
    const parentNode = stack[depth - 1].node;
    if (parentNode.t !== 'sym') continue;
    const args = parentNode.args.slice();
    args[childIdx] = built;
    built = { t: 'sym', head: parentNode.head, args };
  }
  return ruleId === undefined ? { status: 'rewrote', next: built } : { status: 'rewrote', next: built, ruleId };
}

/** `rebuild` with a rule id — the one call site that needs it named. */
function rewriteAt(stack: WalkFrame[], frame: WalkFrame, replacement: Term, ruleId: string): RewriteOnce {
  return rebuild(stack, frame, replacement, ruleId);
}

/**
 * Reduce a term to its normal form — an irreducible term (a literal, or a
 * constructor tree like a Peano numeral — the CALLER's decoder decides
 * whether the normal form is an answer), an explicit `stuck` (a conditional
 * whose condition can never select a branch), or an `exhausted` (fuel out
 * or cycle). Never a throw, never a wrong answer.
 */
function fnvStr32(str: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = mathImul(h, 0x01000193) >>> 0;
  }
  return h;
}

const HEAD_HASH0_CACHE = new Map<string, number>();
const HEAD_HASHN_CACHE = new Map<string, number>();

function cachedHeadHash0(head: string): number {
  let h = HEAD_HASH0_CACHE.get(head);
  if (h === undefined) {
    h = fnvStr32(head, 0x55555555);
    HEAD_HASH0_CACHE.set(head, h);
  }
  return h;
}

function cachedHeadHashN(head: string): number {
  let h = HEAD_HASHN_CACHE.get(head);
  if (h === undefined) {
    h = fnvStr32(head, 0x66666666);
    HEAD_HASHN_CACHE.set(head, h);
  }
  return h;
}

/** Zero-string-allocation 32-bit structural Merkle hash over immutable Term nodes. */
function hashTerm32(root: Term, memo: Map<Term, number>, depth = 0): number {
  const hit = memo.get(root);
  if (hit !== undefined) return hit;
  if (depth < 64) {
    let h: number;
    if (root.t === 'var') {
      h = fnvStr32(root.name, 0x11111111);
    } else if (root.t === 'lit') {
      const tag = typeof root.value === 'number' ? 0x22222222 : typeof root.value === 'string' ? 0x33333333 : 0x44444444;
      h = fnvStr32(String(root.value), tag);
    } else if (root.args.length === 0) {
      h = cachedHeadHash0(root.head);
    } else {
      h = cachedHeadHashN(root.head);
      for (let i = 0; i < root.args.length; i += 1) {
        const ch = hashTerm32(root.args[i], memo, depth + 1);
        h ^= (ch + 0x9e3779b9 + (h << 6) + (h >>> 2)) >>> 0;
        h = mathImul(h, 0x01000193) >>> 0;
      }
    }
    memo.set(root, h);
    return h;
  }
  const stack: Array<{ node: Term; expanded: boolean }> = [{ node: root, expanded: false }];
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    if (memo.has(top.node)) {
      stack.pop();
      continue;
    }
    const node = top.node;
    if (node.t === 'var') {
      memo.set(node, fnvStr32(node.name, 0x11111111));
      stack.pop();
    } else if (node.t === 'lit') {
      const tag = typeof node.value === 'number' ? 0x22222222 : typeof node.value === 'string' ? 0x33333333 : 0x44444444;
      memo.set(node, fnvStr32(String(node.value), tag));
      stack.pop();
    } else if (node.args.length === 0) {
      memo.set(node, fnvStr32(node.head, 0x55555555));
      stack.pop();
    } else if (!top.expanded) {
      top.expanded = true;
      for (let i = node.args.length - 1; i >= 0; i -= 1) {
        const child = node.args[i];
        if (!memo.has(child)) stack.push({ node: child, expanded: false });
      }
    } else {
      let h = fnvStr32(node.head, 0x66666666);
      for (let i = 0; i < node.args.length; i += 1) {
        const ch = memo.get(node.args[i]) ?? 0;
        h ^= (ch + 0x9e3779b9 + (h << 6) + (h >>> 2)) >>> 0;
        h = mathImul(h, 0x01000193) >>> 0;
      }
      memo.set(node, h);
      stack.pop();
    }
  }
  return memo.get(root) ?? 0;
}

export function reduce(store: RuleStore, term: Term, options: EngineOptions = {}): Reduction {
  const fuel = options.fuel ?? RULE_DEFAULT_FUEL;
  const memoCap = options.cycleMemo ?? RULE_CYCLE_MEMO;
  const maxTrace = options.maxTrace ?? RULE_MAX_TRACE;

  let current = term;
  let steps = 0;
  const trace: DerivationStep[] = [];
  const ruleIds = new Set<string>();
  const hashMemo32 = new Map<Term, number>();
  const bucketByHash = new Map<number, Term[]>();
  const history: Array<{ h: number; term: Term }> = [];
  /** Normal-form memo — validated subtrees are skipped by object identity
   *  so deep numerals are never re-walked (see rewriteOnce). */
  const normalMemo = new Set<Term>();
  const sharedStack: WalkFrame[] = [];
  const sharedBindings = new Map<string, Term>();
  let historyHead = 0;

  for (;;) {
    if (steps >= fuel) return { outcome: { status: 'exhausted', steps, trace: [...trace] }, ruleIds: [...ruleIds], steps };
    if (steps < RULE_CYCLE_HASH_STEPS) {
      const h32 = hashTerm32(current, hashMemo32);
      const bucket = bucketByHash.get(h32);
      if (bucket !== undefined) {
        const currentStr = hashTerm(current);
        for (let b = 0; b < bucket.length; b += 1) {
          if (bucket[b] === current || hashTerm(bucket[b]) === currentStr) {
            return { outcome: { status: 'exhausted', steps, trace: [...trace] }, ruleIds: [...ruleIds], steps };
          }
        }
        bucket.push(current);
      } else {
        bucketByHash.set(h32, [current]);
      }
      history.push({ h: h32, term: current });
      if (history.length - historyHead > memoCap) {
        const evicted = history[historyHead];
        historyHead += 1;
        if (historyHead > 2048 && historyHead * 2 >= history.length) {
          history.splice(0, historyHead);
          historyHead = 0;
        }
        const eb = bucketByHash.get(evicted.h);
        if (eb !== undefined) {
          const idx = eb.indexOf(evicted.term);
          if (idx !== -1) eb.splice(idx, 1);
          if (eb.length === 0) bucketByHash.delete(evicted.h);
        }
      }
    }

    const next = rewriteOnce(store, current, normalMemo, sharedStack, sharedBindings);
    if (next.status === 'none') {
      return { outcome: { status: 'normal', term: current, steps: trace }, ruleIds: [...ruleIds], steps };
    }
    if (next.status === 'stuck') {
      return { outcome: { status: 'stuck', term: current }, ruleIds: [...ruleIds], steps };
    }
    // The trace is for a PERSON (the chat's "show the work"): readable
    // notation, bounded like the canonical form. Never a hash.
    const before = trace.length < maxTrace ? prettyTerm(current) : '';
    current = next.next;
    steps += 1;
    if (next.ruleId !== undefined) {
      ruleIds.add(next.ruleId);
      if (trace.length < maxTrace) {
        trace.push({ ruleId: next.ruleId, before, after: prettyTerm(next.next) });
      }
    } else if (trace.length < maxTrace) {
      trace.push({ ruleId: ITE, before, after: prettyTerm(next.next) });
    }
  }
}
