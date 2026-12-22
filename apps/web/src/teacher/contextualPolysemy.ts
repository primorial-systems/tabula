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
import { isATypeOf, type DeniedClaim } from './chain';
import { isContentWord, tokenizeText } from './context';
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
  'make', 'made', 'have', 'used', 'someth', 'someon', 'other', 'usual', 'often', 'onli',
  'clear', 'room', 'wide', 'occur', 'act', 'unit', 'event', 'arrang', 'rais', 'constitu',
  'purpos', 'specif', 'relat', 'base', 'area', 'littl', 'contain', 'creat', 'provid'
]);
const COMPOUND_TAILS = ['side', 'bank', 'shore', 'land', 'water', 'stream', 'hill', 'mount', 'slope', 'ridge'] as const;

function expandCompoundStems(token: string): string[] {
  const base = stemProceduralToken(token);
  const out = base.length >= 2 ? [base] : [];
  for (const tail of COMPOUND_TAILS) {
    if (token.length >= tail.length + 3 && token.endsWith(tail)) {
      const head = stemProceduralToken(token.slice(0, token.length - tail.length));
      const tailStem = stemProceduralToken(tail);
      if (head.length >= 3 && !out.includes(head)) out.push(head);
      if (tailStem.length >= 3 && !out.includes(tailStem)) out.push(tailStem);
    }
  }
  return out;
}

function primaryDefinitionClause(def: string): string {
  const semi = def.indexOf(';');
  return (semi >= 0 ? def.slice(0, semi) : def).trim();
}

const POLYSEMY_GRAPH_STATS_CACHE = new WeakMap<
  readonly Relation[],
  {
    childCount: Map<string, number>;
    outDegree: Map<string, number>;
    bySubject: Map<string, Relation[]>;
    isAChildren: Map<string, string[]>;
    isAParents: Map<string, string[]>;
    readingsCache: Map<string, SenseReading[]>;
  }
>();

function graphStatsOf(relations: readonly Relation[]) {
  let cached = POLYSEMY_GRAPH_STATS_CACHE.get(relations);
  if (cached === undefined) {
    const childCount = new Map<string, number>();
    const outDegree = new Map<string, number>();
    const bySubject = new Map<string, Relation[]>();
    const isAChildren = new Map<string, string[]>();
    const isAParents = new Map<string, string[]>();
    for (const r of relations) {
      outDegree.set(r.subject, (outDegree.get(r.subject) ?? 0) + 1);
      const list = bySubject.get(r.subject);
      if (list === undefined) bySubject.set(r.subject, [r]);
      else list.push(r);
      if (r.predicate === 'is-a') {
        childCount.set(r.object, (childCount.get(r.object) ?? 0) + 1);
        const cList = isAChildren.get(r.object);
        if (cList === undefined) isAChildren.set(r.object, [r.subject]);
        else if (!cList.includes(r.subject)) cList.push(r.subject);
        const pList = isAParents.get(r.subject);
        if (pList === undefined) isAParents.set(r.subject, [r.object]);
        else if (!pList.includes(r.object)) pList.push(r.object);
      }
    }
    cached = {
      childCount,
      outDegree,
      bySubject,
      isAChildren,
      isAParents,
      readingsCache: new Map<string, SenseReading[]>()
    };
    POLYSEMY_GRAPH_STATS_CACHE.set(relations, cached);
  }
  return cached;
}

