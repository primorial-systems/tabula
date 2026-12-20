/**
 * `check.derive` and `conj.explain` — the sharpest refuter and the deepest
 * generator (docs/SCIENCE_OPERATORS.md §1 and §2).
 *
 * They are one file because they are one question asked in two directions.
 * `check.derive` asks "does this already follow?"; `conj.explain` asks "what
 * would have to be true for it to follow?". Abduction is the second one, and
 * it is the operator that most looks like science — which is exactly why the
 * plan says build it LAST, with every other refuter available as a filter.
 *
 * `check.derive` IS THE SHARPEST REFUTER THERE IS, because when it succeeds
 * the conjecture was never a conjecture: it is a result, with a trace. A
 * system that goes on hedging about something it can derive is not being
 * careful, it is being wrong about its own knowledge. So this runs before
 * any abduction is attempted.
 *
 * `conj.explain` adds the SMALLEST premise that makes the observation
 * derivable — smallest in bits, which is the MDL argument the rest of the
 * system already uses for induced rules. Two filters do the work that makes
 * it more than guessing:
 *
 *   - THE PREMISE MUST NOT BREAK WHAT ALREADY WORKED. Every observation the
 *     caller passes as `regressions` must still derive with the premise in
 *     place. A premise that explains the new case by quietly changing an old
 *     one has explained nothing.
 *   - THE ALTERNATIVES ARE COUNTED AND REPORTED. Abduction's standing
 *     weakness is that several premises usually explain the same
 *     observation; a system that reports the first one as though it were the
 *     answer is doing rhetoric. The conjecture carries the number of rivals,
 *     and when there are any, it says so in its own scope.
 *
 * WHAT IS HONESTLY NOT SOLVED HERE: where the candidate premises come from.
 * They are supplied. Generating the space of plausible premises from the
 * deck's own symbols is a separate problem — a large one — and inventing a
 * weak version of it inside this operator would hide the fact that it is
 * unsolved. What this file does is the part that is decidable: given
 * candidates, pick the smallest one that works and does not break anything.
 */

import { reduce } from '../rules/engine';
import { equals, prettyTerm, termBits, type Term } from '../rules/terms';
import { RuleStore, type RewriteRule } from '../rules/types';
import { conjecture, type Conjecture } from './conjecture';

/** Something the observer has seen: this term should come out as that one. */
export interface Observation {
  name: string;
  goal: Term;
  expected: Term;
}

export interface ExplainOptions {
  fuel?: number;
  /** How many premises may be assumed at once. One, by default. */
  maxPremises?: number;
  /** What must still derive afterwards. The guard that makes this honest. */
  regressions?: readonly Observation[];
}

const DEFAULT_FUEL = 200_000;

/** Does `observation` derive from these rules? The reduction, or null. */
function derives(rules: readonly RewriteRule[], observation: Observation, fuel: number): { ruleIds: string[] } | null {
  const store = new RuleStore([...rules]);
  const { outcome, ruleIds } = reduce(store, observation.goal, { fuel });
  if (outcome.status === 'exhausted') return null;
  return equals(outcome.term, observation.expected) ? { ruleIds } : null;
}

export type DeriveVerdict =
  /** It follows. It was never a conjecture — promote it, with the trace. */
  | { verdict: 'derived'; ruleIds: readonly string[]; note: string }
  | { verdict: 'not-derivable'; reason: string };

/**
 * `check.derive` — can this be PROVED from the decks as they stand?
 */
export function checkDerive(rules: readonly RewriteRule[], observation: Observation, options: ExplainOptions = {}): DeriveVerdict {
  const hit = derives(rules, observation, options.fuel ?? DEFAULT_FUEL);
  if (hit === null) return { verdict: 'not-derivable', reason: `${observation.name} does not follow from the rules I have` };
  return {
    verdict: 'derived',
    ruleIds: hit.ruleIds,
    note: `${observation.name} follows from ${hit.ruleIds.length} rule${hit.ruleIds.length === 1 ? '' : 's'} I already have — it is a result, not a conjecture`
  };
}

/** The size of a premise set, in bits. The MDL score, and the tie-break. */
const bitsOf = (premises: readonly RewriteRule[]): number =>
  premises.reduce((total, rule) => total + (rule.bits > 0 ? rule.bits : termBits(rule.lhs) + termBits(rule.rhs)), 0);

export type Explanation =
  /** No premise needed: `check.derive` already had it. */
  | { verdict: 'already-derivable'; ruleIds: readonly string[] }
  | {
      verdict: 'explained';
      premises: readonly RewriteRule[];
      bits: number;
      /** How many OTHER premise sets explain it just as well. */
      alternatives: number;
      claim: Conjecture;
    }
  | { verdict: 'none'; reason: string };

/** Every subset of the candidates up to `size`, smallest sets first. */
function subsetsUpTo<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  const walk = (start: number, current: T[]): void => {
    if (current.length > 0) out.push([...current]);
    if (current.length === size) return;
    for (let index = start; index < items.length; index += 1) {
      current.push(items[index]);
      walk(index + 1, current);
      current.pop();
    }
  };
  walk(0, []);
  return out.sort((left, right) => left.length - right.length);
}

/** How a premise reads to a person. */
const sayPremise = (rule: RewriteRule): string => `${prettyTerm(rule.lhs)} becomes ${prettyTerm(rule.rhs)}`;

/**
 * `conj.explain` — what would I have to believe for this to follow?
 */
export function conjExplain(
  rules: readonly RewriteRule[],
  observation: Observation,
  candidates: readonly RewriteRule[],
  options: ExplainOptions = {}
): Explanation {
  const fuel = options.fuel ?? DEFAULT_FUEL;
  const already = derives(rules, observation, fuel);
  if (already !== null) return { verdict: 'already-derivable', ruleIds: already.ruleIds };
  if (candidates.length === 0) return { verdict: 'none', reason: 'I was offered no premises to consider' };

  const regressions = options.regressions ?? [];
  const working: Array<{ premises: RewriteRule[]; bits: number }> = [];
  for (const premises of subsetsUpTo([...candidates], Math.max(1, options.maxPremises ?? 1))) {
    const augmented = [...premises, ...rules];
    if (derives(augmented, observation, fuel) === null) continue;
    // The filter that turns a guess into a candidate explanation: assuming
    // it must not quietly change anything that already worked.
    if (regressions.some((kept) => derives(augmented, kept, fuel) === null)) continue;
    working.push({ premises, bits: bitsOf(premises) });
  }
  if (working.length === 0) {
    return { verdict: 'none', reason: 'no premise I was offered makes it follow without breaking something that already did' };
  }

  working.sort((left, right) => left.bits - right.bits || left.premises.length - right.premises.length);
  const [best, ...rivals] = working;
  const text = best.premises.map(sayPremise).join(', and ');
  const claim = conjecture({
    id: `conj.explain:${observation.name}`,
    claim: `${observation.name} follows if ${text}`,
    generator: 'conj.explain',
    from: [observation.name, ...regressions.map((kept) => kept.name)],
    falsifier: `${text} — and something it predicts elsewhere turns out to be false`,
    scope: {
      within: `as the smallest assumption that accounts for ${observation.name}`,
      outside:
        rivals.length === 0
          ? 'as the only possible explanation — I only checked the premises I was given'
          : `as the only explanation: ${rivals.length} other assumption${rivals.length === 1 ? '' : 's'} I was given account${rivals.length === 1 ? 's' : ''} for it just as well`
    }
  });
  return { verdict: 'explained', premises: best.premises, bits: best.bits, alternatives: rivals.length, claim };
}
