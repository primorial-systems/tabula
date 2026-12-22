/**
 * ORDERED MULTI-STEP PROCEDURAL MEMORY & NON-COMMUTATIVE HOLONOMY VERIFICATION (Phase 17B).
 *
 * Unordered bag-of-edges and commutative FHRR bundles cannot distinguish
 * `purge chamber -> ignite plasma` from `ignite plasma -> purge chamber`.
 * This faculty parses multi-step procedures and precedence chains taught in
 * natural language, encodes their non-commutative order invariant through
 * `SequenceHolonomyPort` (`TabulaExtensionSuite.sequenceHolonomy` — 8D
 * Cayley-Dickson Octonion composition in Open-Core, or external extension
 * holonomy registers when attached), stores them as memory traces
 * (`kind: 'taught-procedure'`), and answers step-order, prerequisite,
 * successor, and full-protocol queries with verifiable trace provenance.
 */

import type { SequenceHolonomyPort, SequenceStepToken } from '@primorial/tabula-core';
import { isContentWord, tokenizeText } from './context';
import { primeSignature } from './primeSignature';

export interface TaughtProcedure {
  readonly goal: string;
  readonly steps: readonly string[];
  readonly sentence: string;
}

export interface StoredProcedureRecord {
  readonly traceId: string;
  readonly goal: string;
  readonly steps: readonly string[];
  readonly invariantKey: string;
}

export interface ProceduralQueryResult {
  readonly concept: string;
  readonly response: string;
  readonly traceIds: readonly string[];
  readonly abstained: boolean;
  readonly divergence?: number;
}

const STEP_SPLIT_RE =
  /(?:,\s*(?:and\s+)?(?:then|next|after\s+that|afterwards|subsequently|finally|lastly)\b|\s*;\s*(?:(?:then|next|after\s+that|finally|lastly)\s+)?|\s+(?:and\s+)?(?:then|finally|lastly)\s+|\s*,\s*(?=(?:first|second|third|fourth|fifth|sixth|seventh|eighth|\d+[.)])\b))/i;

const LEADING_ORDINAL_RE =
  /^(?:(?:first|firstly|second|secondly|third|thirdly|fourth|fifth|sixth|seventh|eighth|ninth|tenth|next|then|after\s+that|afterwards|finally|lastly|and)\b[,:\s-]*|\d+[.)]\s*)+/i;

function cleanStepClause(raw: string): string {
  return raw
    .trim()
    .replace(/^[,\s;:-]+|[.!?,;:\s]+$/g, '')
    .replace(LEADING_ORDINAL_RE, '')
    .replace(/^(?:you\s+(?:must|should|need\s+to|have\s+to)?\s*|we\s+(?:must|should)?\s*)/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function cleanGoalPhrase(raw: string): string {
  return raw
    .trim()
    .replace(/^[,\s;:-]+|[.!?,;:\s]+$/g, '')
    .replace(/^(?:how\s+to\s+|to\s+)/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Light morphological stemmer so `"igniting"` <-> `"ignite"` and `"finance"` <-> `"financial"`. */
export function stemProceduralToken(word: string): string {
  const w = word.toLowerCase();
  if (w.length <= 3) return w;
  if (w.endsWith('istry') && w.length >= 7) return w.slice(0, -5); // chemistry -> chem
  if (w.endsWith('ical') && w.length >= 6) return w.slice(0, -4); // chemical -> chem, biological -> biolog
  if (w.endsWith('ogy') && w.length >= 6) return w.slice(0, -3); // biology -> biolog
  if (w.endsWith('ial') && w.length >= 6) return w.slice(0, -3); // financial -> financ
  if (w.endsWith('al') && w.length >= 7) return w.slice(0, -2); // musical -> music
  if (w.endsWith('ing') && w.length >= 6) {
    const base = w.slice(0, -3);
    // Double-consonantgerund: "stopping" -> "stop", "running" -> "run"
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2] && !/[aeiou]/.test(base[base.length - 1])) {
      return base.slice(0, -1);
    }
    // Silent-e restoration handled by comparing against stem(target) where "ignite" -> "ignit"!
    return base;
  }
  if (w.endsWith('ied') && w.length >= 5) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ies') && w.length >= 5) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ed') && w.length >= 5) {
    const base = w.slice(0, -2);
    if (base.length >= 3 && base[base.length - 1] === base[base.length - 2] && !/[aeiou]/.test(base[base.length - 1])) {
      return base.slice(0, -1);
    }
    return base;
  }
  if (w.endsWith('e') && w.length >= 5) return w.slice(0, -1);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length >= 4) return w.slice(0, -1);
  return w;
}

