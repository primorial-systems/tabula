import type { Relation, RelationPredicate } from './relations';
import { DivisorHasseLattice, suppressedReverseIsAEdges } from './hasseLattice';

/**
 * CHAINING — reasoning as a short walk over relational traces.
 *
 * A single operator maps question → answer from one edge; two composable
 * edges give INFERENCE: "does a robin have wings?" is answered by following
 * robin is-a bird, then bird has-part wings. Each step is grounded in a
 * stored relation — no ungrounded intermediate is ever assumed, and when no
 * path exists the observer honestly declines (absence of evidence is never
 * answered as evidence of absence).
 *
 * EXCEPTIONS (P8 propagation): every walk takes an optional `denied` veto —
 * the confirmed-false store as a predicate. A negation on the subject's own
 * claim overrides any inherited positive (penguin is-a bird, bird capable-of
 * fly, but "a penguin cannot fly" wins), and a negated is-a edge is never
 * walked. Taught falsehoods outrank extraction at every hop, not just on
 * the exact question form.
 */

const MAX_DEPTH = 4;

/** A claim veto: true when (subject, predicate, object) is confirmed false. */
export type DeniedClaim = (subject: string, predicate: string, object: string) => boolean;

const NEVER_DENIED: DeniedClaim = () => false;

/** Build a `DeniedClaim` veto from the confirmed-false store. */
export function deniedFromNegations(
  negations: readonly { subject: string; predicate: string; object: string }[]
): DeniedClaim {
  if (negations.length === 0) return NEVER_DENIED;
  const keys = new Set(negations.map((n) => `${n.subject}\u0000${n.predicate}\u0000${n.object}`));
  return (subject, predicate, object) => keys.has(`${subject}\u0000${predicate}\u0000${object}`);
}

/**
 * THE INDEX — built once per relation array and cached by identity. The
 * teacher hands every walk the same cached `relations()` array between
 * graph rebuilds, so the per-subject edge lists and the raw is-a parent map
 * are computed once per rebuild instead of once per call: with a corpus
 * graph of tens of thousands of edges, a single question makes dozens of
 * walks, and scanning the whole array in each was the question's cost.
 * Denials are applied at walk time (they change independently of the graph).
 */
interface RelationIndex {
  bySubject: Map<string, Relation[]>;
  isAParents: Map<string, string[]>;
}
const INDEX_CACHE = new WeakMap<readonly Relation[], RelationIndex>();

function indexOf(relations: readonly Relation[]): RelationIndex {
  let index = INDEX_CACHE.get(relations);
  if (index === undefined) {
    const suppressedReverse = suppressedReverseIsAEdges(relations);
    const bySubject = new Map<string, Relation[]>();
    const isAParents = new Map<string, string[]>();
    for (const relation of relations) {
      if (
        relation.predicate === 'is-a' &&
        suppressedReverse.has(`${relation.subject}\u0000${relation.object}`)
      ) {
        continue;
      }
      const list = bySubject.get(relation.subject);
      if (list === undefined) bySubject.set(relation.subject, [relation]);
      else list.push(relation);
      if (relation.predicate === 'is-a') {
        const parents = isAParents.get(relation.subject);
        if (parents === undefined) isAParents.set(relation.subject, [relation.object]);
        else if (!parents.includes(relation.object)) parents.push(relation.object);
      }
    }
    index = { bySubject, isAParents };
    INDEX_CACHE.set(relations, index);
  }
  return index;
}

/** The undenied is-a parents of a word. */
function parentsOf(index: RelationIndex, word: string, denied: DeniedClaim): string[] {
  const parents = index.isAParents.get(word);
  if (parents === undefined) return [];
  return denied === NEVER_DENIED ? parents : parents.filter((parent) => !denied(word, 'is-a', parent));
}

/** Does the subject hold (predicate, object) directly? */
function holds(index: RelationIndex, subject: string, predicate: string, object: string): boolean {
  const list = index.bySubject.get(subject);
  if (list === undefined) return false;
  for (const relation of list) if (relation.predicate === predicate && relation.object === object) return true;
  return false;
}


/** All is-a ancestors of `subject` (up to MAX_DEPTH), including itself. */
export function ancestors(relations: readonly Relation[], subject: string, denied: DeniedClaim): string[] {
  const index = indexOf(relations);
  const reached = [subject];
  const seen = new Set<string>([subject]);
  for (let depth = 0; depth < MAX_DEPTH; depth += 1) {
    const frontier = reached.slice();
    for (const word of frontier) {
      for (const parent of parentsOf(index, word, denied)) {
        if (!seen.has(parent)) {
          seen.add(parent);
          reached.push(parent);
        }
      }
    }
  }
  return reached;
}

