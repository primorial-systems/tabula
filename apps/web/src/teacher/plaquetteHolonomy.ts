/**
 * PLAQUETTE HOLONOMY CONTRADICTION DETECTOR (Phase 8, Track 8A)
 * (SurfaceOS Open-Core Tier-1 Port, Communication IX — `PlaquetteVortexRegister2D`).
 *
 * `contradictions.ts` (`detectConflicts`) audits pairwise direct and 1..4-hop
 * `is-a` vs. explicit `negations` collisions, but never inspects signed
 * `opposite-of` edges or multi-edge cyclic consistency loops (`holonomy = -1`).
 *
 * Modeling the asserted knowledge graph as a Z_2-signed gauge connection where
 * positive entailment/inheritance links carry sign `+1` and antonym / explicit
 * denial links carry sign `-1`, any closed 2..6-hop plaquette with product `-1`
 * is an objective logical frustration vortex:
 *
 *   1. `taxonomic-antonym` (2..5-cycle):
 *        `A = u_0 -is-a-> ... -is-a-> u_k = B` (`1 <= k <= 4`) closed by
 *        `(A, opposite-of, B)` or `(B, opposite-of, A)`.
 *   2. `subkind-antonym-diamond` (3..5-plaquette):
 *        `X -is-a->+ P` and `X -is-a->+ Q` (`P !== Q`, `X !== P`, `X !== Q`)
 *        closed by `(P, opposite-of, Q)` or `(Q, opposite-of, P)`.
 *   3. `property-antonym-plaquette` (3..5-plaquette):
 *        `X` (directly or via undenied `is-a` ancestors `H_1, H_2`) holds
 *        `(H_1, pred, P)` and `(H_2, pred, Q)` for `pred in {'has-property',
 *        'capable-of', 'made-of'}` while `(P, opposite-of, Q)` holds.
 *   4. `deep-chain-negation` & `causal-antonym-plaquette`:
 *        Transitive `is-a` chains up to 6 hops colliding with `negations`
 *        (catching chains deeper than `ANCESTOR_DEPTH = 4`) or causal forks
 *        `X -causes-> P` & `X -causes-> Q` (or `X ->* H -causes-> P` &
 *        `P -causes-> Q`) closed by `(P, opposite-of, Q)`.
 *
 * Note on mutual `is-a` synonyms (`state <-> condition` in WordNet prose):
 * pure positive `is-a` cycles carry holonomy `(+1)^k = +1` (equivalence SCCs
 * condensed by Tarjan in `DivisorHasseLattice`) and are NEVER flagged as false
 * alarms unless closed by a `-1` antonym or denial link.
 */

import {
  MIN_POSITIVE_STRENGTH,
  detectConflicts,
  verificationQuestionFor,
  type NegativeSide,
  type PositiveSide,
  type SweepConflict
} from './contradictions';
import type { Negation, Relation, RelationPredicate } from './relations';

export interface EdgeTriple {
  subject: string;
  predicate: string;
  object: string;
}

export type PlaquetteVortexKind =
  | 'taxonomic-antonym'
  | 'subkind-antonym-diamond'
  | 'property-antonym-plaquette'
  | 'deep-chain-negation'
  | 'causal-antonym-plaquette';

export interface PlaquetteHolonomyConflict extends SweepConflict {
  vortexKind: PlaquetteVortexKind;
  /** Every positive relation edge traversed around the frustrated `-1` cycle. */
  cycleEdges: EdgeTriple[];
}

const PROPERTY_PLAQUETTE_PREDICATES: readonly RelationPredicate[] = [
  'has-property',
  'capable-of',
  'made-of'
];

const MAX_PLAQUETTE_ISA_DEPTH = 6;

function tripleKey(subject: string, predicate: string, object: string): string {
  return `${subject}\u0000${predicate}\u0000${object}`;
}

