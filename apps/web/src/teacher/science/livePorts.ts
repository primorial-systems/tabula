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
import { rational, ratMul, type Rational } from '../rules/rat';
import type { CompiledRule } from '../agent/support';
import type { DeniedClaim } from '../chain';
import type { Negation, Relation, RelationPredicate } from '../relations';
import { checkMagnitudeOf } from './checkMagnitude';
import { checkUnits, mul, num, pow, qty, type DimExpr } from './checkUnits';
import { conjDim, type PowerTerm } from './conjDim';
import { proposeInherited } from './conjInherit';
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

/** Exact rational from a finite JS number (integers and terminating decimals). */
export function exactRationalFromNumber(value: number): Rational | null {
  if (!Number.isFinite(value)) return null;
  if (Number.isInteger(value)) return rational(value, 1);
  const text = value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  const dot = text.indexOf('.');
  if (dot === -1) return rational(Number(text), 1);
  const decimals = text.length - dot - 1;
  const denom = 10 ** decimals;
  const numer = Math.round(Number(text) * denom);
  return rational(numer, denom);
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
    } else if (typeof meta.factor === 'number') {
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
    /^(?:1|one|a|an)\s+([a-z][a-z\s^0-9/-]{0,28}?)\s+(?:is|equals|has|contains)\s+(\d+(?:\.\d+)?)\s+([a-z][a-z\s^0-9/-]{0,28})$/i
  );
  if (direct !== null) {
    const from = unitFor(direct[1].trim());
    const factor = exactRationalFromNumber(Number(direct[2]));
    const to = unitFor(direct[3].trim());
    if (from !== null && to !== null && factor !== null && factor.numerator > 0 && dimEqual(from.dimension, to.dimension) && from.name !== to.name) {
      return { fromUnit: from.name, toUnit: to.name, factor };
    }
  }
  const thereAre = cleaned.match(
    /^there\s+are\s+(\d+(?:\.\d+)?)\s+([a-z][a-z\s^0-9/-]{0,28}?)\s+in\s+(?:1|one|a|an)\s+([a-z][a-z\s^0-9/-]{0,28})$/i
  );
  if (thereAre !== null) {
    const factor = exactRationalFromNumber(Number(thereAre[1]));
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

function singularizeClass(raw: string, relations: readonly Relation[]): string {
  const word = raw.trim().toLowerCase().replace(/^(?:a|an|the)\s+/, '');
  const knownObjects = new Set<string>();
  for (const r of relations) {
    if (r.predicate === 'is-a') knownObjects.add(r.object);
    knownObjects.add(r.subject);
  }
  if (knownObjects.has(word)) return word;
  if (word.endsWith('ies') && word.length > 4) {
    const y = `${word.slice(0, -3)}y`;
    if (knownObjects.has(y)) return y;
  }
  if (word.endsWith('es') && word.length > 3) {
    const es = word.slice(0, -2);
    if (knownObjects.has(es)) return es;
  }
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 2) {
    const s = word.slice(0, -1);
    if (knownObjects.has(s)) return s;
    return s;
  }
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
  }
): ScienceChatOutcome | null {
  const cleaned = utterance.trim().replace(/[?.!]+$/, '').trim();
  if (cleaned.length === 0) return null;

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

  if (openInheritMatch !== null || closedCanEvery !== null || closedDoesEveryHave !== null) {
    const rawClass = (openInheritMatch?.[1] ?? closedCanEvery?.[1] ?? closedDoesEveryHave![1]).trim();
    const klass = singularizeClass(rawClass, context.relations);
    const wantedPredicate: RelationPredicate | null =
      closedCanEvery !== null ? 'capable-of' : closedDoesEveryHave !== null ? 'has-part' : null;
    const wantedObject: string | null =
      closedCanEvery !== null
        ? closedCanEvery[2].toLowerCase()
        : closedDoesEveryHave !== null
          ? singularizeClass(closedDoesEveryHave[2], context.relations)
          : null;

    const allProposals = proposeInherited(context.relations, context.negations, klass, {
      denied: context.denied
    });
    const matching =
      wantedPredicate !== null && wantedObject !== null
        ? allProposals.filter((p) => p.predicate === wantedPredicate && p.object === wantedObject)
        : allProposals;

    if (matching.length === 0) {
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

  return null;
}
