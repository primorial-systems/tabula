/**
 * `proof.smallmodel` and `proof.induct` — the mathematics side
 * (docs/SCIENCE_OPERATORS.md §4).
 *
 * Both run through the rewrite engine the observer already has, so neither
 * needs a new reasoner: Peano makes induction genuinely available, because
 * `nat.add(z, y) → y` and `nat.add(s(x), y) → s(nat.add(x, y))` are exactly
 * the base case and the step case written as rewrites.
 *
 * THE TWO DO OPPOSITE JOBS AND MUST NEVER BE CONFUSED.
 *
 * `proof.smallmodel` tries n = 0…N and can only ever REFUTE. Checking
 * "n = 0 through 8 all hold" and reporting a proof is the single most
 * common error in computational mathematics, so the verdict this operator
 * returns when it finds nothing is named `no-counterexample` — there is no
 * spelling of "proved" available to it. It is still the cheapest refuter in
 * mathematics and the plan says to run it first, always: a minute of
 * searching beats an hour of trying to prove something false.
 *
 * `proof.induct` proves. The base case and the step are each a reduction,
 * and the induction hypothesis is added to the store AS A REWRITE RULE —
 * `left(n) → right(n)` over a fresh constant `n` — which is what "assume it
 * holds at n" means operationally. Then the step reduces `left(s(n))` and
 * `right(s(n))` and asks whether they reach the same normal form.
 *
 * THE COMPARISON IS OF NORMAL FORMS, NOT A REDUCTION TO `true`. Reducing an
 * equation to a boolean would need `nat.eq(x, x) → true`, and adding
 * reflexivity to the deck to make proofs work is the kind of shortcut that
 * later turns out to have been doing other work as well. Two terms that
 * reduce to the same normal form are equal; nothing has to be added to the
 * deck to see it.
 *
 * WHAT IT CANNOT DO, and does not pretend to: this is induction over one
 * variable with the hypothesis used exactly as stated. It will not
 * generalise the hypothesis, split cases, or reach for a lemma. Statements
 * needing any of those come back as `step-fails`, which means "I could not
 * do it", not "it is false" — and the verdict says so in those words.
 */

import { reduce } from '../rules/engine';
import { natFromDecimal, natToDecimal } from '../rules/peano';
import { equals, prettyTerm, termBits, tSym, type Term } from '../rules/terms';
import { RuleStore, type RewriteRule } from '../rules/types';

/** A claim about every natural number, as two sides that should agree. */
export interface NaturalStatement {
  /** How it reads: "adding zero changes nothing". */
  name: string;
  left: (n: Term) => Term;
  right: (n: Term) => Term;
}

export interface ProofOptions {
  /** How far `proof.smallmodel` counts. Cheap, so the default is generous. */
  upTo?: number;
  fuel?: number;
}

const DEFAULT_UP_TO = 12;
const DEFAULT_FUEL = 200_000;

/** The fresh constant the step case reasons about. No rule mentions it. */
const N = tSym('proof.n');

/** A term's normal form, or null when the engine ran out of fuel. */
function normalOf(store: RuleStore, term: Term, fuel: number): Term | null {
  const { outcome } = reduce(store, term, { fuel });
  if (outcome.status === 'normal' || outcome.status === 'stuck') return outcome.term;
  return null;
}

/** A numeral said as a number when it is one, and as a term when it is not. */
function say(term: Term): string {
  const value = natToDecimal(term);
  return value === null ? prettyTerm(term) : String(value);
}

export type SmallModelVerdict =
  /** A counterexample. The most useful thing this operator can produce. */
  | { verdict: 'refuted'; at: number; left: string; right: string; reason: string }
  /**
   * Nothing failed up to N. NOT a proof, and there is deliberately no
   * spelling of "proved" in this type.
   */
  | { verdict: 'no-counterexample'; tested: number; note: string }
  /** A case the engine could not finish. Nothing was decided. */
  | { verdict: 'unknown'; at: number; reason: string };

/**
 * `proof.smallmodel` — try n = 0…N before attempting anything clever.
 */
