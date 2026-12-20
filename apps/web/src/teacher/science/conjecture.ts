/**
 * `say.conjecture`, `say.falsifier`, `say.scope`, `say.promote` / `say.retire`
 * — the epistemic operators (docs/SCIENCE_OPERATORS.md §3).
 *
 * The observer already had five ways of speaking: recall, computation,
 * composition, asking and declining. None of them is the one a scientist
 * needs most — a claim put forward AS a claim, with its own grounds, its own
 * limits and its own execution date. That is what a conjecture record is.
 *
 * ITS PROVENANCE IS NOT A TRACE. Every other backed answer in this system
 * points at something already in memory: a taught exchange, a rule, an edge.
 * A conjecture points forward instead. What backs it is (a) what it
 * generalises FROM, (b) which refuters have been run against it and what
 * they said, and (c) its status. So `Conjecture` carries all three, and the
 * spoken form says all three out loud rather than asserting the claim and
 * hoping the hedge is noticed.
 *
 * A CLAIM WITH NO FALSIFIER IS NOT A SCIENTIFIC CLAIM. `falsifier` is
 * nullable on purpose and null is not a neutral default: a conjecture built
 * without one is `unfalsifiable`, and the observer says so instead of
 * quietly asserting it. This is the same instinct as `logic.undetermined`
 * and the story engine's decline — the system's whole character is that it
 * would rather name what it cannot do than paper over it.
 *
 * NOTHING IS DELETED. A refuted conjecture keeps its text, its falsifier and
 * the counterexample that killed it, exactly as a refuted induced rule is
 * STOPPED rather than removed. The record of having been wrong is the most
 * useful thing a learner owns, and a store that quietly drops its mistakes
 * cannot tell you what it has learned not to believe.
 *
 * WHAT IS NOT HERE YET. A conjecture is not yet one of the answer modes the
 * chat layer can return (memorized / operator / creative / ask / decline) —
 * that wiring waits until a generator is actually feeding the chat layer, so
 * that the pipe is built when there is water in it. See docs/TASKS.md.
 */

import { rational, sayRational, type Rational } from '../rules/rat';
import type { DimensionalProposal, PowerTerm } from './conjDim';

export type ConjectureStatus =
  /** Proposed, nothing has been run against it yet. */
  | 'open'
  /** It has survived at least one refutation attempt and failed none. */
  | 'supported'
  /** A refuter killed it. Kept, with the reason. */
  | 'refuted'
  /** It turned out to be derivable: it was never a conjecture. */
  | 'promoted'
  /** It names no observation that would refute it, so it is not science. */
  | 'unfalsifiable';

/** One refuter, run once, with what it said. */
export interface RefutationAttempt {
  /** The operator that ran: 'check.units', 'check.counter', … */
  operator: string;
  verdict: 'survived' | 'refuted' | 'unknown';
  detail: string;
}

/** Where a claim is made — and, explicitly, where it is not. */
export interface Scope {
  within: string;
  outside: string | null;
}

export interface Conjecture {
  id: string;
  /** The claim, as it would be spoken, without the hedge. */
  claim: string;
  /** The operator that proposed it: 'conj.dim', 'conj.inherit', … */
  generator: string;
  /** What it generalises FROM, named. */
  from: readonly string[];
  /** The observation that would refute it. Null ⇒ unfalsifiable. */
  falsifier: string | null;
  scope: Scope | null;
  attempts: readonly RefutationAttempt[];
  status: ConjectureStatus;
  /** Kept forever once set: what killed it, and which refuter. */
  refutation: { by: string; detail: string } | null;
  /** Kept once set: the derivation that made it a result. */
  promotion: { by: string; trace: readonly string[] } | null;
}

export interface ConjectureSeed {
  id: string;
  claim: string;
  generator: string;
  from: readonly string[];
  falsifier: string | null;
  scope?: Scope | null;
}

