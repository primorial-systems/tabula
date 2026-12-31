/**
 * PERSISTENCE CODECS — ONE parser per persisted field.
 *
 * The store restore and the bootstrap import are two wire layouts of the
 * same learning state (nested `learningState` vs record-hoisted fields), and
 * they were adopted field by field in two ~300-line copies. Each field is
 * parsed here once; the two paths only choose WHERE the raw value comes
 * from, and the same validated value lands in the same live structure.
 *
 * Every parser answers "what does a valid row look like?" — malformed rows
 * are dropped, never coerced into nonsense.
 */
import { isSourceClass, type Negation, type Relation, type RelationPredicate, type SourceClass } from '../relations';
import { REVIEW_HISTORY_CAP } from '../curriculum';
import type { DSLExpr } from '../technical/dsl';
import type { DerivationDenial, RewriteRule, RuleStore } from '../rules/types';
import type { AnswerGradeEntry, CompiledRule, EdgeRef } from './support';
import type { GraderTrustEntry } from './base';

/** The exact input `RuleStore.register` accepts. */
export type RegisterRuleInput = Parameters<RuleStore['register']>[0];

/** A JSON object (not an array, not null). */
export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Map of finite numbers — every persisted counter/alarm map. */
export function parseFiniteMap(value: unknown): Map<string, number> {
  const out = new Map<string, number>();
  const record = asRecord(value);
  if (record === null) return out;
  for (const [key, raw] of Object.entries(record)) {
    const parsed = finite(raw);
    if (parsed !== undefined) out.set(key, parsed);
  }
  return out;
}

/** Map of integer counts at or above `min` (1 for failure counts, 0 for
 *  cursors) — bad rows drop. */
export function parseCountMap(value: unknown, min = 1): Map<string, number> {
  const out = new Map<string, number>();
  const record = asRecord(value);
  if (record === null) return out;
  for (const [key, raw] of Object.entries(record)) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= min) out.set(key, Math.floor(raw));
  }
  return out;
}

export function parseStringSet(value: unknown): Set<string> {
  if (!Array.isArray(value)) return new Set();
  return new Set(value.filter((id): id is string => typeof id === 'string'));
}

/** Map of string arrays filtered to known source classes (empty lists drop). */
export function parseEdgeSources(value: unknown): Map<string, SourceClass[]> {
  const out = new Map<string, SourceClass[]>();
  const record = asRecord(value);
  if (record === null) return out;
  for (const [key, raw] of Object.entries(record)) {
    if (!Array.isArray(raw)) continue;
    const classes = raw.filter(isSourceClass);
    if (classes.length > 0) out.set(key, classes);
  }
  return out;
}

/** The origin an ingested (non-derived) edge restores with: the recorded
 *  one when it names an ingestion origin, else 'chaperone' (legacy records
 *  tagged nothing and held only chaperone edges). Regex/authored edges are
 *  never persisted — they are re-derived from the deck. */
export function ingestedOrigin(value: unknown): Relation['origin'] {
  return value === 'conceptnet' || value === 'reading' || value === 'science' ? value : 'chaperone';
}

function parseRelationScope(value: unknown): Relation['scope'] {
  const rec = asRecord(value);
  if (rec === null || typeof rec.within !== 'string' || rec.within.trim().length === 0) return undefined;
  return { within: rec.within.trim() };
}

function relationRows(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row): row is Record<string, unknown> =>
      asRecord(row) !== null &&
      typeof (row as Record<string, unknown>).subject === 'string' &&
      typeof (row as Record<string, unknown>).predicate === 'string' &&
      typeof (row as Record<string, unknown>).object === 'string'
  );
}

/** Ingested edges (the chaperone/curriculum tier). */
export function parseRelations(value: unknown): Relation[] {
  return relationRows(value).map((row) => {
    const scope = parseRelationScope(row.scope);
    return {
      subject: row.subject as string,
      predicate: row.predicate as Relation['predicate'],
      object: row.object as string,
      source: typeof row.source === 'string' ? row.source : '',
      origin: ingestedOrigin(row.origin),
      ...(scope !== undefined ? { scope } : {})
    };
  });
}

