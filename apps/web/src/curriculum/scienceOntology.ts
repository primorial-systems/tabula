/**
 * SCIENCE ONTOLOGY & MATERIAL PROPERTY ADAPTER (`science-relations.jsonl`).
 *
 * Converts curated Physics, Metrology, Continuum Mechanics, Thermodynamics,
 * Electromagnetism, Acoustics, and Engineering Materials rows into:
 *   1. Typed `Relation` edges (`origin: 'science'`, `sourceClasses: ['science-ontology']`),
 *   2. Explicit `SourcedNegation` rows (e.g. "fused silica is-not conductor"),
 *   3. Quantitative material-property & unit-scale memory traces so
 *      `liveLearnedScales`, `liveMagnitudeBounds`, and `materialsSelector`
 *      operate strictly over the observer's own ingested memory bank.
 */
import { STEM_TERM_SHAPE, type RelationBatch, type SourcedNegation } from './types';
import { RELATION_PREDICATES, type Relation, type RelationPredicate } from '../teacher/relations';
import { unitFor } from '../teacher/science/dimensions';

export interface ScienceRelationRow {
  subject: string;
  predicate: RelationPredicate;
  object: string;
  negated?: boolean;
  source?: string;
  scope?: { within: string; outside?: string | null };
  /** Optional quantitative material property or constant reading. */
  property?: {
    property: string;
    value: number;
    low?: number;
    high?: number;
    unit: string;
  };
  /** Optional explicit unit scale ratio (`1 fromUnit = factor toUnit`). */
  unitScale?: {
    fromUnit: string;
    toUnit: string;
    factor: string | number;
  };
}

export interface ScienceOntologyBatch extends RelationBatch {
  propertyTraces: Array<{
    content: string;
    metadata: Record<string, unknown>;
  }>;
  unitScaleTraces: Array<{
    content: string;
    metadata: Record<string, unknown>;
  }>;
  magnitudeTraces: Array<{
    content: string;
    metadata: Record<string, unknown>;
  }>;
}

const VALID_PREDICATES = new Set<string>(RELATION_PREDICATES);

export function isValidStemNode(term: string, predicate?: RelationPredicate, isObject = false): boolean {
  const norm = term.trim().toLowerCase();
  if (norm.length < 2) return false;
  if (isObject && predicate === 'measured-in') {
    return unitFor(norm) !== null;
  }
  return STEM_TERM_SHAPE.test(norm);
}

export function parseScienceRelationsJsonl(text: string): ScienceRelationRow[] {
  const out: ScienceRelationRow[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length === 0) continue;
    try {
      const parsed = JSON.parse(line) as Partial<ScienceRelationRow>;
      if (
        typeof parsed.subject === 'string' &&
        typeof parsed.predicate === 'string' &&
        VALID_PREDICATES.has(parsed.predicate) &&
        typeof parsed.object === 'string'
      ) {
        out.push({
          subject: parsed.subject.trim().toLowerCase(),
          predicate: parsed.predicate as RelationPredicate,
          object: parsed.object.trim().toLowerCase(),
          negated: parsed.negated === true,
          source: typeof parsed.source === 'string' ? parsed.source : 'science-ontology:nist-materials',
          scope: parsed.scope,
          property: parsed.property,
          unitScale: parsed.unitScale
        });
      }
    } catch {
      // Skip malformed lines cleanly.
    }
  }
  return out;
}

export function scienceRowsToBatch(
  rows: readonly ScienceRelationRow[],
  vocabulary: ReadonlySet<string>
): ScienceOntologyBatch {
  const relations: Relation[] = [];
  const negations: SourcedNegation[] = [];
  const propertyTraces: ScienceOntologyBatch['propertyTraces'] = [];
  const unitScaleTraces: ScienceOntologyBatch['unitScaleTraces'] = [];
  const magnitudeTraces: ScienceOntologyBatch['magnitudeTraces'] = [];
  let skipped = 0;

  for (const row of rows) {
    if (row.unitScale !== undefined) {
      const from = unitFor(row.unitScale.fromUnit);
      const to = unitFor(row.unitScale.toUnit);
      if (from !== null && to !== null) {
        unitScaleTraces.push({
          content: `1 ${from.name} is ${String(row.unitScale.factor)} ${to.name}s.`,
          metadata: {
            kind: 'taught-unit-scale',
            fromUnit: from.name,
            toUnit: to.name,
            factor: String(row.unitScale.factor),
            source: row.source ?? 'science-ontology:si'
          }
        });
      }
    }

    if (row.property !== undefined) {
      const unit = unitFor(row.property.unit);
      if (unit !== null && Number.isFinite(row.property.value)) {
        const subj = row.subject.trim().toLowerCase();
        const prop = row.property.property.trim().toLowerCase();
        const low = typeof row.property.low === 'number' ? row.property.low : row.property.value;
        const high = typeof row.property.high === 'number' ? row.property.high : row.property.value;
        const content =
          low !== high
            ? `${subj} has ${prop} between ${low} and ${high} ${unit.name}s.`
            : `${subj} has ${prop} of ${row.property.value} ${unit.name}s.`;
        propertyTraces.push({
          content,
          metadata: {
            kind: 'material-property',
            material: subj,
            property: prop,
            value: row.property.value,
            low,
            high,
            unit: unit.name,
            source: row.source ?? 'science-ontology:materials',
            scope: row.scope?.within ?? null
          }
        });
        magnitudeTraces.push({
          content,
          metadata: {
            kind: low !== high ? 'taught-magnitude' : 'seen-quantity',
            what: `${subj} ${prop}`,
            value: row.property.value,
            low,
            high,
            unit: unit.name,
            note: row.source ?? 'science-ontology:materials'
          }
        });
      }
    }

    const subjValid = isValidStemNode(row.subject, row.predicate, false);
    const objValid = isValidStemNode(row.object, row.predicate, true);
    if (!subjValid || !objValid) {
      skipped += 1;
      continue;
    }

    const subjKnown = vocabulary.has(row.subject);
    const objKnown = row.predicate === 'measured-in' ? unitFor(row.object) !== null : vocabulary.has(row.object);
    if (!subjKnown || !objKnown) {
      skipped += 1;
      continue;
    }

    const sourceTag =
      row.scope?.within !== undefined
        ? `${row.source ?? 'science-ontology'} [within: ${row.scope.within}]`
        : row.source ?? 'science-ontology';

    if (row.negated === true) {
      negations.push({
        subject: row.subject,
        predicate: row.predicate,
        object: row.object,
        evidence: sourceTag
      });
    } else {
      relations.push({
        subject: row.subject,
        predicate: row.predicate,
        object: row.object,
        source: sourceTag,
        origin: 'science',
        strength: 1,
        sourceClasses: ['science-ontology']
      });
    }
  }

  return {
    relations,
    negations,
    propertyTraces,
    unitScaleTraces,
    magnitudeTraces,
    skipped,
    read: rows.length
  };
}