/** A new conjecture. No falsifier means `unfalsifiable`, said out loud. */
export function conjecture(seed: ConjectureSeed): Conjecture {
  return {
    id: seed.id,
    claim: seed.claim.trim(),
    generator: seed.generator,
    from: [...seed.from],
    falsifier: seed.falsifier,
    scope: seed.scope ?? null,
    attempts: [],
    status: seed.falsifier === null ? 'unfalsifiable' : 'open',
    refutation: null,
    promotion: null
  };
}

/**
 * Record what a refuter said. Status only ever moves in the direction the
 * evidence pushes it, and a refutation is terminal: a later `survived` does
 * not resurrect a conjecture a counterexample has already killed.
 */
export function recordAttempt(claim: Conjecture, attempt: RefutationAttempt): Conjecture {
  const attempts = [...claim.attempts, attempt];
  if (claim.status === 'refuted' || claim.status === 'promoted') return { ...claim, attempts };
  if (attempt.verdict === 'refuted') {
    return { ...claim, attempts, status: 'refuted', refutation: { by: attempt.operator, detail: attempt.detail } };
  }
  if (claim.status === 'unfalsifiable') return { ...claim, attempts };
  const survived = attempts.some((entry) => entry.verdict === 'survived');
  return { ...claim, attempts, status: survived ? 'supported' : 'open' };
}

/** `say.promote` — a derivation arrived, so this was never a conjecture. */
export function promote(claim: Conjecture, by: string, trace: readonly string[]): Conjecture {
  if (claim.status === 'refuted') return claim;
  return { ...claim, status: 'promoted', promotion: { by, trace: [...trace] } };
}

/** `say.retire` — a counterexample arrived. The record keeps both. */
export function retire(claim: Conjecture, by: string, detail: string): Conjecture {
  return {
    ...claim,
    status: 'refuted',
    attempts: [...claim.attempts, { operator: by, verdict: 'refuted', detail }],
    refutation: { by, detail }
  };
}

/** `say.falsifier` — the observation that would kill it, or the admission. */
export function sayFalsifier(claim: Conjecture): string {
  if (claim.falsifier === null) {
    return 'I cannot name an observation that would show this is wrong, so it is not a scientific claim — only a way of talking.';
  }
  return `This would be wrong if ${claim.falsifier}.`;
}

/** `say.scope` — where the claim is made, and where it is not. */
export function sayScope(claim: Conjecture): string | null {
  if (claim.scope === null) return null;
  const outside = claim.scope.outside === null ? '' : ` I am not claiming it ${claim.scope.outside}.`;
  return `I am claiming this ${claim.scope.within}.${outside}`;
}

/**
 * `say.conjecture` — the speech act. Four sentences at most: the hedged
 * claim, what it generalises from, what would refute it, and what has been
 * tried. A refuted conjecture leads with the refutation, because that is now
 * the most useful thing about it.
 */
export function sayConjecture(claim: Conjecture): string {
  const parts: string[] = [];
  switch (claim.status) {
    case 'refuted':
      parts.push(`I conjectured that ${claim.claim}. That is wrong: ${claim.refutation?.detail ?? 'a refuter rejected it'}.`);
      break;
    case 'promoted':
      parts.push(`I no longer conjecture that ${claim.claim} — it follows from what I already have${claim.promotion === null ? '' : ` (${claim.promotion.by})`}.`);
      break;
    case 'unfalsifiable':
      parts.push(`It looks to me as though ${claim.claim}.`);
      break;
    default:
      parts.push(`I conjecture that ${claim.claim}. I have not established it.`);
  }
  if (claim.from.length > 0 && claim.status !== 'promoted') {
    parts.push(`I am generalising from ${claim.from.join(', ')}.`);
  }
  const scope = sayScope(claim);
  if (scope !== null && claim.status !== 'refuted') parts.push(scope);
  if (claim.status !== 'refuted' && claim.status !== 'promoted') parts.push(sayFalsifier(claim));
  const survived = claim.attempts.filter((entry) => entry.verdict === 'survived');
  if (survived.length > 0 && claim.status !== 'refuted') {
    parts.push(
      `It has survived ${survived.length} attempt${survived.length === 1 ? '' : 's'} to refute it: ${survived.map((entry) => entry.operator).join(', ')}.`
    );
  }
  return parts.join(' ');
}

