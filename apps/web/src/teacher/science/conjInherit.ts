/**
 * `conj.inherit` — universal generalisation, and the first genuinely
 * inductive claim the observer makes (docs/SCIENCE_OPERATORS.md §1).
 *
 * Every known X that is-a Y has property P ⊢ every Y has P. It is the
 * oldest move in inductive reasoning and the one with the most famous
 * counterexample, which is exactly why the plan pairs it with
 * `check.counter` and why the two landed together: a generalisation over a
 * noisy graph, spoken flatly, is a fluent nonsense machine.
 *
 * WHAT IT REFUSES TO PROPOSE, and each refusal is the interesting part:
 *
 *   - A property fewer than `minWitnesses` instances hold. Two robins are
 *     not a pattern. The default is three, and it is a knob rather than a
 *     truth.
 *   - A property the class itself is RECORDED as not having. That is a flat
 *     contradiction rather than a risky generalisation. (A stand-in until
 *     `check.contradict` lands; that operator owns this properly.)
 *   - A property the class already holds directly. That is not a discovery,
 *     it is a restatement of a premise — the cheap half of the plan's
 *     `check.independent`.
 *   - `is-a` itself. "Every bird is an animal" through this route would be
 *     transitive closure wearing a generalisation's clothes, and
 *     `conj.transitive` owns that.
 *
 * AND IT ONLY COUNTS DIRECT EDGES AS WITNESSES. If a robin has the property
 * only by inheriting it from "bird", then using the robin to generalise
 * about birds is a circle. The witnesses have to hold the edge in their own
 * right.
 *
 * THE HONEST WARNING FROM THE PLAN STILL STANDS: over a commonsense graph
 * this operator will produce a great deal of confident junk. That is not an
 * argument for weakening it — it is the argument for the refuter running in
 * the same breath, which is what `proposeInherited` does.
 */

import type { DeniedClaim } from '../chain';
import { predicateVerb, type Negation, type Relation, type RelationPredicate } from '../relations';
import { checkCounter, instancesOf, type CounterVerdict } from './checkCounter';
import { conjecture, recordAttempt, type Conjecture } from './conjecture';

/** How a claim reads when it fails: "a bird that cannot fly". */
export function negatedVerb(predicate: RelationPredicate, object: string): string {
  switch (predicate) {
    case 'is-a':
      return `is not ${/^[aeiou]/i.test(object) ? 'an' : 'a'}`;
    case 'has-part':
      return 'does not have';
    case 'located-in':
      return 'is not located in';
    case 'made-of':
      return 'is not made of';
    case 'has-property':
      return 'is not';
    case 'capable-of':
      return 'cannot';
    case 'used-for':
      return 'is not used for';
    case 'causes':
      return 'does not cause';
    case 'opposite-of':
      return 'is not the opposite of';
    case 'requires':
      return 'does not require';
    case 'depends-on':
      return 'does not depend on';
    case 'defined-as':
      return 'is not defined as';
    case 'measured-in':
      return 'is not measured in';
    case 'symbol-for':
      return 'is not the symbol for';
    case 'special-case-of':
      return 'is not a special case of';
  }
}

export interface InheritOptions {
  /** How many instances must hold the property before it is a pattern. */
  minWitnesses?: number;
  /** Denials the graph walk must respect. */
  denied?: DeniedClaim;
}

export interface InheritProposal {
  claim: Conjecture;
  klass: string;
  predicate: RelationPredicate;
  object: string;
  /** The instances that hold the edge directly. */
  witnesses: readonly string[];
  /** Known members of the class that do not hold it — not counterexamples. */
  silent: readonly string[];
}

const DEFAULT_MIN_WITNESSES = 3;

/**
 * Every generalisation about `klass` the graph currently supports, strongest
 * first (most witnesses, then fewest silent members). Proposals only — none
 * of them has been tested yet; `proposeInherited` is the version that runs
 * the refuter before handing anything back.
 */
