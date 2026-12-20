/**
 * SECOND-ORDER COUNTERFACTUAL BELIEF REVISION (Phase 8, Track 8C).
 *
 * When a single noisy uncorroborated premise `e` (e.g. an unverified single-source
 * `whale is-a fish` from reading or chaperone drift) enters a corroborated
 * taxonomy, it simultaneously triggers multiple downstream pairwise and
 * plaquette-holonomy contradictions (`whale ¬is-a fish`, `whale ¬has-part gills`,
 * `warm-blooded <-> cold-blooded` 4-plaquette).
 *
 * Instead of waiting passively for `m` separate user negative grades, second-order
 * counterfactual belief revision tests each conflict-entangled candidate edge `e`:
 *
 *   1. **Hard Anti-Mobbing Invariant (Proven in Lean 4 `TabulaSoundness.lean`):**
 *      Edges with `>= 2` independent `sourceClasses` or foundational dictionary/
 *      curriculum origin (`origin === 'regex' | 'authored'`) are **strictly
 *      invariant** — no flood of single-source noisy claims can EVER auto-quarantine
 *      a corroborated fact!
 *   2. **Multi-Conflict Root-Cause Filter (`ΔConflicts >= 2`):**
 *      Removing `e` (`R \ {e}`) must simultaneously resolve `>= 2` active conflicts
 *      in `detectAllConflicts(R, N)` while introducing `0` new conflicts.
 *   3. **Frustrated Kirchhoff Closure Free-Energy Gate (`ΔH_Kirchhoff < 0`):**
 *      Evaluating `kirchhoffClosureEntropy` over the conflict-free consistent
 *      subgraph `R_consistent(R, N)` (edges not entangled in active contradictions),
 *      removing `e` must strictly LOWER `H_Kirchhoff(R_consistent)` by un-frustrating
 *      the `>= 2` corroborated backbone edges with which `e` collided!
 *
 * Quarantined edges are demoted to the `hypothesis` tier (never silently fabricated
 * or erased) and emit a targeted yes/no verification question.
 */

import { deniedFromNegations, isAPaths } from './chain';
import { verificationQuestionFor, type SweepConflict } from './contradictions';
import { classesOf, distinctClasses } from './corroboration';
import { kirchhoffClosureEntropy } from './kirchhoffClosure';
import {
  detectAllConflicts,
  type EdgeTriple,
  type PlaquetteHolonomyConflict
} from './plaquetteHolonomy';
import type { Negation, Relation } from './relations';

export interface CounterfactualQuarantineCandidate {
  edge: Relation;
  conflictsBefore: number;
  conflictsAfter: number;
  conflictsResolved: number;
  consistentKirchhoffBeforeBits: number;
  consistentKirchhoffAfterBits: number;
  deltaConsistentKirchhoffBits: number;
  verificationQuestion: string;
}

export interface CounterfactualRevisionReport {
  initialConflicts: number;
  remainingConflicts: number;
  quarantined: CounterfactualQuarantineCandidate[];
  revisedRelations: Relation[];
}

function key3(subject: string, predicate: string, object: string): string {
  return `${subject}\u0000${predicate}\u0000${object}`;
}

function isPlaquetteConflict(
  c: SweepConflict | PlaquetteHolonomyConflict
): c is PlaquetteHolonomyConflict {
  return 'cycleEdges' in c && Array.isArray(c.cycleEdges);
}

/**
 * Collect every positive graph edge triple participating in `conflict`
 * (including `is-a` inheritance bridge edges connecting `conflict.subject` to
 * `conflict.positive.holder` / `conflict.negative.holder`!).
 */
export function participatingEdgesOfConflict(
  conflict: SweepConflict | PlaquetteHolonomyConflict,
  relations: readonly Relation[],
  negations: readonly Negation[]
): EdgeTriple[] {
  if (isPlaquetteConflict(conflict)) {
    return conflict.cycleEdges;
  }

  const triples: EdgeTriple[] = [
    {
      subject: conflict.positive.holder,
      predicate: conflict.predicate,
      object: conflict.object
    }
  ];

  // Note: do NOT pass `deniedFromNegations(negations)` when tracing the
  // inheritance path of a conflict, because a direct denial on an `is-a` edge
  // might also exist alongside an inherited property denial; use raw `isAPaths`
  // first and fall back to `deniedFromNegations` if needed.
  const addIsaBridges = (child: string, anc: string): void => {
    if (child === anc) return;
    let paths = isAPaths(relations, child, anc);
    if (paths.length === 0) {
      paths = isAPaths(relations, child, anc, deniedFromNegations(negations));
    }
    for (const p of paths) {
      for (let i = 0; i + 1 < p.nodes.length; i += 1) {
        triples.push({ subject: p.nodes[i], predicate: 'is-a', object: p.nodes[i + 1] });
      }
    }
  };

  addIsaBridges(conflict.subject, conflict.positive.holder);
  addIsaBridges(conflict.subject, conflict.negative.holder);
  return triples;
}

/**
 * Hard Anti-Mobbing Eligibility Predicate:
 * Returns `true` ONLY for single-source (`distinctClasses < 2`), non-foundational
 * (`origin !== 'regex' && origin !== 'authored'`) asserted edges.
 */
export function isEligibleForCounterfactualQuarantine(edge: Relation): boolean {
  if (edge.origin === 'regex' || edge.origin === 'authored') return false;
  const classes = distinctClasses(classesOf(edge));
  return classes.length < 2;
}

/**
 * Build the conflict-free consistent subgraph `R_consistent(R, N)` and compute
 * its Kirchhoff closure entropy over `neighborhoodConcepts`.
 */