const PROCEDURAL_STOPWORDS = new Set([
  'a', 'an', 'the', 'to', 'of', 'in', 'on', 'at', 'by', 'with', 'for', 'from', 'into', 'onto',
  'it', 'them', 'your', 'our', 'my', 'must', 'should', 'can', 'may', 'before', 'after', 'step'
]);

function contentStems(phrase: string): string[] {
  const rawTokens = tokenizeText(phrase);
  const stems: string[] = [];
  for (const tok of rawTokens) {
    if (PROCEDURAL_STOPWORDS.has(tok)) continue;
    if (!isContentWord(tok) && tok.length < 3) continue;
    const st = stemProceduralToken(tok);
    if (st.length >= 2 && !stems.includes(st)) stems.push(st);
  }
  return stems;
}

function splitProceduralBody(body: string): string[] {
  const trimmed = body.trim().replace(/[.!]+$/, '').trim();
  if (trimmed.length === 0) return [];

  // Numbered steps: "1. seal vessel 2. purge chamber 3. ignite plasma"
  if (/\b1[.)]\s+/.test(trimmed) && /\b2[.)]\s+/.test(trimmed)) {
    return trimmed
      .split(/\s*(?:^|[,;\s])\d+[.)]\s+/)
      .map(cleanStepClause)
      .filter((s) => s.length >= 2);
  }

  let parts = trimmed.split(STEP_SPLIT_RE).map(cleanStepClause).filter((s) => s.length >= 2);
  // Also split comma-separated clauses when >= 3 verb phrases or explicit colon header:
  if (parts.length === 1 && trimmed.includes(',')) {
    parts = trimmed
      .split(/\s*,\s*(?:and\s+)?/)
      .map(cleanStepClause)
      .filter((s) => s.length >= 2);
  } else if (parts.length >= 2) {
    // Expand any leading comma-list inside part[0], e.g. "mix the dough, knead the dough, then bake the loaf"
    const expanded: string[] = [];
    for (const part of parts) {
      if (part.includes(',')) {
        const sub = part
          .split(/\s*,\s*(?:and\s+)?/)
          .map(cleanStepClause)
          .filter((s) => s.length >= 2);
        if (sub.length >= 2 && sub.every((c) => contentStems(c).length >= 1)) {
          expanded.push(...sub);
          continue;
        }
      }
      expanded.push(part);
    }
    parts = expanded;
  }

  // Deduplicate adjacent identical steps while preserving order:
  const out: string[] = [];
  for (const step of parts) {
    if (out.length === 0 || out[out.length - 1] !== step) out.push(step);
  }
  return out;
}

/**
 * Parse a declarative procedural teaching utterance into an ordered step list.
 * Returns `null` for questions, conditionals (`"If ..., ..."`), and non-procedural facts.
 */