/** Is `subject` (transitively, up to MAX_DEPTH is-a edges) a `target`? */
export function isATypeOf(
  relations: readonly Relation[],
  subject: string,
  target: string,
  denied: DeniedClaim = NEVER_DENIED
): boolean {
  if (denied(subject, 'is-a', target)) return false;
  if (subject === target) return true;
  const index = indexOf(relations);
  const frontier = [subject];
  const seen = new Set<string>([subject]);
  for (let depth = 0; depth < MAX_DEPTH && frontier.length > 0; depth += 1) {
    const next: string[] = [];
    for (const word of frontier) {
      for (const parent of parentsOf(index, word, denied)) {
        if (parent === target) return true;
        if (!seen.has(parent)) {
          seen.add(parent);
          next.push(parent);
        }
      }
    }
    frontier.length = 0;
    // A for-loop, NOT push(...next): a dense conceptnet layer can carry
    // >130k nodes and the spread call hits the JS argument limit —
    // "Maximum call stack size exceeded" from a walk with no recursion.
    for (const node of next) frontier.push(node);
  }
  return false;
}

/** One is-a path from a subject to a target: the nodes walked plus the
 *  product of the edges' strength weights along it (§4.3 path evidence). */
export interface IsAPath {
  /** The nodes along the path, subject first and target last. */
  nodes: string[];
  /** Product of edge strengths along the path (absent strength = 1). */
  strength: number;
}

/** The strongest is-a edge strength for `subject -> object` (absent = 1).
 *  Exported for the §4.3 path-evidence reading (pathEvidence.ts). */
export function isAEdgeStrength(relations: readonly Relation[], subject: string, object: string): number {
  let best = -Infinity;
  for (const relation of indexOf(relations).bySubject.get(subject) ?? []) {
    if (relation.predicate === 'is-a' && relation.object === object) {
      best = Math.max(best, relation.strength ?? 1);
    }
  }
  return Number.isFinite(best) ? best : 1;
}

/**
 * ALL is-a paths from `subject` to `target` (up to MAX_DEPTH edges), each
 * with its product of edge strengths — the candidate distribution §4.3's
 * branching entropy reads (a claim reached by one path vs. many independent
 * routes). `isATypeOf` is the single-path decision; this retains every path
 * the walk visits so a claim's robustness can be measured. Subject ===
 * target (the identity case) yields no edge path; simple paths only (no
 * node revisited) and a denied is-a edge is never walked.
 */
export function isAPaths(
  relations: readonly Relation[],
  subject: string,
  target: string,
  denied: DeniedClaim = NEVER_DENIED
): IsAPath[] {
  if (subject === target) return [];
  const index = indexOf(relations);
  const paths: IsAPath[] = [];
  const stack: Array<{ node: string; nodes: string[]; product: number }> = [
    { node: subject, nodes: [subject], product: 1 }
  ];
  while (stack.length > 0) {
    const { node, nodes, product } = stack.pop()!;
    for (const parent of parentsOf(index, node, denied)) {
      if (nodes.includes(parent)) continue;
      const nextNodes = [...nodes, parent];
      const nextProduct = product * isAEdgeStrength(relations, node, parent);
      if (parent === target) {
        paths.push({ nodes: nextNodes, strength: nextProduct });
      } else if (nextNodes.length - 1 < MAX_DEPTH) {
        stack.push({ node: parent, nodes: nextNodes, product: nextProduct });
      }
    }
  }
  paths.sort(
    (a, b) =>
      a.nodes.length - b.nodes.length ||
      a.nodes.join('\u0000').localeCompare(b.nodes.join('\u0000'))
  );
  return paths;
}

/**
 * Does `subject` have `part` — directly or inherited through its is-a
 * ancestors? Returns the chain via which the part was inherited, or null.
 */
