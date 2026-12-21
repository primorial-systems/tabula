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

import { type DeniedClaim } from '../chain';
import type { Negation, Relation, RelationPredicate } from '../relations';

const MAX_ISA_DEPTH = 4;

interface CounterRelationIndex {
  isAChildren: Map<string, string[]>;
  directEdges: Set<string>;
}

const COUNTER_INDEX_CACHE = new WeakMap<readonly Relation[], CounterRelationIndex>();

function counterIndexOf(relations: readonly Relation[]): CounterRelationIndex {
  let index = COUNTER_INDEX_CACHE.get(relations);
  if (index === undefined) {
    const isAChildren = new Map<string, string[]>();
    const directEdges = new Set<string>();
    for (const r of relations) {
      directEdges.add(`${r.subject}\u0000${r.predicate}\u0000${r.object}`);
      if (r.predicate === 'is-a') {
        const list = isAChildren.get(r.object);
        if (list === undefined) isAChildren.set(r.object, [r.subject]);
        else if (!list.includes(r.subject)) list.push(r.subject);
      }
    }
    index = { isAChildren, directEdges };
    COUNTER_INDEX_CACHE.set(relations, index);
  }
  return index;
}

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
 * excluded. Walks reverse `is-a` edges up to `MAX_ISA_DEPTH` (4 hops, matching
 * `isATypeOf`), so a robin reached through "songbird" counts while avoiding an
 * O(|V| * |E|) scan across 100k+ ConceptNet edges.
 */
export function instancesOf(relations: readonly Relation[], klass: string, denied?: DeniedClaim): string[] {
  const { isAChildren } = counterIndexOf(relations);
  const frontier = [klass];
  const visited = new Set<string>([klass]);
  const result: string[] = [];

  for (let depth = 0; depth < MAX_ISA_DEPTH && frontier.length > 0; depth += 1) {
    const next: string[] = [];
    for (const parent of frontier) {
      const children = isAChildren.get(parent);
      if (children === undefined) continue;
      for (const child of children) {
        if (denied !== undefined && denied(child, 'is-a', parent)) continue;
        if (!visited.has(child)) {
          visited.add(child);
          next.push(child);
          if (denied === undefined || !denied(child, 'is-a', klass)) {
            result.push(child);
          }
        }
      }
    }
    frontier.length = 0;
    for (const node of next) frontier.push(node);
  }

  return result.sort();
}

export function checkCounter(
  relations: readonly Relation[],
  negations: readonly Negation[],
  claim: UniversalClaim,
  denied?: DeniedClaim
): CounterVerdict {
  const { directEdges } = counterIndexOf(relations);
  const witnesses = new Set(claim.witnesses ?? []);
  const instances = instancesOf(relations, claim.klass, denied);
  const supported: string[] = [];
  const silent: string[] = [];

  const denialsBySubject = new Map<string, Negation>();
  for (const no of negations) {
    if (no.predicate === claim.predicate && no.object === claim.object && !denialsBySubject.has(no.subject)) {
      denialsBySubject.set(no.subject, no);
    }
  }

  for (const instance of instances) {
    const no = denialsBySubject.get(instance);
    if (no !== null && no !== undefined) {
      return {
        verdict: 'refuted',
        counterexample: { instance, evidence: no.evidence },
        supported,
        tested: instances.length,
        detail: `${instance} is a ${claim.klass} and does not: ${claim.predicate} ${claim.object} (${no.evidence})`
      };
    }
    if (directEdges.has(`${instance}\u0000${claim.predicate}\u0000${claim.object}`)) supported.push(instance);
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
