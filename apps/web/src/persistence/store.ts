import type { ObserverSignal, SerializedTrace } from '@primorial/tabula-core';
import type { WordState } from '../teacher/TeacherAgent';
import type { EpisodicMemorySnapshot } from '../teacher/episodic';

/**
 * Persistence for the observer's learning record.
 *
 * One interface, three honest implementations: SQLite and JSON files on the
 * server (the live observer), and memory for tests and CLI runs.
 */

export type PersistenceKind = 'memory' | 'file' | 'sqlite';

/**
 * The diary is a rolling window — the app only ever renders its recent tail,
 * but a training run emits a memory signal per lesson, so an uncapped table
 * grows forever and makes every reload slower.
 */
export const MAX_DIARY_ROWS = 500;

export interface ChaperonedDefinition {
  word: string;
  definition: string;
  example: string;
}

export interface PersistenceStore {
  readonly kind: PersistenceKind;
  saveWordStates(states: WordState[]): Promise<void>;
  loadWordStates(): Promise<WordState[] | null>;
  /** Phase 4A: Incremental dirty-set upsert + deletion for word states (optional; full saveWordStates is the fallback). */
  upsertWordStates?(states: WordState[], deletedWords?: readonly string[]): Promise<void>;
  saveTraces(traces: SerializedTrace[]): Promise<void>;
  loadTraces(): Promise<SerializedTrace[]>;
  /** Phase 4A: Incremental dirty-set upsert + deletion for traces (optional; full saveTraces is the fallback). */
  upsertTraces?(traces: SerializedTrace[], deletedIds?: readonly string[]): Promise<void>;
  appendDiary(signals: ObserverSignal[]): Promise<void>;
  loadDiary(): Promise<ObserverSignal[]>;
  /** Upsert by word — callers save incrementally, so this must never drop
   *  definitions saved by an earlier call. */
  saveDefinitions(definitions: ChaperonedDefinition[]): Promise<void>;
  loadDefinitions(): Promise<ChaperonedDefinition[]>;
  /** The full higher-order learning state (composition weights, drive
   *  weights, goal history, fade state, counters) as one JSON-serializable
   *  record — the deliberative layers must survive reloads too. */
  saveLearningState(state: Record<string, unknown>): Promise<void>;
  /** Phase 4A: Optional partitioned learning-state upsert for dirty top-level fields only. */
  upsertLearningState?(changedFields: Record<string, unknown>, allKeys: readonly string[]): Promise<void>;
  loadLearningState(): Promise<Record<string, unknown> | null>;
  /** The episodic memory (salient facts about the human, vocabulary
   *  mastery/failure, recurring topics, session-gap context) — persisted so
   *  the observer remembers the learner across sessions, bounded by the
   *  salience policy inside the episodic module. */
  saveEpisodicMemory(snapshot: EpisodicMemorySnapshot): Promise<void>;
  loadEpisodicMemory(): Promise<EpisodicMemorySnapshot | null>;
}

// ────────────────────────────────────────────────────────────────────────────
// In-memory implementation (tests and CLI runs)
// ────────────────────────────────────────────────────────────────────────────

export class MemoryPersistenceStore implements PersistenceStore {
  readonly kind: PersistenceKind = 'memory';
  private wordStates: WordState[] | null = null;
  private traces: SerializedTrace[] = [];
  private diary: ObserverSignal[] = [];

  async saveWordStates(states: WordState[]): Promise<void> {
    this.wordStates = states.map((s) => ({ ...s }));
  }

  async loadWordStates(): Promise<WordState[] | null> {
    return this.wordStates === null ? null : this.wordStates.map((s) => ({ ...s }));
  }

  async saveTraces(traces: SerializedTrace[]): Promise<void> {
    this.traces = traces.map((t) => ({ ...t, smf: [...t.smf], amplitudes: [...t.amplitudes] }));
  }

  async loadTraces(): Promise<SerializedTrace[]> {
    // Defensive copy — callers must not mutate the store's internal array.
    return this.traces.map((t) => ({ ...t, smf: [...t.smf], amplitudes: [...t.amplitudes] }));
  }

  async appendDiary(signals: ObserverSignal[]): Promise<void> {
    this.diary.push(...signals);
    if (this.diary.length > MAX_DIARY_ROWS) {
      this.diary = this.diary.slice(-MAX_DIARY_ROWS);
    }
  }

  async loadDiary(): Promise<ObserverSignal[]> {
    return [...this.diary];
  }

  private definitions = new Map<string, ChaperonedDefinition>();

  async saveDefinitions(definitions: ChaperonedDefinition[]): Promise<void> {
    for (const definition of definitions) {
      this.definitions.set(definition.word, { ...definition });
    }
  }

  async loadDefinitions(): Promise<ChaperonedDefinition[]> {
    return [...this.definitions.values()].map((d) => ({ ...d }));
  }

  private learningState: Record<string, unknown> | null = null;

  async saveLearningState(state: Record<string, unknown>): Promise<void> {
    this.learningState = state;
  }

  async loadLearningState(): Promise<Record<string, unknown> | null> {
    return this.learningState === null ? null : { ...this.learningState };
  }

  private episodicMemory: EpisodicMemorySnapshot | null = null;

  async saveEpisodicMemory(snapshot: EpisodicMemorySnapshot): Promise<void> {
    this.episodicMemory = JSON.parse(JSON.stringify(snapshot)) as EpisodicMemorySnapshot;
  }

  async loadEpisodicMemory(): Promise<EpisodicMemorySnapshot | null> {
    return this.episodicMemory === null ? null : (JSON.parse(JSON.stringify(this.episodicMemory)) as EpisodicMemorySnapshot);
  }
}
