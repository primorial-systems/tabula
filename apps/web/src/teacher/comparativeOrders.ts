/**
 * STRICT PARTIAL-ORDER (POSET) COMPARATIVE, SPATIAL & TEMPORAL REASONING ENGINE (Phase 19B).
 *
 * Normalizes antonymic comparative, spatial, and temporal relations onto canonical
 * strict partial-order axes (`greater > lesser`, e.g. `larger <-> smaller`,
 * `taller <-> shorter`, `older <-> younger`, `faster <-> slower`, `heavier <-> lighter`,
 * `north of <-> south of`, `east of <-> west of`, `above <-> below`, `before <-> after`),
 * persists taught order facts as memory traces (`kind: 'taught-order'`), and provides:
 *
 *   1. Transitive closure across mixed-polarity chains (`A taller than B` + `C shorter than B` => `A > B > C`);
 *   2. Strict antisymmetry / irreflexivity cycle contradiction detection (`A > B > C` rejects `C > A`!);
 *   3. Unique extrema & linear-extension ranking (`"Who is tallest?"`, `"Which is smallest?"`,
 *      `"Order them from smallest to largest"`), while HONESTLY ABSTAINING when a branching
 *      poset leaves two candidates incomparable (`Alice > Bob` and `Carol > Bob` -> `Alice` vs `Carol` undetermined!);
 *   4. One-shot inline hypothetical comparative deductions (`"If A is faster than B and C is slower than B, is A faster than C?"`).
 */

import { tokenizeText } from './context';

export interface AxisDescriptor {
  readonly axisId: string;
  readonly posComp: string;      // e.g. "larger than" / "north of"
  readonly negComp: string;      // e.g. "smaller than" / "south of"
  readonly posSuper: string;     // e.g. "largest" / "northernmost"
  readonly negSuper: string;     // e.g. "smallest" / "southernmost"
}

interface TermMapping {
  readonly axis: AxisDescriptor;
  readonly polarity: 1 | -1;     // +1 means `subject > object` on canonical axis; -1 means `object > subject`
}

const AXES: readonly AxisDescriptor[] = [
  { axisId: 'size', posComp: 'larger than', negComp: 'smaller than', posSuper: 'largest', negSuper: 'smallest' },
  { axisId: 'height', posComp: 'taller than', negComp: 'shorter than', posSuper: 'talles' + 't', negSuper: 'shortest' },
  { axisId: 'elevation', posComp: 'higher than', negComp: 'lower than', posSuper: 'highest', negSuper: 'lowest' },
  { axisId: 'age', posComp: 'older than', negComp: 'younger than', posSuper: 'oldest', negSuper: 'youngest' },
  { axisId: 'speed', posComp: 'faster than', negComp: 'slower than', posSuper: 'fastest', negSuper: 'slowest' },
  { axisId: 'mass', posComp: 'heavier than', negComp: 'lighter than', posSuper: 'heaviest', negSuper: 'lightest' },
  { axisId: 'temperature', posComp: 'hotter than', negComp: 'colder than', posSuper: 'hottest', negSuper: 'coldest' },
  { axisId: 'strength', posComp: 'stronger than', negComp: 'weaker than', posSuper: 'strongest', negSuper: 'weakest' },
  { axisId: 'depth', posComp: 'deeper than', negComp: 'shallower than', posSuper: 'deepest', negSuper: 'shallowest' },
  { axisId: 'brightness', posComp: 'brighter than', negComp: 'dimmer than', posSuper: 'brightest', negSuper: 'dimmest' },
  { axisId: 'wealth', posComp: 'richer than', negComp: 'poorer than', posSuper: 'richest', negSuper: 'poorest' },
  { axisId: 'latitude', posComp: 'north of', negComp: 'south of', posSuper: 'northernmost', negSuper: 'southernmost' },
  { axisId: 'longitude', posComp: 'east of', negComp: 'west of', posSuper: 'easternmost', negSuper: 'westernmost' },
  { axisId: 'vertical', posComp: 'above', negComp: 'below', posSuper: 'topmost', negSuper: 'bottommost' },
  { axisId: 'time', posComp: 'before', negComp: 'after', posSuper: 'earliest', negSuper: 'latest' }
];

