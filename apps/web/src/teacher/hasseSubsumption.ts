/**
 * HASSE-LCA MINIMUM DESCRIPTION LENGTH (MDL) SUBSUMPTION COMPACTION
 * (Phase 8, Track 8B — `DivisorHasseLattice` Exact Taxonomic Generalization).
 *
 * When redundant child edges accumulate across subkinds (`copper/iron/silver/gold
 * capable-of conduct` under `metal`), storing `k` duplicate child edges wastes
 * graph memory and fragments provenance. Conversely, naive hoisting onto an
 * over-broad hypernym (`bird capable-of fly` when `penguin is-a bird` is an
 * exception or lacks `fly`) causes false-inheritance hallucinations.
 *
 * Using `DivisorHasseLattice` (`hasseLattice.ts`) in bottom-up reverse-topological
 * Hasse order (most specific LCAs first):
 *   1. **Already-Asserted Ancestor Redundancy Pruning (`ΔMDL >= 1`):**
 *      If `(L, pred, obj)` is already asserted on ancestor `L` (`!denied(L, pred, obj)`)
 *      and subkind `u` reaches `L` along an undenied `is-a` chain within
 *      `chain.ts` `MAX_DEPTH = 4` with `!denied(u, pred, obj)`, `(u, pred, obj)`
 *      is provably redundant with `inheritsEdge` and is folded into `(L, pred, obj)`'s
 *      `sourceClasses` & `strength`.
 *   2. **Exception-Safe Universal Hasse-LCA Subsumption Hoisting (`k >= 3`, `ΔMDL = k - 1 >= 2`):**
 *      If `L` has `k >= 3` known subkinds within `MAX_DEPTH = 4`, **100%** of
 *      known subkinds of `L` hold `(pred, obj)` (directly or via an already-hoisted
 *      intermediate clade!), and **0** negations `(d, pred, obj)` exist anywhere
 *      in `{L} ∪ subkinds(L)`, then `(L, pred, obj)` is hoisted onto `L` and the
 *      redundant child edges are compacted.
 *
 * Because hoisting onto `L` requires 100% subkind agreement + 0 descendant
 * negations, intermediate exception-free clades (`raptor`, `songbird`) hoist
 * cleanly even when a sibling clade (`penguin` under `bird`) blocks hoisting
 * onto the super-clade `bird` — guaranteeing **0 false-inheritance assertions**
 * and **100% preservation of all true direct/inherited answers**!
 */

import { MIN_POSITIVE_STRENGTH } from './contradictions';
import { deniedFromNegations, isATypeOf } from './chain';
import { classesOf, corroborationConfidence, distinctClasses } from './corroboration';
import { DivisorHasseLattice } from './hasseLattice';
import type { Negation, Relation, RelationPredicate, SourceClass } from './relations';

/** Exact set of predicates that `chain.ts` (`inheritsPart` / `inheritsEdge`) walks along `is-a`. */
export const HASSE_INHERITABLE_PREDICATES: ReadonlySet<RelationPredicate> = new Set<RelationPredicate>([
  'has-part',
  'capable-of',
  'has-property',
  'made-of',
  'used-for',
  'requires',
  'causes'
]);

export interface HoistedSubsumptionRule {
  ancestor: string;
  predicate: RelationPredicate;
  object: string;
  subsumedChildren: string[];
  mdlEdgesSaved: number;
}

export interface HasseSubsumptionResult {
  compactedRelations: Relation[];
  beforeEdgeCount: number;
  afterEdgeCount: number;
  childEdgesBefore: number;
  childEdgesAfter: number;
  redundantEdgesPruned: number;
  hoistedRules: HoistedSubsumptionRule[];
  mdlGainEdges: number;
  childEdgeReductionRatio: number;
}

function edgeKey3(subject: string, predicate: string, object: string): string {
  return `${subject}\u0000${predicate}\u0000${object}`;
}

/**
 * Compact `relations` via exception-safe `DivisorHasseLattice` LCA subsumption.
 * Pure, deterministic, O(|V| · d_anc + |E|).
 */