/** Fast O(1)-local 3-hop specific-LCA taxonomic similarity (replaces 1.4s full-graph Hasse build on 80k edges). */
function localTaxonomicCoupling(
  stats: ReturnType<typeof graphStatsOf>,
  a: string,
  b: string
): number {
  if (a === b) return 1.0;
  const reach = (seed: string): Map<string, number> => {
    const seen = new Map<string, number>([[seed, 0]]);
    let frontier = [seed];
    for (let d = 1; d <= 3 && frontier.length > 0; d += 1) {
      const next: string[] = [];
      for (const cur of frontier) {
        for (const p of stats.isAParents.get(cur) ?? []) {
          if (!seen.has(p) && (stats.childCount.get(p) ?? 0) <= 40) {
            seen.set(p, d);
            next.push(p);
          }
        }
      }
      frontier = next;
    }
    return seen;
  };
  const ancA = reach(a);
  const ancB = reach(b);
  let best = 0;
  for (const [node, dA] of ancA) {
    const dB = ancB.get(node);
    if (dB === undefined) continue;
    const fanIn = stats.childCount.get(node) ?? 1;
    const specificity = 1 / (1 + Math.log2(1 + fanIn));
    const distDecay = 1 / (1 + 0.35 * (dA + dB));
    const score = specificity * distDecay;
    if (score > best) best = score;
  }
  return best;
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
    for (const st of expandCompoundStems(tok)) {
      if (st.length >= 2 && !out.includes(st)) out.push(st);
    }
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

  // Expand only the top 1-2 lead specific parents (`<= 12` is-a children)
  // so 4-10 parent ConceptNet clusters (e.g. auxiliary tail parent `reserve`) do not pull in cross-domain noise:
  const specificParents = reading.parents
    .slice(0, 2)
    .filter((p, idx) => idx === 0 || (stats.childCount.get(p) ?? 0) <= 12);
  for (const parent of specificParents) {
    const def = primaryDefinitionClause(wordDefinitions?.(parent) ?? '');
    if (def.length > 0) bag.push(def);
    // 1-hop direct parents of `parent` (strictly specific `<= 12` children):
    for (const r of stats.bySubject.get(parent) ?? []) {
      if (r.predicate === 'is-a' && !denied(parent, 'is-a', r.object)) {
        if ((stats.childCount.get(r.object) ?? 0) <= 12) {
          bag.push(r.object);
          const ancDef = primaryDefinitionClause(wordDefinitions?.(r.object) ?? '');
          if (ancDef.length > 0) bag.push(ancDef);
        }
      } else if ((stats.outDegree.get(parent) ?? 0) <= 12) {
        bag.push(r.object);
      }
    }
    // 1-hop exemplar `is-a` hyponyms of `parent` (`childCount <= 15`, excluding the polysemous surface word itself!):
    if ((stats.childCount.get(parent) ?? 0) <= 15) {
      for (const child of stats.isAChildren.get(parent) ?? []) {
        if (child === reading.surface || denied(child, 'is-a', parent)) continue;
        bag.push(child);
        const childDef = primaryDefinitionClause(wordDefinitions?.(child) ?? '');
        if (childDef.length > 0) bag.push(childDef);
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

  const stats = graphStatsOf(options.unsplitRelations);
  let readings: readonly SenseReading[];
  if (options.senseSplit && options.senseAssignment !== null) {
    readings = options.senseAssignment.readingsOf.get(parsed.word) ?? [];
  } else {
    let cachedReadings = stats.readingsCache.get(parsed.word);
    if (cachedReadings === undefined) {
      cachedReadings = senseGroupsFor(options.unsplitRelations, parsed.word, options.denied);
      stats.readingsCache.set(parsed.word, cachedReadings);
    }
    readings = cachedReadings;
  }

  if (readings.length < 2) return null;

  const ctxTokens = tokenizeText(parsed.contextPhrase).filter(
    (t) => !CONTEXT_STOPWORDS.has(t) && isContentWord(t) && stemProceduralToken(t) !== stemProceduralToken(parsed.word)
  );
  const ctxStems = contextStemsOf(parsed.contextPhrase).filter(
    (s) => s !== stemProceduralToken(parsed.word)
  );
  if (ctxStems.length === 0) return null;

  // Precompute specific primary-clause definition stems + 1-hop focused graph neighbor stems
  // for each context word (`river` -> `natur, stream, water, creek` + 1-hop `canyon, valley, waterfall -> steep, descent`):
  const ctxBridgeStems = new Set<string>();
  const targetStem = stemProceduralToken(parsed.word);
  for (const cw of ctxTokens) {
    const cDef = primaryDefinitionClause(options.definitionOf?.(cw) ?? '');
    if (cDef.length > 0) {
      for (const st of contextStemsOf(cDef)) {
        if (!GENERIC_DEF_STEMS.has(st) && st !== targetStem) {
          ctxBridgeStems.add(st);
        }
      }
    }
    if ((stats.outDegree.get(cw) ?? 0) <= 30) {
      for (const r of stats.bySubject.get(cw) ?? []) {
        if (r.object === parsed.word) continue;
        if (r.predicate === 'is-a' || r.predicate === 'has-part' || r.predicate === 'located-in') {
          for (const st of contextStemsOf(r.object)) {
            if (!GENERIC_DEF_STEMS.has(st) && st !== targetStem) ctxBridgeStems.add(st);
          }
          if ((stats.outDegree.get(r.object) ?? 0) <= 15) {
            const nDef = primaryDefinitionClause(options.definitionOf?.(r.object) ?? '');
            for (const st of contextStemsOf(nDef)) {
              if (!GENERIC_DEF_STEMS.has(st) && st !== targetStem) ctxBridgeStems.add(st);
            }
          }
        }
      }
    }
  }

  const neighborhoods = readings.map((reading) =>
    buildSenseNeighborhoodStems(
      reading,
      options.unsplitRelations,
      options.senseSplit ? options.activeRelations : null,
      options.denied,
      options.definitionOf
    )
  );

  // Sense-discriminative IDF across the candidate readings so domain-specific bridge stems
  // (`water`, `stream`, `canyon`, `descent`, `monei`, `commerci`) outweigh stems shared across readings:
  const bridgeDf = new Map<string, number>();
  for (const st of ctxBridgeStems) {
    let df = 0;
    for (const nb of neighborhoods) {
      if (nb.has(st)) df += 1;
    }
    if (df > 0) bridgeDf.set(st, df);
  }

  let maxContextSupport = 0;
  const candidates: DisambiguationCandidateInput[] = readings.map((reading, idx) => {
    const neighborhood = neighborhoods[idx];
    let hits = 0;
    for (const st of ctxStems) {
      if (neighborhood.has(st)) hits += 1;
    }

    let defBridgeRaw = 0;
    let bridgeMatches = 0;
    for (const [st, df] of bridgeDf) {
      if (!neighborhood.has(st)) continue;
      if (readings.length >= 3 && df * 2 > readings.length) continue;
      const idf = Math.log((readings.length + 1) / (df + 0.5));
      defBridgeRaw += 0.65 * Math.max(0.25, idf);
      bridgeMatches += 1;
    }
    const defBridgeBonus = Math.min(4.5, defBridgeRaw);

    // Take MAX (never sum!) across `reading.parents` so senses with multiple clustered ConceptNet parents
    // do not receive a multi-parent inflation over 1-parent senses (`ridge`, `slope`):
    let bestParentCoupling = 0;
    for (const parent of reading.parents.slice(0, 2)) {
      let pScore = 0;
      const pStem = stemProceduralToken(parent);
      if (ctxBridgeStems.has(pStem)) pScore += 0.75;
      for (const cw of ctxTokens) {
        const taxSim = localTaxonomicCoupling(stats, cw, parent);
        if (taxSim >= 0.25) pScore = Math.max(pScore, 0.85 * taxSim);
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

    const hasAuthoredGloss =
      reading.reading.trim().length > 0 &&
      !/^(?:conceptnet|chaperone|conversation:)\b/i.test(reading.reading.trim()) &&
      reading.reading.trim().toLowerCase() !== `${article(reading.parents[0] ?? '')} ${reading.parents[0] ?? ''}`.toLowerCase();
    const leadParent = reading.parents[0] ?? '';
    const PLURAL_SINGULAR_EXCEPTIONS = new Set(['lens', 'species', 'series', 'corps', 'chassis', 'headquarters']);
    const isPluralNoiseParent =
      !hasAuthoredGloss &&
      leadParent.length > 3 &&
      !PLURAL_SINGULAR_EXCEPTIONS.has(leadParent) &&
      leadParent.endsWith('s') &&
      !leadParent.endsWith('ss') &&
      !leadParent.endsWith('us') &&
      !leadParent.endsWith('is');

    const coverage = hits / ctxStems.length;
    const concentration =
      hits + bridgeMatches > 0
        ? 0.35 * ((hits * 2 + bridgeMatches) / Math.sqrt(Math.max(4, neighborhood.size)))
        : 0;
    const corroboratedSenseBonus =
      hits + bridgeMatches > 0 && hasAuthoredGloss ? 0.65 : 0;
    const contextSupport = isPluralNoiseParent
      ? 0
      : Math.max(
          0,
          hits * 1.5 + coverage + defBridgeBonus + bestParentCoupling + concentration + corroboratedSenseBonus
        );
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