export function parseTaughtProcedureSentence(rawText: string): TaughtProcedure | null {
  const trimmed = rawText.trim();
  if (trimmed.length === 0 || /\?\s*$/.test(trimmed)) return null;
  if (/^if\b/i.test(trimmed)) return null;

  // 1. "To <goal>: first <s1>, then <s2>, ..." or "To <goal>, first <s1>, then <s2>..."
  const toHeader =
    trimmed.match(/^to\s+([a-z0-9][a-z0-9\s-]{2,48}?)\s*:\s*(.+)$/i) ??
    trimmed.match(/^to\s+([a-z0-9][a-z0-9\s-]{2,48}?)\s*,\s*(first\b.+)$/i);
  if (toHeader !== null) {
    const goal = cleanGoalPhrase(toHeader[1]);
    const steps = splitProceduralBody(toHeader[2]);
    if (goal.length >= 2 && steps.length >= 2 && steps.length <= 12) {
      return { goal, steps, sentence: trimmed };
    }
  }

  // 2. "The steps/procedure/protocol/stages to/for/of <goal> are: <s1>, <s2>, ..."
  const stepsHeader = trimmed.match(
    /^(?:the\s+)?(?:steps|procedure|protocol|stages|process)\s+(?:to|for|of|in)\s+([a-z0-9][a-z0-9\s-]{2,48}?)\s*(?::|\s+(?:is|are)\s*:?)\s*(.+)$/i
  );
  if (stepsHeader !== null) {
    const goal = cleanGoalPhrase(stepsHeader[1]);
    const steps = splitProceduralBody(stepsHeader[2]);
    if (goal.length >= 2 && steps.length >= 2 && steps.length <= 12) {
      return { goal, steps, sentence: trimmed };
    }
  }

  // 3. Precedence chain: "In <process>: <A> comes before <B>, <B> comes before <C>."
  const chainHeader = trimmed.match(/^in\s+([a-z0-9][a-z0-9\s-]{2,48}?)\s*[,:]\s*(.+)$/i);
  if (chainHeader !== null && /\bbefore\b/i.test(chainHeader[2])) {
    const goal = cleanGoalPhrase(chainHeader[1]);
    const clauses = chainHeader[2]
      .replace(/[.!]+$/, '')
      .split(/\s*(?:,|;|\band\b)\s*/i)
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
    const edges: Array<[string, string]> = [];
    for (const clause of clauses) {
      const m = clause.match(/^(.+?)\s+(?:comes|happens|occurs|must\s+come|must\s+happen)\s+before\s+(.+)$/i);
      if (m === null) {
        edges.length = 0;
        break;
      }
      const a = cleanStepClause(m[1]);
      const b = cleanStepClause(m[2]);
      if (a.length < 2 || b.length < 2 || a === b) {
        edges.length = 0;
        break;
      }
      edges.push([a, b]);
    }
    if (goal.length >= 2 && edges.length >= 1) {
      const ordered = topologicalLinearOrder(edges);
      if (ordered !== null && ordered.length >= 2 && ordered.length <= 12) {
        return { goal, steps: ordered, sentence: trimmed };
      }
    }
  }

  return null;
}

function topologicalLinearOrder(edges: ReadonlyArray<readonly [string, string]>): string[] | null {
  const nodes: string[] = [];
  const adj = new Map<string, Set<string>>();
  const inDeg = new Map<string, number>();
  const ensure = (n: string): void => {
    if (!inDeg.has(n)) {
      inDeg.set(n, 0);
      adj.set(n, new Set());
      nodes.push(n);
    }
  };
  for (const [u, v] of edges) {
    ensure(u);
    ensure(v);
    const nexts = adj.get(u)!;
    if (!nexts.has(v)) {
      nexts.add(v);
      inDeg.set(v, (inDeg.get(v) ?? 0) + 1);
    }
  }
  const queue = nodes.filter((n) => (inDeg.get(n) ?? 0) === 0);
  const order: string[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    order.push(cur);
    for (const nxt of adj.get(cur) ?? []) {
      const rem = (inDeg.get(nxt) ?? 1) - 1;
      inDeg.set(nxt, rem);
      if (rem === 0) queue.push(nxt);
    }
  }
  return order.length === nodes.length ? order : null;
}

