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
  'context', 'domain', 'field', 'term', 'terms', 'sense', 'meaning', 'talking', 'speaking'
]);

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
  const bag: string[] = [reading.reading, ...reading.parents];

  for (const parent of reading.parents) {
    const def = wordDefinitions?.(parent) ?? '';
    if (def.length > 0) bag.push(def);
    for (const anc of ancestors(unsplitRelations, parent, denied)) {
      bag.push(anc);
      const ancDef = wordDefinitions?.(anc) ?? '';
      if (ancDef.length > 0) bag.push(ancDef);
    }
    // Include sibling / feature edges attached to `parent`:
    for (const r of unsplitRelations) {
      if (r.subject === parent) bag.push(r.object);
    }
  }

  // Include edges directly on the split sense key (`bank#1`) if senseSplit is active:
  if (splitRelations !== null) {
    for (const r of splitRelations) {
      if (r.subject === reading.key) {
        const parsed = parseSenseKey(r.object);
        bag.push(parsed !== null ? parsed.surface : r.object);
        if (typeof r.source === 'string') bag.push(r.source);
      }
    }
  }

  // Include unsplit edges on `reading.surface` whose source mentions one of `reading.parents` or `reading.reading`:
  for (const r of unsplitRelations) {
    if (r.subject !== reading.surface) continue;
    const srcLower = (r.source ?? '').toLowerCase();
    if (
      reading.parents.includes(r.object) ||
      reading.parents.some((p) => srcLower.includes(p)) ||
      (reading.reading.length >= 4 && srcLower.includes(reading.reading.toLowerCase().slice(0, 14)))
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

  const ctxStems = contextStemsOf(parsed.contextPhrase).filter(
    (s) => s !== stemProceduralToken(parsed.word)
  );
  if (ctxStems.length === 0) return null;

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
    const coverage = hits / ctxStems.length;
    const contextSupport = hits * 1.2 + coverage;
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
    const named = readings.map((r) => r.reading).join(', or as in ');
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

  if (parsed.queryKind === 'what-is') {
    const gloss = winner.reading;
    const response = `In the context of ${parsed.contextPhrase}, ${article(parsed.word)} ${parsed.word} is ${gloss} (${article(leadParentSurface)} ${leadParentSurface}).`;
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
    response: `In the context of ${parsed.contextPhrase}, ${article(parsed.word)} ${parsed.word} refers to ${winner.reading} (${article(leadParentSurface)} ${leadParentSurface}) rather than ${article(target)} ${target} — did you mean a different sense of ${parsed.word}?`
  };
}
