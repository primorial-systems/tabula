/**
 * QUANTITATIVE PART-COUNT KNOWLEDGE & INHERITANCE (Phase 16B).
 *
 * Bridges conversational world knowledge ("An elephant has 4 legs.",
 * "An insect has 6 legs.", "A beetle is an insect.") with exact symbolic
 * rewrite arithmetic ("35 elephants and 48 tigers — how many legs in all?"
 * -> `dig.add(dig.mul(35, 4), dig.mul(48, 4))` -> `332`).
 *
 * Honesty contract:
 *   - Every quantitative part count lives as an explicit memory trace
 *     (`metadata.kind === 'taught-part-count'`) or a confirmed-false negation
 *     (`(subject, 'has-part', part)` -> `0`), never hardcoded in code.
 *   - Inheritance walks non-denied `is-a` paths breadth-first; if two
 *     nearest ancestors at the same depth disagree on the count, inheritance
 *     abstains rather than guessing.
 *   - If ANY entity kind in a multi-entity part-count word problem lacks a
 *     known part count, the story engine declines and `missingPartCountAsk`
 *     names the exact missing fact to ask the user.
 */

import type { DeniedClaim } from '../chain';
import type { Negation, Relation, RelationPredicate } from '../relations';
import { article } from '../textUtils';

export interface PartCountTraceLike {
  readonly id: string;
  readonly content: string;
  readonly metadata?: Record<string, unknown>;
}

export interface TaughtPartCount {
  readonly subject: string;
  readonly part: string;
  readonly count: number;
  readonly sentence: string;
}

export interface ResolvedPartCount {
  readonly subject: string;
  readonly part: string;
  readonly count: number;
  /** `null` when held directly on `subject`, otherwise the nearest `is-a` ancestor holding the count. */
  readonly via: string | null;
  /** Backing `taught-part-count` trace ID (`null` when derived from a taught `0` negation). */
  readonly traceId: string | null;
  /** Backing relation/negation edges for `auditAnswer` provenance. */
  readonly edges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
}

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  no: 0,
  zero: 0,
  one: 1,
  a: 1,
  an: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100
};

const PRONOUN_OR_PERSON_STOP = new Set([
  'i', 'you', 'we', 'they', 'he', 'she', 'it', 'there', 'here', 'this', 'that', 'these', 'those',
  'who', 'what', 'which', 'someone', 'anyone', 'everyone', 'nobody', 'somebody'
]);

const IRREGULAR_SINGULAR: Readonly<Record<string, string>> = {
  feet: 'foot',
  teeth: 'tooth',
  geese: 'goose',
  mice: 'mouse',
  men: 'man',
  women: 'woman',
  children: 'child',
  leaves: 'leaf',
  wolves: 'wolf',
  knives: 'knife',
  halves: 'half',
  calves: 'calf',
  hooves: 'hoof',
  antennae: 'antenna',
  octopi: 'octopus',
  cacti: 'cactus',
  fungi: 'fungus',
  nuclei: 'nucleus'
};