export function conjInherit(
  relations: readonly Relation[],
  negations: readonly Negation[],
  klass: string,
  options: InheritOptions = {}
): InheritProposal[] {
  const minWitnesses = options.minWitnesses ?? DEFAULT_MIN_WITNESSES;
  const instances = instancesOf(relations, klass, options.denied);
  if (instances.length === 0) return [];
  const members = new Set(instances);

  /** (predicate, object) → the instances holding it in their own right. */
  const holders = new Map<string, { predicate: RelationPredicate; object: string; witnesses: string[] }>();
  for (const relation of relations) {
    if (!members.has(relation.subject)) continue;
    if (relation.predicate === 'is-a') continue;
    const key = `${relation.predicate}\u0000${relation.object}`;
    const entry = holders.get(key) ?? { predicate: relation.predicate, object: relation.object, witnesses: [] };
    if (!entry.witnesses.includes(relation.subject)) entry.witnesses.push(relation.subject);
    holders.set(key, entry);
  }

  const denies = (subject: string, predicate: string, object: string): boolean =>
    negations.some((no) => no.subject === subject && no.predicate === predicate && no.object === object);

  const proposals: InheritProposal[] = [];
  for (const entry of holders.values()) {
    if (entry.witnesses.length < minWitnesses) continue;
    // The class already says it: a restatement, not a discovery.
    if (relations.some((r) => r.subject === klass && r.predicate === entry.predicate && r.object === entry.object)) continue;
    // A flat contradiction of the class itself is not a generalisation.
    if (denies(klass, entry.predicate, entry.object)) continue;
    // NOTE what is deliberately NOT checked here: whether some MEMBER is
    // recorded as an exception. That is `check.counter`'s decision, and
    // making it here would mean the penguin silently prevents the claim
    // instead of killing it — and a claim that was never made cannot be
    // kept with its counterexample, which is the record worth having.

    const witnesses = [...entry.witnesses].sort();
    const silent = instances.filter((instance) => !witnesses.includes(instance));
    const verb = predicateVerb(entry.predicate, entry.object);
    const claim = conjecture({
      id: `conj.inherit:${klass}:${entry.predicate}:${entry.object}`,
      claim: `every ${klass} ${verb} ${entry.object}`,
      generator: 'conj.inherit',
      from: witnesses,
      falsifier: `I find a ${klass} that ${negatedVerb(entry.predicate, entry.object)} ${entry.object}`,
      scope: {
        within: `about every ${klass}, not only the ${witnesses.length} I have seen`,
        outside: null
      }
    });
    proposals.push({ claim, klass, predicate: entry.predicate, object: entry.object, witnesses, silent });
  }

  return proposals.sort((left, right) => right.witnesses.length - left.witnesses.length || left.silent.length - right.silent.length);
}

/**
 * The generator and its refuter in one call, because the plan's governing
 * rule is that they are never apart. Each proposal comes back having already
 * been run against `check.counter`, so its status is `supported`, `refuted`
 * (with the counterexample kept) or still `open` — never an untested claim
 * dressed as a finding.
 */
export function proposeInherited(
  relations: readonly Relation[],
  negations: readonly Negation[],
  klass: string,
  options: InheritOptions = {}
): Array<InheritProposal & { verdict: CounterVerdict }> {
  return conjInherit(relations, negations, klass, options).map((proposal) => {
    const verdict = checkCounter(
      relations,
      negations,
      { klass: proposal.klass, predicate: proposal.predicate, object: proposal.object, witnesses: proposal.witnesses },
      options.denied
    );
    return {
      ...proposal,
      verdict,
      claim: recordAttempt(proposal.claim, {
        operator: 'check.counter',
        verdict: verdict.verdict === 'refuted' ? 'refuted' : verdict.verdict === 'survived' ? 'survived' : 'unknown',
        detail: verdict.detail
      })
    };
  });
}