export function inheritsPart(
  relations: readonly Relation[],
  subject: string,
  part: string,
  denied: DeniedClaim = NEVER_DENIED
): { via: string } | null {
  // A subject-level exception overrides any inherited positive.
  if (denied(subject, 'has-part', part)) return null;
  const index = indexOf(relations);
  if (holds(index, subject, 'has-part', part)) {
    return null; // direct — no chain needed
  }
  const frontier = [subject];
  const seen = new Set<string>([subject]);
  for (let depth = 0; depth < MAX_DEPTH && frontier.length > 0; depth += 1) {
    const next: string[] = [];
    for (const word of frontier) {
      for (const parent of parentsOf(index, word, denied)) {
        if (
          !denied(parent, 'has-part', part) &&
          holds(index, parent, 'has-part', part)
        ) {
          return { via: parent };
        }
        if (!seen.has(parent)) {
          seen.add(parent);
          next.push(parent);
        }
      }
    }
    frontier.length = 0;
    // A for-loop, NOT push(...next): a dense conceptnet layer can carry
    // >130k nodes and the spread call hits the JS argument limit —
    // "Maximum call stack size exceeded" from a walk with no recursion.
    for (const node of next) frontier.push(node);
  }
  return null;
}

/**
 * Does `subject` hold `object` under `predicate` — directly or inherited
 * through its is-a ancestors? Returns the ancestor the edge was found on
 * (null = direct). The generic sibling of `inheritsPart`.
 */
export function inheritsEdge(
  relations: readonly Relation[],
  subject: string,
  predicate: string,
  object: string,
  denied: DeniedClaim = NEVER_DENIED
): { via: string } | null {
  // A subject-level exception overrides any inherited positive.
  if (denied(subject, predicate, object)) return null;
  const index = indexOf(relations);
  if (holds(index, subject, predicate, object)) {
    return null; // direct — no chain needed
  }
  for (const ancestor of ancestors(relations, subject, denied)) {
    if (ancestor === subject) continue;
    if (denied(ancestor, predicate, object)) continue;
    if (holds(index, ancestor, predicate, object)) {
      return { via: ancestor };
    }
  }
  return null;
}

/**
 * All objects `subject` holds under `predicate`, direct and inherited
 * (deduplicated). Used by open questions ("what does a bird do?").
 */
export function edgeObjects(
  relations: readonly Relation[],
  subject: string,
  predicate: string,
  denied: DeniedClaim = NEVER_DENIED
): string[] {
  const seen = new Set<string>();
  const objects: string[] = [];
  const index = indexOf(relations);
  for (const ancestor of ancestors(relations, subject, denied)) {
    for (const relation of index.bySubject.get(ancestor) ?? []) {
      if (relation.predicate !== predicate || seen.has(relation.object)) continue;
      // Vetoed at the subject (the exception) or at the ancestor holding the edge.
      if (denied(subject, predicate, relation.object)) continue;
      if (denied(ancestor, predicate, relation.object)) continue;
      seen.add(relation.object);
      objects.push(relation.object);
    }
  }
  return objects;
}

export interface AnalogyGuess {
  subject: string;
  predicate: RelationPredicate;
  object: string;
  analogue: string;
  sharedParent: string;
  jaccard: number;
  supportingEdges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
}

/**
 * TASK 47 — ANALOGY OVER SHARED EDGES.
 *
 * When `subject` has no direct or inherited edge for `(subject, predicate, targetObject)`
 * (or for open `predicate` when `targetObject` is null), look for a peer concept
 * sharing at least one `is-a` parent AND at least 40% Jaccard overlap across
 * `(predicate, object)` pairs (minimum 2 shared pairs, or 1 shared `is-a` parent
 * when `subject` has only 1 known edge and `peer` shares that exact `is-a` parent
 * plus ≥ 2 additional edges — never crossing a confirmed-false denial on either
 * `subject` or `peer`).
 *
 * Never used for `is-a` itself ("a zebu is a cow, cow is an animal" is already
 * exact transitivity; guessing `zebu is-a bird` by analogy would be nonsense).
 */
const HASSE_CACHE = new WeakMap<readonly Relation[], DivisorHasseLattice>();