/** M5: the standing hypothesis tier — kept as hypothesis, origin preserved. */
export function parseHypothesisEdges(value: unknown): Relation[] {
  return relationRows(value).map((row) => {
    const scope = parseRelationScope(row.scope);
    return {
      subject: row.subject as string,
      predicate: row.predicate as Relation['predicate'],
      object: row.object as string,
      source: typeof row.source === 'string' ? row.source : '',
      origin: (typeof row.origin === 'string' ? row.origin : 'regex') as Relation['origin'],
      sourceClasses: Array.isArray(row.sourceClasses) ? row.sourceClasses.filter(isSourceClass) : undefined,
      tier: 'hypothesis' as const,
      ...(scope !== undefined ? { scope } : {})
    };
  });
}

/** Executable drill rules — a program that cannot parse is not a rule. */
export function parseCompiledRules(value: unknown): CompiledRule[] {
  if (!Array.isArray(value)) return [];
  return (value as Array<Partial<CompiledRule>>)
    .filter(
      (r) =>
        typeof r?.id === 'string' &&
        typeof r?.concept === 'string' &&
        typeof r?.drill === 'string' &&
        typeof r?.program === 'object' &&
        r?.program !== null &&
        'op' in (r.program as object)
    )
    .map((r) => ({
      id: r.id as string,
      concept: r.concept as string,
      drill: r.drill as string,
      program: r.program as DSLExpr,
      nodes: typeof r.nodes === 'number' ? r.nodes : 0,
      bits: typeof r.bits === 'number' ? r.bits : 0,
      trainCount: typeof r.trainCount === 'number' ? r.trainCount : 0,
      instanceBits: typeof r.instanceBits === 'number' ? r.instanceBits : 0
    }));
}

const RULE_ORIGINS = new Set<RewriteRule['origin']>(['induced', 'taught', 'chaperone', 'consolidated']);
const RULE_SCHEMAS = new Set<NonNullable<RewriteRule['schema']>>(['structural', 'measure', 'accessor', 'search', 'scalar']);

/** R5 learned rewrite rules, shaped for `ruleStore.register`. */
export function parseRewriteRules(value: unknown): RegisterRuleInput[] {
  if (!Array.isArray(value)) return [];
  const out: RegisterRuleInput[] = [];
  for (const rule of value as Array<Partial<RewriteRule>>) {
    if (
      typeof rule?.id !== 'string' ||
      typeof rule?.name !== 'string' ||
      typeof rule?.lhs !== 'object' ||
      rule?.lhs === null ||
      typeof rule?.rhs !== 'object' ||
      rule?.rhs === null
    ) {
      continue;
    }
    out.push({
      id: rule.id,
      name: rule.name,
      lhs: rule.lhs as RewriteRule['lhs'],
      rhs: rule.rhs as RewriteRule['rhs'],
      origin: RULE_ORIGINS.has(rule.origin as RewriteRule['origin']) ? (rule.origin as RewriteRule['origin']) : 'induced',
      strength: typeof rule.strength === 'number' ? rule.strength : 1,
      sourceClasses: Array.isArray(rule.sourceClasses) ? rule.sourceClasses.filter((c) => typeof c === 'string') : [],
      bits: typeof rule.bits === 'number' ? rule.bits : 0,
      evidence: typeof rule.evidence === 'number' ? rule.evidence : undefined,
      schema: RULE_SCHEMAS.has(rule.schema as NonNullable<RewriteRule['schema']>)
        ? (rule.schema as RewriteRule['schema'])
        : undefined,
      active: rule.active !== false,
      createdAt: typeof rule.createdAt === 'number' ? rule.createdAt : 0,
      useCount: typeof rule.useCount === 'number' ? rule.useCount : 0,
      lastUsedAt: typeof rule.lastUsedAt === 'number' ? rule.lastUsedAt : undefined
    });
  }
  return out;
}

export function parseRewriteDenials(value: unknown): DerivationDenial[] {
  if (!Array.isArray(value)) return [];
  const out: DerivationDenial[] = [];
  for (const denial of value as Array<Partial<DerivationDenial>>) {
    if (typeof denial?.ruleId !== 'string') continue;
    out.push({
      ruleId: denial.ruleId,
      input: typeof denial.input === 'string' ? denial.input : undefined,
      output: typeof denial.output === 'string' ? denial.output : undefined,
      expected: typeof denial.expected === 'string' ? denial.expected : undefined,
      evidence: denial.evidence === 'taught' || denial.evidence === 'verified-wrong' ? denial.evidence : 'graded-wrong',
      at: typeof denial.at === 'number' ? denial.at : 0
    });
  }
  return out;
}