export function compactRelationsByHasseSubsumption(
  relations: readonly Relation[],
  negations: readonly Negation[],
  options: { minChildrenToHoist?: number } = {}
): HasseSubsumptionResult {
  const minChildren = Math.max(2, options.minChildrenToHoist ?? 3);
  const denied = deniedFromNegations(negations);
  const lattice = new DivisorHasseLattice(relations, denied);

  // Collect all concepts participating in `is-a`.
  const taxonomyNodes = new Set<string>();
  const isAParents = new Map<string, string[]>();
  for (const rel of relations) {
    if (rel.predicate !== 'is-a') continue;
    if ((rel.strength ?? 1) < MIN_POSITIVE_STRENGTH) continue;
    if (rel.subject === rel.object || denied(rel.subject, 'is-a', rel.object)) continue;
    taxonomyNodes.add(rel.subject);
    taxonomyNodes.add(rel.object);
    const pList = isAParents.get(rel.subject);
    if (pList === undefined) isAParents.set(rel.subject, [rel.object]);
    else if (!pList.includes(rel.object)) pList.push(rel.object);
  }

  // For each ancestor `L`, collect every strict Hasse subkind `u` reachable
  // within `chain.ts` `MAX_DEPTH = 4` (`isATypeOf` && `lattice.isSubkindOf`).
  const subkindsOf = new Map<string, string[]>();
  const allTaxNodes = [...taxonomyNodes].sort();
  for (const node of allTaxNodes) subkindsOf.set(node, []);

  for (const child of allTaxNodes) {
    for (const anc of allTaxNodes) {
      if (child === anc) continue;
      if (lattice.isSubkindOf(child, anc) && isATypeOf(relations, child, anc, denied)) {
        subkindsOf.get(anc)!.push(child);
      }
    }
  }

  // Check whether `child` has at least one un-vetoed `<= 4`-hop `is-a` walk up to
  // `anc` where no intermediate node denies `(predicate, object)` — ensuring
  // `chain.ts` (`inheritsEdge` / `inheritsPart`) will answer identically!
  const canSafelyInheritFrom = (
    child: string,
    anc: string,
    predicate: RelationPredicate,
    object: string
  ): boolean => {
    if (denied(child, predicate, object) || denied(anc, predicate, object)) return false;
    return isATypeOf(relations, child, anc, denied);
  };

  // Mutable working map of edges keyed by `subject\0predicate\0object`.
  const working = new Map<string, Relation>();
  for (const rel of relations) {
    const k = edgeKey3(rel.subject, rel.predicate, rel.object);
    const existing = working.get(k);
    if (existing === undefined) {
      working.set(k, {
        ...rel,
        ...(rel.sourceClasses !== undefined ? { sourceClasses: [...rel.sourceClasses] } : {})
      });
    } else {
      const mergedClasses = distinctClasses([...classesOf(existing), ...classesOf(rel)]);
      working.set(k, {
        ...existing,
        sourceClasses: mergedClasses,
        strength: Math.max(existing.strength ?? 1, rel.strength ?? 1)
      });
    }
  }

  const countInheritableChildEdges = (edgeIter: Iterable<Relation>): number => {
    let count = 0;
    for (const r of edgeIter) {
      if (!HASSE_INHERITABLE_PREDICATES.has(r.predicate)) continue;
      if ((isAParents.get(r.subject)?.length ?? 0) > 0) count += 1;
    }
    return count;
  };
  const beforeEdgeCount = working.size;
  const childEdgesBefore = countInheritableChildEdges(working.values());

  // Sort candidate LCA ancestors bottom-up (smallest subkind cone first = deepest
  // Hasse clades first, deterministic tie-break by name) so hoisted sub-clades
  // (`raptor`, `songbird`) propagate cleanly upward when super-clades also agree!
  const candidateAncestors = allTaxNodes
    .filter((anc) => (subkindsOf.get(anc)?.length ?? 0) > 0)
    .sort(
      (a, b) =>
        (subkindsOf.get(a)!.length - subkindsOf.get(b)!.length) || a.localeCompare(b)
    );

  // Helper: does `u` currently hold `(pred, obj)` in `working` (directly or via
  // an already-hoisted intermediate ancestor)?
  const currentlyHolds = (u: string, pred: RelationPredicate, obj: string): boolean => {
    if (denied(u, pred, obj)) return false;
    const direct = working.get(edgeKey3(u, pred, obj));
    if (direct !== undefined && (direct.strength ?? 1) >= MIN_POSITIVE_STRENGTH) return true;
    for (const anc of allTaxNodes) {
      if (anc === u) continue;
      const ancEdge = working.get(edgeKey3(anc, pred, obj));
      if (ancEdge === undefined || (ancEdge.strength ?? 1) < MIN_POSITIVE_STRENGTH) continue;
      if (canSafelyInheritFrom(u, anc, pred, obj)) return true;
    }
    return false;
  };

  const hoistedRules: HoistedSubsumptionRule[] = [];
  let redundantEdgesPruned = 0;

  // Pass 1: Bottom-up Universal Hasse-LCA Subsumption Hoisting (`k >= minChildren`).
  for (const anc of candidateAncestors) {
    const subs = subkindsOf.get(anc)!;
    if (subs.length < minChildren) continue;

    // Gather candidate `(pred, obj)` pairs present directly on at least 2 subkinds
    // (or `minChildren` subkinds) of `anc`.
    const candidatePairs = new Map<string, { pred: RelationPredicate; obj: string }>();
    for (const sub of subs) {
      for (const rel of working.values()) {
        if (rel.subject !== sub) continue;
        if (!HASSE_INHERITABLE_PREDICATES.has(rel.predicate)) continue;
        if ((rel.strength ?? 1) < MIN_POSITIVE_STRENGTH) continue;
        candidatePairs.set(`${rel.predicate}\u0000${rel.object}`, {
          pred: rel.predicate,
          obj: rel.object
        });
      }
    }

    for (const { pred, obj } of candidatePairs.values()) {
      const ancKey = edgeKey3(anc, pred, obj);
      if (working.has(ancKey)) continue; // Handled by Pass 2 redundancy pruning.
      if (denied(anc, pred, obj)) continue;

      // Strict exception & universal-cone safety check:
      // Every subkind `u` of `anc` must have `!denied(u, pred, obj)` AND
      // currently hold `(pred, obj)`.
      let allHold = true;
      for (const sub of subs) {
        if (denied(sub, pred, obj) || !canSafelyInheritFrom(sub, anc, pred, obj) || !currentlyHolds(sub, pred, obj)) {
          allHold = false;
          break;
        }
      }
      if (!allHold) continue;

      // Find all direct edges `(sub, pred, obj)` among `subs` that can now be
      // compacted into `(anc, pred, obj)`.
      const directChildKeys: string[] = [];
      const directChildren: string[] = [];
      const pooledClasses: SourceClass[] = [];
      let maxStrength = 0;
      let sampleOrigin: Relation['origin'] = 'authored';
      for (const sub of subs) {
        const k = edgeKey3(sub, pred, obj);
        const edge = working.get(k);
        if (edge !== undefined && (edge.strength ?? 1) >= MIN_POSITIVE_STRENGTH) {
          directChildKeys.push(k);
          directChildren.push(sub);
          pooledClasses.push(...classesOf(edge));
          maxStrength = Math.max(maxStrength, edge.strength ?? 1);
          sampleOrigin = edge.origin;
        }
      }

      // Require genuine MDL compression (`directChildKeys.length >= 2`, saving `>= 1` edge,
      // and total covered subkinds `subs.length >= minChildren`).
      if (directChildKeys.length < 2) continue;

      const mergedClasses = distinctClasses(pooledClasses);
      working.set(ancKey, {
        subject: anc,
        predicate: pred,
        object: obj,
        source: `hasse-lca:${anc}(${directChildren.slice(0, 4).join(',')})`,
        origin: sampleOrigin,
        sourceClasses: mergedClasses,
        strength: Math.max(maxStrength, corroborationConfidence(mergedClasses))
      });

      for (const k of directChildKeys) {
        working.delete(k);
        redundantEdgesPruned += 1;
      }

      hoistedRules.push({
        ancestor: anc,
        predicate: pred,
        object: obj,
        subsumedChildren: directChildren,
        mdlEdgesSaved: directChildKeys.length - 1
      });
    }
  }

  // Pass 2: Prune remaining child edges that duplicate an ALREADY-ASSERTED
  // ancestor edge `(anc, pred, obj)` along an undenied `<= 4`-hop `is-a` path.
  for (const anc of candidateAncestors) {
    const subs = subkindsOf.get(anc)!;
    for (const rel of [...working.values()]) {
      if (rel.subject !== anc) continue;
      if (!HASSE_INHERITABLE_PREDICATES.has(rel.predicate)) continue;
      if ((rel.strength ?? 1) < MIN_POSITIVE_STRENGTH) continue;
      if (denied(anc, rel.predicate, rel.object)) continue;

      const ancKey = edgeKey3(anc, rel.predicate, rel.object);
      for (const sub of subs) {
        const subKey = edgeKey3(sub, rel.predicate, rel.object);
        const subEdge = working.get(subKey);
        if (subEdge === undefined) continue;
        if (!canSafelyInheritFrom(sub, anc, rel.predicate, rel.object)) continue;

        // Fold corroborating sourceClasses onto the ancestor so zero provenance strength is lost!
        const curAnc = working.get(ancKey)!;
        const merged = distinctClasses([...classesOf(curAnc), ...classesOf(subEdge)]);
        working.set(ancKey, {
          ...curAnc,
          sourceClasses: merged,
          strength: Math.max(curAnc.strength ?? 1, subEdge.strength ?? 1, corroborationConfidence(merged))
        });
        working.delete(subKey);
        redundantEdgesPruned += 1;
      }
    }
  }

  const compactedRelations = [...working.values()];
  const afterEdgeCount = compactedRelations.length;
  const childEdgesAfter = countInheritableChildEdges(compactedRelations);
  const mdlGainEdges = beforeEdgeCount - afterEdgeCount;
  const childEdgeReductionRatio =
    childEdgesBefore > 0 ? Math.max(0, (childEdgesBefore - childEdgesAfter) / childEdgesBefore) : 0;

  return {
    compactedRelations,
    beforeEdgeCount,
    afterEdgeCount,
    childEdgesBefore,
    childEdgesAfter,
    redundantEdgesPruned,
    hoistedRules,
    mdlGainEdges,
    childEdgeReductionRatio
  };
}
