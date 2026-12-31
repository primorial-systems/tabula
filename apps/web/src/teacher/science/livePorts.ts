/**
 * LIVE SCIENCE PORTS & POPPERIAN CONJECTURE DISPATCH (TASKS #97 & #103).
 *
 * Connects the three science operator ports (`LearnedScales`,
 * `quantitiesFromGraph`, and `BoundSource` for `TAUGHT_MAGNITUDES` /
 * `observedBounds`) strictly to the observer's OWN learned state — active
 * induced/compiled conversion rules, `measured-in` edges in the relation
 * graph, and memory traces ingested through curriculum or conversation — and
 * dispatches generator+refuter pairs into `ChatAnswer` (`mode: 'conjecture'`).
 *
 * Zero external oracles:
 *   - An untrained observer knows only `DEFINITIONAL_ONLY` scales (base units = 1),
 *     holds zero quantities until `measured-in` edges are present, and holds
 *     `NO_BOUNDS` until magnitude sentences are taught or 3+ sightings observed.
 *   - A stopped conversion rule ceases to contribute its scale factor.
 *   - Every conjecture generator runs its refuter (`check.units` or
 *     `check.counter`) before speaking.
 */

import { evaluate } from '../technical/dsl';
import { reduce } from '../rules/engine';
import { natFromDecimal, natToDecimal } from '../rules/peano';
import { tSym } from '../rules/terms';
import type { RuleStore } from '../rules/types';
import { rational, ratMul, rationalFromDecimal, sayRational, type Rational } from '../rules/rat';
import type { CompiledRule } from '../agent/support';
import type { DeniedClaim } from '../chain';
import { predicateVerb, type Negation, type Relation, type RelationPredicate } from '../relations';
import { checkCounter } from './checkCounter';
import { checkMagnitudeOf } from './checkMagnitude';
import { checkUnits, mul, num, pow, qty, type DimExpr } from './checkUnits';
import { conjDim, type PowerTerm } from './conjDim';
import { checkLimits, conjLaw, sayLaw, type LawRow } from './conjLaw';
import { negatedVerb, proposeInherited } from './conjInherit';
import {
  conjecture,
  conjectureFromDimensional,
  recordAttempt,
  retire,
  sayConjecture,
  type Conjecture
} from './conjecture';
import {
  UNITS,
  dimEqual,
  inBaseUnits,
  quantitiesFromGraph,
  quantityNamed,
  sayDimension,
  unitFor,
  type LearnedScales,
  type NamedQuantity,
  type Unit
} from './dimensions';
import {
  TAUGHT_MAGNITUDES,
  boundsFrom,
  observedBounds,
  taughtBounds,
  type BoundSource,
  type SeenQuantity,
  type TaughtMagnitude
} from './magnitudes';
import { parseMaterialsSelectionQuery, selectMaterials } from './materialsSelector';
import { evaluateConstitutiveOrDimensionalPrompt } from './constitutiveSolver';
import { evaluateCrossDomainAnalogyPrompt } from './conjAnalogy';

export interface ScienceMemoryTrace {
  id: string;
  content: string;
  metadata?: Record<string, unknown>;
}

export interface UnitRatioEdge {
  /** 1 `fromUnit` = `factor` `toUnit`. Both must share a dimension. */
  fromUnit: string;
  toUnit: string;
  factor: Rational;
}

/** Exact rational from a finite JS number or scientific-notation string. */
export function exactRationalFromNumber(value: number | string): Rational | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const pow10 = /^10\^([+-]?\d+)$/.exec(trimmed);
    if (pow10 !== null) {
      const exp = Number(pow10[1]);
      if (Math.abs(exp) > 15 && Math.abs(exp) <= 24) {
        return exp > 0 ? { numerator: 10 ** exp, denominator: 1 } : { numerator: 1, denominator: 10 ** (-exp) };
      }
      return rationalFromDecimal(`1e${pow10[1]}`);
    }
    const direct = rationalFromDecimal(trimmed);
    if (direct !== null) return direct;
    const num = Number(trimmed);
    if (Number.isFinite(num) && num !== 0) {
      return num >= 1 ? { numerator: Math.round(num), denominator: 1 } : { numerator: 1, denominator: Math.round(1 / num) };
    }
    return null;
  }
  if (!Number.isFinite(value)) return null;
  if (Number.isInteger(value) && Number.isSafeInteger(value)) return rational(value, 1);
  // Preserve small/large engineering prefix ratios (e.g. 1e-9 nm, 1e9 GPa, 1.602e-19 eV) via scientific notation.
  const asStr = String(value);
  const direct = rationalFromDecimal(asStr);
  if (direct !== null) return direct;
  const text = value.toPrecision(10);
  const prec = rationalFromDecimal(text);
  if (prec !== null) return prec;
  if (value > 0 && value < 1e-12) {
    return { numerator: 1, denominator: Math.round(1 / value) };
  }
  if (value > 1e15) {
    return { numerator: Math.round(value), denominator: 1 };
  }
  return null;
}

/**
 * PORT 1 — `LearnedScales` read strictly from the observer's active induced
 * rewrite rules (`conv.convert-*`), compiled DSL conversion rules
 * (`convert-*`), and explicitly taught unit-equivalence traces.
 */
