/**
 * CONTEXTUAL POLYSEMY DISAMBIGUATION VIA `CandidateDisambiguatorPort` (Phase 17C).
 *
 * When a surface word carries >= 2 distinct sense closures in the relation
 * graph (`senseGroupsFor`, e.g. `bank` as financial institution vs sloping
 * riverbank; `mole` as burrowing animal vs chemical unit; `spring` as season
 * vs metal coil), bare context-free queries honestly ask which sense is meant.
 *
 * When the user supplies an explicit context frame ("In finance and money,
 * what is a bank?", "Near a river, what is a bank?", "In chemistry, is a mole
 * a unit?"), this module computes per-sense context support from each sense's
 * local semantic neighborhood and delegates sense splitting to
 * `TabulaExtensionSuite.disambiguator` (`LinearMarginDisambiguator` in
 * Open-Core, or external extension disambiguators when attached).
 */

import type {
  CandidateDisambiguatorPort,
  DisambiguationCandidateInput
} from '@primorial/tabula-core';
import { ancestors, isATypeOf, type DeniedClaim } from './chain';
import { isContentWord, tokenizeText } from './context';
import { DivisorHasseLattice } from './hasseLattice';
import { stemProceduralToken } from './proceduralMemory';
import type { Relation, RelationPredicate } from './relations';
import { parseSenseKey, senseGroupsFor, type SenseAssignment, type SenseReading } from './senseModel';
import { article } from './textUtils';

export type ContextualPolysemyOutcome =
  | {
      readonly kind: 'resolved-is-a';
      readonly subject: string;
      readonly target: string;
      readonly response: string;
      readonly edges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
      readonly winnerSenseKey: string;
      readonly splitMargin: number;
    }
  | {
      readonly kind: 'ask';
      readonly response: string;
    };

interface ParsedContextualQuery {
  readonly contextPhrase: string;
  readonly word: string;
  readonly queryKind: 'what-is' | 'is-a';
  readonly target?: string;
}

const CONTEXT_STOPWORDS = new Set([
  'the', 'a', 'an', 'in', 'of', 'for', 'near', 'by', 'at', 'with', 'about',
  'context', 'domain', 'field', 'term', 'terms', 'sense', 'meaning', 'talking', 'speaking',
  'conceptnet', 'corpus', 'curriculum', 'definition'
]);

const GENERIC_DEF_STEMS = new Set([
  'larg', 'small', 'long', 'short', 'high', 'low', 'good', 'bad', 'many', 'much', 'more', 'less',
  'person', 'peopl', 'thing', 'place', 'part', 'form', 'kind', 'type', 'group', 'object',
  'make', 'made', 'have', 'used', 'someth', 'someon', 'other', 'usual', 'often', 'onli'
]);
const POLYSEMY_HASSE_CACHE = new WeakMap<readonly Relation[], DivisorHasseLattice>();
const POLYSEMY_GRAPH_STATS_CACHE = new WeakMap<
  readonly Relation[],
  { childCount: Map<string, number>; outDegree: Map<string, number>; bySubject: Map<string, Relation[]> }
>();

function graphStatsOf(relations: readonly Relation[]) {
  let cached = POLYSEMY_GRAPH_STATS_CACHE.get(relations);
  if (cached === undefined) {
    const childCount = new Map<string, number>();
    const outDegree = new Map<string, number>();
    const bySubject = new Map<string, Relation[]>();
    for (const r of relations) {
      outDegree.set(r.subject, (outDegree.get(r.subject) ?? 0) + 1);
      const list = bySubject.get(r.subject);
      if (list === undefined) bySubject.set(r.subject, [r]);
      else list.push(r);
      if (r.predicate === 'is-a') {
        childCount.set(r.object, (childCount.get(r.object) ?? 0) + 1);
      }
    }
    cached = { childCount, outDegree, bySubject };
    POLYSEMY_GRAPH_STATS_CACHE.set(relations, cached);
  }
  return cached;
}