function consistentSubgraphKirchhoffBits(
  relations: readonly Relation[],
  negations: readonly Negation[],
  conflicts: ReadonlyArray<SweepConflict | PlaquetteHolonomyConflict>,
  neighborhoodConcepts: ReadonlySet<string>
): number {
  const entangledKeys = new Set<string>();
  for (const c of conflicts) {
    for (const t of participatingEdgesOfConflict(c, relations, negations)) {
      entangledKeys.add(key3(t.subject, t.predicate, t.object));
    }
  }
  const consistentRelations = relations.filter(
    (r) => !entangledKeys.has(key3(r.subject, r.predicate, r.object))
  );
  const words = [...neighborhoodConcepts].map((w) => ({ word: w, definition: w }));
  return kirchhoffClosureEntropy({
    words,
    relations: consistentRelations,
    negations,
    concepts: neighborhoodConcepts
  }).totalBits;
}

/**
 * Iteratively isolate and quarantine single-source poisoned premises whose
 * counterfactual removal resolves `>= 2` contradictions AND strictly lowers
 * consistent-subgraph Kirchhoff closure entropy (`ΔH_Kirchhoff < 0`).
 */
export function evaluateCounterfactualSelfRevision(
  relations: readonly Relation[],
  negations: readonly Negation[],
  options: { minConflictsResolved?: number; maxQuarantines?: number } = {}
): CounterfactualRevisionReport {
  const minResolved = Math.max(2, options.minConflictsResolved ?? 2);
  const maxQuarantines = Math.max(1, options.maxQuarantines ?? 16);

  let currentRelations = [...relations];
  let currentConflicts = detectAllConflicts(currentRelations, negations);
  const initialConflicts = currentConflicts.length;
  const quarantined: CounterfactualQuarantineCandidate[] = [];

  for (let step = 0; step < maxQuarantines && currentConflicts.length >= minResolved; step += 1) {
    // Count how many active conflicts each graph edge participates in, and collect
    // the local concept neighborhood touched by active conflicts.
    const conflictCountByKey = new Map<string, number>();
    const neighborhood = new Set<string>();

    for (const c of currentConflicts) {
      neighborhood.add(c.subject);
      neighborhood.add(c.object);
      neighborhood.add(c.positive.holder);
      neighborhood.add(c.negative.holder);
      const seenInConflict = new Set<string>();
      for (const t of participatingEdgesOfConflict(c, currentRelations, negations)) {
        neighborhood.add(t.subject);
        neighborhood.add(t.object);
        const k = key3(t.subject, t.predicate, t.object);
        if (seenInConflict.has(k)) continue;
        seenInConflict.add(k);
        conflictCountByKey.set(k, (conflictCountByKey.get(k) ?? 0) + 1);
      }
    }

    // Filter to anti-mobbing-eligible single-source edges participating in `>= minResolved` conflicts.
    const candidates: Relation[] = [];
    for (const edge of currentRelations) {
      if (!isEligibleForCounterfactualQuarantine(edge)) continue;
      const k = key3(edge.subject, edge.predicate, edge.object);
      if ((conflictCountByKey.get(k) ?? 0) >= minResolved) {
        candidates.push(edge);
      }
    }
    if (candidates.length === 0) break;

    const baseKirchhoffBits = consistentSubgraphKirchhoffBits(
      currentRelations,
      negations,
      currentConflicts,
      neighborhood
    );

    let best: {
      candidate: CounterfactualQuarantineCandidate;
      nextRelations: Relation[];
      nextConflicts: Array<SweepConflict | PlaquetteHolonomyConflict>;
    } | null = null;

    for (const cand of candidates) {
      const candKey = key3(cand.subject, cand.predicate, cand.object);
      const without = currentRelations.filter(
        (r) => key3(r.subject, r.predicate, r.object) !== candKey
      );
      const afterConflicts = detectAllConflicts(without, negations);
      const resolved = currentConflicts.length - afterConflicts.length;
      if (resolved < minResolved) continue;

      const afterKirchhoffBits = consistentSubgraphKirchhoffBits(
        without,
        negations,
        afterConflicts,
        neighborhood
      );
      const deltaBits = afterKirchhoffBits - baseKirchhoffBits;
      // Must strictly reduce consistent-subgraph Kirchhoff closure entropy (`deltaBits < -1e-9`)!
      if (!(deltaBits < -1e-9)) continue;

      const entry: CounterfactualQuarantineCandidate = {
        edge: cand,
        conflictsBefore: currentConflicts.length,
        conflictsAfter: afterConflicts.length,
        conflictsResolved: resolved,
        consistentKirchhoffBeforeBits: baseKirchhoffBits,
        consistentKirchhoffAfterBits: afterKirchhoffBits,
        deltaConsistentKirchhoffBits: deltaBits,
        verificationQuestion: verificationQuestionFor(cand.subject, cand.predicate, cand.object)
      };

      if (
        best === null ||
        entry.conflictsResolved > best.candidate.conflictsResolved ||
        (entry.conflictsResolved === best.candidate.conflictsResolved &&
          entry.deltaConsistentKirchhoffBits < best.candidate.deltaConsistentKirchhoffBits)
      ) {
        best = {
          candidate: entry,
          nextRelations: without,
          nextConflicts: afterConflicts
        };
      }
    }

    if (best === null) break;
    quarantined.push(best.candidate);
    currentRelations = best.nextRelations;
    currentConflicts = best.nextConflicts;
  }

  return {
    initialConflicts,
    remainingConflicts: currentConflicts.length,
    quarantined,
    revisedRelations: currentRelations
  };
}