/** Whether this is a scientific claim at all — i.e. whether it can be wrong. */
export const isFalsifiable = (claim: Conjecture): boolean => claim.falsifier !== null;

// ── Turning a `conj.dim` proposal into a conjecture ──────────────────────

/**
 * The factor trick that makes a power law testable in one sentence. An
 * exponent of p/q means: multiply the input by 2^q and the output must be
 * multiplied by 2^p. For a half, that is "multiply by 4 and it must double" —
 * a measurement someone can actually make, rather than "it is proportional
 * to the square root", which nobody can check directly.
 *
 * Null when the exponent is too awkward for the sentence to stay honest.
 */
export function scalingTest(term: PowerTerm): { inputFactor: number; outputFactor: Rational } | null {
  const { numerator, denominator } = rational(term.exponent.numerator, term.exponent.denominator);
  if (denominator > 4 || Math.abs(numerator) > 6 || numerator === 0) return null;
  const inputFactor = 2 ** denominator;
  const outputFactor = numerator > 0 ? rational(2 ** numerator, 1) : rational(1, 2 ** -numerator);
  return { inputFactor, outputFactor };
}

function sayScaling(subject: string, term: PowerTerm, held: readonly string[]): string | null {
  const test = scalingTest(term);
  if (test === null) return null;
  const holding = held.length === 0 ? '' : ` while holding ${held.join(' and ')} fixed`;
  const change =
    test.outputFactor.denominator === 1
      ? `multiplied by ${test.outputFactor.numerator}`
      : `divided by ${test.outputFactor.denominator}`;
  return `multiplying ${term.name} by ${test.inputFactor}${holding} does not leave ${subject} ${change}`;
}

/**
 * A `conj.dim` proposal, as a conjecture that can be tested.
 *
 * Two falsifiers come out of dimensional analysis for free, and both are
 * real experiments:
 *   - the SCALING test — the exponents predict exactly what happens when one
 *     input is multiplied;
 *   - the INDEPENDENCE test — an exponent of zero predicts that changing
 *     that quantity alone changes nothing. For the pendulum that is the
 *     claim about the mass of the bob, which is the interesting half of the
 *     result and the easiest to check.
 *
 * An `underdetermined` or `impossible` proposal produces no conjecture: the
 * first is a family rather than a claim, the second is already a refutation.
 * Returning null rather than a hedged guess is the point.
 */
export function conjectureFromDimensional(
  subject: string,
  proposal: DimensionalProposal
): Conjecture | null {
  if (proposal.verdict !== 'unique') return null;
  const inputs = [...proposal.terms.map((term) => term.name), ...proposal.independentOf];
  const tests: string[] = [];
  const [first] = proposal.terms;
  if (first !== undefined) {
    const held = proposal.terms.filter((term) => term.name !== first.name).map((term) => term.name);
    const scaling = sayScaling(subject, first, held);
    if (scaling !== null) tests.push(scaling);
  }
  if (proposal.independentOf.length > 0) {
    tests.push(`changing ${proposal.independentOf.join(' or ')} alone changes ${subject}`);
  }
  return conjecture({
    id: `conj.dim:${subject}`,
    claim: `${subject} is ${proposal.text}`,
    generator: 'conj.dim',
    from: inputs,
    falsifier: tests.length === 0 ? null : tests.join(', or if '),
    scope: {
      within: `wherever ${inputs.join(', ')} are the only quantities that matter`,
      outside: 'where some other quantity enters'
    }
  });
}

/** The exponent, said the way a report would print it. Small and shared. */
export const sayExponent = (value: Rational): string => sayRational(value);
