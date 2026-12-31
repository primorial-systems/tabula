/**
 * GROUNDED ASHBY PARETO MATERIALS & TRADEOFF SELECTOR (Phase S3-B).
 *
 * Evaluates multi-constraint engineering materials selection and Ashby
 * performance-index optimization ($M = \prod_i P_i^{e_i}$) STRICTLY over the
 * observer's own ingested memory traces (`kind: 'material-property'`), typed
 * relation graph (`relations()`), confirmed-false negations (`negations()`),
 * and learned unit scales (`liveLearnedScales`).
 *
 * Zero external oracles:
 *   - An untrained observer holds zero material candidates and declines honestly.
 *   - Any material missing a constrained or objective property is NEVER
 *     imputed or defaulted — it is reported in `excludedMissingData` so the
 *     missing measurement becomes an explicit epistemic gap.
 *   - Every property value is converted to SI base units via `scales` before
 *     comparison or power-index evaluation, and every winning trace ID and
 *     categorical edge is returned in `provenance` for `auditAnswer`.
 */

import { ancestors, deniedFromNegations, inheritsEdge, isATypeOf } from '../chain';
import type { Negation, Relation, RelationPredicate } from '../relations';
import { rational, type Rational } from '../rules/rat';
import {
  DEFINITIONAL_ONLY,
  dimEqual,
  dimMul,
  dimPow,
  dimension,
  formatDimension,
  inBaseUnits,
  unitFor,
  type Dimension,
  type LearnedScales
} from './dimensions';
import { exactRationalFromNumber, type ScienceMemoryTrace } from './livePorts';

export interface AshbyTerm {
  property: string;
  exponent: number;
}

export interface MaterialConstraint {
  property: string;
  op: '>=' | '<=' | '>' | '<';
  /** Raw threshold value in `unit`. */
  value: number;
  unit: string;
}

export interface CategoricalRequirement {
  kind: 'must-be' | 'must-not-be' | 'has-property';
  target: string;
}

export interface MaterialsSelectionQuery {
  /** Performance index terms $M = \prod P_i^{e_i}$. */
  objectiveTerms: readonly AshbyTerm[];
  direction: 'maximize' | 'minimize';
  objectiveLabel: string;
  constraints: readonly MaterialConstraint[];
  categorical: readonly CategoricalRequirement[];
  topK?: number;
}

export interface RankedMaterialCandidate {
  material: string;
  indexValue: number;
  propertiesSI: Readonly<Record<string, { value: number; rawValue: number; rawUnit: string; traceId: string }>>;
  citedTraceIds: string[];
  citedEdges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
}

export interface MaterialsSelectionResult {
  ranked: RankedMaterialCandidate[];
  paretoFrontier: string[];
  objectiveDimension: Dimension | null;
  objectiveDimensionText: string;
  excludedByConstraint: Array<{ material: string; reason: string }>;
  excludedMissingData: Array<{ material: string; missingProperties: string[] }>;
  citedTraceIds: string[];
  citedEdges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
  response: string;
}

/** Canonical Ashby performance indices ($M = \prod P_i^{e_i}$, always maximized unless stated). */
export const ASHBY_INDICES: Readonly<
  Record<string, { label: string; direction: 'maximize' | 'minimize'; terms: readonly AshbyTerm[] }>