/** Build `SequenceStepToken[]` for `SequenceHolonomyPort` encoding & non-commutative divergence. */
export function buildProcedureStepTokens(
  steps: readonly string[],
  vocabLookup?: (word: string) => readonly number[] | undefined
): SequenceStepToken[] {
  return steps.map((step) => {
    const stems = tokenizeText(step).filter((w) => !PROCEDURAL_STOPWORDS.has(w));
    const primeSet = new Set<number>();
    for (const w of stems) {
      const sig = vocabLookup?.(w) ?? primeSignature(w);
      for (const p of sig) {
        primeSet.add(p);
        if (primeSet.size >= 8) break;
      }
      if (primeSet.size >= 8) break;
    }
    if (primeSet.size === 0) {
      for (const p of primeSignature(step)) primeSet.add(p);
    }
    return {
      symbol: step,
      primes: [...primeSet]
    };
  });
}

export function extractStoredProcedures(
  traces: ReadonlyArray<{ id: string; content: string; metadata?: Record<string, unknown> }>
): StoredProcedureRecord[] {
  const out: StoredProcedureRecord[] = [];
  for (const tr of traces) {
    const meta = tr.metadata;
    if (meta?.kind !== 'taught-procedure') continue;
    if (typeof meta.goal !== 'string' || !Array.isArray(meta.steps)) continue;
    const steps = meta.steps.filter((s): s is string => typeof s === 'string' && s.length > 0);
    if (steps.length < 2) continue;
    out.push({
      traceId: tr.id,
      goal: meta.goal,
      steps,
      invariantKey: typeof meta.invariantKey === 'string' ? meta.invariantKey : ''
    });
  }
  return out;
}

function stepMatchScore(queryPhrase: string, storedStep: string): number {
  const qNorm = cleanStepClause(queryPhrase);
  const sNorm = cleanStepClause(storedStep);
  if (qNorm.length === 0 || sNorm.length === 0) return 0;
  if (qNorm === sNorm) return 1;
  const qStems = contentStems(qNorm);
  const sStems = contentStems(sNorm);
  if (qStems.length === 0 || sStems.length === 0) return 0;
  let overlap = 0;
  for (const qs of qStems) {
    if (sStems.includes(qs)) overlap += 1;
  }
  if (overlap === 0) return 0;
  // Jaccard + query-coverage blend so `"purging the chamber"` matches `"purge the chamber"` at 1.0:
  const queryCov = overlap / qStems.length;
  const stepCov = overlap / sStems.length;
  return 0.6 * queryCov + 0.4 * stepCov;
}