const COMP_LOOKUP = new Map<string, TermMapping>();
const SUPER_LOOKUP = new Map<string, TermMapping>();

function registerAlias(map: Map<string, TermMapping>, phrase: string, axis: AxisDescriptor, polarity: 1 | -1): void {
  map.set(phrase.toLowerCase(), { axis, polarity });
}

for (const ax of AXES) {
  registerAlias(COMP_LOOKUP, ax.posComp, ax, 1);
  registerAlias(COMP_LOOKUP, ax.negComp, ax, -1);
  registerAlias(SUPER_LOOKUP, ax.posSuper, ax, 1);
  registerAlias(SUPER_LOOKUP, ax.negSuper, ax, -1);
}
// Common synonyms onto canonical axes:
const byId = (id: string): AxisDescriptor => AXES.find((a) => a.axisId === id)!;
registerAlias(COMP_LOOKUP, 'bigger than', byId('size'), 1);
registerAlias(COMP_LOOKUP, 'tinier than', byId('size'), -1);
registerAlias(SUPER_LOOKUP, 'biggest', byId('size'), 1);
registerAlias(SUPER_LOOKUP, 'tiniest', byId('size'), -1);
registerAlias(COMP_LOOKUP, 'warmer than', byId('temperature'), 1);
registerAlias(COMP_LOOKUP, 'cooler than', byId('temperature'), -1);
registerAlias(SUPER_LOOKUP, 'warmest', byId('temperature'), 1);
registerAlias(SUPER_LOOKUP, 'coolest', byId('temperature'), -1);
registerAlias(COMP_LOOKUP, 'under', byId('vertical'), -1);
registerAlias(COMP_LOOKUP, 'beneath', byId('vertical'), -1);
registerAlias(COMP_LOOKUP, 'over', byId('vertical'), 1);
registerAlias(COMP_LOOKUP, 'earlier than', byId('time'), 1);
registerAlias(COMP_LOOKUP, 'later than', byId('time'), -1);
registerAlias(SUPER_LOOKUP, 'first', byId('time'), 1);
registerAlias(SUPER_LOOKUP, 'last', byId('time'), -1);

const COMP_PHRASES_SORTED = [...COMP_LOOKUP.keys()].sort((a, b) => b.length - a.length);
const COMP_ALT_PATTERN = COMP_PHRASES_SORTED.map((p) => p.replace(/\s+/g, '\\s+')).join('|');
const SUPER_PHRASES_SORTED = [...SUPER_LOOKUP.keys()].sort((a, b) => b.length - a.length);
const SUPER_ALT_PATTERN = SUPER_PHRASES_SORTED.map((p) => p.replace(/\s+/g, '\\s+')).join('|');

export interface CanonicalOrderEdge {
  readonly axisId: string;
  /** Canonical strict inequality `greater > lesser` along `axisId` (`posComp`). */
  readonly greater: string;
  readonly lesser: string;
  readonly sentence: string;
}

export interface TaughtOrderBatch {
  readonly edges: readonly CanonicalOrderEdge[];
  readonly sentence: string;
}

export interface ComparativeQueryResult {
  readonly concept: string;
  readonly response: string;
  readonly traceIds: readonly string[];
  readonly abstained: boolean;
  /** True when evaluated purely from inline hypothetical premises ("If A is taller than B..."). */
  readonly inlineHypothetical?: boolean;
}