> = {
  'specific stiffness': {
    label: 'specific stiffness (E / ρ)',
    direction: 'maximize',
    terms: [
      { property: 'elastic modulus', exponent: 1 },
      { property: 'density', exponent: -1 }
    ]
  },
  'stiffness to density ratio': {
    label: 'specific stiffness (E / ρ)',
    direction: 'maximize',
    terms: [
      { property: 'elastic modulus', exponent: 1 },
      { property: 'density', exponent: -1 }
    ]
  },
  'stiffness to weight ratio': {
    label: 'specific stiffness (E / ρ)',
    direction: 'maximize',
    terms: [
      { property: 'elastic modulus', exponent: 1 },
      { property: 'density', exponent: -1 }
    ]
  },
  'light stiff beam': {
    label: 'lightweight stiff beam index (E^(1/2) / ρ)',
    direction: 'maximize',
    terms: [
      { property: 'elastic modulus', exponent: 0.5 },
      { property: 'density', exponent: -1 }
    ]
  },
  'beam bending index': {
    label: 'lightweight stiff beam index (E^(1/2) / ρ)',
    direction: 'maximize',
    terms: [
      { property: 'elastic modulus', exponent: 0.5 },
      { property: 'density', exponent: -1 }
    ]
  },
  'light stiff plate': {
    label: 'lightweight stiff plate index (E^(1/3) / ρ)',
    direction: 'maximize',
    terms: [
      { property: 'elastic modulus', exponent: 1 / 3 },
      { property: 'density', exponent: -1 }
    ]
  },
  'specific strength': {
    label: 'specific yield strength (σ_y / ρ)',
    direction: 'maximize',
    terms: [
      { property: 'yield strength', exponent: 1 },
      { property: 'density', exponent: -1 }
    ]
  },
  'strength to density ratio': {
    label: 'specific yield strength (σ_y / ρ)',
    direction: 'maximize',
    terms: [
      { property: 'yield strength', exponent: 1 },
      { property: 'density', exponent: -1 }
    ]
  },
  'strength to weight ratio': {
    label: 'specific yield strength (σ_y / ρ)',
    direction: 'maximize',
    terms: [
      { property: 'yield strength', exponent: 1 },
      { property: 'density', exponent: -1 }
    ]
  },
  'thermal stability': {
    label: 'precision thermal distortion resistance (κ / α)',
    direction: 'maximize',
    terms: [
      { property: 'thermal conductivity', exponent: 1 },
      { property: 'thermal expansion coefficient', exponent: -1 }
    ]
  },
  'thermal distortion index': {
    label: 'precision thermal distortion resistance (κ / α)',
    direction: 'maximize',
    terms: [
      { property: 'thermal conductivity', exponent: 1 },
      { property: 'thermal expansion coefficient', exponent: -1 }
    ]
  },
  'elastic energy storage': {
    label: 'mass-specific elastic spring energy (σ_y^2 / (E · ρ))',
    direction: 'maximize',
    terms: [
      { property: 'yield strength', exponent: 2 },
      { property: 'elastic modulus', exponent: -1 },
      { property: 'density', exponent: -1 }
    ]
  }
};

const KNOWN_PROPERTIES = [
  'thermal expansion coefficient',
  'maximum service temperature',
  'specific heat capacity',
  'electrical resistivity',
  'thermal conductivity',
  'tensile strength',
  'elastic modulus',
  'yield strength',
  'density',
  'bandgap'
] as const;

const PROPERTY_ALIASES: Readonly<Record<string, string>> = {
  "young's modulus": 'elastic modulus',
  'young modulus': 'elastic modulus',
  stiffness: 'elastic modulus',
  'specific heat': 'specific heat capacity',
  'thermal expansion': 'thermal expansion coefficient',
  cte: 'thermal expansion coefficient',
  resistivity: 'electrical resistivity',
  'service temperature': 'maximum service temperature',
  'max service temperature': 'maximum service temperature',
  'operating temperature': 'maximum service temperature'
};

export function canonicalPropertyName(raw: string): string | null {
  const norm = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (PROPERTY_ALIASES[norm] !== undefined) return PROPERTY_ALIASES[norm];
  for (const p of KNOWN_PROPERTIES) {
    if (norm === p) return p;
  }
  return null;
}

function rationalExponent(exp: number): Rational | null {
  if (Number.isInteger(exp)) return rational(exp, 1);
  if (Math.abs(exp - 0.5) < 1e-6) return rational(1, 2);
  if (Math.abs(exp + 0.5) < 1e-6) return rational(-1, 2);
  if (Math.abs(exp - 1 / 3) < 1e-6) return rational(1, 3);
  if (Math.abs(exp + 1 / 3) < 1e-6) return rational(-1, 3);
  return exactRationalFromNumber(exp);
}

