/**
 * `check.counter` — the refuter that decides universals
 * (docs/SCIENCE_OPERATORS.md §2).
 *
 * A universal claim ("every bird can fly") is refuted by one instance, and
 * the instance is worth more than the claim ever was. So this operator walks
 * the class, tests each member it knows, and — when it finds one — retires
 * the conjecture WITH the counterexample attached. The penguin is the result.
 *
 * SILENCE IS NOT A COUNTEREXAMPLE, and this is the distinction the whole
 * file turns on. An instance that has no recorded edge either way has not
 * refuted anything; it has said nothing. Treating a gap in the graph as
 * evidence against a claim would make every conjecture die of the graph's
 * incompleteness rather than of the world's. Only a RECORDED DENIAL — the
 * negation store, which holds evidence-backed Nos rather than absences —
 * counts against it.
 *
 * AND AN INSTANCE THE GENERATOR ALREADY USED IS NOT A TEST. If every member
 * of the class this refuter can reach is one the generalisation was built
 * from, nothing has been tested and the verdict is `unknown`, not
 * `survived`. A refuter that hands back the generator's own witnesses and
 * calls it corroboration is the politest way there is to build a machine
 * that agrees with itself. (`check.independent` in the plan is the same
 * instinct applied to information content; this is the cheap version of it
 * that costs one set difference.)
 */

import { isATypeOf, type DeniedClaim } from '../chain';
import type { Negation, Relation, RelationPredicate } from '../relations';

/** The universal being tested: every member of `klass` <predicate> `object`. */
export interface UniversalClaim {
  klass: string;
  predicate: RelationPredicate;
  object: string;
  /** The instances the generator generalised FROM. Excluded from the test. */
  witnesses?: readonly string[];
}

export type CounterVerdict =
  /** A member of the class is recorded as NOT having the property. Dead. */
  | {
      verdict: 'refuted';
      counterexample: { instance: string; evidence: string };
      supported: readonly string[];
      tested: number;
      detail: string;
    }
  /** Members outside the generator's witnesses were tested and held. */
  | { verdict: 'survived'; supported: readonly string[]; silent: readonly string[]; tested: number; detail: string }
  /** Nothing new could be tested. Not a pass. */
  | { verdict: 'unknown'; supported: readonly string[]; silent: readonly string[]; tested: number; detail: string };

/**
 * Every word the graph knows to be a kind of `klass`, the class itself
 * excluded. Walks `is-a` transitively, so a robin reached through "songbird"
 * counts. Linear in the graph per call — the caller is expected to be asking
 * about one class at a time, not sweeping the whole vocabulary.
 */
export function instancesOf(relations: readonly Relation[], klass: string, denied?: DeniedClaim): string[] {
  const candidates = new Set<string>();
  for (const relation of relations) {
    if (relation.predicate === 'is-a') candidates.add(relation.subject);
  }
  candidates.delete(klass);
  return [...candidates].filter((word) => isATypeOf(relations, word, klass, denied)).sort();
}

/** Does this instance hold the edge directly? (Inheritance is not evidence:
 *  an edge the instance only has BECAUSE of the class cannot test the class.) */
function holdsDirectly(relations: readonly Relation[], subject: string, predicate: string, object: string): boolean {
  return relations.some((relation) => relation.subject === subject && relation.predicate === predicate && relation.object === object);
}

/** The recorded No for this instance, if there is one. */
function denialFor(
  negations: readonly Negation[],
  subject: string,
  predicate: string,
  object: string
): Negation | null {
  return negations.find((no) => no.subject === subject && no.predicate === predicate && no.object === object) ?? null;
}

export function checkCounter(
  relations: readonly Relation[],
  negations: readonly Negation[],
  claim: UniversalClaim,
  denied?: DeniedClaim
): CounterVerdict {
  const witnesses = new Set(claim.witnesses ?? []);
  const instances = instancesOf(relations, claim.klass, denied);
  const supported: string[] = [];
  const silent: string[] = [];

  for (const instance of instances) {
    const no = denialFor(negations, instance, claim.predicate, claim.object);
    if (no !== null) {
      return {
        verdict: 'refuted',
        counterexample: { instance, evidence: no.evidence },
        supported,
        tested: instances.length,
        detail: `${instance} is a ${claim.klass} and does not: ${claim.predicate} ${claim.object} (${no.evidence})`
      };
    }
    if (holdsDirectly(relations, instance, claim.predicate, claim.object)) supported.push(instance);
    else silent.push(instance);
  }

  const fresh = instances.filter((instance) => !witnesses.has(instance));
  if (fresh.length === 0) {
    return {
      verdict: 'unknown',
      supported,
      silent,
      tested: 0,
      detail:
        instances.length === 0
          ? `I know of no ${claim.klass} to test`
          : `every ${claim.klass} I know is one I generalised from, so nothing was tested`
    };
  }
  const freshSupport = fresh.filter((instance) => supported.includes(instance));
  if (freshSupport.length === 0) {
    return {
      verdict: 'unknown',
      supported,
      silent,
      tested: fresh.length,
      detail: `the ${fresh.length} ${claim.klass}${fresh.length === 1 ? '' : 's'} I had not already used ${fresh.length === 1 ? 'says' : 'say'} nothing either way`
    };
  }
  return {
    verdict: 'survived',
    supported,
    silent,
    tested: fresh.length,
    detail: `${freshSupport.length} ${claim.klass}${freshSupport.length === 1 ? '' : 's'} I had not generalised from ${freshSupport.length === 1 ? 'holds' : 'hold'} it: ${freshSupport.join(', ')}`
  };
}