export function canonicalSingularNoun(raw: string): string {
  const w = raw.trim().toLowerCase().replace(/^['"]+|['"]+$/g, '');
  if (IRREGULAR_SINGULAR[w] !== undefined) return IRREGULAR_SINGULAR[w];
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ves') && w.length > 4) return `${w.slice(0, -3)}f`;
  if (/(?:ches|shes|xes|zes|sses)$/.test(w) && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is') && w.length > 2) {
    return w.slice(0, -1);
  }
  return w;
}

export function pluralizePartNoun(singular: string, count: number): string {
  if (count === 1) return singular;
  if (singular === 'foot') return 'feet';
  if (singular === 'tooth') return 'teeth';
  if (singular === 'leaf') return 'leaves';
  if (singular === 'hoof') return 'hooves';
  if (singular.endsWith('y') && !/[aeiou]y$/.test(singular)) return `${singular.slice(0, -1)}ies`;
  if (/(?:s|x|z|ch|sh)$/.test(singular)) return `${singular}es`;
  return `${singular}s`;
}

function parseSmallCountToken(raw: string): number | null {
  const token = raw.trim().toLowerCase();
  if (/^\d+$/.test(token)) {
    const n = Number(token);
    return Number.isSafeInteger(n) && n >= 0 && n <= 100_000 ? n : null;
  }
  if (NUMBER_WORDS[token] !== undefined) return NUMBER_WORDS[token];
  if (token.includes('-')) {
    const [tensStr, onesStr] = token.split('-');
    const tens = NUMBER_WORDS[tensStr];
    const ones = NUMBER_WORDS[onesStr];
    if (tens !== undefined && tens >= 20 && ones !== undefined && ones >= 1 && ones <= 9) {
      return tens + ones;
    }
  }
  return null;
}

/**
 * Parse a generic class part-count teaching sentence such as:
 *   - "An elephant has 4 legs."
 *   - "Bicycles have two wheels."
 *   - "Every insect has 6 legs."
 *   - "A snake has 0 legs." / "A snake has no legs."
 *
 * Rejects questions, multi-sentence word problems, and pronoun/proper-name
 * episodic statements ("John has 3 apples").
 */
export function parseTaughtPartCountSentence(text: string): TaughtPartCount | null {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.includes('?')) return null;
  if (/\bhow\s+(?:many|much)\b/i.test(trimmed)) return null;
  // Must be a single standalone sentence (no embedded period followed by more words).
  const cleaned = trimmed.replace(/[.!]+$/, '').trim();
  if (/[.!?]/.test(cleaned)) return null;

  // Shape A: "A/An/Every/Each <singular> has <count> <part(s)>"
  const singularMatch = cleaned.match(
    /^(?:a|an|every|each)\s+([a-z][a-z-]{1,28})\s+has\s+(\d+|[a-z]+(?:-[a-z]+)?)\s+([a-z][a-z-]{1,28})$/i
  );
  if (singularMatch !== null) {
    const rawSubj = singularMatch[1];
    const count = parseSmallCountToken(singularMatch[2]);
    const rawPart = singularMatch[3];
    const subject = canonicalSingularNoun(rawSubj);
    const part = canonicalSingularNoun(rawPart);
    if (
      count !== null &&
      !PRONOUN_OR_PERSON_STOP.has(subject) &&
      !PRONOUN_OR_PERSON_STOP.has(part) &&
      subject !== part
    ) {
      // Avoid intercepting "1 kilometer has 1000 meters" unit-scale teachings (`parseUnitScaleSentence` runs before this).
      return { subject, part, count, sentence: trimmed };
    }
  }

  // Shape B: "<PluralNouns> have <count> <part(s)>" (e.g. "Elephants have 4 legs", "Cars have four wheels")
  const pluralMatch = cleaned.match(
    /^(?:all\s+)?([a-z][a-z-]{2,28}s)\s+have\s+(\d+|[a-z]+(?:-[a-z]+)?)\s+([a-z][a-z-]{1,28})$/i
  );
  if (pluralMatch !== null) {
    const rawSubj = pluralMatch[1];
    // Guard against capitalized personal names ending in 's' ("James", "Lucas", "Thomas") when mid-case or non-plural:
    const subject = canonicalSingularNoun(rawSubj);
    const count = parseSmallCountToken(pluralMatch[2]);
    const part = canonicalSingularNoun(pluralMatch[3]);
    if (
      count !== null &&
      subject !== rawSubj.toLowerCase() &&
      !PRONOUN_OR_PERSON_STOP.has(subject) &&
      !PRONOUN_OR_PERSON_STOP.has(part) &&
      subject !== part
    ) {
      return { subject, part, count, sentence: trimmed };
    }
  }

  return null;
}

/**
 * Parse a direct part-count question:
 *   - "How many legs does an elephant have?"
 *   - "How many wheels do bicycles have?"
 */
export function parsePartCountQuestion(text: string): { subject: string; part: string } | null {
  const cleaned = text.trim().replace(/[?.!]+$/, '').trim();
  const match = cleaned.match(
    /^how\s+many\s+([a-z][a-z-]{1,28})\s+(?:does|do)\s+(?:(?:a|an|the|every|each)\s+)?([a-z][a-z-]{1,28})\s+have$/i
  );
  if (match === null) return null;
  const part = canonicalSingularNoun(match[1]);
  const subject = canonicalSingularNoun(match[2]);
  if (PRONOUN_OR_PERSON_STOP.has(subject) || PRONOUN_OR_PERSON_STOP.has(part)) return null;
  return { subject, part };
}

/**
 * Resolve `(subject, part)` -> exact numeric count from taught memory traces,
 * confirmed-false negations (`0`), or shortest-path `is-a` inheritance.
 */
export function resolvePartCount(
  subjectRaw: string,
  partRaw: string,
  traces: readonly PartCountTraceLike[],
  relations: readonly Relation[],
  negations: readonly Negation[],
  denied: DeniedClaim
): ResolvedPartCount | null {
  const subject = canonicalSingularNoun(subjectRaw);
  const part = canonicalSingularNoun(partRaw);

  // Build latest taught map `(subj\0part)` -> `{ count, traceId }` (later teachings override earlier ones).
  const directMap = new Map<string, { count: number; traceId: string }>();
  for (const trace of traces) {
    const meta = trace.metadata;
    if (
      meta?.kind === 'taught-part-count' &&
      typeof meta.subject === 'string' &&
      typeof meta.part === 'string' &&
      typeof meta.count === 'number' &&
      Number.isFinite(meta.count)
    ) {
      const s = canonicalSingularNoun(meta.subject);
      const p = canonicalSingularNoun(meta.part);
      directMap.set(`${s}\u0000${p}`, { count: meta.count, traceId: trace.id });
    }
  }

  const hasNegation = (s: string): Negation | null =>
    negations.find(
      (n) =>
        canonicalSingularNoun(n.subject) === s &&
        n.predicate === 'has-part' &&
        canonicalSingularNoun(n.object) === part
    ) ?? null;

  // 1. Explicit subject-level negation ("a snake does not have legs") -> 0.
  const directNeg = hasNegation(subject);
  if (directNeg !== null) {
    return {
      subject,
      part,
      count: 0,
      via: null,
      traceId: null,
      edges: [{ subject: directNeg.subject, predicate: 'has-part', object: directNeg.object }]
    };
  }

  // 2. Direct taught count on `subject`.
  const direct = directMap.get(`${subject}\u0000${part}`);
  if (direct !== undefined) {
    const matchingEdge = relations.find(
      (r) =>
        canonicalSingularNoun(r.subject) === subject &&
        r.predicate === 'has-part' &&
        canonicalSingularNoun(r.object) === part
    );
    return {
      subject,
      part,
      count: direct.count,
      via: null,
      traceId: direct.traceId,
      edges: matchingEdge !== undefined ? [{ subject: matchingEdge.subject, predicate: 'has-part', object: matchingEdge.object }] : []
    };
  }

  // 3. Taxonomic `is-a` BFS inheritance (up to 4 hops).
  const isAByChild = new Map<string, Relation[]>();
  for (const r of relations) {
    if (r.predicate !== 'is-a') continue;
    if (denied(r.subject, 'is-a', r.object)) continue;
    const child = canonicalSingularNoun(r.subject);
    const list = isAByChild.get(child) ?? [];
    list.push(r);
    isAByChild.set(child, list);
  }

  const visited = new Set<string>([subject]);
  const parentLink = new Map<string, { prev: string; edge: Relation }>();
  let frontier: string[] = [subject];

  for (let depth = 0; depth < 4 && frontier.length > 0; depth += 1) {
    const next: string[] = [];
    const hitsAtDepth: Array<{ ancestor: string; count: number; traceId: string | null; negEdge?: Negation }> = [];

    for (const cur of frontier) {
      for (const edge of isAByChild.get(cur) ?? []) {
        const parent = canonicalSingularNoun(edge.object);
        if (visited.has(parent)) continue;
        visited.add(parent);
        parentLink.set(parent, { prev: cur, edge });
        next.push(parent);

        const ancNeg = hasNegation(parent);
        if (ancNeg !== null) {
          hitsAtDepth.push({ ancestor: parent, count: 0, traceId: null, negEdge: ancNeg });
          continue;
        }
        const ancDirect = directMap.get(`${parent}\u0000${part}`);
        if (ancDirect !== undefined) {
          hitsAtDepth.push({ ancestor: parent, count: ancDirect.count, traceId: ancDirect.traceId });
        }
      }
    }

    if (hitsAtDepth.length > 0) {
      // Unanimity check at this shortest depth: conflicting counts across sibling parents abstain honestly.
      const firstCount = hitsAtDepth[0].count;
      if (!hitsAtDepth.every((h) => h.count === firstCount)) return null;
      const chosen = hitsAtDepth[0];
      const hops: Array<{ subject: string; predicate: RelationPredicate; object: string }> = [];
      let cur = chosen.ancestor;
      while (cur !== subject) {
        const step = parentLink.get(cur);
        if (step === undefined) break;
        hops.push({ subject: step.edge.subject, predicate: 'is-a', object: step.edge.object });
        cur = step.prev;
      }
      hops.reverse();
      if (chosen.negEdge !== undefined) {
        hops.push({ subject: chosen.negEdge.subject, predicate: 'has-part', object: chosen.negEdge.object });
      } else {
        const ancEdge = relations.find(
          (r) =>
            canonicalSingularNoun(r.subject) === chosen.ancestor &&
            r.predicate === 'has-part' &&
            canonicalSingularNoun(r.object) === part
        );
        if (ancEdge !== undefined) {
          hops.push({ subject: ancEdge.subject, predicate: 'has-part', object: ancEdge.object });
        }
      }
      return {
        subject,
        part,
        count: chosen.count,
        via: chosen.ancestor,
        traceId: chosen.traceId,
        edges: hops
      };
    }

    frontier = next;
  }

  return null;
}

/**
 * When a multi-entity word problem asks `"How many <parts> ..."` over counted
 * entity nouns (e.g. `"35 elephants and 48 tigers — how many legs?"`) and
 * `partCountOf` is missing for at least one entity, return a targeted honest
 * `ask` naming the exact missing part-count fact!
 */
const COMMON_PART_NOUNS = new Set([
  'leg', 'wheel', 'wing', 'foot', 'paw', 'claw', 'horn', 'tail', 'eye', 'ear',
  'toe', 'finger', 'arm', 'hand', 'head', 'fin', 'tentacle', 'antenna', 'petal',
  'leaf', 'branch', 'tire', 'pedal', 'side', 'corner', 'angle', 'vertex', 'face', 'edge'
]);

const NON_ENTITY_AFTER_NUM = new Set([
  'more', 'other', 'extra', 'new', 'additional', 'of', 'the', 'a', 'an', 'in', 'on', 'at', 'per', 'each', 'every'
]);

export function detectMissingPartCountInStory(
  prompt: string,
  hasPartFn: (entity: string, part: string) => boolean,
  partCountOfFn: (entity: string, part: string) => number | null
): { missingEntity: string; part: string; ask: string } | null {
  const qIdx = prompt.search(/\bhow\s+many\s+([a-z]+)\b/i);
  if (qIdx <= 0) return null;
  const body = prompt.slice(0, qIdx);
  const question = prompt.slice(qIdx);
  const askedRaw = question.match(/\bhow\s+many\s+([a-z]+)\b/i)?.[1];
  if (askedRaw === undefined) return null;
  const part = canonicalSingularNoun(askedRaw);

  // Extract counted entity nouns right after numbers in the body.
  const entities: string[] = [];
  for (const hit of body.matchAll(/\b\d+\s+([a-z]+)(?:\s+([a-z]+))?/gi)) {
    const w1 = hit[1].toLowerCase();
    const w2 = hit[2]?.toLowerCase();
    const chosen = NON_ENTITY_AFTER_NUM.has(w1) ? w2 : w1;
    if (chosen === undefined) continue;
    const sing = canonicalSingularNoun(chosen);
    if (sing.length > 1 && sing !== part && !entities.includes(sing)) {
      entities.push(sing);
    }
  }
  if (entities.length === 0) return null;

  const looksLikePartProblem =
    COMMON_PART_NOUNS.has(part) ||
    entities.some((e) => hasPartFn(e, part) || partCountOfFn(e, part) !== null);
  if (!looksLikePartProblem) return null;

  const missing = entities.find((e) => partCountOfFn(e, part) === null);
  if (missing === undefined) return null;
  const pluralPart = pluralizePartNoun(part, 2);
  return {
    missingEntity: missing,
    part,
    ask: `I do not know how many ${pluralPart} ${article(missing)} ${missing} has yet. Could you teach me?`
  };
}