export function proofSmallModel(
  rules: readonly RewriteRule[],
  statement: NaturalStatement,
  options: ProofOptions = {}
): SmallModelVerdict {
  const upTo = options.upTo ?? DEFAULT_UP_TO;
  const fuel = options.fuel ?? DEFAULT_FUEL;
  const store = new RuleStore([...rules]);
  for (let n = 0; n <= upTo; n += 1) {
    const numeral = natFromDecimal(n);
    const left = normalOf(store, statement.left(numeral), fuel);
    const right = normalOf(store, statement.right(numeral), fuel);
    if (left === null || right === null) {
      return { verdict: 'unknown', at: n, reason: `at n = ${n} the engine ran out of fuel, so nothing was decided` };
    }
    if (!equals(left, right)) {
      return {
        verdict: 'refuted',
        at: n,
        left: say(left),
        right: say(right),
        reason: `at n = ${n} the two sides are ${say(left)} and ${say(right)}`
      };
    }
  }
  return {
    verdict: 'no-counterexample',
    tested: upTo + 1,
    note: `n = 0 to ${upTo} all hold. That is not a proof, and it never becomes one by raising ${upTo}.`
  };
}

export type InductVerdict =
  | { verdict: 'proved'; base: string; step: string; ruleIds: readonly string[] }
  | { verdict: 'base-fails'; reason: string }
  /** The step did not go through. That is a failure to prove, not a falsehood. */
  | { verdict: 'step-fails'; reason: string }
  | { verdict: 'unknown'; reason: string };

/**
 * `proof.induct` — base case plus step, both through the rewrite engine.
 */
export function proofInduct(
  rules: readonly RewriteRule[],
  statement: NaturalStatement,
  options: ProofOptions = {}
): InductVerdict {
  const fuel = options.fuel ?? DEFAULT_FUEL;

  // ── base case ──────────────────────────────────────────────────────────
  const plain = new RuleStore([...rules]);
  const zero = tSym('nat.z');
  const baseLeft = normalOf(plain, statement.left(zero), fuel);
  const baseRight = normalOf(plain, statement.right(zero), fuel);
  if (baseLeft === null || baseRight === null) return { verdict: 'unknown', reason: 'the base case did not finish reducing' };
  if (!equals(baseLeft, baseRight)) {
    return { verdict: 'base-fails', reason: `at zero the two sides are ${say(baseLeft)} and ${say(baseRight)}` };
  }

  // ── the induction hypothesis, as a rule ────────────────────────────────
  const hypothesis = statement.left(N);
  if (hypothesis.t !== 'sym') {
    return { verdict: 'unknown', reason: 'the induction hypothesis has to be a term the engine can rewrite, not a bare value' };
  }
  const ih: RewriteRule = {
    id: 'proof.ih',
    name: hypothesis.head,
    lhs: hypothesis,
    rhs: statement.right(N),
    origin: 'authored',
    strength: 1,
    sourceClasses: ['curriculum'],
    bits: termBits(hypothesis) + termBits(statement.right(N)),
    active: true,
    createdAt: 0,
    useCount: 0
  };
  // The hypothesis goes first: at the point it applies, it is the fact the
  // proof is entitled to use.
  const withHypothesis = new RuleStore([ih, ...rules]);

  const successor = tSym('nat.s', [N]);
  const { outcome: leftOutcome, ruleIds } = reduce(withHypothesis, statement.left(successor), { fuel });
  const stepLeft = leftOutcome.status === 'exhausted' ? null : leftOutcome.term;
  const stepRight = normalOf(withHypothesis, statement.right(successor), fuel);
  if (stepLeft === null || stepRight === null) return { verdict: 'unknown', reason: 'the step case did not finish reducing' };
  if (!equals(stepLeft, stepRight)) {
    return {
      verdict: 'step-fails',
      reason: `assuming it holds at n, the two sides at n+1 reduce to ${prettyTerm(stepLeft)} and ${prettyTerm(stepRight)} — I could not close the step, which is not the same as the claim being false`
    };
  }
  return {
    verdict: 'proved',
    base: `at zero both sides are ${say(baseLeft)}`,
    step: `assuming it holds at n, both sides at n+1 reduce to ${prettyTerm(stepLeft)}`,
    ruleIds
  };
}

/**
 * The plan says the small model runs FIRST, always — so this is the order
 * the operators are meant to be used in, written down once. A statement the
 * small model refutes is never handed to the prover, because the prover
 * would spend its fuel failing to prove something false.
 */
export function attemptProof(
  rules: readonly RewriteRule[],
  statement: NaturalStatement,
  options: ProofOptions = {}
): { smallModel: SmallModelVerdict; induction: InductVerdict | null } {
  const smallModel = proofSmallModel(rules, statement, options);
  if (smallModel.verdict === 'refuted') return { smallModel, induction: null };
  return { smallModel, induction: proofInduct(rules, statement, options) };
}