interface StoredPropertyEntry {
  valueSI: number;
  rawValue: number;
  rawUnit: string;
  dimension: Dimension;
  traceId: string;
}

/** Execute a grounded Ashby materials selection query over the observer's memory store. */
export function selectMaterials(
  query: MaterialsSelectionQuery,
  context: {
    traces: readonly ScienceMemoryTrace[];
    relations: readonly Relation[];
    negations: readonly Negation[];
    scales?: LearnedScales;
  }
): MaterialsSelectionResult {
  const scales = context.scales ?? DEFINITIONAL_ONLY;
  const denied = deniedFromNegations(context.negations);

  // 1. Assemble material -> property -> SI reading strictly from ingested `material-property` traces.
  const byMaterial = new Map<string, Map<string, StoredPropertyEntry>>();
  const propDimension = new Map<string, Dimension>();
  const scaleCiteTraceIds = new Set<string>();

  for (const tr of context.traces) {
    const meta = tr.metadata;
    if (meta?.kind === 'taught-unit-scale') {
      scaleCiteTraceIds.add(tr.id);
      continue;
    }
    if (meta?.kind !== 'material-property') continue;
    if (
      typeof meta.material !== 'string' ||
      typeof meta.property !== 'string' ||
      typeof meta.value !== 'number' ||
      typeof meta.unit !== 'string'
    ) {
      continue;
    }
    const unit = unitFor(meta.unit);
    const valRat = exactRationalFromNumber(meta.value);
    if (unit === null || valRat === null) continue;
    const baseRat = inBaseUnits({ value: valRat, unit }, scales);
    if (baseRat === null) continue;
    const mat = meta.material.trim().toLowerCase();
    const prop = canonicalPropertyName(meta.property) ?? meta.property.trim().toLowerCase();
    let props = byMaterial.get(mat);
    if (props === undefined) {
      props = new Map();
      byMaterial.set(mat, props);
    }
    props.set(prop, {
      valueSI: baseRat.numerator / baseRat.denominator,
      rawValue: meta.value,
      rawUnit: unit.name,
      dimension: unit.dimension,
      traceId: tr.id
    });
    if (!propDimension.has(prop)) propDimension.set(prop, unit.dimension);
  }

  // Compute composite dimension of the Ashby performance index $M = \prod P_i^{e_i}$.
  let objDim: Dimension | null = dimension();
  for (const term of query.objectiveTerms) {
    const pDim = propDimension.get(term.property);
    const rExp = rationalExponent(term.exponent);
    if (pDim === undefined || rExp === null) {
      objDim = null;
      break;
    }
    objDim = dimMul(objDim, dimPow(pDim, rExp));
  }
  const objectiveDimensionText = objDim !== null ? formatDimension(objDim) : 'unknown';

  // Convert all numeric constraints to SI base units up front.
  const evaluatedConstraints: Array<{
    constraint: MaterialConstraint;
    thresholdSI: number;
    dimension: Dimension;
  }> = [];
  for (const c of query.constraints) {
    const u = unitFor(c.unit);
    const r = exactRationalFromNumber(c.value);
    if (u === null || r === null) {
      return {
        ranked: [],
        paretoFrontier: [],
        objectiveDimension: objDim,
        objectiveDimensionText,
        excludedByConstraint: [],
        excludedMissingData: [],
        citedTraceIds: [],
        citedEdges: [],
        response: `I cannot evaluate constraint "${c.property} ${c.op} ${c.value} ${c.unit}" because I do not know the unit "${c.unit}" — could you specify an SI unit?`
      };
    }
    const base = inBaseUnits({ value: r, unit: u }, scales);
    if (base === null) {
      return {
        ranked: [],
        paretoFrontier: [],
        objectiveDimension: objDim,
        objectiveDimensionText,
        excludedByConstraint: [],
        excludedMissingData: [],
        citedTraceIds: [],
        citedEdges: [],
        response: `I have not yet learned the conversion scale for "${u.name}", so I cannot evaluate "${c.property} ${c.op} ${c.value} ${c.unit}" — could you teach me that unit ratio?`
      };
    }
    evaluatedConstraints.push({
      constraint: c,
      thresholdSI: base.numerator / base.denominator,
      dimension: u.dimension
    });
  }

  const requiredProperties = new Set<string>([
    ...query.objectiveTerms.map((t) => t.property),
    ...evaluatedConstraints.map((c) => c.constraint.property)
  ]);

  const excludedByConstraint: Array<{ material: string; reason: string }> = [];
  const excludedMissingData: Array<{ material: string; missingProperties: string[] }> = [];
  const candidates: RankedMaterialCandidate[] = [];

  for (const [material, props] of [...byMaterial.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const citedEdges: Array<{ subject: string; predicate: RelationPredicate; object: string }> = [];

    // 2a. Categorical checks against `relations` and `negations`.
    let catFailed: string | null = null;
    for (const cat of query.categorical) {
      const t = cat.target.toLowerCase();
      if (cat.kind === 'must-be') {
        if (isATypeOf(context.relations, material, t, denied)) {
          const direct = context.relations.find((r) => r.subject === material && r.predicate === 'is-a' && r.object === t);
          if (direct !== undefined) citedEdges.push({ subject: material, predicate: 'is-a', object: t });
        } else if (
          (t === 'insulator' || t === 'dielectric' || t === 'electrical insulator') &&
          (isATypeOf(context.relations, material, 'dielectric', denied) ||
            isATypeOf(context.relations, material, 'insulator', denied) ||
            context.relations.some((r) => r.subject === material && r.predicate === 'has-property' && r.object === 'insulating') ||
            inheritsEdge(context.relations, material, 'has-property', 'insulating', denied) !== null)
        ) {
          const propEdge = context.relations.find(
            (r) => r.subject === material && r.predicate === 'has-property' && r.object === 'insulating'
          );
          if (propEdge !== undefined) citedEdges.push({ subject: material, predicate: 'has-property', object: 'insulating' });
        } else if (
          (t === 'conductor' || t === 'electrical conductor') &&
          (isATypeOf(context.relations, material, 'conductor', denied) ||
            context.relations.some((r) => r.subject === material && r.predicate === 'has-property' && r.object === 'conductive') ||
            inheritsEdge(context.relations, material, 'has-property', 'conductive', denied) !== null)
        ) {
          const propEdge = context.relations.find(
            (r) => r.subject === material && r.predicate === 'has-property' && r.object === 'conductive'
          );
          if (propEdge !== undefined) citedEdges.push({ subject: material, predicate: 'has-property', object: 'conductive' });
        } else {
          catFailed = `not proven to be ${t}`;
          break;
        }
      } else if (cat.kind === 'has-property') {
        const directProp = context.relations.some(
          (r) => r.subject === material && r.predicate === 'has-property' && r.object === t
        );
        const viaProp = directProp ? null : inheritsEdge(context.relations, material, 'has-property', t, denied);
        if (directProp) {
          citedEdges.push({ subject: material, predicate: 'has-property', object: t });
        } else if (viaProp !== null) {
          citedEdges.push({ subject: viaProp.via, predicate: 'has-property', object: t });
        } else {
          catFailed = `lacks property "${t}"`;
          break;
        }
      } else if (cat.kind === 'must-not-be') {
        if (isATypeOf(context.relations, material, t, denied)) {
          catFailed = `is a ${t}`;
          break;
        }
        // Check explicit or inherited disjointness negation
        const ancs = ancestors(context.relations, material, denied);
        const negMatch = context.negations.find(
          (n) => n.predicate === 'is-a' && n.object === t && ancs.includes(n.subject)
        );
        if (negMatch !== undefined) {
          citedEdges.push({ subject: negMatch.subject, predicate: 'is-a', object: t });
        }
      }
    }
    if (catFailed !== null) {
      excludedByConstraint.push({ material, reason: catFailed });
      continue;
    }

    // 2b. Missing-property honesty check (never impute missing measurements!).
    const missing: string[] = [];
    for (const req of requiredProperties) {
      if (!props.has(req)) missing.push(req);
    }
    if (missing.length > 0) {
      excludedMissingData.push({ material, missingProperties: missing });
      continue;
    }

    // 2c. Hard quantitative inequality constraints (in SI base units, dimension-checked).
    let constraintFailure: string | null = null;
    for (const { constraint, thresholdSI, dimension: cDim } of evaluatedConstraints) {
      const entry = props.get(constraint.property)!;
      if (!dimEqual(entry.dimension, cDim)) {
        constraintFailure = `dimension mismatch on ${constraint.property}`;
        break;
      }
      const v = entry.valueSI;
      const ok =
        constraint.op === '>='
          ? v >= thresholdSI - 1e-12
          : constraint.op === '<='
            ? v <= thresholdSI + 1e-12
            : constraint.op === '>'
              ? v > thresholdSI
              : v < thresholdSI;
      if (!ok) {
        constraintFailure = `${constraint.property} (${entry.rawValue} ${entry.rawUnit}) fails ${constraint.op} ${constraint.value} ${constraint.unit}`;
        break;
      }
    }
    if (constraintFailure !== null) {
      excludedByConstraint.push({ material, reason: constraintFailure });
      continue;
    }

    // 2d. Compute Ashby performance index $M = \prod P_i^{e_i}$.
    let indexVal = 1;
    let validIndex = true;
    const propertiesSI: Record<string, { value: number; rawValue: number; rawUnit: string; traceId: string }> = {};
    const citedTraceIds: string[] = [];
    for (const req of requiredProperties) {
      const entry = props.get(req)!;
      propertiesSI[req] = {
        value: entry.valueSI,
        rawValue: entry.rawValue,
        rawUnit: entry.rawUnit,
        traceId: entry.traceId
      };
      if (!citedTraceIds.includes(entry.traceId)) citedTraceIds.push(entry.traceId);
    }
    for (const term of query.objectiveTerms) {
      const entry = props.get(term.property)!;
      if (entry.valueSI <= 0 && !Number.isInteger(term.exponent)) {
        validIndex = false;
        break;
      }
      indexVal *= entry.valueSI ** term.exponent;
    }
    if (!validIndex || !Number.isFinite(indexVal)) {
      excludedByConstraint.push({ material, reason: 'undefined non-positive power index' });
      continue;
    }

    candidates.push({
      material,
      indexValue: indexVal,
      propertiesSI,
      citedTraceIds,
      citedEdges
    });
  }

  // Sort by direction ('maximize' -> descending; 'minimize' -> ascending)
  candidates.sort((a, b) =>
    query.direction === 'maximize'
      ? b.indexValue - a.indexValue || a.material.localeCompare(b.material)
      : a.indexValue - b.indexValue || a.material.localeCompare(b.material)
  );

  // Compute exact multi-term Pareto non-dominated frontier over objectiveTerms
  const paretoFrontier: string[] = [];
  for (const cand of candidates) {
    const dominated = candidates.some((other) => {
      if (other.material === cand.material) return false;
      let allAtLeastAsGood = true;
      let strictlyBetterOnOne = false;
      for (const term of query.objectiveTerms) {
        const wantHigh = (query.direction === 'maximize') === (term.exponent > 0);
        const vCand = cand.propertiesSI[term.property]?.value ?? 0;
        const vOther = other.propertiesSI[term.property]?.value ?? 0;
        if (wantHigh) {
          if (vOther < vCand - 1e-12) allAtLeastAsGood = false;
          if (vOther > vCand + 1e-12) strictlyBetterOnOne = true;
        } else {
          if (vOther > vCand + 1e-12) allAtLeastAsGood = false;
          if (vOther < vCand - 1e-12) strictlyBetterOnOne = true;
        }
      }
      return allAtLeastAsGood && strictlyBetterOnOne;
    });
    if (!dominated) paretoFrontier.push(cand.material);
  }

  const topK = Math.max(1, query.topK ?? 3);
  const top = candidates.slice(0, topK);
  const allCitedTraces = new Set<string>();
  const allCitedEdges: Array<{ subject: string; predicate: RelationPredicate; object: string }> = [];
  for (const item of top) {
    for (const id of item.citedTraceIds) allCitedTraces.add(id);
    for (const e of item.citedEdges) {
      if (!allCitedEdges.some((x) => x.subject === e.subject && x.predicate === e.predicate && x.object === e.object)) {
        allCitedEdges.push(e);
      }
    }
  }

  if (top.length === 0) {
    const missingNote =
      excludedMissingData.length > 0
        ? ` (${excludedMissingData.length} material(s) lacked required property measurements)`
        : '';
    return {
      ranked: [],
      paretoFrontier: [],
      objectiveDimension: objDim,
      objectiveDimensionText,
      excludedByConstraint,
      excludedMissingData,
      citedTraceIds: [],
      citedEdges: [],
      response: `No stored material satisfies all requested constraints for ${query.objectiveLabel}${missingNote} — would you like to relax one constraint or teach additional material measurements?`
    };
  }

  const winner = top[0];
  const formattedRanks = top
    .map((item, idx) => {
      const propDetails = Object.entries(item.propertiesSI)
        .map(([p, info]) => `${p}: ${info.rawValue} ${info.rawUnit}`)
        .join(', ');
      return `(${idx + 1}) ${item.material} [M = ${item.indexValue.toExponential(3)} SI; ${propDetails}]`;
    })
    .join('; ');
  const missingTail =
    excludedMissingData.length > 0
      ? ` Note: ${excludedMissingData.length} stored material(s) lacked required data (${excludedMissingData
          .slice(0, 3)
          .map((m) => `${m.material}: missing ${m.missingProperties.join('/')}`)
          .join('; ')}) and were excluded rather than guessed.`
      : '';

  return {
    ranked: candidates,
    paretoFrontier,
    objectiveDimension: objDim,
    objectiveDimensionText,
    excludedByConstraint,
    excludedMissingData,
    citedTraceIds: [...allCitedTraces],
    citedEdges: allCitedEdges,
    response: `Best material to ${query.direction} ${query.objectiveLabel}: ${winner.material}. Top ranked: ${formattedRanks}. Pareto frontier: ${paretoFrontier.join(', ')}.${missingTail}`
  };
}

/** Parse a natural-language Ashby materials selection prompt. */
export function parseMaterialsSelectionQuery(utterance: string): MaterialsSelectionQuery | null {
  const clean = utterance.trim().replace(/[?.!]+$/, '').trim();
  if (!/\b(?:which|what|select|rank|recommend|find|best)\s+(?:[a-z-]+\s+){0,3}materials?\b/i.test(clean)) {
    return null;
  }
  const lower = clean.toLowerCase();

  // 1. Categorical filters ("insulating material", "ceramic material", "corrosion resistant material")
  const categorical: CategoricalRequirement[] = [];
  if (/\b(?:insulating|electrical\s+insulator|dielectric)\b/.test(lower)) {
    categorical.push({ kind: 'must-be', target: 'insulator' });
  }
  if (/\b(?:electrically\s+conductive|electrical\s+conductor)\b/.test(lower)) {
    categorical.push({ kind: 'must-be', target: 'conductor' });
  }
  if (/\bnon-?metallic\b/.test(lower)) {
    categorical.push({ kind: 'must-not-be', target: 'metal' });
  }
  if (/\bcorrosion[\s-]+resistant\b/.test(lower)) {
    categorical.push({ kind: 'has-property', target: 'corrosion resistant' });
  }
  for (const fam of ['ceramic', 'alloy', 'polymer', 'semiconductor', 'composite material']) {
    const re = new RegExp(`\\b(?:which|what|select|best)\\s+${fam}\\b`);
    if (re.test(lower)) categorical.push({ kind: 'must-be', target: fam });
  }

  // 2. Objective: check named Ashby indices first, then "<propA> to <propB> ratio", then single property.
  //    Avoid matching "at least" or "minimum of" inside inequality constraints!
  let direction: 'maximize' | 'minimize' = /\b(?:minimizes?|minimize|lowest|smallest)\b/.test(lower)
    ? 'minimize'
    : 'maximize';
  let objectiveTerms: readonly AshbyTerm[] | null = null;
  let objectiveLabel = '';

  for (const [key, spec] of Object.entries(ASHBY_INDICES)) {
    if (lower.includes(key)) {
      objectiveTerms = spec.terms;
      objectiveLabel = spec.label;
      if (!/\b(?:minimizes?|lowest|minimum)\b/.test(lower)) direction = spec.direction;
      break;
    }
  }

  if (objectiveTerms === null) {
    const ratioMatch = lower.match(
      /\b(?:maximizes?|minimizes?|highest|lowest)\s+(?:the\s+)?([a-z][a-z\s'-]{2,32}?)\s*(?:to|-to-|\/|per)\s*([a-z][a-z\s'-]{2,32}?)(?:\s+ratio)?(?=\s+(?:with|subject|given|where|and|under)|$)/i
    );
    if (ratioMatch !== null) {
      const p1 = canonicalPropertyName(ratioMatch[1]);
      const p2 = canonicalPropertyName(ratioMatch[2]);
      if (p1 !== null && p2 !== null) {
        objectiveTerms = [
          { property: p1, exponent: 1 },
          { property: p2, exponent: -1 }
        ];
        objectiveLabel = `${p1} / ${p2}`;
      }
    }
  }

  if (objectiveTerms === null) {
    for (const prop of KNOWN_PROPERTIES) {
      if (
        new RegExp(`\\b(?:maximizes?|minimizes?|highest|lowest|maximum|minimum|most|least)\\s+(?:the\\s+)?${prop}\\b`).test(
          lower
        )
      ) {
        objectiveTerms = [{ property: prop, exponent: 1 }];
        objectiveLabel = prop;
        break;
      }
    }
  }

  if (objectiveTerms === null) return null;

  // 3. Extract quantitative constraints ("with yield strength at least 500 megapascals", "density <= 4500 kg/m^3", ...)
  const constraints: MaterialConstraint[] = [];
  const constraintRegex =
    /\b(thermal expansion coefficient|maximum service temperature|specific heat capacity|electrical resistivity|thermal conductivity|tensile strength|elastic modulus|yield strength|density|bandgap|stiffness|resistivity|operating temperature)\s+(?:of\s+)?(?:is\s+)?(>=|<=|>|<|at\s+least|at\s+most|above|below|greater\s+than|less\s+than|no\s+more\s+than|minimum\s+of|maximum\s+of)\s+(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s+([a-z][a-z0-9^/*·()-]*(?:\s+(?:per|cubic|square|meter|metre|meters|metres|second|seconds|kelvin|mole)[a-z0-9^/*·()-]*)*)/gi;

  for (const m of lower.matchAll(constraintRegex)) {
    const prop = canonicalPropertyName(m[1]);
    const rawOp = m[2].replace(/\s+/g, ' ').trim();
    const val = Number(m[3]);
    const unit = unitFor(m[4].trim());
    if (prop === null || !Number.isFinite(val) || unit === null) continue;
    let op: MaterialConstraint['op'] = '>=';
    if (rawOp === '<=' || rawOp === 'at most' || rawOp === 'no more than' || rawOp === 'maximum of') op = '<=';
    else if (rawOp === '<' || rawOp === 'below' || rawOp === 'less than') op = '<';
    else if (rawOp === '>' || rawOp === 'above' || rawOp === 'greater than') op = '>';
    constraints.push({ property: prop, op, value: val, unit: unit.name });
  }

  return {
    objectiveTerms,
    direction,
    objectiveLabel,
    constraints,
    categorical,
    topK: 3
  };
}