function dedupeEdges(edges: readonly EdgeTriple[]): EdgeTriple[] {
  const seen = new Set<string>();
  const out: EdgeTriple[] = [];
  for (const e of edges) {
    const k = tripleKey(e.subject, e.predicate, e.object);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out;
}

/**
 * Detect all signed `-1` plaquette holonomy vortices in `(relations, negations)`.
 * Pure O(|V| · d_max^2) pass with zero false alarms on mutual `is-a` synonyms.
 */
export function detectPlaquetteHolonomyConflicts(
  relations: readonly Relation[],
  negations: readonly Negation[]
): PlaquetteHolonomyConflict[] {
  // Fast topological parity check: a closed loop has frustrated holonomy `-1`
  // ONLY if at least one active `opposite-of` link or explicit `negations`
  // entry exists (pure positive `is-a` cycles carry holonomy `(+1)^k = +1`).
  let hasOpposite = false;
  for (let i = 0; i < relations.length; i += 1) {
    const r = relations[i];
    if (r.predicate === 'opposite-of' && (r.strength ?? 1.0) >= MIN_POSITIVE_STRENGTH) {
      hasOpposite = true;
      break;
    }
  }
  if (!hasOpposite && negations.length === 0) {
    return [];
  }

  // 1. Index active positive edges (`strength >= MIN_POSITIVE_STRENGTH`).
  const activeEdges = new Map<string, Relation>();
  const isAParents = new Map<string, string[]>();
  const bySubject = new Map<string, Relation[]>();
  const oppositeEdges: Relation[] = [];
  const oppositeLookup = new Map<string, Relation>();

  for (const rel of relations) {
    const strength = rel.strength ?? 1.0;
    if (strength < MIN_POSITIVE_STRENGTH) continue;
    if (rel.subject === rel.object && rel.predicate === 'is-a') continue;
    const k = tripleKey(rel.subject, rel.predicate, rel.object);
    const prev = activeEdges.get(k);
    if (prev === undefined || (prev.strength ?? 1) < strength) {
      activeEdges.set(k, rel);
    }
  }

  for (const rel of activeEdges.values()) {
    const list = bySubject.get(rel.subject);
    if (list === undefined) bySubject.set(rel.subject, [rel]);
    else list.push(rel);

    if (rel.predicate === 'is-a') {
      const pList = isAParents.get(rel.subject);
      if (pList === undefined) isAParents.set(rel.subject, [rel.object]);
      else pList.push(rel.object);
    } else if (rel.predicate === 'opposite-of') {
      oppositeEdges.push(rel);
      oppositeLookup.set(`${rel.subject}\u0000${rel.object}`, rel);
      if (!oppositeLookup.has(`${rel.object}\u0000${rel.subject}`)) {
        oppositeLookup.set(`${rel.object}\u0000${rel.subject}`, rel);
      }
    }
  }

  const negationMap = new Map<string, Negation>();
  for (const neg of negations) {
    negationMap.set(tripleKey(neg.subject, neg.predicate, neg.object), neg);
  }
  const isDenied = (s: string, p: string, o: string): boolean => negationMap.has(tripleKey(s, p, o));

  // Shortest positive `is-a` chain `start -> ... -> anc` up to `maxHops`.
  const ancestorPathsCache = new Map<string, Map<string, EdgeTriple[]>>();
  const getAncestorPaths = (start: string): Map<string, EdgeTriple[]> => {
    const cached = ancestorPathsCache.get(start);
    if (cached !== undefined) return cached;
    const paths = new Map<string, EdgeTriple[]>();
    let frontier: Array<{ node: string; edges: EdgeTriple[] }> = [{ node: start, edges: [] }];
    for (let depth = 0; depth < MAX_PLAQUETTE_ISA_DEPTH && frontier.length > 0; depth += 1) {
      const next: Array<{ node: string; edges: EdgeTriple[] }> = [];
      for (const item of frontier) {
        for (const parent of isAParents.get(item.node) ?? []) {
          if (parent === start || paths.has(parent)) continue;
          if (isDenied(item.node, 'is-a', parent)) continue;
          const chain = [...item.edges, { subject: item.node, predicate: 'is-a', object: parent }];
          paths.set(parent, chain);
          next.push({ node: parent, edges: chain });
        }
      }
      frontier = next;
    }
    ancestorPathsCache.set(start, paths);
    return paths;
  };

  const toPositiveSide = (rel: Relation): PositiveSide => ({
    holder: rel.subject,
    origin: rel.origin,
    strength: rel.strength ?? 1.0,
    corroborations: rel.sourceClasses?.length ?? 1,
    source: rel.source
  });

  const results: PlaquetteHolonomyConflict[] = [];
  const seenIds = new Set<string>();
  const pushConflict = (c: PlaquetteHolonomyConflict): void => {
    if (seenIds.has(c.id)) return;
    seenIds.add(c.id);
    results.push(c);
  };

  // ── 1. Taxonomic Antonym Cycles (`A ->+ B` + `A <->opposite-of B`) ────────
  for (const opp of oppositeEdges) {
    const pairs: Array<[string, string]> = [
      [opp.subject, opp.object],
      [opp.object, opp.subject]
    ];
    for (const [sub, anc] of pairs) {
      const chain = getAncestorPaths(sub).get(anc);
      if (chain === undefined || chain.length === 0) continue;
      const firstIsa = activeEdges.get(tripleKey(chain[0].subject, 'is-a', chain[0].object))!;
      const id = `holonomy:taxonomic-antonym:${sub}\u0000${anc}`;
      pushConflict({
        id,
        vortexKind: 'taxonomic-antonym',
        subject: sub,
        predicate: 'is-a',
        object: chain[0].object,
        kind: chain.length === 1 ? 'direct' : 'inheritance',
        direction: chain.length === 1 ? 'direct' : 'inherited',
        positive: toPositiveSide(firstIsa),
        negative: {
          holder: opp.subject,
          origin: 'taught',
          evidence: `${opp.subject} opposite-of ${opp.object}`
        },
        severity: Math.min(1, 0.85 * Math.min(firstIsa.strength ?? 1, opp.strength ?? 1)),
        cycleEdges: dedupeEdges([
          ...chain,
          { subject: opp.subject, predicate: 'opposite-of', object: opp.object }
        ])
      });
    }
  }

  // Only inspect diamond / property / causal antonym plaquettes when at least
  // one `opposite-of` edge exists in the active graph (O(1) skip on clean decks!).
  const allSubjects = [...bySubject.keys()];
  if (oppositeLookup.size > 0) {
    for (const subject of allSubjects) {
      const ancPaths = getAncestorPaths(subject);
      const ancList = [...ancPaths.entries()].filter(([, path]) => path.length <= 4);

      // ── 2. Shared-Subkind Antonym Diamond (`X ->+ P`, `X ->+ Q`, `P opp Q`)
      for (let i = 0; i < ancList.length; i += 1) {
        const [pNode, pChain] = ancList[i];
        for (let j = i + 1; j < ancList.length; j += 1) {
          const [qNode, qChain] = ancList[j];
          const opp = oppositeLookup.get(`${pNode}\u0000${qNode}`);
          if (opp === undefined) continue;
          // Skip if `pNode ->+ qNode` or `qNode ->+ pNode` was already caught by Rule 1.
          if (getAncestorPaths(pNode).has(qNode) || getAncestorPaths(qNode).has(pNode)) continue;
          const [left, right] = pNode < qNode ? [pNode, qNode] : [qNode, pNode];
          const leadEdge = activeEdges.get(tripleKey(pChain[0].subject, 'is-a', pChain[0].object))!;
          pushConflict({
            id: `holonomy:subkind-diamond:${subject}\u0000${left}\u0000${right}`,
            vortexKind: 'subkind-antonym-diamond',
            subject,
            predicate: 'is-a',
            object: pChain[0].object,
            kind: 'inheritance',
            direction: 'inherited',
            positive: toPositiveSide(leadEdge),
            negative: {
              holder: opp.subject,
              origin: 'taught',
              evidence: `${opp.subject} opposite-of ${opp.object}`
            },
            severity: Math.min(1, 0.8 * (leadEdge.strength ?? 1)),
            cycleEdges: dedupeEdges([
              ...pChain,
              ...qChain,
              { subject: opp.subject, predicate: 'opposite-of', object: opp.object }
            ])
          });
        }
      }

      // ── 3. Property-Antonym Plaquette (`X ->* H1 -pred-> P`, `X ->* H2 -pred-> Q`, `P opp Q`)
      const holders: Array<{ holder: string; chain: EdgeTriple[] }> = [
        { holder: subject, chain: [] },
        ...ancList.map(([anc, chain]) => ({ holder: anc, chain }))
      ];

      for (const pred of PROPERTY_PLAQUETTE_PREDICATES) {
        const claims: Array<{ obj: string; rel: Relation; chain: EdgeTriple[] }> = [];
        const seenObj = new Set<string>();
        for (const { holder, chain } of holders) {
          for (const rel of bySubject.get(holder) ?? []) {
            if (rel.predicate !== pred) continue;
            if (seenObj.has(rel.object)) continue;
            if (isDenied(subject, pred, rel.object) || isDenied(holder, pred, rel.object)) continue;
            seenObj.add(rel.object);
            claims.push({ obj: rel.object, rel, chain });
          }
        }
        for (let i = 0; i < claims.length; i += 1) {
          for (let j = i + 1; j < claims.length; j += 1) {
            const c1 = claims[i];
            const c2 = claims[j];
            const opp = oppositeLookup.get(`${c1.obj}\u0000${c2.obj}`);
            if (opp === undefined) continue;
            // Report at the most direct origin (`chain.length === 0` on both, or where the split occurs)
            // Avoid duplicate reporting on every grandchild if a single ancestor ALREADY holds both `c1` and `c2`!
            if (c1.chain.length > 0 && c2.chain.length > 0 && c1.rel.subject === c2.rel.subject) continue;
            const [left, right] = c1.obj < c2.obj ? [c1.obj, c2.obj] : [c2.obj, c1.obj];
            // Pick the less-corroborated or more local claim as the primary positive probe.
            const primary =
              (c1.rel.sourceClasses?.length ?? 1) <= (c2.rel.sourceClasses?.length ?? 1) ? c1 : c2;
            pushConflict({
              id: `holonomy:property-antonym:${subject}\u0000${pred}\u0000${left}\u0000${right}`,
              vortexKind: 'property-antonym-plaquette',
              subject: primary.rel.subject,
              predicate: pred,
              object: primary.obj,
              kind: primary.chain.length === 0 ? 'direct' : 'inheritance',
              direction: primary.chain.length === 0 ? 'direct' : 'inherited',
              positive: toPositiveSide(primary.rel),
              negative: {
                holder: opp.subject,
                origin: 'taught',
                evidence: `${opp.subject} opposite-of ${opp.object}`
              },
              severity: Math.min(1, 0.78 * (primary.rel.strength ?? 1)),
              cycleEdges: dedupeEdges([
                ...c1.chain,
                ...c2.chain,
                { subject: c1.rel.subject, predicate: pred, object: c1.obj },
                { subject: c2.rel.subject, predicate: pred, object: c2.obj },
                { subject: opp.subject, predicate: 'opposite-of', object: opp.object }
              ])
            });
          }
        }
      }

      // ── 4a. Causal-Antonym Plaquette (`X -causes-> P` & `X/P -causes-> Q` + `P opp Q`)
      const directCauses = (bySubject.get(subject) ?? []).filter(
        (r) => r.predicate === 'causes' && !isDenied(subject, 'causes', r.object)
      );
      for (let i = 0; i < directCauses.length; i += 1) {
        const c1 = directCauses[i];
        // Fork: `subject -causes-> P` and `subject -causes-> Q` with `P opp Q`
        for (let j = i + 1; j < directCauses.length; j += 1) {
          const c2 = directCauses[j];
          const opp = oppositeLookup.get(`${c1.object}\u0000${c2.object}`);
          if (opp === undefined) continue;
          const [left, right] = c1.object < c2.object ? [c1.object, c2.object] : [c2.object, c1.object];
          pushConflict({
            id: `holonomy:causal-antonym:${subject}\u0000${left}\u0000${right}`,
            vortexKind: 'causal-antonym-plaquette',
            subject,
            predicate: 'causes',
            object: c1.object,
            kind: 'direct',
            direction: 'direct',
            positive: toPositiveSide(c1),
            negative: {
              holder: opp.subject,
              origin: 'taught',
              evidence: `${opp.subject} opposite-of ${opp.object}`
            },
            severity: Math.min(1, 0.76 * (c1.strength ?? 1)),
            cycleEdges: dedupeEdges([
              { subject, predicate: 'causes', object: c1.object },
              { subject, predicate: 'causes', object: c2.object },
              { subject: opp.subject, predicate: 'opposite-of', object: opp.object }
            ])
          });
        }
        // 2-step causal chain: `subject -causes-> P -causes-> Q` with `subject/P opp Q` or `negation(subject, causes, Q)`
        const step2Causes = (bySubject.get(c1.object) ?? []).filter((r) => r.predicate === 'causes');
        for (const c2 of step2Causes) {
          const opp = oppositeLookup.get(`${c1.object}\u0000${c2.object}`);
          const neg = negationMap.get(tripleKey(subject, 'causes', c2.object));
          if (opp === undefined && neg === undefined) continue;
          const negSide: NegativeSide =
            neg !== undefined
              ? { holder: neg.subject, origin: neg.origin, evidence: neg.evidence }
              : { holder: opp!.subject, origin: 'taught', evidence: `${opp!.subject} opposite-of ${opp!.object}` };
          pushConflict({
            id: `holonomy:causal-chain:${subject}\u0000${c1.object}\u0000${c2.object}`,
            vortexKind: 'causal-antonym-plaquette',
            subject,
            predicate: 'causes',
            object: c1.object,
            kind: 'inheritance',
            direction: 'inherited',
            positive: toPositiveSide(c1),
            negative: negSide,
            severity: Math.min(1, 0.75 * (c1.strength ?? 1)),
            cycleEdges: dedupeEdges([
              { subject, predicate: 'causes', object: c1.object },
              { subject: c1.object, predicate: 'causes', object: c2.object },
              ...(opp !== undefined
                ? [{ subject: opp.subject, predicate: 'opposite-of', object: opp.object }]
                : [])
            ])
          });
        }
      }
    }
  }

  // ── 4b. Deep Transitive `is-a` Negation Cycles (`2..6` hops, including `> 4` hops)
  for (const neg of negations) {
    const ancPaths = getAncestorPaths(neg.subject);
    if (neg.predicate === 'is-a') {
      const chain = ancPaths.get(neg.object);
      if (chain !== undefined && chain.length >= 2) {
        const lastEdge = chain[chain.length - 1];
        const posRel = activeEdges.get(tripleKey(lastEdge.subject, 'is-a', lastEdge.object))!;
        pushConflict({
          id: `holonomy:deep-isa-negation:${neg.subject}\u0000${neg.object}`,
          vortexKind: 'deep-chain-negation',
          subject: neg.subject,
          predicate: 'is-a',
          object: neg.object,
          kind: 'inheritance',
          direction: 'explicit-negative',
          positive: toPositiveSide(posRel),
          negative: { holder: neg.subject, origin: neg.origin, evidence: neg.evidence },
          severity: Math.min(1, 0.72 * (posRel.strength ?? 1)),
          cycleEdges: dedupeEdges(chain)
        });
      }
    } else {
      for (const [anc, chain] of ancPaths) {
        if (chain.length <= 4) continue; // <= 4 hops already covered by detectConflicts!
        const ancRel = activeEdges.get(tripleKey(anc, neg.predicate, neg.object));
        if (ancRel === undefined) continue;
        pushConflict({
          id: `holonomy:deep-prop-negation:${neg.subject}\u0000${neg.predicate}\u0000${neg.object}\u0000${anc}`,
          vortexKind: 'deep-chain-negation',
          subject: neg.subject,
          predicate: neg.predicate,
          object: neg.object,
          kind: 'inheritance',
          direction: 'explicit-negative',
          positive: toPositiveSide(ancRel),
          negative: { holder: neg.subject, origin: neg.origin, evidence: neg.evidence },
          severity: Math.min(1, 0.7 * (ancRel.strength ?? 1)),
          cycleEdges: dedupeEdges([...chain, { subject: anc, predicate: neg.predicate, object: neg.object }])
        });
      }
    }
  }

  return results;
}

/**
 * Unified conflict detector combining pairwise/inheritance `detectConflicts`
 * with signed 3..6-cycle `detectPlaquetteHolonomyConflicts`, deduplicating any
 * multi-hop `is-a` negation already reported by `detectConflicts` so existing
 * pairwise sweep counts stay bit-identical when no new holonomy vortices exist.
 */
export function detectAllConflicts(
  relations: readonly Relation[],
  negations: readonly Negation[]
): Array<SweepConflict | PlaquetteHolonomyConflict> {
  const pairwise = detectConflicts(relations, negations);
  const holonomy = detectPlaquetteHolonomyConflicts(relations, negations);
  if (holonomy.length === 0) return [...pairwise];

  const coveredTriples = new Set<string>(
    pairwise.map((c) => `${c.subject}\u0000${c.predicate}\u0000${c.object}`)
  );
  const combined: Array<SweepConflict | PlaquetteHolonomyConflict> = [...pairwise];
  for (const h of holonomy) {
    if (
      h.vortexKind === 'deep-chain-negation' &&
      coveredTriples.has(`${h.subject}\u0000${h.predicate}\u0000${h.object}`)
    ) {
      continue;
    }
    combined.push(h);
  }
  return combined;
}

/** Format a verification probe question for any plaquette holonomy conflict. */
export function holonomyVerificationQuestion(conflict: SweepConflict): string {
  return verificationQuestionFor(conflict.subject, conflict.predicate, conflict.object);
}