export function liveLearnedScales(
  ruleStore: RuleStore,
  compiledRules: readonly CompiledRule[],
  traces: readonly ScienceMemoryTrace[] = []
): LearnedScales {
  const edges: UnitRatioEdge[] = [];
  const addRatio = (fromName: string, toName: string, factor: Rational | null): void => {
    if (factor === null || factor.numerator <= 0 || factor.denominator <= 0) return;
    const from = unitFor(fromName);
    const to = unitFor(toName);
    if (from === null || to === null) return;
    if (!dimEqual(from.dimension, to.dimension)) return;
    edges.push({ fromUnit: from.name, toUnit: to.name, factor });
  };

  // 1a. Active induced/taught rewrite rules (`conv.convert-time|mass|volume`).
  const hasActiveRewrite = (head: string): boolean =>
    ruleStore.all().some((rule) => rule.name === head && !ruleStore.isStopped(rule.id));

  const reduceScalarMultiplier = (head: string): number | null => {
    if (!hasActiveRewrite(head)) return null;
    const { outcome } = reduce(ruleStore, tSym(head, [natFromDecimal(1)]), { fuel: 2_500 });
    if (outcome.status !== 'normal') return null;
    return natToDecimal(outcome.term);
  };

  const rwTime = reduceScalarMultiplier('conv.convert-time');
  if (rwTime !== null && rwTime > 0) {
    addRatio('minute', 'second', rational(rwTime, 1));
    addRatio('hour', 'minute', rational(rwTime, 1));
  }
  const rwMass = reduceScalarMultiplier('conv.convert-mass');
  if (rwMass !== null && rwMass > 0) {
    addRatio('kilogram', 'gram', rational(rwMass, 1));
    addRatio('gram', 'milligram', rational(rwMass, 1));
  }
  const rwVol = reduceScalarMultiplier('conv.convert-volume');
  if (rwVol !== null && rwVol > 0) {
    addRatio('liter', 'milliliter', rational(rwVol, 1));
  }

  // 1b. Compiled DSL conversion rules (`convert-time|mass|volume|length`).
  for (const rule of compiledRules) {
    if (
      rule.drill !== 'convert-time' &&
      rule.drill !== 'convert-mass' &&
      rule.drill !== 'convert-volume' &&
      rule.drill !== 'convert-length'
    ) {
      continue;
    }
    const evaluated = evaluate(rule.program, [1]);
    if (typeof evaluated !== 'number' || !Number.isFinite(evaluated) || evaluated <= 0) continue;
    const factor = exactRationalFromNumber(evaluated);
    if (rule.drill === 'convert-time') {
      addRatio('minute', 'second', factor);
      addRatio('hour', 'minute', factor);
    } else if (rule.drill === 'convert-mass') {
      addRatio('kilogram', 'gram', factor);
      addRatio('gram', 'milligram', factor);
    } else if (rule.drill === 'convert-volume') {
      addRatio('liter', 'milliliter', factor);
    } else if (
      rule.drill === 'convert-length' &&
      typeof rule.conversionFrom === 'string' &&
      typeof rule.conversionTo === 'string'
    ) {
      // Prompt shape: "How many <to> are in <amount> <from>?" -> 1 from = factor * to.
      addRatio(rule.conversionFrom, rule.conversionTo, factor);
    }
  }

  // 1c. Explicitly taught unit-scale traces in memory.
  for (const trace of traces) {
    const meta = trace.metadata;
    if (meta?.kind !== 'taught-unit-scale') continue;
    if (typeof meta.fromUnit !== 'string' || typeof meta.toUnit !== 'string') continue;
    const numVal = typeof meta.numerator === 'number' ? meta.numerator : null;
    const denVal = typeof meta.denominator === 'number' ? meta.denominator : 1;
    if (numVal !== null && denVal > 0) {
      addRatio(meta.fromUnit, meta.toUnit, rational(numVal, denVal));
    } else if (typeof meta.factor === 'number' || typeof meta.factor === 'string') {
      addRatio(meta.fromUnit, meta.toUnit, exactRationalFromNumber(meta.factor));
    }
  }

  if (edges.length === 0) {
    return { scaleOf: (entry: Unit) => entry.definitionalScale };
  }

  // Build bidirectional ratio adjacency: adj.get(u) has (v, howManyVPerOneU).
  // If 1 U = f V and scale(V) = s_V base units, then scale(U) = f * s_V.
  // Conversely 1 V = (1/f) U, so if scale(U) = s_U, scale(V) = s_U / f.
  const adj = new Map<string, Array<{ neighbor: string; neighborPerSelf: Rational }>>();
  const link = (a: string, b: string, bPerA: Rational): void => {
    const list = adj.get(a) ?? [];
    list.push({ neighbor: b, neighborPerSelf: bPerA });
    adj.set(a, list);
  };
  for (const edge of edges) {
    link(edge.fromUnit, edge.toUnit, edge.factor);
    link(edge.toUnit, edge.fromUnit, rational(edge.factor.denominator, edge.factor.numerator));
  }

  // Seed BFS from SI base combinations (definitionalScale !== null).
  const resolved = new Map<string, Rational>();
  const queue: string[] = [];
  for (const unit of UNITS) {
    if (unit.definitionalScale !== null) {
      resolved.set(unit.name, unit.definitionalScale);
      queue.push(unit.name);
    }
  }

  // Propagate: if `known` has scale `s_known` (base units per 1 known), and
  // neighbor `other` has `knownPerOther` (how many `known` in 1 `other`), then
  // 1 `other` = `knownPerOther` * `s_known` base units.
  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentScale = resolved.get(current)!;
    // Look at neighbors `other`: `current` -> `other` has `otherPerCurrent`,
    // so 1 `current` = `otherPerCurrent` `other` => 1 `other` = currentScale / otherPerCurrent.
    for (const { neighbor, neighborPerSelf } of adj.get(current) ?? []) {
      if (resolved.has(neighbor)) continue;
      if (neighborPerSelf.numerator === 0) continue;
      const neighborScale = ratMul(
        currentScale,
        rational(neighborPerSelf.denominator, neighborPerSelf.numerator)
      );
      resolved.set(neighbor, neighborScale);
      queue.push(neighbor);
    }
  }

  return {
    scaleOf: (entry: Unit) => entry.definitionalScale ?? resolved.get(entry.name) ?? null
  };
}

/**
 * PORT 2 — Quantities for dimensional analysis, derived purely from the
 * observer's non-denied `measured-in` relation edges.
 */
export function liveQuantitiesFromGraph(
  relations: readonly Relation[],
  denied: DeniedClaim = () => false
): NamedQuantity[] {
  const edges = relations.filter(
    (r) => r.predicate === 'measured-in' && !denied(r.subject, 'measured-in', r.object)
  );
  return quantitiesFromGraph(edges);
}

/** Exact `measured-in` provenance edges backing a set of quantity names. */
export function measuredInProvenanceEdges(
  relations: readonly Relation[],
  quantityNames: readonly string[],
  denied: DeniedClaim = () => false
): Array<{ subject: string; predicate: RelationPredicate; object: string }> {
  const wanted = new Set(quantityNames.map((n) => n.trim().toLowerCase()));
  const out: Array<{ subject: string; predicate: RelationPredicate; object: string }> = [];
  const seen = new Set<string>();
  for (const r of relations) {
    if (r.predicate !== 'measured-in') continue;
    const subj = r.subject.trim().toLowerCase();
    if (!wanted.has(subj) || seen.has(subj)) continue;
    if (denied(r.subject, 'measured-in', r.object)) continue;
    if (unitFor(r.object) === null) continue;
    seen.add(subj);
    out.push({ subject: r.subject, predicate: 'measured-in', object: r.object });
  }
  return out;
}

/**
 * PORT 3 — Magnitude bounds (`BoundSource`) assembled strictly from memory
 * traces the observer has been taught (`kind: 'taught-magnitude'`) or has
 * observed (`kind: 'seen-quantity'`), sized through `scales`.
 */