function cachedLatticeOf(relations: readonly Relation[]): DivisorHasseLattice {
  let lat = POLYSEMY_HASSE_CACHE.get(relations);
  if (lat === undefined) {
    lat = new DivisorHasseLattice(relations);
    POLYSEMY_HASSE_CACHE.set(relations, lat);
  }
  return lat;
}

function humanizeReadingGloss(reading: SenseReading): string {
  const raw = reading.reading.trim();
  if (
    raw.length === 0 ||
    /^conceptnet\b/i.test(raw) ||
    /^chaperone\b/i.test(raw) ||
    /^conversation:/i.test(raw)
  ) {
    const lead = reading.parents[0] ?? reading.surface;
    return `${article(lead)} ${lead}`;
  }
  return raw;
}

function contextStemsOf(text: string): string[] {
  const out: string[] = [];
  for (const tok of tokenizeText(text)) {
    if (CONTEXT_STOPWORDS.has(tok)) continue;
    if (!isContentWord(tok) && tok.length < 3) continue;
    const st = stemProceduralToken(tok);
    if (st.length >= 2 && !out.includes(st)) out.push(st);
  }
  return out;
}

export function parseContextualPolysemyQuery(rawUtterance: string): ParsedContextualQuery | null {
  const trimmed = rawUtterance.trim().replace(/[?!.]+$/, '').trim();
  if (trimmed.length === 0) return null;

  // 1. Leading context + "what is a <word>":
  //    "In finance and money, what is a bank"
  //    "Near a river, what is a bank"
  //    "In the context of chemistry, what does mole mean"
  const leadWhat =
    trimmed.match(
      /^(?:in|within|for|near|beside|along|at|regarding|concerning|with)\s+(?:the\s+(?:context|domain|field)\s+of\s+)?([^,]{2,48}?)\s*,\s*(?:what\s+is|what'?s|define)\s+(?:(?:a|an|the)\s+)?([a-z][a-z-]{1,24})$/i
    ) ??
    trimmed.match(
      /^(?:in|within|for|near|regarding)\s+(?:the\s+(?:context|domain|field)\s+of\s+)?([^,]{2,48}?)\s*,\s*what\s+does\s+(?:(?:a|an|the)\s+)?([a-z][a-z-]{1,24})\s+mean$/i
    );
  if (leadWhat !== null) {
    return {
      contextPhrase: leadWhat[1].trim(),
      word: leadWhat[2].toLowerCase(),
      queryKind: 'what-is'
    };
  }

  // 2. Trailing context:
  //    "What is a bank in finance" / "What does mole mean in chemistry"
  const trailWhat =
    trimmed.match(
      /^(?:what\s+is|what'?s)\s+(?:(?:a|an|the)\s+)?([a-z][a-z-]{1,24})\s+(?:in|within|near|beside|along)\s+(?:the\s+(?:context|domain|field)\s+of\s+)?([a-z][a-z\s-]{2,44})$/i
    ) ??
    trimmed.match(
      /^what\s+does\s+(?:(?:a|an|the)\s+)?([a-z][a-z-]{1,24})\s+mean\s+(?:in|within|near)\s+(?:the\s+(?:context|domain|field)\s+of\s+)?([a-z][a-z\s-]{2,44})$/i
    );
  if (trailWhat !== null) {
    return {
      word: trailWhat[1].toLowerCase(),
      contextPhrase: trailWhat[2].trim(),
      queryKind: 'what-is'
    };
  }

  // 3. Leading context + closed `is-a`:
  //    "In finance, is a bank an institution?"
  //    "Near a river, is a bank an institution?"
  const leadIsA = trimmed.match(
    /^(?:in|within|for|near|beside|along|at|regarding|with)\s+(?:the\s+(?:context|domain|field)\s+of\s+)?([^,]{2,48}?)\s*,\s*is\s+(?:(?:a|an|the)\s+)?([a-z][a-z-]{1,24})\s+(?:a|an)\s+([a-z][a-z-]{1,24})$/i
  );
  if (leadIsA !== null) {
    return {
      contextPhrase: leadIsA[1].trim(),
      word: leadIsA[2].toLowerCase(),
      queryKind: 'is-a',
      target: leadIsA[3].toLowerCase()
    };
  }

  // 4. Trailing context + closed `is-a`:
  //    "Is a bank an institution in finance?"
  const trailIsA = trimmed.match(
    /^is\s+(?:(?:a|an|the)\s+)?([a-z][a-z-]{1,24})\s+(?:a|an)\s+([a-z][a-z-]{1,24})\s+(?:in|within|near|beside)\s+(?:the\s+(?:context|domain|field)\s+of\s+)?([a-z][a-z\s-]{2,44})$/i
  );
  if (trailIsA !== null) {
    return {
      word: trailIsA[1].toLowerCase(),
      target: trailIsA[2].toLowerCase(),
      contextPhrase: trailIsA[3].trim(),
      queryKind: 'is-a'
    };
  }

  return null;
}

function buildSenseNeighborhoodStems(
  reading: SenseReading,
  unsplitRelations: readonly Relation[],
  splitRelations: readonly Relation[] | null,
  denied: DeniedClaim,
  wordDefinitions?: (w: string) => string
): Set<string> {
  const stats = graphStatsOf(unsplitRelations);
  const cleanGloss = humanizeReadingGloss(reading);
  const bag: string[] = [cleanGloss, ...reading.parents];

  // Expand only the lead parent + specific low-fan-in parents (`<= 15` is-a children)
  // so 10-parent ConceptNet union-find clusters do not pull in generic `place`/`area`/`water` noise:
  const specificParents = reading.parents.filter(
    (p, idx) => idx === 0 || (stats.childCount.get(p) ?? 0) <= 15
  );
  for (const parent of specificParents) {
    const def = wordDefinitions?.(parent) ?? '';
    if (def.length > 0) bag.push(def);
    for (const anc of ancestors(unsplitRelations, parent, denied)) {
      if (anc !== parent && (stats.childCount.get(anc) ?? 0) > 20) continue;
      bag.push(anc);
      if ((stats.childCount.get(anc) ?? 0) <= 12) {
        const ancDef = wordDefinitions?.(anc) ?? '';
        if (ancDef.length > 0) bag.push(ancDef);
      }
    }
    if ((stats.outDegree.get(parent) ?? 0) <= 15) {
      for (const r of stats.bySubject.get(parent) ?? []) {
        bag.push(r.object);
      }
    }
  }

  // Include edges directly on the split sense key (`bank#1`) if senseSplit is active:
  if (splitRelations !== null) {
    for (const r of splitRelations) {
      if (r.subject === reading.key) {
        const parsed = parseSenseKey(r.object);
        bag.push(parsed !== null ? parsed.surface : r.object);
        if (typeof r.source === 'string' && !/^conceptnet\b/i.test(r.source)) bag.push(r.source);
      }
    }
  }

  // Include unsplit edges on `reading.surface` whose source mentions one of `reading.parents` or `cleanGloss`:
  for (const r of stats.bySubject.get(reading.surface) ?? []) {
    const srcLower = (r.source ?? '').toLowerCase();
    if (/^conceptnet\b/.test(srcLower)) continue;
    if (
      reading.parents.includes(r.object) ||
      reading.parents.some((p) => srcLower.includes(p)) ||
      (cleanGloss.length >= 4 && srcLower.includes(cleanGloss.toLowerCase().slice(0, 14)))
    ) {
      bag.push(r.object);
      if (typeof r.source === 'string') bag.push(r.source);
    }
  }

  const stems = new Set<string>();
  for (const chunk of bag) {
    for (const st of contextStemsOf(chunk)) {
      if (st !== stemProceduralToken(reading.surface)) stems.add(st);
    }
  }
  return stems;
}

/**
 * Resolve an explicitly context-framed query over a polysemous surface word
 * via `CandidateDisambiguatorPort`. Returns `null` when the query is not
 * context-framed or the target word has `< 2` distinct sense readings.
 */
export function resolveContextualPolysemy(
  rawUtterance: string,
  options: {
    readonly unsplitRelations: readonly Relation[];
    readonly activeRelations: readonly Relation[];
    readonly senseSplit: boolean;
    readonly senseAssignment: SenseAssignment | null;
    readonly denied: DeniedClaim;
    readonly disambiguator: CandidateDisambiguatorPort;
    readonly definitionOf?: (word: string) => string;
  }
): ContextualPolysemyOutcome | null {
  const parsed = parseContextualPolysemyQuery(rawUtterance);
  if (parsed === null) return null;

  const readings: readonly SenseReading[] =
    options.senseSplit && options.senseAssignment !== null
      ? (options.senseAssignment.readingsOf.get(parsed.word) ?? [])
      : senseGroupsFor(options.unsplitRelations, parsed.word, options.denied);

  if (readings.length < 2) return null;

  const ctxTokens = tokenizeText(parsed.contextPhrase).filter(
    (t) => !CONTEXT_STOPWORDS.has(t) && isContentWord(t) && stemProceduralToken(t) !== stemProceduralToken(parsed.word)
  );
  const ctxStems = contextStemsOf(parsed.contextPhrase).filter(
    (s) => s !== stemProceduralToken(parsed.word)
  );
  if (ctxStems.length === 0) return null;

  // Precompute specific content stems of each context word's own definition (`river` -> `natural, stream, water, creek`):
  const ctxDefinitionStems = new Set<string>();
  for (const cw of ctxTokens) {
    const cDef = options.definitionOf?.(cw) ?? '';
    if (cDef.length > 0) {
      for (const st of contextStemsOf(cDef)) {
        if (!GENERIC_DEF_STEMS.has(st) && st !== stemProceduralToken(parsed.word)) {
          ctxDefinitionStems.add(st);
        }
      }
    }
  }
  const lattice = cachedLatticeOf(options.unsplitRelations);
  const stats = graphStatsOf(options.unsplitRelations);

  let maxContextSupport = 0;
  const candidates: DisambiguationCandidateInput[] = readings.map((reading) => {
    const neighborhood = buildSenseNeighborhoodStems(
      reading,
      options.unsplitRelations,
      options.senseSplit ? options.activeRelations : null,
      options.denied,
      options.definitionOf
    );
    let hits = 0;
    for (const st of ctxStems) {
      if (neighborhood.has(st)) hits += 1;
    }

    // Specific secondary definition overlap (e.g. `river` definition has `natural` matching `ridge` definition `natural elevation`):
    let defBridgeHits = 0;
    for (const st of ctxDefinitionStems) {
      if (neighborhood.has(st)) defBridgeHits += 1;
    }
    const defBridgeBonus = Math.min(1.8, defBridgeHits * 0.85);

    // Take MAX (never sum!) across `reading.parents` so senses with 10 clustered ConceptNet parents
    // do not receive a 10x multi-parent inflation over 1-parent senses (`ridge`, `slope`):
    let bestParentCoupling = 0;
    for (const parent of reading.parents) {
      let pScore = 0;
      const pStem = stemProceduralToken(parent);
      if (ctxDefinitionStems.has(pStem)) pScore += 0.75;
      for (const cw of ctxTokens) {
        const icSim = lattice.icSimilarity(cw, parent);
        if (icSim >= 0.65) pScore = Math.max(pScore, 0.85 * icSim);
        // Direct non-hub edge between context word and specific parent (`<= 25` outgoing edges):
        if ((stats.outDegree.get(parent) ?? 0) <= 25) {
          const hasDirectLink =
            (stats.bySubject.get(cw) ?? []).some((e) => e.object === parent) ||
            (stats.bySubject.get(parent) ?? []).some((e) => e.object === cw);
          if (hasDirectLink) pScore = Math.max(pScore, 0.9);
        }
      }
      if (pScore > bestParentCoupling) bestParentCoupling = pScore;
    }

    const coverage = hits / ctxStems.length;
    const contextSupport = hits * 1.5 + coverage + defBridgeBonus + bestParentCoupling;
    if (contextSupport > maxContextSupport) maxContextSupport = contextSupport;
    const primes = options.senseAssignment?.signatures[reading.key];
    return {
      id: reading.key,
      score: 0.5,
      contextSupport,
      primes
    };
  });

  const decision = options.disambiguator.disambiguate(candidates, { minMargin: 0.06 });
  if (maxContextSupport <= 0 || decision.abstain || decision.winnerId === null) {
    const uniqueGlosses = [...new Set(readings.map(humanizeReadingGloss))];
    const named = uniqueGlosses.join(', or as in ');
    return {
      kind: 'ask',
      response: `Even in the context of ${parsed.contextPhrase}, do you mean ${parsed.word} as in ${named}?`
    };
  }

  const winner = readings.find((r) => r.key === decision.winnerId);
  if (winner === undefined || winner.parents.length === 0) return null;

  // Locate the actual stored `(subjectInStore, 'is-a', parentInStore)` edge in `activeRelations`:
  const subjectCandidates = options.senseSplit ? [winner.key, parsed.word] : [parsed.word];
  let storedLeadEdge: Relation | undefined;
  for (const subj of subjectCandidates) {
    for (const p of winner.parents) {
      storedLeadEdge = options.activeRelations.find(
        (r) =>
          r.subject === subj &&
          r.predicate === 'is-a' &&
          (r.object === p || parseSenseKey(r.object)?.surface === p) &&
          !options.denied(r.subject, 'is-a', r.object)
      );
      if (storedLeadEdge !== undefined) break;
    }
    if (storedLeadEdge !== undefined) break;
  }
  if (storedLeadEdge === undefined) return null;

  const leadParentSurface = parseSenseKey(storedLeadEdge.object)?.surface ?? storedLeadEdge.object;
  const winnerGloss = humanizeReadingGloss(winner);

  if (parsed.queryKind === 'what-is') {
    const parentNote =
      winnerGloss.toLowerCase() === `${article(leadParentSurface)} ${leadParentSurface}`.toLowerCase()
        ? ''
        : ` (${article(leadParentSurface)} ${leadParentSurface})`;
    const response = `In the context of ${parsed.contextPhrase}, ${article(parsed.word)} ${parsed.word} is ${winnerGloss}${parentNote}.`;
    return {
      kind: 'resolved-is-a',
      subject: storedLeadEdge.subject,
      target: storedLeadEdge.object,
      response,
      edges: [{ subject: storedLeadEdge.subject, predicate: 'is-a', object: storedLeadEdge.object }],
      winnerSenseKey: winner.key,
      splitMargin: decision.splitMargin
    };
  }

  // Closed `is-a` query (`"In finance, is a bank an institution?"`):
  // Check reachability strictly through `winner.parents` (never across merged losing senses of `parsed.word`!).
  const target = parsed.target!;
  const entailedByWinningSense = winner.parents.some(
    (p) => p === target || isATypeOf(options.unsplitRelations, p, target, options.denied)
  );
  if (entailedByWinningSense) {
    const directWinnerEdge = options.activeRelations.find(
      (r) =>
        r.subject === storedLeadEdge!.subject &&
        r.predicate === 'is-a' &&
        (r.object === target || parseSenseKey(r.object)?.surface === target) &&
        !options.denied(r.subject, 'is-a', r.object)
    );
    const response = `Yes — in the context of ${parsed.contextPhrase}, ${article(parsed.word)} ${parsed.word} is ${article(target)} ${target}.`;
    const edgeToCite = directWinnerEdge ?? storedLeadEdge;
    const opTarget = directWinnerEdge !== undefined ? directWinnerEdge.object : target;
    return {
      kind: 'resolved-is-a',
      subject: edgeToCite.subject,
      target: opTarget,
      response,
      edges: [{ subject: edgeToCite.subject, predicate: 'is-a', object: edgeToCite.object }],
      winnerSenseKey: winner.key,
      splitMargin: decision.splitMargin
    };
  }

  // Target belongs to a different sense or is unestablished for the winning sense -> honest disambiguated ask!
  return {
    kind: 'ask',
    response: `In the context of ${parsed.contextPhrase}, ${article(parsed.word)} ${parsed.word} refers to ${winnerGloss} (${article(leadParentSurface)} ${leadParentSurface}) rather than ${article(target)} ${target} — did you mean a different sense of ${parsed.word}?`
  };
}