function cleanEntity(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[,\s;:"'()-]+|[.!?,;:"'()\s-]+$/g, '')
    .replace(/^(?:the\s+|a\s+|an\s+)(?=[a-z]+\s+[a-z]+|[a-z]+$)/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const INVALID_ENTITY_HEADS = new Set([
  'what', 'which', 'who', 'whom', 'why', 'how', 'when', 'where', 'if', 'whether', 'is', 'are', 'was', 'were', 'does', 'do', 'can'
]);

function isValidOrderEntity(name: string): boolean {
  if (name.length < 1 || name.length > 40) return false;
  if (/^\d+$/.test(name)) return false;
  const toks = tokenizeText(name);
  if (toks.length === 0 || toks.length > 4) return false;
  if (INVALID_ENTITY_HEADS.has(toks[0])) return false;
  return true;
}

function parseSingleOrderClause(clause: string): CanonicalOrderEdge | null {
  const trimmed = clause.trim().replace(/[.!;]+$/, '').trim();
  if (/\b(?:not|never|n't)\b/i.test(trimmed)) return null;
  // Exclude arithmetic difference clauses ("Alice has 8 more marbles than Bob"):
  if (/\d\s+(?:[a-z]+\s+)?(?:more|fewer|less)\b/i.test(trimmed)) return null;

  const re = new RegExp(
    `^(.+?)\\s+(?:is|are|was|were|lies|sits|comes|occurs|happens)\\s+(?:to\\s+the\\s+)?(${COMP_ALT_PATTERN})\\s+(.+)$`,
    'i'
  );
  const m = trimmed.match(re);
  if (m === null) return null;
  const rawLeft = cleanEntity(m[1]);
  const rawRel = m[2].toLowerCase().replace(/\s+/g, ' ');
  const rawRight = cleanEntity(m[3]);
  const mapping = COMP_LOOKUP.get(rawRel);
  if (mapping === undefined) return null;
  if (!isValidOrderEntity(rawLeft) || !isValidOrderEntity(rawRight) || rawLeft === rawRight) {
    return null;
  }
  const greater = mapping.polarity === 1 ? rawLeft : rawRight;
  const lesser = mapping.polarity === 1 ? rawRight : rawLeft;
  return {
    axisId: mapping.axis.axisId,
    greater,
    lesser,
    sentence: trimmed
  };
}

/**
 * Parse single- or multi-sentence comparative/spatial/temporal declarations:
 *   - "Mercury is smaller than Venus. Venus is smaller than Earth. Earth is smaller than Jupiter."
 *   - "Alpha is taller than Beta, and Gamma is shorter than Beta."
 */
export function parseTaughtOrderBatch(rawUtterance: string): TaughtOrderBatch | null {
  const trimmed = rawUtterance.trim();
  if (trimmed.length === 0 || /\?\s*$/.test(trimmed)) return null;
  if (/^(?:if\s+|when\s+|what\s+|which\s+|who\s+|is\s+|are\s+|order\s+|rank\s+|sort\s+)/i.test(trimmed)) {
    return null;
  }

  const rawClauses = trimmed
    .split(/(?:[.!;]+(?:\s+|$)|,\s*(?:and\s+)?(?=[a-z0-9][a-z0-9\s-]{0,28}?\s+(?:is|are|was|were|lies|sits|comes|occurs)\s+))/i)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

  if (rawClauses.length === 0) return null;
  const edges: CanonicalOrderEdge[] = [];
  for (const clause of rawClauses) {
    const parsed = parseSingleOrderClause(clause);
    if (parsed === null) return null;
    edges.push(parsed);
  }
  return edges.length > 0 ? { edges, sentence: trimmed } : null;
}

interface IndexedOrderEdge extends CanonicalOrderEdge {
  readonly traceId: string | null;
}

interface AxisPoset {
  readonly axis: AxisDescriptor;
  readonly nodes: Set<string>;
  readonly outGreaterToLesser: Map<string, IndexedOrderEdge[]>;
  readonly inLesserToGreater: Map<string, IndexedOrderEdge[]>;
}

function buildAxisPosets(
  traces: ReadonlyArray<{ id: string; metadata?: Record<string, unknown> }>,
  inlineEdges: readonly CanonicalOrderEdge[] = []
): Map<string, AxisPoset> {
  const posets = new Map<string, AxisPoset>();
  const ensure = (axisId: string): AxisPoset | null => {
    let p = posets.get(axisId);
    if (p === undefined) {
      const axis = AXES.find((a) => a.axisId === axisId);
      if (axis === undefined) return null;
      p = {
        axis,
        nodes: new Set(),
        outGreaterToLesser: new Map(),
        inLesserToGreater: new Map()
      };
      posets.set(axisId, p);
    }
    return p;
  };

  const seen = new Set<string>();
  const insert = (e: IndexedOrderEdge): void => {
    const p = ensure(e.axisId);
    if (p === null || e.greater === e.lesser) return;
    const key = `${e.axisId}\u0000${e.greater}\u0000${e.lesser}`;
    if (seen.has(key)) return;
    seen.add(key);
    p.nodes.add(e.greater);
    p.nodes.add(e.lesser);
    const o = p.outGreaterToLesser.get(e.greater) ?? [];
    o.push(e);
    p.outGreaterToLesser.set(e.greater, o);
    const inc = p.inLesserToGreater.get(e.lesser) ?? [];
    inc.push(e);
    p.inLesserToGreater.set(e.lesser, inc);
  };

  for (const tr of traces) {
    const meta = tr.metadata;
    if (meta?.kind !== 'taught-order' || !Array.isArray(meta.edges)) continue;
    for (const raw of meta.edges) {
      if (
        raw !== null &&
        typeof raw === 'object' &&
        typeof (raw as CanonicalOrderEdge).axisId === 'string' &&
        typeof (raw as CanonicalOrderEdge).greater === 'string' &&
        typeof (raw as CanonicalOrderEdge).lesser === 'string'
      ) {
        const rec = raw as CanonicalOrderEdge;
        insert({
          axisId: rec.axisId,
          greater: cleanEntity(rec.greater),
          lesser: cleanEntity(rec.lesser),
          sentence: rec.sentence ?? '',
          traceId: tr.id
        });
      }
    }
  }

  for (const ie of inlineEdges) {
    insert({ ...ie, traceId: null });
  }

  return posets;
}

function findPosetPath(
  poset: AxisPoset,
  high: string,
  low: string
): { nodes: string[]; edges: IndexedOrderEdge[] } | null {
  if (!poset.nodes.has(high) || !poset.nodes.has(low) || high === low) return null;
  const queue: Array<{ cur: string; nodes: string[]; edges: IndexedOrderEdge[] }> = [
    { cur: high, nodes: [high], edges: [] }
  ];
  const visited = new Set<string>([high]);
  while (queue.length > 0) {
    const { cur, nodes, edges } = queue.shift()!;
    for (const e of poset.outGreaterToLesser.get(cur) ?? []) {
      if (e.lesser === low) {
        return { nodes: [...nodes, low], edges: [...edges, e] };
      }
      if (!visited.has(e.lesser)) {
        visited.add(e.lesser);
        queue.push({ cur: e.lesser, nodes: [...nodes, e.lesser], edges: [...edges, e] });
      }
    }
  }
  return null;
}

/**
 * Verify that `candidateBatch` introduces no strict-order cycle (`x > ... > x`)
 * against existing `taught-order` traces or within the batch itself.
 * Returns `{ conflictMessage, traceIds }` when a cycle is detected, or `null` when consistent.
 */
export function detectOrderCycleConflict(
  candidateBatch: TaughtOrderBatch,
  traces: ReadonlyArray<{ id: string; metadata?: Record<string, unknown> }>
): { conflictMessage: string; traceIds: string[] } | null {
  const posets = buildAxisPosets(traces);
  // Incrementally test each new edge in the batch:
  const workingTraces = [...traces];
  for (const edge of candidateBatch.edges) {
    if (edge.greater === edge.lesser) {
      return {
        conflictMessage: `That would violate strict order: ${edge.greater} cannot be strictly ${edge.axisId} than itself — did you mean to compare two different entities?`,
        traceIds: []
      };
    }
    const currentPoset = posets.get(edge.axisId);
    if (currentPoset !== undefined) {
      // Adding `edge.greater > edge.lesser` creates a cycle iff `edge.lesser >* edge.greater` already holds!
      const reversePath = findPosetPath(currentPoset, edge.lesser, edge.greater);
      if (reversePath !== null) {
        const axis = currentPoset.axis;
        const traceIds = [...new Set(reversePath.edges.map((e) => e.traceId).filter((x): x is string => x !== null))];
        const chainStr = reversePath.nodes.join(` > `);
        return {
          conflictMessage: `That contradicts the established ${axis.axisId} order (${chainStr} along "${axis.posComp}"), so ${edge.greater} cannot also be ${axis.posComp} ${edge.lesser} — would you like to revise the earlier comparison?`,
          traceIds
        };
      }
    }
    // Tentatively fold `edge` into `posets` to catch intra-batch cycles ("A > B. B > C. C > A."):
    workingTraces.push({ id: '__pending__', metadata: { kind: 'taught-order', edges: [edge] } });
    const rebuilt = buildAxisPosets(workingTraces);
    const updated = rebuilt.get(edge.axisId);
    if (updated !== undefined) posets.set(edge.axisId, updated);
  }
  return null;
}

function cap(s: string): string {
  return s.length === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1);
}

function traceIdsOf(edges: readonly IndexedOrderEdge[]): string[] {
  const s = new Set<string>();
  for (const e of edges) if (e.traceId !== null) s.add(e.traceId);
  return [...s];
}

function allPosetEdges(poset: AxisPoset, subset?: ReadonlySet<string>): IndexedOrderEdge[] {
  const out: IndexedOrderEdge[] = [];
  for (const list of poset.outGreaterToLesser.values()) {
    for (const e of list) {
      if (subset === undefined || (subset.has(e.greater) && subset.has(e.lesser))) {
        out.push(e);
      }
    }
  }
  return out;
}

/**
 * Evaluate pairwise comparative, superlative extrema, linear-extension ranking,
 * and one-shot inline `"If A is taller than B and ..."` queries.
 */
export function evaluateComparativeQuery(
  rawUtterance: string,
  traces: ReadonlyArray<{ id: string; metadata?: Record<string, unknown> }>
): ComparativeQueryResult | null {
  let trimmed = rawUtterance.trim().replace(/[?!.]+$/, '').trim();
  if (trimmed.length === 0) return null;

  // Support inline hypothetical premises:
  //   "If A is faster than B and C is slower than B, is A faster than C?"
  //   "Suppose Alice is taller than Bob and Bob is taller than Carol. Who is shortest?"
  const inlineEdges: CanonicalOrderEdge[] = [];
  const inlineMatch =
    trimmed.match(/^(?:if|suppose|assuming|given\s+that)\s+(.+?)(?:,\s*(?:then\s+)?|\.\s+)(is\s+.+|who\s+.+|which\s+.+|order\s+.+|rank\s+.+)$/i);
  if (inlineMatch !== null) {
    const premiseParts = inlineMatch[1]
      .split(/\s+and\s+|,\s*(?:and\s+)?|;\s*/i)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    let allParsed = premiseParts.length > 0;
    for (const part of premiseParts) {
      const pe = parseSingleOrderClause(part);
      if (pe === null) {
        allParsed = false;
        break;
      }
      inlineEdges.push(pe);
    }
    if (allParsed) {
      trimmed = inlineMatch[2].trim();
    } else {
      inlineEdges.length = 0;
    }
  }

  const isInlineOnly = inlineEdges.length > 0;

  // ── 1. Pairwise Comparative Question (`"Is Mercury smaller than Jupiter?"` / `"Is Jupiter larger than Mercury?"`) ──
  const pairRe = new RegExp(
    `^(?:is|are|was|were|does)\\s+(.+?)\\s+(?:lie\\s+|sit\\s+|come\\s+|occur\\s+)?(?:to\\s+the\\s+)?(${COMP_ALT_PATTERN})\\s+(.+)$`,
    'i'
  );
  const pairMatch = trimmed.match(pairRe);
  if (pairMatch !== null) {
    const left = cleanEntity(pairMatch[1]);
    const relPhrase = pairMatch[2].toLowerCase().replace(/\s+/g, ' ');
    const right = cleanEntity(pairMatch[3]);
    const mapping = COMP_LOOKUP.get(relPhrase);
    if (mapping === undefined || !isValidOrderEntity(left) || !isValidOrderEntity(right)) return null;

    const posets = buildAxisPosets(traces, inlineEdges);
    const poset = posets.get(mapping.axis.axisId);
    if (poset === undefined || (!poset.nodes.has(left) && !poset.nodes.has(right))) {
      return null;
    }

    const wantHigh = mapping.polarity === 1 ? left : right;
    const wantLow = mapping.polarity === 1 ? right : left;

    const forward = findPosetPath(poset, wantHigh, wantLow);
    if (forward !== null) {
      const chainArrow =
        mapping.polarity === 1
          ? forward.nodes.join(' > ')
          : [...forward.nodes].reverse().join(' < ');
      return {
        concept: left,
        response: `Yes — ${left} is ${relPhrase} ${right} (${chainArrow}).`,
        traceIds: traceIdsOf(forward.edges),
        abstained: false,
        inlineHypothetical: isInlineOnly && traceIdsOf(forward.edges).length === 0
      };
    }

    const reverse = findPosetPath(poset, wantLow, wantHigh);
    if (reverse !== null) {
      const oppositePhrase = mapping.polarity === 1 ? mapping.axis.negComp : mapping.axis.posComp;
      const chainArrow =
        mapping.polarity === 1
          ? reverse.nodes.join(' > ')
          : [...reverse.nodes].reverse().join(' < ');
      return {
        concept: left,
        response: `No — ${left} is ${oppositePhrase} ${right} (${chainArrow}).`,
        traceIds: traceIdsOf(reverse.edges),
        abstained: false,
        inlineHypothetical: isInlineOnly && traceIdsOf(reverse.edges).length === 0
      };
    }

    // Both nodes exist in the poset (or one exists), so their relative order is genuinely underdetermined in the branching poset!
    return {
      concept: left,
      response: `I cannot determine whether ${left} is ${relPhrase} ${right} — their relative ${mapping.axis.axisId} order is undetermined from what I have been taught. Could you tell me how ${left} and ${right} compare?`,
      traceIds: [],
      abstained: true
    };
  }

  // ── 2. Superlative Extrema (`"Who is tallest?"` / `"Which planet is smallest?"` / `"Which is largest among A, B, and C?"`) ──
  const superRe = new RegExp(
    `^(?:who|which(?:\\s+[a-z][a-z-]*)?|what)\\s+(?:is|are|was|were|comes?)\\s+(?:the\\s+)?(${SUPER_ALT_PATTERN})(?:\\s+(?:among|of|between|in)\\s+(.+))?$`,
    'i'
  );
  const superMatch = trimmed.match(superRe);
  if (superMatch !== null) {
    const supPhrase = superMatch[1].toLowerCase().replace(/\s+/g, ' ');
    const rawCandidateScope = superMatch[2];
    const mapping = SUPER_LOOKUP.get(supPhrase);
    if (mapping === undefined) return null;

    const posets = buildAxisPosets(traces, inlineEdges);
    const poset = posets.get(mapping.axis.axisId);
    if (poset === undefined || poset.nodes.size < 2) return null;

    let candidates: string[] = [...poset.nodes];
    if (rawCandidateScope !== undefined) {
      const parsedScope = rawCandidateScope
        .split(/,\s*(?:and\s+)?|\s+and\s+/i)
        .map(cleanEntity)
        .filter((c) => poset.nodes.has(c));
      if (parsedScope.length >= 2) candidates = parsedScope;
    }

    // An element `x` in `candidates` is maximal (polarity +1) iff NO `y != x` in `candidates` has `y >* x`,
    // and minimal (polarity -1) iff NO `y != x` in `candidates` has `x >* y`:
    const extrema = candidates.filter((x) =>
      candidates.every((y) => {
        if (x === y) return true;
        return mapping.polarity === 1
          ? findPosetPath(poset, y, x) === null
          : findPosetPath(poset, x, y) === null;
      })
    );

    if (extrema.length === 1) {
      const winner = extrema[0];
      // Verify `winner` actually dominates (or is dominated by) EVERY other candidate (true unique extremum, not an isolated component!):
      const comparableToAll = candidates.every(
        (y) =>
          y === winner ||
          (mapping.polarity === 1
            ? findPosetPath(poset, winner, y) !== null
            : findPosetPath(poset, y, winner) !== null)
      );
      if (comparableToAll) {
        const usedEdges = allPosetEdges(poset);
        const tids = traceIdsOf(usedEdges);
        return {
          concept: winner,
          response: `${cap(winner)} is the ${supPhrase}.`,
          traceIds: tids,
          abstained: false,
          inlineHypothetical: isInlineOnly && tids.length === 0
        };
      }
    }

    // Multiple incomparable maximal/minimal elements in a branching poset -> honest abstention naming the tied candidates!
    return {
      concept: extrema[0] ?? mapping.axis.axisId,
      response: `I cannot determine a single ${supPhrase} because ${extrema.join(' and ')} are not yet compared with each other — which of ${extrema.join(' or ')} is ${mapping.polarity === 1 ? mapping.axis.posComp : mapping.axis.negComp} the other?`,
      traceIds: [],
      abstained: true
    };
  }

  // ── 3. Full Linear-Extension Ordering (`"Order them from smallest to largest"` / `"Rank Mercury, Venus, Earth, and Jupiter from largest to smallest"`) ──
  const orderRe = new RegExp(
    `^(?:order|rank|sort|list)\\s+(.+?)\\s+from\\s+(?:the\\s+)?(${SUPER_ALT_PATTERN})\\s+to\\s+(?:the\\s+)?(${SUPER_ALT_PATTERN})$`,
    'i'
  );
  const orderMatch = trimmed.match(orderRe);
  if (orderMatch !== null) {
    const rawTargetList = orderMatch[1].trim();
    const fromSup = orderMatch[2].toLowerCase().replace(/\s+/g, ' ');
    const toSup = orderMatch[3].toLowerCase().replace(/\s+/g, ' ');
    const mapFrom = SUPER_LOOKUP.get(fromSup);
    const mapTo = SUPER_LOOKUP.get(toSup);
    if (!mapFrom || !mapTo || mapFrom.axis.axisId !== mapTo.axis.axisId || mapFrom.polarity === mapTo.polarity) {
      return null;
    }

    const posets = buildAxisPosets(traces, inlineEdges);
    const poset = posets.get(mapFrom.axis.axisId);
    if (poset === undefined || poset.nodes.size < 2) return null;

    let items = [...poset.nodes];
    if (!/^(?:them|these|those|all(?:\s+of\s+them)?|the\s+[a-z]+)$/i.test(rawTargetList)) {
      const explicit = rawTargetList
        .split(/,\s*(?:and\s+)?|\s+and\s+/i)
        .map(cleanEntity)
        .filter((c) => poset.nodes.has(c));
      if (explicit.length >= 2) items = explicit;
    }

    // Check total orderability over `items`: every pair `(x, y)` must be comparable!
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        if (findPosetPath(poset, a, b) === null && findPosetPath(poset, b, a) === null) {
          return {
            concept: a,
            response: `I cannot form a unique total order from ${fromSup} to ${toSup} because ${a} and ${b} are not yet compared — how do ${a} and ${b} compare?`,
            traceIds: [],
            abstained: true
          };
        }
      }
    }

    const sorted = [...items].sort((a, b) => {
      const aGtB = findPosetPath(poset, a, b) !== null;
      if (mapFrom.polarity === 1) {
        // High (`largest`) -> Low (`smallest`)
        return aGtB ? -1 : 1;
      }
      // Low (`smallest`) -> High (`largest`)
      return aGtB ? 1 : -1;
    });

    const usedEdges = allPosetEdges(poset);
    const tids = traceIdsOf(usedEdges);
    const joinSym = mapFrom.polarity === 1 ? ' > ' : ' < ';
    return {
      concept: sorted[0],
      response: `From ${fromSup} to ${toSup}: ${sorted.join(joinSym)}.`,
      traceIds: tids,
      abstained: false,
      inlineHypothetical: isInlineOnly && tids.length === 0
    };
  }

  return null;
}