export function liveMagnitudeBounds(
  traces: readonly ScienceMemoryTrace[],
  scales: LearnedScales
): { bounds: BoundSource; traceIdsFor: (what: string) => string[] } {
  const taughtRows: TaughtMagnitude[] = [];
  const seenEntries: SeenQuantity[] = [];
  const traceIdsByWhat = new Map<string, string[]>();

  const recordTraceId = (what: string, id: string): void => {
    const key = what.trim().toLowerCase();
    const list = traceIdsByWhat.get(key) ?? [];
    if (!list.includes(id)) list.push(id);
    traceIdsByWhat.set(key, list);
  };

  for (const trace of traces) {
    const meta = trace.metadata;
    if (meta === undefined) continue;
    if (
      meta.kind === 'taught-magnitude' &&
      typeof meta.what === 'string' &&
      typeof meta.unit === 'string' &&
      typeof meta.low === 'number' &&
      typeof meta.high === 'number'
    ) {
      taughtRows.push({
        what: meta.what,
        sentence: trace.content,
        unit: meta.unit,
        low: meta.low,
        high: meta.high,
        note: typeof meta.note === 'string' ? meta.note : 'taught in curriculum'
      });
      recordTraceId(meta.what, trace.id);
    } else if (
      meta.kind === 'seen-quantity' &&
      typeof meta.what === 'string' &&
      typeof meta.unit === 'string' &&
      typeof meta.value === 'number'
    ) {
      const unit = unitFor(meta.unit);
      const valRat = exactRationalFromNumber(meta.value);
      if (unit === null || valRat === null) continue;
      const inBase = inBaseUnits({ value: valRat, unit }, scales);
      if (inBase === null) continue;
      seenEntries.push({
        what: meta.what,
        value: inBase.numerator / inBase.denominator,
        dimension: unit.dimension
      });
      recordTraceId(meta.what, trace.id);
    }
  }

  const bounds = boundsFrom(taughtBounds(taughtRows, scales), observedBounds(seenEntries));
  return {
    bounds,
    traceIdsFor: (what: string) => traceIdsByWhat.get(what.trim().toLowerCase()) ?? []
  };
}

// ── Conversational / Curriculum Science Teaching Parsers ──────────────────

/** Parse "<quantity> is measured in <unit>" (multi-word units supported). */
export function parseMeasuredInSentence(text: string): { subject: string; unitName: string } | null {
  if (/\?\s*$/.test(text.trim())) return null;
  const cleaned = text.trim().replace(/[.!]+$/, '').trim();
  const match = cleaned.match(/^(?:(?:a|an|the)\s+)?([a-z][a-z\s-]{0,30}?)\s+(?:is|are)\s+measured\s+in\s+([a-z0-9^/\s-]+)$/i);
  if (match === null) return null;
  const subject = match[1].trim().toLowerCase();
  const unit = unitFor(match[2].trim());
  if (unit === null || subject.length === 0) return null;
  return { subject, unitName: unit.name };
}

