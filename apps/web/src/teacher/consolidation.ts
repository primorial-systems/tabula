/**
 * P10 (Phase 15) — REPLAY / SLEEP CONSOLIDATION PASS.
 *
 * Runs idempotently and deterministically over the observer's accumulated
 * conversational, episodic, and creative memories:
 *   15.1 Relation re-mining over conversation traces (`origin: 'consolidated'`)
 *   15.2 Contrastive differentiation of confused near-duplicates (`±δ + belief`)
 *   15.3 Pattern promotion via the operator learner (deterministic replay order)
 */
import { fnv1a, type TraceLike } from '@primorial/tabula-core';
import { readText } from './reading';
import type { Relation } from './relations';

export interface DifferentiatedPair {
  readonly wordA: string;
  readonly wordB: string;
  readonly pairKey: string;
  readonly similarityBefore: number;
  readonly similarityAfter: number;
  readonly delta: number;
}

export interface ConsolidationReport {
  readonly relationsAdded: number;
  readonly consolidatedEdges: readonly Relation[];
  readonly pairsDifferentiated: number;
  readonly differentiatedPairs: readonly DifferentiatedPair[];
  readonly patternsPromoted: number;
  readonly totalConsolidatedEdges: number;
  readonly deterministicDigest: string;
}

/** Deterministic stable edge key (`subject\0predicate\0object`). */
export function consolidatedEdgeKey(subject: string, predicate: string, object: string): string {
  return `${subject}\u0000${predicate}\u0000${object}`;
}

/** Deterministic canonical pair key for two distinct concepts (`a < b`). */
export function canonicalPairKey(a: string, b: string): string {
  return a <= b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

/**
 * 15.1 Re-mine declarative relations from conversation transcripts and stored
 * conversation traces, tagging newly discovered edges with `origin: 'consolidated'`
 * and `sourceClasses: ['conversation']`.
 *
 * Denied (confirmed-false) triples and already-present consolidated keys are
 * skipped; output order is strictly deterministic.
 */
export function extractConsolidatedRelations(
  texts: readonly string[],
  vocabulary: ReadonlySet<string>,
  deniedKeys: ReadonlySet<string>,
  existingKeys: ReadonlySet<string>
): Relation[] {
  const normalizedTexts = [...new Set(texts.map((t) => t.trim()).filter((t) => t.length > 0))].sort((a, b) =>
    a.localeCompare(b)
  );
  const discovered = new Map<string, Relation>();

  for (const text of normalizedTexts) {
    const parsed = readText(text, { vocabulary, source: 'consolidated-replay' });
    for (const rel of parsed.relations) {
      const key = consolidatedEdgeKey(rel.subject, rel.predicate, rel.object);
      if (deniedKeys.has(key) || existingKeys.has(key) || discovered.has(key)) continue;
      discovered.set(key, {
        ...rel,
        source: `consolidated: ${rel.source}`,
        origin: 'consolidated',
        sourceClasses: ['conversation'],
        tier: 'asserted'
      });
    }
  }

  return [...discovered.entries()]
    .sort(([ka], [kb]) => ka.localeCompare(kb))
    .map(([, rel]) => rel);
}

/**
 * Compute cosine similarity between two real-valued signature/state vectors.
 */
export function cosineSimilarityVec(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i += 1) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  if (na <= 1e-18 || nb <= 1e-18) return 0;
  return dot / Math.sqrt(na * nb);
}

/**
 * 15.2 Find near-duplicate word pairs whose prime/SMF representations exceed
 * `similarityThreshold`, sorted deterministically by `(similarity desc, pairKey asc)`.
 */
export function detectConfusedNearDuplicates(
  entries: ReadonlyArray<{ word: string; vector: readonly number[] }>,
  alreadyDifferentiated: ReadonlySet<string>,
  similarityThreshold = 0.72,
  maxPairs = 8
): Array<{ wordA: string; wordB: string; pairKey: string; similarity: number }> {
  const sorted = [...entries].sort((a, b) => a.word.localeCompare(b.word));
  const candidates: Array<{ wordA: string; wordB: string; pairKey: string; similarity: number }> = [];

  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      const a = sorted[i];
      const b = sorted[j];
      if (a.word === b.word) continue;
      const pairKey = canonicalPairKey(a.word, b.word);
      if (alreadyDifferentiated.has(pairKey)) continue;
      const sim = cosineSimilarityVec(a.vector, b.vector);
      if (sim >= similarityThreshold) {
        candidates.push({
          wordA: a.word <= b.word ? a.word : b.word,
          wordB: a.word <= b.word ? b.word : a.word,
          pairKey,
          similarity: sim
        });
      }
    }
  }

  candidates.sort((x, y) => y.similarity - x.similarity || x.pairKey.localeCompare(y.pairKey));
  return candidates.slice(0, Math.max(0, maxPairs));
}

/**
 * Collect creative traces eligible for deterministic replay promotion (15.3),
 * sorted deterministically by `(trace.metadata.uttered, trace.content, trace.id)`.
 */
export function sortedCreativeReplayTraces(traces: readonly TraceLike[]): TraceLike[] {
  return traces
    .filter((t) => t.metadata?.kind === 'creative' && typeof t.metadata.uttered === 'string')
    .slice()
    .sort((a, b) => {
      const ua = String(a.metadata?.uttered ?? '');
      const ub = String(b.metadata?.uttered ?? '');
      return ua.localeCompare(ub) || a.content.localeCompare(b.content) || a.id.localeCompare(b.id);
    });
}

/** Deterministic hex digest over a consolidation summary for idempotency checks. */
export function consolidationDigest(
  edges: readonly Relation[],
  pairs: readonly DifferentiatedPair[],
  patternsPromoted: number
): string {
  const payload = [
    edges.map((e) => consolidatedEdgeKey(e.subject, e.predicate, e.object)).join('|'),
    pairs.map((p) => `${p.pairKey}:${p.delta.toFixed(4)}`).join('|'),
    String(patternsPromoted)
  ].join('||');
  return fnv1a(payload).toString(16).padStart(8, '0');
}