function findStepIndex(steps: readonly string[], queryPhrase: string, minScore = 0.58): number {
  let bestIdx = -1;
  let bestScore = minScore;
  for (let i = 0; i < steps.length; i += 1) {
    const sc = stepMatchScore(queryPhrase, steps[i]);
    if (sc >= bestScore) {
      bestScore = sc;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function goalMatchScore(queryGoal: string, storedGoal: string): number {
  const qNorm = cleanGoalPhrase(queryGoal);
  const sNorm = cleanGoalPhrase(storedGoal);
  if (qNorm === sNorm) return 1;
  const qStems = contentStems(qNorm);
  const sStems = contentStems(sNorm);
  if (qStems.length === 0 || sStems.length === 0) return 0;
  let overlap = 0;
  for (const qs of qStems) {
    if (sStems.includes(qs)) overlap += 1;
  }
  if (overlap === 0) return 0;
  return overlap / Math.max(qStems.length, sStems.length);
}

/**
 * Evaluate a user question against stored multi-step procedures using
 * `SequenceHolonomyPort` non-commutative order divergence verification.
 */
export function evaluateProceduralQuery(
  rawUtterance: string,
  traces: ReadonlyArray<{ id: string; content: string; metadata?: Record<string, unknown> }>,
  holonomyPort: SequenceHolonomyPort,
  vocabLookup?: (word: string) => readonly number[] | undefined
): ProceduralQueryResult | null {
  const procedures = extractStoredProcedures(traces);
  if (procedures.length === 0) return null;

  const trimmed = rawUtterance.trim().replace(/[?!.]+$/, '').trim();
  if (trimmed.length === 0) return null;

  // 1. Precedence / order-safety queries:
  //    "Can/Should/May I <B> before <A>?"
  //    "Is it safe to <B> before <A>?"
  //    "Does <B> come/happen before/after <A>?"
  const beforeModal =
    trimmed.match(
      /^(?:can|should|may|could|do|must)\s+(?:i|we|you|one)\s+(.+?)\s+(before|after)\s+(.+)$/i
    ) ??
    trimmed.match(
      /^is\s+it\s+(?:safe|okay|ok|valid|correct|allowed)\s+to\s+(.+?)\s+(before|after)\s+(.+)$/i
    ) ??
    trimmed.match(
      /^does\s+(.+?)\s+(?:come|happen|occur|go|run)\s+(before|after)\s+(.+)$/i
    );

  if (beforeModal !== null) {
    const rawFirst = beforeModal[1];
    const rel = beforeModal[2].toLowerCase() as 'before' | 'after';
    const rawSecond = beforeModal[3];

    for (let p = procedures.length - 1; p >= 0; p -= 1) {
      const proc = procedures[p];
      const idxFirst = findStepIndex(proc.steps, rawFirst);
      const idxSecond = findStepIndex(proc.steps, rawSecond);
      if (idxFirst !== -1 && idxSecond !== -1 && idxFirst !== idxSecond) {
        const stepFirst = proc.steps[idxFirst];
        const stepSecond = proc.steps[idxSecond];
        const lo = Math.min(idxFirst, idxSecond);
        const hi = Math.max(idxFirst, idxSecond);
        const canonicalSlice = buildProcedureStepTokens(proc.steps.slice(lo, hi + 1), vocabLookup);
        const swappedSteps = [...proc.steps.slice(lo, hi + 1)];
        const tmp = swappedSteps[0];
        swappedSteps[0] = swappedSteps[swappedSteps.length - 1];
        swappedSteps[swappedSteps.length - 1] = tmp;
        const swappedSlice = buildProcedureStepTokens(swappedSteps, vocabLookup);
        const divergence = holonomyPort.sequenceDivergence(canonicalSlice, swappedSlice);

        const holds = rel === 'before' ? idxFirst < idxSecond : idxFirst > idxSecond;
        if (holds) {
          return {
            concept: proc.goal,
            abstained: false,
            traceIds: [proc.traceId],
            divergence,
            response:
              rel === 'before'
                ? `Yes — in ${proc.goal}, "${stepFirst}" (step ${idxFirst + 1}) comes before "${stepSecond}" (step ${idxSecond + 1}).`
                : `Yes — in ${proc.goal}, "${stepFirst}" (step ${idxFirst + 1}) comes after "${stepSecond}" (step ${idxSecond + 1}).`
          };
        }
        return {
          concept: proc.goal,
          abstained: false,
          traceIds: [proc.traceId],
          divergence,
          response:
            rel === 'before'
              ? `No — in ${proc.goal}, "${stepSecond}" (step ${idxSecond + 1}) must come before "${stepFirst}" (step ${idxFirst + 1}).`
              : `No — in ${proc.goal}, "${stepFirst}" (step ${idxFirst + 1}) comes before "${stepSecond}" (step ${idxSecond + 1}), not after.`
        };
      }
    }
  }

  // 2. All-prerequisites query:
  //    "What must happen before <C>?" / "What steps come before <C>?" / "What are the prerequisites for <C>?"
  const prereqMatch =
    trimmed.match(/^what\s+(?:must|needs\s+to|has\s+to|should)\s+(?:happen|come|be\s+done|occur)\s+before\s+(.+)$/i) ??
    trimmed.match(/^what\s+steps?\s+(?:come|happen|occur)\s+before\s+(.+)$/i) ??
    trimmed.match(/^what\s+(?:are\s+)?the\s+prerequisites?\s+(?:for|to|before)\s+(.+)$/i);
  if (prereqMatch !== null) {
    const targetPhrase = prereqMatch[1];
    for (let p = procedures.length - 1; p >= 0; p -= 1) {
      const proc = procedures[p];
      const idx = findStepIndex(proc.steps, targetPhrase);
      if (idx !== -1) {
        if (idx === 0) {
          return {
            concept: proc.goal,
            abstained: false,
            traceIds: [proc.traceId],
            response: `In ${proc.goal}, "${proc.steps[0]}" is step 1 — no prior steps come before it.`
          };
        }
        const prior = proc.steps
          .slice(0, idx)
          .map((s, i) => `(${i + 1}) ${s}`)
          .join(', then ');
        return {
          concept: proc.goal,
          abstained: false,
          traceIds: [proc.traceId],
          response: `Before "${proc.steps[idx]}" (step ${idx + 1}) in ${proc.goal}, complete: ${prior}.`
        };
      }
    }
  }

  // 3. Immediate successor / predecessor query:
  //    "What comes after <A>?" / "What is the next step after <A>?" / "What do I do after <A>?"
  //    "What comes before <B>?" / "What is the step before <B>?"
  const adjStepMatch =
    trimmed.match(
      /^what\s+(?:comes|happens|is\s+next|is\s+the\s+next\s+step|do\s+(?:i|we)\s+do)\s+(after|before)\s+(.+)$/i
    ) ??
    trimmed.match(/^what\s+is\s+the\s+step\s+(after|before)\s+(.+)$/i);
  if (adjStepMatch !== null) {
    const dir = adjStepMatch[1].toLowerCase() as 'after' | 'before';
    const targetPhrase = adjStepMatch[2];
    for (let p = procedures.length - 1; p >= 0; p -= 1) {
      const proc = procedures[p];
      const idx = findStepIndex(proc.steps, targetPhrase);
      if (idx !== -1) {
        if (dir === 'after') {
          if (idx === proc.steps.length - 1) {
            return {
              concept: proc.goal,
              abstained: false,
              traceIds: [proc.traceId],
              response: `In ${proc.goal}, "${proc.steps[idx]}" (step ${proc.steps.length}) is the final step.`
            };
          }
          return {
            concept: proc.goal,
            abstained: false,
            traceIds: [proc.traceId],
            response: `In ${proc.goal}, after "${proc.steps[idx]}" (step ${idx + 1}) comes "${proc.steps[idx + 1]}" (step ${idx + 2}).`
          };
        }
        if (idx === 0) {
          return {
            concept: proc.goal,
            abstained: false,
            traceIds: [proc.traceId],
            response: `In ${proc.goal}, "${proc.steps[0]}" is step 1 — nothing comes before it.`
          };
        }
        return {
          concept: proc.goal,
          abstained: false,
          traceIds: [proc.traceId],
          response: `In ${proc.goal}, immediately before "${proc.steps[idx]}" (step ${idx + 1}) comes "${proc.steps[idx - 1]}" (step ${idx}).`
        };
      }
    }
  }

  // 4. Full procedure recall query:
  //    "How do I <goal>?" / "What are the steps to/for <goal>?" / "What is the procedure for <goal>?"
  const fullRecallMatch =
    trimmed.match(/^how\s+(?:do|should|can)\s+(?:i|we|you|one)\s+(.+)$/i) ??
    trimmed.match(
      /^what\s+(?:are\s+the\s+(?:steps|stages)|is\s+the\s+(?:procedure|protocol|process))\s+(?:to|for|of|in)\s+(.+)$/i
    );
  if (fullRecallMatch !== null) {
    const wantedGoal = fullRecallMatch[1];
    let bestProc: StoredProcedureRecord | null = null;
    let bestScore = 0.6;
    for (let p = procedures.length - 1; p >= 0; p -= 1) {
      const sc = goalMatchScore(wantedGoal, procedures[p].goal);
      if (sc >= bestScore) {
        bestScore = sc;
        bestProc = procedures[p];
      }
    }
    if (bestProc !== null) {
      const formatted = bestProc.steps.map((s, i) => `(${i + 1}) ${s}`).join(', then ');
      return {
        concept: bestProc.goal,
        abstained: false,
        traceIds: [bestProc.traceId],
        response: `To ${bestProc.goal}: ${formatted}.`
      };
    }
  }

  return null;
}