/** Parse "1 <fromUnit> is <factor> <toUnit>" or "there are <factor> <toUnit> in 1 <fromUnit>". */
export function parseUnitScaleSentence(text: string): {
  fromUnit: string;
  toUnit: string;
  factor: Rational;
} | null {
  if (/\?\s*$/.test(text.trim())) return null;
  const cleaned = text.trim().replace(/[.!]+$/, '').trim();
  const direct = cleaned.match(
    /^(?:1|one|a|an)\s+([a-z][a-z\s^0-9/*·()-]{0,32}?)\s+(?:is|equals|has|contains)\s+((?:\d+(?:\.\d+)?(?:e[+-]?\d+)?)|(?:10\^[+-]?\d+))\s+([a-z][a-z\s^0-9/*·()-]{0,32})$/i
  );
  if (direct !== null) {
    const from = unitFor(direct[1].trim());
    const factor = exactRationalFromNumber(direct[2].trim());
    const to = unitFor(direct[3].trim());
    if (from !== null && to !== null && factor !== null && factor.numerator > 0 && dimEqual(from.dimension, to.dimension) && from.name !== to.name) {
      return { fromUnit: from.name, toUnit: to.name, factor };
    }
  }
  const thereAre = cleaned.match(
    /^there\s+are\s+((?:\d+(?:\.\d+)?(?:e[+-]?\d+)?)|(?:10\^[+-]?\d+))\s+([a-z][a-z\s^0-9/*·()-]{0,32}?)\s+in\s+(?:1|one|a|an)\s+([a-z][a-z\s^0-9/*·()-]{0,32})$/i
  );
  if (thereAre !== null) {
    const factor = exactRationalFromNumber(thereAre[1].trim());
    const to = unitFor(thereAre[2].trim());
    const from = unitFor(thereAre[3].trim());
    if (from !== null && to !== null && factor !== null && factor.numerator > 0 && dimEqual(from.dimension, to.dimension) && from.name !== to.name) {
      return { fromUnit: from.name, toUnit: to.name, factor };
    }
  }
  return null;
}

/** Parse a magnitude range teaching sentence (exact curriculum match or "X is between L and H <unit>"). */
export function parseTaughtMagnitudeSentence(text: string): TaughtMagnitude | null {
  if (/\?\s*$/.test(text.trim())) return null;
  const trimmed = text.trim();
  const norm = trimmed.toLowerCase().replace(/[.!]+$/, '').trim();
  for (const row of TAUGHT_MAGNITUDES) {
    if (row.sentence.toLowerCase().replace(/[.!]+$/, '').trim() === norm) {
      return row;
    }
  }
  const generic = norm.match(
    /^(?:(?:a|an|the)\s+)?([a-z][a-z\s-]{1,36}?)\s+(?:is|lies|ranges|falls)\s+between\s+(\d+(?:\.\d+)?)\s+and\s+(\d+(?:\.\d+)?)\s+([a-z][a-z\s^0-9/-]{0,28}?)(?:\s+(?:tall|long|wide|high|deep|heavy))?$/i
  );
  if (generic !== null) {
    const what = generic[1].trim();
    const low = Number(generic[2]);
    const high = Number(generic[3]);
    const unit = unitFor(generic[4].trim());
    if (unit !== null && Number.isFinite(low) && Number.isFinite(high) && high >= low) {
      return {
        what,
        sentence: trimmed,
        unit: unit.name,
        low,
        high,
        note: 'taught in conversation'
      };
    }
  }
  return null;
}

// ── Popperian Conjecture & Science Evaluation ────────────────────────────

export type ScienceChatOutcome =
  | {
      kind: 'conjecture';
      response: string;
      conjecture: Conjecture;
      edges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
      operatorId: string;
    }
  | {
      kind: 'magnitude';
      response: string;
      traceIds: string[];
    }
  | {
      kind: 'unit-conversion';
      fromUnit: string;
      toUnit: string;
      response: string;
      traceIds: string[];
      ruleIds: string[];
      compiledDrills: Array<{ concept: string; drill: string }>;
    }
  | {
      kind: 'materials-selection';
      objectiveLabel: string;
      response: string;
      traceIds: string[];
      edges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
    }
  | {
      kind: 'constitutive-solve';
      lawId: string;
      response: string;
      traceIds: string[];
      edges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
    }
  | {
      kind: 'ask';
      response: string;
    };

function dimExprFromTerms(terms: readonly PowerTerm[], available: readonly NamedQuantity[]): DimExpr {
  const byName = new Map(available.map((q) => [q.name, q.dimension]));
  if (terms.length === 0) return num('1');
  const factors = terms.map((term) => pow(qty(term.name, byName.get(term.name) ?? null), term.exponent));
  return factors.reduce((acc, factor) => mul(acc, factor));
}

function splitQuantityList(raw: string): string[] {
  return raw
    .split(/\s*(?:,|\band\b)\s*/i)
    .map((part) => part.trim().toLowerCase().replace(/^(?:the|a|an|its)\s+/, '').trim())
    .filter((part) => part.length > 0);
}

interface ClassLexiconIndex {
  isAChildCount: Map<string, number>;
  allTerms: Set<string>;
}

const CLASS_LEXICON_CACHE = new WeakMap<readonly Relation[], ClassLexiconIndex>();

function classLexiconOf(relations: readonly Relation[]): ClassLexiconIndex {
  let index = CLASS_LEXICON_CACHE.get(relations);
  if (index === undefined) {
    const isAChildCount = new Map<string, number>();
    const allTerms = new Set<string>();
    for (const r of relations) {
      allTerms.add(r.subject);
      allTerms.add(r.object);
      if (r.predicate === 'is-a') {
        isAChildCount.set(r.object, (isAChildCount.get(r.object) ?? 0) + 1);
      }
    }
    index = { isAChildCount, allTerms };
    CLASS_LEXICON_CACHE.set(relations, index);
  }
  return index;
}

function singularCandidates(word: string): string[] {
  const out: string[] = [];
  if (word.endsWith('ies') && word.length > 4) {
    out.push(`${word.slice(0, -3)}y`);
  }
  if (word.endsWith('ves') && word.length > 4) {
    out.push(`${word.slice(0, -3)}f`, `${word.slice(0, -3)}fe`);
  }
  if (/(?:s|x|z|ch|sh|o)es$/.test(word) && word.length > 3) {
    out.push(word.slice(0, -2));
  }
  if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us') && !word.endsWith('is') && word.length > 2) {
    const s = word.slice(0, -1);
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

function singularizeClass(raw: string, relations: readonly Relation[]): string {
  const word = raw.trim().toLowerCase().replace(/^(?:a|an|the)\s+/, '');
  const { isAChildCount, allTerms } = classLexiconOf(relations);
  const candidates = singularCandidates(word);
  const wordChildren = isAChildCount.get(word) ?? 0;

  // Prefer a singular stem whenever it anchors more `is-a` instances than the
  // raw plural token (protects against noisy ConceptNet plural subjects such
  // as `(birds, capable-of, fly)` shadowing `(penguin, is-a, bird)`).
  let bestCandidate: string | null = null;
  let bestChildren = wordChildren;
  for (const cand of candidates) {
    const cCount = isAChildCount.get(cand) ?? 0;
    if (cCount > bestChildren) {
      bestCandidate = cand;
      bestChildren = cCount;
    }
  }
  if (bestCandidate !== null) return bestCandidate;
  if (wordChildren > 0) return word;
  for (const cand of candidates) {
    if (allTerms.has(cand)) return cand;
  }
  if (!allTerms.has(word) && candidates.length > 0) return candidates[0];
  return word;
}

/**
 * Evaluate a scientific conjecture or magnitude-refutation question against
 * the observer's live ports. Returns `null` when the utterance is not a
 * science-conjecture or magnitude-check form.
 */
export function evaluateSciencePrompt(
  utterance: string,
  context: {
    relations: readonly Relation[];
    negations: readonly Negation[];
    denied: DeniedClaim;
    scales: LearnedScales;
    traces: readonly ScienceMemoryTrace[];
    ruleStore?: RuleStore;
    compiledRules?: readonly CompiledRule[];
  }
): ScienceChatOutcome | null {
  const cleaned = utterance.trim().replace(/[?.!]+$/, '').trim();
  if (cleaned.length === 0) return null;

  // 0. CROSS-DOMAIN CONSTITUTIVE ANALOGY (`conj.analogy`, Phase S4-A):
  const crossAnalogy = evaluateCrossDomainAnalogyPrompt(utterance, {
    relations: context.relations,
    denied: context.denied
  });
  if (crossAnalogy !== null) {
    return {
      kind: 'conjecture',
      response: crossAnalogy.response,
      conjecture: crossAnalogy.conjecture,
      edges: crossAnalogy.edges,
      operatorId: 'conj.analogy'
    };
  }

  // 1. DIMENSIONAL CONJECTURE (`conj.dim` + `check.units`):
  //    "what could period depend on given length, mass, and gravity?"
  //    "propose a formula for period from length, mass, and gravity"
  //    "conjecture how period depends on length, mass, and gravity"
  const dimMatch =
    cleaned.match(
      /^(?:by\s+dimensional\s+analysis[,\s]+)?(?:what|how)\s+(?:could|might|can|does)\s+(?:the\s+|a\s+|an\s+)?([a-z][a-z\s-]{0,28}?)\s+depend\s+on\s+(?:given|from|among|using|in\s+terms\s+of)\s+(.+)$/i
    ) ??
    cleaned.match(
      /^(?:conjecture|propose)\s+(?:a\s+(?:formula|law|relation|scaling)\s+for|how)\s+(?:the\s+|a\s+|an\s+)?([a-z][a-z\s-]{0,28}?)\s+(?:from|given|using|depends\s+on)\s+(.+)$/i
    );

  if (dimMatch !== null) {
    const targetName = dimMatch[1].trim().toLowerCase();
    const candidateNames = splitQuantityList(dimMatch[2]);
    if (candidateNames.length > 0) {
      const quantities = liveQuantitiesFromGraph(context.relations, context.denied);
      const targetQty = quantityNamed(quantities, targetName);
      if (targetQty === null) {
        return {
          kind: 'ask',
          response: `I do not know what unit "${targetName}" is measured in yet, so I cannot run dimensional analysis on it. Could you teach me?`
        };
      }
      const available: NamedQuantity[] = [];
      for (const name of candidateNames) {
        const found = quantityNamed(quantities, name);
        if (found === null) {
          return {
            kind: 'ask',
            response: `I do not know what unit "${name}" is measured in yet, so I cannot include it in a dimensional conjecture. Could you teach me?`
          };
        }
        available.push(found);
      }

      const citedEdges = measuredInProvenanceEdges(
        context.relations,
        [targetQty.name, ...available.map((q) => q.name)],
        context.denied
      );
      const subjectLabel = `the ${targetQty.name}`;
      const proposal = conjDim(targetQty.dimension, available);

      if (proposal.verdict === 'unique') {
        const raw = conjectureFromDimensional(subjectLabel, proposal);
        if (raw !== null) {
          const unitsVerdict = checkUnits({
            left: qty(subjectLabel, targetQty.dimension),
            right: dimExprFromTerms(proposal.terms, available)
          });
          const checked = recordAttempt(raw, {
            operator: 'check.units',
            verdict:
              unitsVerdict.verdict === 'sound'
                ? 'survived'
                : unitsVerdict.verdict === 'refuted'
                  ? 'refuted'
                  : 'unknown',
            detail:
              unitsVerdict.verdict === 'sound'
                ? unitsVerdict.note
                : unitsVerdict.reason
          });
          return {
            kind: 'conjecture',
            response: sayConjecture(checked),
            conjecture: checked,
            edges: citedEdges,
            operatorId: 'conj.dim'
          };
        }
      }

      if (proposal.verdict === 'impossible') {
        const seed = conjecture({
          id: `conj.dim:${targetQty.name}:impossible`,
          claim: `${subjectLabel} can be formed as a power law from ${available.map((q) => q.name).join(', ')}`,
          generator: 'conj.dim',
          from: available.map((q) => q.name),
          falsifier: `the dimensions of ${available.map((q) => q.name).join(', ')} cannot combine to match ${targetQty.name}`
        });
        const refuted = retire(seed, 'check.units', proposal.reason);
        return {
          kind: 'conjecture',
          response: sayConjecture(refuted),
          conjecture: refuted,
          edges: citedEdges,
          operatorId: 'conj.dim'
        };
      }

      return {
        kind: 'ask',
        response: `Dimensional analysis alone leaves ${subjectLabel} underdetermined (${proposal.text}) — I would need another constraint or data table rather than guessing one member of the family.`
      };
    }
  }

  // 2. UNIVERSAL INDUCTIVE CONJECTURE (`conj.inherit` + `check.counter`):
  //    "what can you conjecture about birds?"
  //    "conjecture something about birds"
  //    "can every bird fly?" / "does every mammal have a tail?"
  const openInheritMatch = cleaned.match(
    /^(?:what\s+(?:can|do|would)\s+you\s+conjecture\s+about|conjecture\s+(?:something\s+)?about|make\s+a\s+conjecture\s+about)\s+([a-z][a-z\s-]{0,28})$/i
  );
  const closedCanEvery = cleaned.match(/^(?:can\s+every|can\s+all)\s+([a-z][a-z-]*)\s+([a-z]+)$/i);
  const closedDoesEveryHave = cleaned.match(
    /^(?:does\s+every|do\s+all)\s+([a-z][a-z-]*)\s+have\s+(?:(?:a|an|the)\s+)?([a-z][a-z-]*)$/i
  );
  const closedAreEvery = cleaned.match(
    /^(?:is\s+every|are\s+all)\s+([a-z][a-z-]*)\s+(?:(a|an)\s+)?([a-z][a-z-]*)$/i
  );

  if (
    openInheritMatch !== null ||
    closedCanEvery !== null ||
    closedDoesEveryHave !== null ||
    closedAreEvery !== null
  ) {
    const rawClass = (
      openInheritMatch?.[1] ??
      closedCanEvery?.[1] ??
      closedDoesEveryHave?.[1] ??
      closedAreEvery![1]
    ).trim();
    const klass = singularizeClass(rawClass, context.relations);
    const wantedPredicates: readonly RelationPredicate[] | null =
      closedCanEvery !== null
        ? ['capable-of']
        : closedDoesEveryHave !== null
          ? ['has-part']
          : closedAreEvery !== null
            ? closedAreEvery[2] !== undefined
              ? ['is-a', 'has-property']
              : ['has-property', 'is-a']
            : null;
    const wantedPredicate: RelationPredicate | null = wantedPredicates?.[0] ?? null;
    const rawObject =
      closedCanEvery !== null
        ? closedCanEvery[2].toLowerCase()
        : closedDoesEveryHave !== null
          ? closedDoesEveryHave[2].trim().toLowerCase()
          : closedAreEvery !== null
            ? closedAreEvery[3].trim().toLowerCase()
            : null;
    const wantedObject: string | null =
      closedCanEvery !== null
        ? rawObject
        : rawObject !== null
          ? singularizeClass(rawObject, context.relations)
          : null;
    const acceptableObjects = new Set<string>();
    if (wantedObject !== null) acceptableObjects.add(wantedObject);
    if (rawObject !== null) acceptableObjects.add(rawObject);

    const allProposals = proposeInherited(context.relations, context.negations, klass, {
      denied: context.denied
    });
    const matching =
      wantedPredicates !== null && acceptableObjects.size > 0
        ? allProposals.filter((p) => wantedPredicates.includes(p.predicate) && acceptableObjects.has(p.object))
        : allProposals;

    if (matching.length === 0) {
      // On a closed universal question ("Can all birds fly?", "Do all birds have wings?", "Are all metals solid?"),
      // `conjInherit` deliberately omits properties already stored as a generic default
      // on `klass` (e.g. `(bird, capable-of, fly)` in ConceptNet) or properties with <3
      // direct instance edges. Run `check.counter` directly so a recorded counterexample
      // (such as `penguin cannot fly` or `mercury is not solid`) immediately refutes the universal!
      if (wantedPredicates !== null && wantedObject !== null) {
        for (const candPred of wantedPredicates) {
          for (const objCandidate of acceptableObjects) {
            const directClassDenial =
              context.negations.find(
                (n) => n.subject === klass && n.predicate === candPred && n.object === objCandidate
              ) ?? null;
            const verdict = checkCounter(
              context.relations,
              context.negations,
              { klass, predicate: candPred, object: objCandidate },
              context.denied
            );
            const classHoldsDirectly = context.relations.some(
              (r) => r.subject === klass && r.predicate === candPred && r.object === objCandidate
            );

            if (directClassDenial !== null || verdict.verdict === 'refuted') {
              const citedWitnesses = verdict.supported.slice(0, 6);
              const basis =
                citedWitnesses.length > 0 ? citedWitnesses : classHoldsDirectly ? [klass] : [];
              const verb = predicateVerb(candPred, objCandidate);
              const seed = conjecture({
                id: `conj.inherit:${klass}:${candPred}:${objCandidate}`,
                claim: `every ${klass} ${verb} ${objCandidate}`,
                generator: 'conj.inherit',
                from: basis,
                falsifier: `I find a ${klass} that ${negatedVerb(candPred, objCandidate)} ${objCandidate}`,
                scope: {
                  within: `about every ${klass}`,
                  outside: null
                }
              });
              const detail =
                verdict.verdict === 'refuted'
                  ? verdict.detail
                  : `${klass} does not: ${candPred} ${objCandidate} (${directClassDenial!.evidence})`;
              const refutedClaim = recordAttempt(seed, {
                operator: 'check.counter',
                verdict: 'refuted',
                detail
              });

              const provenanceEdges: Array<{ subject: string; predicate: RelationPredicate; object: string }> = [];
              if (classHoldsDirectly) {
                provenanceEdges.push({ subject: klass, predicate: candPred, object: objCandidate });
              }
              for (const w of citedWitnesses) {
                provenanceEdges.push({ subject: w, predicate: 'is-a', object: klass });
                provenanceEdges.push({ subject: w, predicate: candPred, object: objCandidate });
              }
              if (verdict.verdict === 'refuted') {
                const counter = verdict.counterexample;
                provenanceEdges.push({ subject: counter.instance, predicate: 'is-a', object: klass });
                provenanceEdges.push({ subject: counter.instance, predicate: candPred, object: objCandidate });
              } else if (directClassDenial !== null) {
                provenanceEdges.push({ subject: klass, predicate: candPred, object: objCandidate });
              }

              return {
                kind: 'conjecture',
                response: sayConjecture(refutedClaim),
                conjecture: refutedClaim,
                edges: provenanceEdges,
                operatorId: 'conj.inherit'
              };
            }

            if (classHoldsDirectly && verdict.verdict === 'survived' && verdict.supported.length >= 3) {
              const citedWitnesses = verdict.supported.slice(0, 6);
              const verb = predicateVerb(candPred, objCandidate);
              const seed = conjecture({
                id: `conj.inherit:${klass}:${candPred}:${objCandidate}`,
                claim: `every ${klass} ${verb} ${objCandidate}`,
                generator: 'conj.inherit',
                from: citedWitnesses,
                falsifier: `I find a ${klass} that ${negatedVerb(candPred, objCandidate)} ${objCandidate}`,
                scope: {
                  within: `about every ${klass}, not only the ${verdict.supported.length} I have seen`,
                  outside: null
                }
              });
              const supportedClaim = recordAttempt(seed, {
                operator: 'check.counter',
                verdict: 'survived',
                detail: verdict.detail
              });
              const provenanceEdges: Array<{ subject: string; predicate: RelationPredicate; object: string }> = [
                { subject: klass, predicate: candPred, object: objCandidate }
              ];
              for (const w of citedWitnesses) {
                provenanceEdges.push({ subject: w, predicate: 'is-a', object: klass });
                provenanceEdges.push({ subject: w, predicate: candPred, object: objCandidate });
              }
              return {
                kind: 'conjecture',
                response: sayConjecture(supportedClaim),
                conjecture: supportedClaim,
                edges: provenanceEdges,
                operatorId: 'conj.inherit'
              };
            }
          }
        }
      }

      return {
        kind: 'ask',
        response: `I do not have enough direct examples of ${klass} yet to form a testable universal conjecture. Could you teach me more instances?`
      };
    }

    // Prefer an unrefuted proposal on open prompts; on closed prompts or when
    // every generalization was killed by a counterexample, report the refuted
    // conjecture with the counterexample that killed it!
    const chosen =
      wantedPredicate === null
        ? matching.find((p) => p.claim.status !== 'refuted') ?? matching[0]
        : matching[0];

    const provenanceEdges: Array<{ subject: string; predicate: RelationPredicate; object: string }> = [];
    for (const witness of chosen.witnesses) {
      if (context.relations.some((r) => r.subject === witness && r.predicate === 'is-a' && r.object === klass)) {
        provenanceEdges.push({ subject: witness, predicate: 'is-a', object: klass });
      }
      provenanceEdges.push({ subject: witness, predicate: chosen.predicate, object: chosen.object });
    }
    if (chosen.verdict.verdict === 'refuted') {
      const counter = chosen.verdict.counterexample;
      if (context.relations.some((r) => r.subject === counter.instance && r.predicate === 'is-a' && r.object === klass)) {
        provenanceEdges.push({ subject: counter.instance, predicate: 'is-a', object: klass });
      }
      if (
        context.relations.some(
          (r) => r.subject === counter.instance && r.predicate === chosen.predicate && r.object === chosen.object
        ) ||
        context.negations.some(
          (n) => n.subject === counter.instance && n.predicate === chosen.predicate && n.object === chosen.object
        )
      ) {
        provenanceEdges.push({ subject: counter.instance, predicate: chosen.predicate, object: chosen.object });
      }
    }

    return {
      kind: 'conjecture',
      response: sayConjecture(chosen.claim),
      conjecture: chosen.claim,
      edges: provenanceEdges,
      operatorId: 'conj.inherit'
    };
  }

  // 3. MAGNITUDE PLAUSIBILITY CHECK (`check.magnitude`):
  //    "is a human mass of 70000 kilograms plausible?"
  //    "could a human mass be 70000 grams?"
  const magMatch =
    cleaned.match(
      /^is\s+(?:a|an|the)?\s*([a-z][a-z\s-]{1,36}?)\s+of\s+(\d+(?:\.\d+)?)\s+([a-z][a-z\s^0-9/-]{0,28}?)\s+(?:plausible|reasonable|realistic)$/i
    ) ??
    cleaned.match(
      /^could\s+(?:a|an|the)?\s*([a-z][a-z\s-]{1,36}?)\s+be\s+(\d+(?:\.\d+)?)\s+([a-z][a-z\s^0-9/-]{0,28})$/i
    );

  if (magMatch !== null) {
    const what = magMatch[1].trim().toLowerCase();
    const numVal = Number(magMatch[2]);
    const unitText = magMatch[3].trim();
    const valRat = exactRationalFromNumber(numVal);
    if (valRat !== null) {
      const { bounds, traceIdsFor } = liveMagnitudeBounds(context.traces, context.scales);
      const verdict = checkMagnitudeOf(what, valRat, unitText, bounds, context.scales);
      if (verdict.verdict === 'unknown') {
        return {
          kind: 'ask',
          response: `I cannot judge that size yet — ${verdict.reason}. Could you teach me?`
        };
      }
      const traceIds = traceIdsFor(what);
      if (verdict.verdict === 'survived') {
        return {
          kind: 'magnitude',
          response: `Yes, that magnitude is plausible — ${verdict.detail}.`,
          traceIds
        };
      }
      const slipNote = verdict.likelySlip !== null ? ` (${verdict.likelySlip})` : '';
      const tensionNote = verdict.tension !== null ? ` Note: ${verdict.tension}.` : '';
      return {
        kind: 'magnitude',
        response: `No — ${verdict.reason}${slipNote}.${tensionNote}`,
        traceIds
      };
    }
  }

  // 4. EMPIRICAL TABULAR LAW DISCOVERY (`conj.law` + `check.limits` + Popperian LEE/MDL firewall):
  //    "What law relates distance and period for (1, 1), (4, 8), (9, 27), (16, 64)?"
  //    "Find a law for current and voltage: (1, 5), (2, 10), (3, 15)"
  //    "What law fits x and y within 2% error: (1, 2.01), (2, 3.99), (3, 6.02), (4, 7.98), (5, 10.01)?"
  if (/\b(?:law|formula|scaling|relationship|equation)\b/i.test(cleaned) && /\(\s*-?\d/.test(cleaned)) {
    const pairMatches = [...cleaned.matchAll(/\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g)];
    if (pairMatches.length >= 2) {
      const rows: LawRow[] = [];
      for (let i = 0; i < pairMatches.length; i += 1) {
        const rx = exactRationalFromNumber(Number(pairMatches[i][1]));
        const ry = exactRationalFromNumber(Number(pairMatches[i][2]));
        if (rx === null || ry === null) break;
        rows.push({ x: rx, y: ry, label: `row-${i + 1}` });
      }
      if (rows.length === pairMatches.length) {
        const namesMatch = cleaned.match(
          /\b(?:relates|relating|between|for|fits|connects)\s+(?:the\s+)?([a-z][a-z0-9_-]{0,20})\s+and\s+(?:the\s+)?([a-z][a-z0-9_-]{0,20})\b/i
        );
        const xName = namesMatch !== null ? namesMatch[1].toLowerCase() : 'x';
        const yName = namesMatch !== null ? namesMatch[2].toLowerCase() : 'y';

        const tolMatch = cleaned.match(/\bwithin\s+(\d+(?:\.\d+)?)\s*%\s*(?:error|tolerance)?\b/i);
        const tolPct = tolMatch !== null ? Number(tolMatch[1]) : 0;
        const tolerance =
          tolPct > 0 && Number.isFinite(tolPct) ? exactRationalFromNumber(tolPct / 100) ?? undefined : undefined;

        const proposal = conjLaw(rows, { x: xName, y: yName }, {
          tolerance,
          popperianFirewall: true
        });
        if (proposal.form === 'none') {
          return {
            kind: 'ask',
            response: `I cannot propose an empirical law for (${xName}, ${yName}) from those ${rows.length} pairs — ${proposal.reason}.`
          };
        }

        const limits = checkLimits(proposal, rows);
        const basisLabels = rows.map(
          (r) => `(${r.x.numerator / r.x.denominator}, ${r.y.numerator / r.y.denominator})`
        );
        const seed = conjecture({
          id: `conj.law:${xName}:${yName}:${proposal.form}`,
          claim: sayLaw(proposal),
          generator: 'conj.law',
          from: basisLabels,
          falsifier: `a measured (${xName}, ${yName}) pair outside ${proposal.tolerance === null ? 'exact rational equality' : `the stated ${tolPct}% error band`} refutes "${proposal.text}"`,
          scope: {
            within: `across the ${rows.length} measured (${xName}, ${yName}) rows`,
            outside:
              limits.verdict === 'survived'
                ? `extrapolating to extremes (${limits.atZero}; as ${xName} grows, ${limits.atInfinity})`
                : null
          }
        });
        const checked =
          limits.verdict === 'refuted'
            ? retire(seed, 'check.limits', limits.reason)
            : recordAttempt(seed, {
                operator: 'check.limits',
                verdict: limits.verdict === 'survived' ? 'survived' : 'unknown',
                detail:
                  limits.verdict === 'survived'
                    ? `${limits.atZero}; ${limits.atInfinity}`
                    : limits.reason
              });
        return {
          kind: 'conjecture',
          response: sayConjecture(checked),
          conjecture: checked,
          edges: [],
          operatorId: 'conj.law'
        };
      }
    }
  }

  // 5. MULTI-HOP & DECIMAL UNIT CONVERSIONS (`check.convert`, Phase 17E):
  //    "Convert 3.5 kilometers to meters" / "What is 2500 milliliters in liters?"
  //    "How many seconds are in 2.5 hours?" / "How many milligrams are in 0.5 kilograms?"
  //    Uses ONLY scales actually learned via `taught-unit-scale` traces, active
  //    `conv.convert-*` rewrite rules, or compiled `convert-*` rules (plus SI base = 1),
  //    and explicitly refutes cross-dimension conversion requests (`kilograms -> meters`).
  const convDirect =
    cleaned.match(
      /^convert\s+(\d+(?:\.\d+)?)\s+([a-z][a-z\s^0-9/-]{0,26}?)\s+(?:to|into|in)\s+([a-z][a-z\s^0-9/-]{0,26})$/i
    ) ??
    cleaned.match(
      /^what\s+is\s+(\d+(?:\.\d+)?)\s+([a-z][a-z\s^0-9/-]{0,26}?)\s+in\s+([a-z][a-z\s^0-9/-]{0,26})$/i
    );
  const convHowMany = cleaned.match(
    /^how\s+many\s+([a-z][a-z\s^0-9/-]{0,26}?)\s+are\s+(?:there\s+)?in\s+(\d+(?:\.\d+)?)\s+([a-z][a-z\s^0-9/-]{0,26})$/i
  );

  let rawConvVal: string | null = null;
  let rawFromText = '';
  let rawToText = '';
  if (convDirect !== null) {
    rawConvVal = convDirect[1];
    rawFromText = convDirect[2].trim();
    rawToText = convDirect[3].trim();
  } else if (convHowMany !== null) {
    rawToText = convHowMany[1].trim();
    rawConvVal = convHowMany[2];
    rawFromText = convHowMany[3].trim();
  }

  if (rawConvVal !== null) {
    const fromUnit = unitFor(rawFromText);
    const toUnit = unitFor(rawToText);
    const valRat = exactRationalFromNumber(Number(rawConvVal));
    if (fromUnit !== null && toUnit !== null && valRat !== null) {
      if (!dimEqual(fromUnit.dimension, toUnit.dimension)) {
        return {
          kind: 'ask',
          response: `I cannot convert ${fromUnit.name}s (${sayDimension(fromUnit.dimension)}) to ${toUnit.name}s (${sayDimension(toUnit.dimension)}) because their physical dimensions are incompatible — which compatible unit would you like to convert to?`
        };
      }
      const fromScale = context.scales.scaleOf(fromUnit);
      const inBase = inBaseUnits({ value: valRat, unit: fromUnit }, context.scales);
      const toScale = context.scales.scaleOf(toUnit);
      if (fromScale === null || inBase === null || toScale === null || toScale.numerator === 0) {
        return {
          kind: 'ask',
          response: `I do not yet know the conversion scale between ${fromUnit.name} and ${toUnit.name}. Could you teach me (for example, "1 ${fromUnit.name} is ... ${toUnit.name}s")?`
        };
      }

      // Collect backing provenance across `taught-unit-scale` traces, active `conv.convert-*` rewrite rules, and `convert-*` compiled rules:
      const traceIds: string[] = [];
      for (const tr of context.traces) {
        const meta = tr.metadata;
        if (meta?.kind !== 'taught-unit-scale') continue;
        const uA = typeof meta.fromUnit === 'string' ? unitFor(meta.fromUnit) : null;
        if (uA !== null && dimEqual(uA.dimension, fromUnit.dimension)) {
          traceIds.push(tr.id);
        }
      }

      // H2 forward-drill discipline: when a scale was induced ONLY from a forward
      // `How many <smaller> are in N <larger>?` drill (`traceIds.length === 0`),
      // do not invert `How many <larger> are in N <smaller>?` unless explicitly
      // asked via `Convert ... to ...` or backed by a `taught-unit-scale` trace.
      if (
        convHowMany !== null &&
        traceIds.length === 0 &&
        BigInt(fromScale.numerator) * BigInt(toScale.denominator) <
          BigInt(toScale.numerator) * BigInt(fromScale.denominator)
      ) {
        return null;
      }

      const converted = ratMul(inBase, rational(toScale.denominator, toScale.numerator));
      const formatted = formatExactRationalOrTerminatingDecimal(converted);
      const ruleIds: string[] = [];
      if (context.ruleStore !== undefined) {
        const dimDrillHead =
          fromUnit.dimension.time.numerator !== 0
            ? 'conv.convert-time'
            : fromUnit.dimension.mass.numerator !== 0
              ? 'conv.convert-mass'
              : 'conv.convert-volume';
        for (const r of context.ruleStore.all()) {
          if (r.name === dimDrillHead && !context.ruleStore.isStopped(r.id)) {
            ruleIds.push(r.id);
          }
        }
      }
      const compiledDrills: Array<{ concept: string; drill: string }> = [];
      for (const cr of context.compiledRules ?? []) {
        if (
          cr.drill === 'convert-time' ||
          cr.drill === 'convert-mass' ||
          cr.drill === 'convert-volume' ||
          cr.drill === 'convert-length'
        ) {
          compiledDrills.push({ concept: cr.concept, drill: cr.drill });
        }
      }

      const toLabel =
        formatted === '1' ? toUnit.name : toUnit.name.endsWith('s') ? toUnit.name : `${toUnit.name}s`;
      const fromLabel =
        rawConvVal === '1' ? fromUnit.name : fromUnit.name.endsWith('s') ? fromUnit.name : `${fromUnit.name}s`;
      return {
        kind: 'unit-conversion',
        fromUnit: fromUnit.name,
        toUnit: toUnit.name,
        response: `${rawConvVal} ${fromLabel} is ${formatted} ${toLabel}.`,
        traceIds,
        ruleIds,
        compiledDrills
      };
    }
  }

  // 5b. ASHBY PARETO MATERIALS & TRADEOFF SELECTION (Phase S3-B):
  const matQuery = parseMaterialsSelectionQuery(utterance);
  if (matQuery !== null) {
    const selected = selectMaterials(matQuery, {
      traces: context.traces,
      relations: context.relations,
      negations: context.negations,
      scales: context.scales
    });
    if (selected.ranked.length === 0) {
      return {
        kind: 'ask',
        response: selected.response
      };
    }
    return {
      kind: 'materials-selection',
      objectiveLabel: matQuery.objectiveLabel,
      response: selected.response,
      traceIds: selected.citedTraceIds,
      edges: selected.citedEdges
    };
  }

  // 5c. CONSTITUTIVE ENGINEERING, Π-GROUPS & INHOMOGENEOUS DIMENSIONAL REFUSALS (Phase S3-A):
  const constitutive = evaluateConstitutiveOrDimensionalPrompt(utterance, {
    relations: context.relations,
    denied: context.denied,
    scales: context.scales,
    traces: context.traces
  });
  if (constitutive !== null) {
    if (constitutive.kind === 'dimensional-refusal') {
      return {
        kind: 'ask',
        response: constitutive.response
      };
    }
    if (constitutive.traceIds.length > 0 || constitutive.edges.length > 0) {
      return {
        kind: 'constitutive-solve',
        lawId: constitutive.lawId,
        response: constitutive.response,
        traceIds: constitutive.traceIds,
        edges: constitutive.edges
      };
    }
  }

  return null;
}

function formatExactRationalOrTerminatingDecimal(r: Rational): string {
  if (!Number.isSafeInteger(r.numerator) || !Number.isSafeInteger(r.denominator)) {
    const val = r.numerator / r.denominator;
    if (!Number.isFinite(val)) return sayRational(r);
    return String(Number(val.toPrecision(10)));
  }
  if (r.denominator === 1) return String(r.numerator);
  let remDen = r.denominator;
  let pow2 = 0;
  let pow5 = 0;
  while (remDen % 2 === 0) {
    remDen = Math.floor(remDen / 2);
    pow2 += 1;
  }
  while (remDen % 5 === 0) {
    remDen = Math.floor(remDen / 5);
    pow5 += 1;
  }
  if (remDen !== 1) return sayRational(r);
  const places = Math.max(pow2, pow5);
  const scale = 10n ** BigInt(places);
  const scaled = (BigInt(r.numerator) * scale) / BigInt(r.denominator);
  const neg = scaled < 0n;
  const absStr = (neg ? -scaled : scaled).toString().padStart(places + 1, '0');
  const intPart = absStr.slice(0, absStr.length - places);
  const fracPart = absStr.slice(absStr.length - places).replace(/0+$/, '');
  return `${neg ? '-' : ''}${intPart}${fracPart.length > 0 ? `.${fracPart}` : ''}`;
}
