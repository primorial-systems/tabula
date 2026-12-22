/**
 * PEARLIAN `do`-CALCULUS CAUSAL & COUNTERFACTUAL INTERVENTION ENGINE (Phase 18B).
 *
 * Goes beyond single-hop `(subject, 'causes', object)` lookup to provide:
 *   1. Multi-clause natural-language causal & inhibitor teaching (`causes`,
 *      `leads to`, `triggers`, `results in`, `prevents`, `blocks`, `inhibits`),
 *      persisted as verifiable memory traces (`kind: 'taught-causal'`);
 *   2. Multi-hop cycle-safe transitive causal chain derivation (`A -> ... -> B`)
 *      with explicit parallel-pathway enumeration;
 *   3. Forward consequence cones (`"What happens if A occurs?"`) and backward
 *      root-cause + upstream-prevention analysis (`"How can B be prevented?"`);
 *   4. Counterfactual graph-mutilation interventions `do(¬M)` and active
 *      inhibitor interventions `do(Use(I))` (`"If M is prevented, will A still
 *      cause B?"`, `"If floodgates are used, will heavy rain cause bridge
 *      closure?"`), distinguishing total causal severance from survival via
 *      unblocked redundant parallel causal pathways.
 */

import { isContentWord, tokenizeText } from './context';
import { stemProceduralToken } from './proceduralMemory';
import type { Negation, Relation, RelationPredicate } from './relations';

export interface CausalEdgeRecord {
  readonly kind: 'causes' | 'prevents';
  readonly source: string;
  readonly target: string;
  readonly sentence: string;
}

export interface TaughtCausalBatch {
  readonly edges: readonly CausalEdgeRecord[];
  readonly sentence: string;
}

export interface CausalQueryResult {
  readonly concept: string;
  readonly response: string;
  readonly traceIds: readonly string[];
  readonly citedGraphEdges: ReadonlyArray<{
    readonly subject: string;
    readonly predicate: RelationPredicate;
    readonly object: string;
  }>;
  readonly abstained: boolean;
}

interface IndexedCausalEdge {
  readonly kind: 'causes' | 'prevents';
  readonly source: string;
  readonly target: string;
  readonly traceId: string | null;
  readonly graphEdge: { subject: string; predicate: RelationPredicate; object: string } | null;
}

interface CausalGraphIndex {
  readonly nodes: Set<string>;
  readonly stemKeyToNode: Map<string, string>;
  readonly causesOut: Map<string, IndexedCausalEdge[]>;
  readonly causesIn: Map<string, IndexedCausalEdge[]>;
  readonly preventsOut: Map<string, IndexedCausalEdge[]>;
  readonly preventsIn: Map<string, IndexedCausalEdge[]>;
  readonly hasTaughtCausalTraces: boolean;
}

const NODE_WRAPPER_LEADING_RE =
  /^(?:(?:a|an|the|any|some|heavy\s+or\s+light)?\s*(?=(?:a|an|the)\b)(?:a|an|the)\s+|(?:using|activating|deploying|applying|installing|opening|closing)\s+(?=[a-z]))/i;

const LEADING_ARTICLE_RE = /^(?:a|an|the)\s+/i;
const TRAILING_EVENT_VERB_RE =
  /\s+(?:from\s+(?:happening|occurring|taking\s+place)|happens|happen|happening|occurs|occur|occurring|takes\s+place|is\s+used|are\s+used|is\s+active|are\s+active|is\s+deployed|are\s+deployed)$/i;