/** The grade ledger, capped and malformed-row-free. */
export function parseAnswerGrades(value: unknown, cap: number): AnswerGradeEntry[] {
  if (!Array.isArray(value)) return [];
  return (value as Array<Partial<AnswerGradeEntry>>)
    .filter((g) => typeof g?.at === 'number' && typeof g?.utterance === 'string' && Array.isArray(g.traceIds))
    .slice(-cap)
    .map((g) => ({
      at: g.at as number,
      utterance: g.utterance as string,
      mode: typeof g.mode === 'string' ? g.mode : 'unknown',
      verdict: (g.verdict as AnswerGradeEntry['verdict']) ?? 'neutral',
      traceIds: (g.traceIds as string[]).filter((id) => typeof id === 'string'),
      edges: Array.isArray(g.edges)
        ? (g.edges as EdgeRef[]).filter((e) => typeof e?.subject === 'string' && typeof e?.object === 'string')
        : [],
      operatorId: typeof g.operatorId === 'string' ? g.operatorId : undefined,
      ruleIds: Array.isArray(g.ruleIds) ? g.ruleIds.filter((id): id is string => typeof id === 'string') : undefined
    }));
}

export interface AuthoredAnswer {
  traceIds: string[];
  at: number;
  score?: number;
  provider?: string;
  template?: string;
}

/** The world-feedback credit map (P7). */
export function parseAuthoredAnswers(value: unknown): Map<string, AuthoredAnswer> {
  const out = new Map<string, AuthoredAnswer>();
  if (!Array.isArray(value)) return out;
  for (const entry of value as Array<Partial<AuthoredAnswer & { utterance: string }>>) {
    if (typeof entry?.utterance !== 'string' || !Array.isArray(entry.traceIds) || typeof entry.at !== 'number') continue;
    out.set(entry.utterance, {
      traceIds: entry.traceIds.filter((id): id is string => typeof id === 'string'),
      at: entry.at,
      score: typeof entry.score === 'number' ? entry.score : undefined,
      provider: typeof entry.provider === 'string' ? entry.provider : undefined,
      template: typeof entry.template === 'string' ? entry.template : undefined
    });
  }
  return out;
}

/** The confirmed-false store (P8). */
export function parseNegations(value: unknown): Negation[] {
  if (!Array.isArray(value)) return [];
  return (value as Array<Partial<Negation>>)
    .filter((n) => typeof n?.subject === 'string' && typeof n?.object === 'string' && typeof n?.predicate === 'string')
    .map((n) => ({
      subject: n.subject as string,
      predicate: n.predicate as RelationPredicate,
      object: n.object as string,
      evidence: typeof n.evidence === 'string' ? n.evidence : '',
      origin: n.origin === 'graded' ? 'graded' : 'taught'
    }));
}

/** The grader-check verdicts (validated, unlike the old import spread). */
export function parseGraderTrust(value: unknown): Map<string, GraderTrustEntry> {
  const out = new Map<string, GraderTrustEntry>();
  const record = asRecord(value);
  if (record === null) return out;
  for (const [name, raw] of Object.entries(record)) {
    const entry = asRecord(raw);
    if (entry === null || typeof entry.trusted !== 'boolean') continue;
    out.set(name, {
      trusted: entry.trusted,
      auc: typeof entry.auc === 'number' ? entry.auc : null,
      goodPass: typeof entry.goodPass === 'number' ? entry.goodPass : null,
      probes: typeof entry.probes === 'number' ? entry.probes : 0,
      at: typeof entry.at === 'number' ? entry.at : 0,
      reason: typeof entry.reason === 'string' ? entry.reason : ''
    });
  }
  return out;
}

/** Review histories are capped on the way in, exactly as on the way out. */
export function parseReviewHistory(value: unknown): Array<'correct' | 'wrong'> {
  return Array.isArray(value)
    ? (value as Array<'correct' | 'wrong'>)
        .filter((outcome) => outcome === 'correct' || outcome === 'wrong')
        .slice(-REVIEW_HISTORY_CAP)
    : [];
}