export function analogyGuess(
  relations: readonly Relation[],
  subject: string,
  predicate: RelationPredicate,
  targetObject: string | null,
  denied: DeniedClaim = NEVER_DENIED
): AnalogyGuess | null {
  if (predicate === 'is-a') return null;
  if (targetObject !== null && denied(subject, predicate, targetObject)) return null;

  const index = indexOf(relations);
  const subjectEdges = (index.bySubject.get(subject) ?? []).filter(
    (r) => !denied(subject, r.predicate, r.object)
  );
  if (subjectEdges.length === 0) return null;

  const subjectParents = subjectEdges.filter((r) => r.predicate === 'is-a').map((r) => r.object);
  if (subjectParents.length === 0) return null;

  const nonIsAKey = (r: { predicate: RelationPredicate; object: string }): string =>
    `${r.predicate}\u0000${r.object}`;
  const subjectSet = new Set(subjectEdges.map(nonIsAKey));
  const subjectNonIsASet = new Set(subjectEdges.filter((r) => r.predicate !== 'is-a').map(nonIsAKey));

  let lazyLattice: DivisorHasseLattice | null = null;
  const getLattice = (): DivisorHasseLattice => {
    if (lazyLattice !== null) return lazyLattice;
    if (denied === NEVER_DENIED) {
      const hit = HASSE_CACHE.get(relations);
      if (hit !== undefined) {
        lazyLattice = hit;
        return hit;
      }
      lazyLattice = new DivisorHasseLattice(relations, denied);
      HASSE_CACHE.set(relations, lazyLattice);
      return lazyLattice;
    }
    lazyLattice = new DivisorHasseLattice(relations, denied);
    return lazyLattice;
  };

  let best: (AnalogyGuess & { rankScore: number }) | null = null;
  for (const [peer, peerRaw] of index.bySubject.entries()) {
    if (peer === subject) continue;
    // Fast O(deg(peer)) target predicate check BEFORE any BigInt LCA or feature-set allocation!
    // Cuts 35,000 peers on ConceptNet down to only the handful of concepts holding `(predicate, targetObject)`!
    const matching = peerRaw.find(
      (r) =>
        r.predicate === predicate &&
        (targetObject === null || r.object === targetObject) &&
        !denied(peer, r.predicate, r.object) &&
        !denied(subject, predicate, r.object)
    );
    if (matching === undefined) continue;

    const peerEdges = peerRaw.filter((r) => !denied(peer, r.predicate, r.object));
    const peerSet = new Set(peerEdges.map(nonIsAKey));
    const peerNonIsASet = new Set(peerEdges.filter((r) => r.predicate !== 'is-a').map(nonIsAKey));
    let intersection = 0;
    for (const k of subjectSet) {
      if (peerSet.has(k)) intersection += 1;
    }
    if (intersection < 2) continue;

    let nonIsAIntersection = 0;
    for (const k of subjectNonIsASet) {
      if (peerNonIsASet.has(k)) nonIsAIntersection += 1;
    }

    const directShared = peerEdges.find((r) => r.predicate === 'is-a' && subjectParents.includes(r.object));
    if (directShared === undefined && nonIsAIntersection < 2) continue;

    const union =
      directShared !== undefined
        ? subjectSet.size + peerSet.size - intersection
        : subjectNonIsASet.size + peerNonIsASet.size - nonIsAIntersection;
    const jaccard =
      union === 0 ? 0 : (directShared !== undefined ? intersection : nonIsAIntersection) / union;
    if (jaccard < 0.4) continue;

    const lattice = getLattice();
    const lcas = directShared !== undefined ? [directShared.object] : lattice.lowestCommonAncestors(subject, peer);
    const sharedAncestor = lcas.find((anc) => anc !== subject && anc !== peer);
    if (sharedAncestor === undefined) continue;

    const subjChain = isAPaths(relations, subject, sharedAncestor, denied)[0]?.nodes ?? null;
    const peerChain = isAPaths(relations, peer, sharedAncestor, denied)[0]?.nodes ?? null;
    if (subjChain === null || peerChain === null) continue;

    const taxSim = lattice.similarity(subject, peer);
    const rankScore = 0.75 * jaccard + 0.25 * taxSim;

    if (
      best === null ||
      rankScore > best.rankScore ||
      (rankScore === best.rankScore && peer < best.analogue)
    ) {
      const supportingEdges: Array<{ subject: string; predicate: RelationPredicate; object: string }> = [];
      for (let i = 0; i + 1 < subjChain.length; i += 1) {
        supportingEdges.push({ subject: subjChain[i], predicate: 'is-a', object: subjChain[i + 1] });
      }
      for (let i = 0; i + 1 < peerChain.length; i += 1) {
        supportingEdges.push({ subject: peerChain[i], predicate: 'is-a', object: peerChain[i + 1] });
      }
      supportingEdges.push({ subject: peer, predicate, object: matching.object });
      best = {
        subject,
        predicate,
        object: matching.object,
        analogue: peer,
        sharedParent: sharedAncestor,
        jaccard,
        supportingEdges,
        rankScore
      };
    }
  }
  if (best === null) return null;
  const { rankScore: _unused, ...cleanGuess } = best;
  return cleanGuess;
}