export function canonicalCausalNode(raw: string): string {
  let s = raw
    .trim()
    .toLowerCase()
    .replace(/^[,\s;:"'()-]+|[.!?,;:"'()\s-]+$/g, '')
    .replace(/\s+/g, ' ');
  s = s.replace(NODE_WRAPPER_LEADING_RE, '').replace(LEADING_ARTICLE_RE, '');
  s = s.replace(TRAILING_EVENT_VERB_RE, '').replace(LEADING_ARTICLE_RE, '').trim();
  return s;
}

function nodeStemSignature(phrase: string): string {
  const stems = tokenizeText(phrase)
    .filter((t) => isContentWord(t) || t.length >= 3)
    .map(stemProceduralToken)
    .filter((st) => st.length >= 2);
  return stems.join(' ');
}

const NON_CAUSAL_SUBJECT_BLACKLIST = new Set([
  'what', 'which', 'who', 'why', 'how', 'when', 'where', 'if', 'whether', 'does', 'do', 'can', 'will', 'would'
]);

function isValidCausalNodePhrase(node: string): boolean {
  if (node.length < 2 || node.length > 56) return false;
  if (/\d/.test(node)) return false;
  if (/\b(?:because|although|unless|therefore|however|whether)\b/.test(node)) return false;
  const toks = tokenizeText(node);
  if (toks.length === 0 || toks.length > 6) return false;
  if (NON_CAUSAL_SUBJECT_BLACKLIST.has(toks[0])) return false;
  return toks.some((t) => isContentWord(t) && t.length >= 3);
}

/**
 * Parse single- or multi-sentence causal & prevention declarations:
 *   - "Heavy rain causes river flooding. River flooding causes bridge closure. Floodgates prevent river flooding."
 *   - "A power surge triggers transformer trip, and surge arresters block power surge."
 */
export function parseTaughtCausalBatch(rawUtterance: string): TaughtCausalBatch | null {
  const trimmed = rawUtterance.trim();
  if (trimmed.length === 0 || /\?\s*$/.test(trimmed)) return null;
  if (/^(?:to\s+[^:]+:|if\s+|when\s+|what\s+|why\s+|how\s+|does\s+|do\s+|can\s+|will\s+)/i.test(trimmed)) {
    return null;
  }
  // Avoid math/numeric word problems:
  if (/\d/.test(trimmed)) return null;

  // Split multi-sentence or `;` / `, and` causal declarations:
  const rawClauses = trimmed
    .split(/(?:[.!;]+(?:\s+|$)|,\s+and\s+(?=[a-z]+\s+(?:[a-z]+\s+){0,3}(?:causes?|leads?\s+to|triggers?|results?\s+in|prevents?|blocks?|inhibits?)\b))/i)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

  if (rawClauses.length === 0) return null;

  const edges: CausalEdgeRecord[] = [];
  for (const clause of rawClauses) {
    // Reject negated declarations ("rain does not cause drought") so the negation parser handles them:
    if (/\b(?:not|never|cannot|can't|doesn't|don't)\b/i.test(clause)) return null;

    const prevMatch = clause.match(
      /^(.+?)\s+(?:prevents?|blocks?|inhibits?|stops?)\s+(.+)$/i
    );
    if (prevMatch !== null) {
      const source = canonicalCausalNode(prevMatch[1]);
      const target = canonicalCausalNode(prevMatch[2]);
      if (!isValidCausalNodePhrase(source) || !isValidCausalNodePhrase(target) || source === target) {
        return null;
      }
      edges.push({ kind: 'prevents', source, target, sentence: clause });
      continue;
    }

    const causeMatch = clause.match(
      /^(.+?)\s+(?:causes?|leads?\s+to|triggers?|results?\s+in|brings?\s+about)\s+(.+)$/i
    );
    if (causeMatch !== null) {
      const source = canonicalCausalNode(causeMatch[1]);
      const target = canonicalCausalNode(causeMatch[2]);
      if (!isValidCausalNodePhrase(source) || !isValidCausalNodePhrase(target) || source === target) {
        return null;
      }
      edges.push({ kind: 'causes', source, target, sentence: clause });
      continue;
    }

    // Every clause in a causal teaching batch must parse cleanly as causal/prevention:
    return null;
  }

  if (edges.length === 0) return null;

  // Preserve single-clause 1-word-to-1-word `causes` compatibility ONLY? No — storing a `taught-causal`
  // trace ALSO syncs single-word `causes` edges into `relations()` in `TeacherAgent.teachCausalBatch`,
  // so both single-word operators and multi-hop counterfactuals see it!
  return { edges, sentence: trimmed };
}

const CAUSES_RELATIONS_CACHE = new WeakMap<readonly Relation[], Relation[]>();

function cachedCausesRelations(relations: readonly Relation[]): readonly Relation[] {
  let cached = CAUSES_RELATIONS_CACHE.get(relations);
  if (cached === undefined) {
    cached = relations.filter((r) => r.predicate === 'causes');
    CAUSES_RELATIONS_CACHE.set(relations, cached);
  }
  return cached;
}

function buildCausalGraphIndex(
  traces: ReadonlyArray<{ id: string; metadata?: Record<string, unknown> }>,
  relations: readonly Relation[],
  negations: readonly Negation[]
): CausalGraphIndex {
  const nodes = new Set<string>();
  const stemKeyToNode = new Map<string, string>();
  const causesOut = new Map<string, IndexedCausalEdge[]>();
  const causesIn = new Map<string, IndexedCausalEdge[]>();
  const preventsOut = new Map<string, IndexedCausalEdge[]>();
  const preventsIn = new Map<string, IndexedCausalEdge[]>();
  const seenEdgeKeys = new Set<string>();
  const deniedCauses = new Set(
    negations
      .filter((n) => n.predicate === 'causes')
      .map((n) => `${n.subject.toLowerCase()}\u0000${n.object.toLowerCase()}`)
  );

  const registerNode = (n: string): string => {
    const sig = nodeStemSignature(n);
    const existing = sig.length > 0 ? stemKeyToNode.get(sig) : undefined;
    if (existing !== undefined) return existing;
    nodes.add(n);
    if (sig.length > 0) stemKeyToNode.set(sig, n);
    return n;
  };

  const addEdge = (edge: IndexedCausalEdge): void => {
    const src = registerNode(edge.source);
    const dst = registerNode(edge.target);
    if (src === dst) return;
    if (edge.kind === 'causes' && deniedCauses.has(`${src}\u0000${dst}`)) return;
    const dedupKey = `${edge.kind}\u0000${src}\u0000${dst}`;
    if (seenEdgeKeys.has(dedupKey)) return;
    seenEdgeKeys.add(dedupKey);
    const normalized: IndexedCausalEdge = { ...edge, source: src, target: dst };
    if (edge.kind === 'causes') {
      const o = causesOut.get(src) ?? [];
      o.push(normalized);
      causesOut.set(src, o);
      const i = causesIn.get(dst) ?? [];
      i.push(normalized);
      causesIn.set(dst, i);
    } else {
      const o = preventsOut.get(src) ?? [];
      o.push(normalized);
      preventsOut.set(src, o);
      const i = preventsIn.get(dst) ?? [];
      i.push(normalized);
      preventsIn.set(dst, i);
    }
  };

  let hasTaughtCausalTraces = false;
  for (const tr of traces) {
    const meta = tr.metadata;
    if (meta?.kind !== 'taught-causal' || !Array.isArray(meta.edges)) continue;
    hasTaughtCausalTraces = true;
    for (const raw of meta.edges) {
      if (
        raw !== null &&
        typeof raw === 'object' &&
        ((raw as CausalEdgeRecord).kind === 'causes' || (raw as CausalEdgeRecord).kind === 'prevents') &&
        typeof (raw as CausalEdgeRecord).source === 'string' &&
        typeof (raw as CausalEdgeRecord).target === 'string'
      ) {
        const rec = raw as CausalEdgeRecord;
        addEdge({
          kind: rec.kind,
          source: canonicalCausalNode(rec.source),
          target: canonicalCausalNode(rec.target),
          traceId: tr.id,
          graphEdge: null
        });
      }
    }
  }

  for (const rel of cachedCausesRelations(relations)) {
    addEdge({
      kind: 'causes',
      source: rel.subject.toLowerCase(),
      target: rel.object.toLowerCase(),
      traceId: null,
      graphEdge: { subject: rel.subject, predicate: 'causes', object: rel.object }
    });
  }

  return { nodes, stemKeyToNode, causesOut, causesIn, preventsOut, preventsIn, hasTaughtCausalTraces };
}

function resolveGraphNode(index: CausalGraphIndex, rawPhrase: string): string | null {
  const canon = canonicalCausalNode(rawPhrase);
  if (canon.length === 0) return null;
  if (index.nodes.has(canon)) return canon;
  const sig = nodeStemSignature(canon);
  if (sig.length === 0) return null;
  const exactStem = index.stemKeyToNode.get(sig);
  if (exactStem !== undefined) return exactStem;

  // Subset token match only over taught multi-word causal nodes (e.g. "flooding" -> "river flooding" when unambiguous):
  const queryStems = sig.split(' ').filter(Boolean);
  if (queryStems.length === 0) return null;
  let bestNode: string | null = null;
  let bestScore = 0;
  let tied = false;
  for (const [nodeSig, nodeName] of index.stemKeyToNode) {
    const nStems = nodeSig.split(' ').filter(Boolean);
    if (nStems.length < 2 && queryStems.length < 2) continue;
    const overlap = queryStems.filter((qs) => nStems.includes(qs)).length;
    if (overlap === 0) continue;
    const score = overlap / Math.max(queryStems.length, nStems.length);
    if (score >= 0.5) {
      if (score > bestScore + 1e-9) {
        bestScore = score;
        bestNode = nodeName;
        tied = false;
      } else if (Math.abs(score - bestScore) <= 1e-9 && bestNode !== nodeName) {
        tied = true;
      }
    }
  }
  return tied ? null : bestNode;
}

interface CausalPath {
  readonly nodes: readonly string[];
  readonly edges: readonly IndexedCausalEdge[];
}

function findAllCausalPaths(
  index: CausalGraphIndex,
  start: string,
  goal: string,
  blockedNodes: ReadonlySet<string>,
  maxHops = 6
): CausalPath[] {
  if (blockedNodes.has(start) || blockedNodes.has(goal)) return [];
  const results: CausalPath[] = [];
  const dfs = (cur: string, visited: Set<string>, pathNodes: string[], pathEdges: IndexedCausalEdge[]): void => {
    if (results.length >= 12) return;
    if (pathEdges.length > maxHops) return;
    if (cur === goal && pathEdges.length > 0) {
      results.push({ nodes: [...pathNodes], edges: [...pathEdges] });
      return;
    }
    if (pathEdges.length === maxHops) return;
    for (const e of index.causesOut.get(cur) ?? []) {
      if (blockedNodes.has(e.target) || visited.has(e.target)) continue;
      visited.add(e.target);
      pathNodes.push(e.target);
      pathEdges.push(e);
      dfs(e.target, visited, pathNodes, pathEdges);
      pathEdges.pop();
      pathNodes.pop();
      visited.delete(e.target);
    }
  };
  dfs(start, new Set([start]), [start], []);
  results.sort((a, b) => a.edges.length - b.edges.length);
  return results;
}

function collectProvenance(edges: readonly IndexedCausalEdge[]): {
  traceIds: string[];
  citedGraphEdges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
} {
  const traceSet = new Set<string>();
  const graphMap = new Map<string, { subject: string; predicate: RelationPredicate; object: string }>();
  for (const e of edges) {
    if (e.traceId !== null) traceSet.add(e.traceId);
    else if (e.graphEdge !== null) {
      graphMap.set(`${e.graphEdge.subject}\u0000${e.graphEdge.predicate}\u0000${e.graphEdge.object}`, e.graphEdge);
    }
  }
  return { traceIds: [...traceSet], citedGraphEdges: [...graphMap.values()] };
}

function formatPathArrow(path: CausalPath): string {
  return path.nodes.join(' -> ');
}

/**
 * Evaluate multi-hop causal, prevention, forward-effect, and Pearlian `do(¬M)` / `do(Use(I))`
 * counterfactual queries against stored `taught-causal` traces + `causes` relations.
 */
export function evaluateCausalQuery(
  rawUtterance: string,
  traces: ReadonlyArray<{ id: string; metadata?: Record<string, unknown> }>,
  relationsOrThunk: readonly Relation[] | (() => readonly Relation[]),
  negations: readonly Negation[]
): CausalQueryResult | null {
  const getRelations = (): readonly Relation[] =>
    typeof relationsOrThunk === 'function' ? relationsOrThunk() : relationsOrThunk;
  const trimmed = rawUtterance.trim().replace(/[?!.]+$/, '').trim();
  if (trimmed.length === 0) return null;

  // ── 1. Counterfactual & Intervention Queries (`do(¬M)` / `do(Use(I))`) ─────
  //   - "If river flooding is prevented, will heavy rain still cause bridge closure?"
  //   - "If floodgates are used, will heavy rain cause bridge closure?"
  //   - "Without river flooding, can heavy rain still cause bridge closure?"
  //   - "What if river flooding does not happen — will heavy rain cause bridge closure?"
  const cfPassive =
    trimmed.match(
      /^(?:what\s+if\s+|if\s+)(.+?)\s+(?:is|are|were|was)\s+(?:prevented|blocked|stopped|avoided|eliminated|inhibited)\s*(?:,|—|-|\s+then\s+)\s*(?:will|would|can|could|does|do)\s+(.+?)\s+(?:still\s+)?(?:cause|lead\s+to|trigger|result\s+in)\s+(.+)$/i
    ) ??
    trimmed.match(
      /^(?:what\s+if\s+|if\s+)(.+?)\s+(?:does\s+not|doesn't|do\s+not|don't|did\s+not|didn't|never)\s+(?:happen|occur|take\s+place)\s*(?:,|—|-|\s+then\s+)\s*(?:will|would|can|could|does|do)\s+(.+?)\s+(?:still\s+)?(?:cause|lead\s+to|trigger|result\s+in)\s+(.+)$/i
    ) ??
    trimmed.match(
      /^without\s+(.+?)\s*,\s*(?:will|would|can|could|does|do)\s+(.+?)\s+(?:still\s+)?(?:cause|lead\s+to|trigger|result\s+in)\s+(.+)$/i
    );

  const cfActiveInhibitor =
    cfPassive === null
      ? trimmed.match(
          /^(?:what\s+if\s+|if\s+)(.+?)\s+(?:is|are|were)\s+(?:used|active|activated|deployed|applied|installed|in\s+place)\s*(?:,|—|-|\s+then\s+)\s*(?:will|would|can|could|does|do)\s+(.+?)\s+(?:still\s+)?(?:cause|lead\s+to|trigger|result\s+in)\s+(.+)$/i
        ) ??
        trimmed.match(
          /^with\s+(.+?)\s*(?:in\s+place|active|used)?\s*,\s*(?:will|would|can|could|does|do)\s+(.+?)\s+(?:still\s+)?(?:cause|lead\s+to|trigger|result\s+in)\s+(.+)$/i
        )
      : null;

  if (cfPassive !== null || cfActiveInhibitor !== null) {
    const index = buildCausalGraphIndex(traces, getRelations(), negations);
    const isInhibitorMode = cfActiveInhibitor !== null;
    const match = (cfPassive ?? cfActiveInhibitor)!;
    const rawIntervention = match[1];
    const rawSource = match[2];
    const rawTarget = match[3];

    const srcNode = resolveGraphNode(index, rawSource);
    const dstNode = resolveGraphNode(index, rawTarget);
    if (srcNode === null || dstNode === null) {
      return {
        concept: canonicalCausalNode(rawSource),
        response: `I do not have enough causal knowledge linking ${canonicalCausalNode(rawSource)} and ${canonicalCausalNode(rawTarget)} yet — could you teach me the causal chain first?`,
        traceIds: [],
        citedGraphEdges: [],
        abstained: true
      };
    }

    const baselinePaths = findAllCausalPaths(index, srcNode, dstNode, new Set());
    if (baselinePaths.length === 0) {
      return {
        concept: srcNode,
        response: `I do not know of a causal path from ${srcNode} to ${dstNode} even without intervention — could you teach me how they connect?`,
        traceIds: [],
        citedGraphEdges: [],
        abstained: true
      };
    }

    // Resolve one or multiple (`A and B`) intervened nodes or active inhibitors:
    const interventionParts = rawIntervention
      .split(/\s+and\s+|,\s*/i)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    const blockedNodes = new Set<string>();
    const usedPreventsEdges: IndexedCausalEdge[] = [];
    const interventionDescriptions: string[] = [];

    for (const part of interventionParts) {
      const node = resolveGraphNode(index, part);
      if (node === null) continue;
      const preventedTargets = index.preventsOut.get(node) ?? [];
      if (isInhibitorMode && preventedTargets.length > 0) {
        for (const pe of preventedTargets) {
          blockedNodes.add(pe.target);
          usedPreventsEdges.push(pe);
        }
        interventionDescriptions.push(
          `${node} (which prevents ${preventedTargets.map((p) => p.target).join(' and ')})`
        );
      } else if (!isInhibitorMode) {
        blockedNodes.add(node);
        interventionDescriptions.push(`preventing ${node}`);
      } else if (preventedTargets.length === 0) {
        // Active "with X" where X is not a known preventer: leave blockedNodes untouched
        interventionDescriptions.push(node);
      }
    }

    const survivingPaths = findAllCausalPaths(index, srcNode, dstNode, blockedNodes);
    const allCitedEdges: IndexedCausalEdge[] = [
      ...baselinePaths.flatMap((p) => p.edges),
      ...usedPreventsEdges
    ];
    const prov = collectProvenance(allCitedEdges);
    const actionLabel =
      interventionDescriptions.length > 0
        ? interventionDescriptions.join(' and ')
        : canonicalCausalNode(rawIntervention);

    if (survivingPaths.length === 0) {
      const severedSummary = baselinePaths.map(formatPathArrow).join('; ');
      return {
        concept: srcNode,
        response: `No — ${actionLabel} blocks every known causal path from ${srcNode} to ${dstNode} (severed: ${severedSummary}).`,
        traceIds: prov.traceIds,
        citedGraphEdges: prov.citedGraphEdges,
        abstained: false
      };
    }

    if (survivingPaths.length < baselinePaths.length) {
      const survivingKeys = new Set(survivingPaths.map(formatPathArrow));
      const severed = baselinePaths.filter((p) => !survivingKeys.has(formatPathArrow(p)));
      return {
        concept: srcNode,
        response: `Yes — although ${actionLabel} severs ${severed.map(formatPathArrow).join('; ')}, ${srcNode} can still cause ${dstNode} via an unblocked parallel path (${formatPathArrow(survivingPaths[0])}).`,
        traceIds: prov.traceIds,
        citedGraphEdges: prov.citedGraphEdges,
        abstained: false
      };
    }

    return {
      concept: srcNode,
      response: `Yes — ${actionLabel} does not block the causal path from ${srcNode} to ${dstNode} (${formatPathArrow(survivingPaths[0])}).`,
      traceIds: prov.traceIds,
      citedGraphEdges: prov.citedGraphEdges,
      abstained: false
    };
  }

  // ── 2. Prevention / Mitigation Queries (`"How can B be prevented?"` / `"What prevents B?"`) ──
  const howPrevent =
    trimmed.match(/^how\s+(?:can|could|do\s+we|to)\s+(?:prevent|block|stop|avoid)\s+(.+)$/i) ??
    trimmed.match(/^how\s+(?:can|could)\s+(.+?)\s+be\s+(?:prevented|blocked|stopped|avoided)$/i) ??
    trimmed.match(/^what\s+(?:can\s+)?(?:prevents?|blocks?|inhibits?|stops?)\s+(.+)$/i);

  if (howPrevent !== null) {
    const index = buildCausalGraphIndex(traces, getRelations(), negations);
    const targetNode = resolveGraphNode(index, howPrevent[1]);
    if (targetNode === null) return null;

    // Direct preventers + upstream preventers along causal ancestors of `targetNode`:
    const ancestorPathsEdges: IndexedCausalEdge[] = [];
    const upstreamAncestors = new Set<string>([targetNode]);
    const queue = [targetNode];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const inEdge of index.causesIn.get(cur) ?? []) {
        ancestorPathsEdges.push(inEdge);
        if (!upstreamAncestors.has(inEdge.source)) {
          upstreamAncestors.add(inEdge.source);
          queue.push(inEdge.source);
        }
      }
    }

    const relevantPreventers: IndexedCausalEdge[] = [];
    for (const anc of upstreamAncestors) {
      for (const pe of index.preventsIn.get(anc) ?? []) {
        relevantPreventers.push(pe);
      }
    }

    if (relevantPreventers.length === 0) {
      return {
        concept: targetNode,
        response: `I do not know any taught inhibitor that prevents ${targetNode} yet — could you teach me what prevents it?`,
        traceIds: [],
        citedGraphEdges: [],
        abstained: true
      };
    }

    // Check root sources (ancestors with 0 incoming causal edges) to report whether an inhibitor blocks ALL branches or leaves unguarded parallel branches:
    const rootCauses = [...upstreamAncestors].filter(
      (n) => n !== targetNode && (index.causesIn.get(n)?.length ?? 0) === 0
    );
    const allBlockedTargets = new Set(relevantPreventers.map((pe) => pe.target));
    const unguardedRoots = rootCauses.filter(
      (root) => findAllCausalPaths(index, root, targetNode, allBlockedTargets).length > 0
    );

    const directList = relevantPreventers.filter((pe) => pe.target === targetNode);
    const upstreamList = relevantPreventers.filter((pe) => pe.target !== targetNode);
    const parts: string[] = [];
    if (directList.length > 0) {
      parts.push(`directly by ${directList.map((pe) => pe.source).join(' or ')}`);
    }
    if (upstreamList.length > 0) {
      parts.push(
        `upstream by ${upstreamList.map((pe) => `${pe.source} (which prevents ${pe.target})`).join(', ')}`
      );
    }

    let response = `${targetNode.charAt(0).toUpperCase() + targetNode.slice(1)} can be prevented ${parts.join(' and ')}.`;
    if (unguardedRoots.length > 0) {
      const leakPath = findAllCausalPaths(index, unguardedRoots[0], targetNode, allBlockedTargets)[0];
      if (leakPath !== undefined) {
        response += ` Note: an unblocked parallel causal path still exists via ${formatPathArrow(leakPath)}.`;
      }
    }
    const prov = collectProvenance([...relevantPreventers, ...ancestorPathsEdges]);
    return {
      concept: targetNode,
      response,
      traceIds: prov.traceIds,
      citedGraphEdges: prov.citedGraphEdges,
      abstained: false
    };
  }

  // ── 3. Closed Transitive Causal Query (`"Does A cause B?"` / `"Can A lead to B?"`) ──
  const closedCause = trimmed.match(
    /^(?:does|do|can|could|will|would)\s+(.+?)\s+(?:cause|lead\s+to|trigger|result\s+in|bring\s+about)\s+(.+)$/i
  );
  if (closedCause !== null) {
    const rawA = closedCause[1];
    const rawB = closedCause[2];
    const index = buildCausalGraphIndex(traces, getRelations(), negations);
    const srcNode = resolveGraphNode(index, rawA);
    const dstNode = resolveGraphNode(index, rawB);

    // If neither is a multi-word / taught-causal node and there is at most a 1-hop graph edge,
    // let standard `applyOperator` handle bare 1-hop deck queries unless we have a >=2-hop chain or prevention edge!
    if (srcNode === null || dstNode === null) return null;

    const directPrevents = (index.preventsOut.get(srcNode) ?? []).find((e) => e.target === dstNode);
    if (directPrevents !== undefined) {
      const prov = collectProvenance([directPrevents]);
      return {
        concept: srcNode,
        response: `No — ${srcNode} prevents ${dstNode} rather than causing it.`,
        traceIds: prov.traceIds,
        citedGraphEdges: prov.citedGraphEdges,
        abstained: false
      };
    }

    const paths = findAllCausalPaths(index, srcNode, dstNode, new Set());
    if (paths.length === 0) {
      if (!index.hasTaughtCausalTraces) return null;
      return {
        concept: srcNode,
        response: `I do not have a causal path showing that ${srcNode} causes ${dstNode} — could you teach me if they are connected?`,
        traceIds: [],
        citedGraphEdges: [],
        abstained: true
      };
    }

    const shortest = paths[0];
    // Defer 1-hop purely-graph single-word edges to `applyOperator` so existing 1-hop operator tests stay identical:
    if (
      shortest.edges.length === 1 &&
      shortest.edges[0].traceId === null &&
      !srcNode.includes(' ') &&
      !dstNode.includes(' ')
    ) {
      return null;
    }

    const prov = collectProvenance(paths.flatMap((p) => p.edges));
    if (shortest.edges.length === 1) {
      return {
        concept: srcNode,
        response: `Yes — ${srcNode} directly causes ${dstNode}.`,
        traceIds: prov.traceIds,
        citedGraphEdges: prov.citedGraphEdges,
        abstained: false
      };
    }
    const parallelNote =
      paths.length > 1 ? `; parallel path: ${formatPathArrow(paths[1])}` : '';
    return {
      concept: srcNode,
      response: `Yes — ${srcNode} causes ${dstNode} (${formatPathArrow(shortest)}${parallelNote}).`,
      traceIds: prov.traceIds,
      citedGraphEdges: prov.citedGraphEdges,
      abstained: false
    };
  }

  // ── 4. Forward Consequence Cone (`"What happens if A occurs?"` / `"What does A lead to?"`) ──
  const forwardMatch =
    trimmed.match(/^what\s+happens\s+(?:if|when)\s+(.+?)(?:\s+(?:happens|occurs|takes\s+place))?$/i) ??
    trimmed.match(/^what\s+(?:are\s+the\s+(?:effects|consequences)\s+of|does)\s+(.+?)(?:\s+(?:cause|lead\s+to|trigger))?$/i);

  if (forwardMatch !== null) {
    const rawA = forwardMatch[1];
    // If it was `what does X <other-verb>` where other-verb wasn't cause/lead to/trigger, skip:
    if (/^what\s+does\b/i.test(trimmed) && !/\b(?:cause|lead\s+to|trigger)$/i.test(trimmed)) {
      return null;
    }
    const index = buildCausalGraphIndex(traces, getRelations(), negations);
    if (!index.hasTaughtCausalTraces) return null;
    const srcNode = resolveGraphNode(index, rawA);
    if (srcNode === null) return null;
    const directOut = index.causesOut.get(srcNode) ?? [];
    if (directOut.length === 0) return null;

    // Defer 1-hop non-trace single-word `"what does rain cause"` to `applyOperator`:
    if (
      /^what\s+does\b/i.test(trimmed) &&
      directOut.every((e) => e.traceId === null && (index.causesOut.get(e.target)?.length ?? 0) === 0)
    ) {
      return null;
    }

    const collectedEdges: IndexedCausalEdge[] = [];
    const chains: string[] = [];
    const seenTargets = new Set<string>([srcNode]);
    const walkChains = (cur: string, chain: string[], depth: number): void => {
      const outs = (index.causesOut.get(cur) ?? []).filter((e) => !seenTargets.has(e.target));
      if (outs.length === 0 || depth >= 5) {
        if (chain.length >= 2) chains.push(chain.join(' -> '));
        return;
      }
      for (const e of outs) {
        collectedEdges.push(e);
        seenTargets.add(e.target);
        walkChains(e.target, [...chain, e.target], depth + 1);
      }
    };
    walkChains(srcNode, [srcNode], 0);
    if (collectedEdges.length === 0) return null;

    const directNames = directOut.map((e) => e.target);
    const downstream = [...seenTargets].filter((n) => n !== srcNode && !directNames.includes(n));
    const prov = collectProvenance(collectedEdges);
    const leadCap = srcNode.charAt(0).toUpperCase() + srcNode.slice(1);
    const downstreamText =
      downstream.length > 0 ? `, which leads to ${downstream.join(' and ')}` : '';
    return {
      concept: srcNode,
      response: `${leadCap} causes ${directNames.join(' and ')}${downstreamText} (${chains.join('; ')}).`,
      traceIds: prov.traceIds,
      citedGraphEdges: prov.citedGraphEdges,
      abstained: false
    };
  }

  return null;
}
