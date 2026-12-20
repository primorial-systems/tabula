import { mkdirSync, readFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ObserverSignal, SerializedTrace } from '@primorial/tabula-core';
import type { WordState } from '../teacher/TeacherAgent';
import type { EpisodicMemorySnapshot } from '../teacher/episodic';
import {
  MAX_DIARY_ROWS,
  type ChaperonedDefinition,
  type PersistenceKind,
  type PersistenceStore
} from '../persistence/store';

/**
 * Disk-backed PersistenceStore for the observer server.
 *
 * One JSON file per record kind under a data directory. Every write is
 * atomic (temp file + rename) so a crash mid-save never leaves a torn
 * record, and a failed write never blocks the observer loop (the same
 * failure contract as the in-memory stores). Writes are chained so two
 * overlapping saves cannot interleave file bodies — including read-modify-
 * write appends, which read INSIDE the chain so concurrent calls merge
 * instead of losing one another.
 */

export const LEGACY_FILES = {
  wordStates: 'word-states.json',
  traces: 'traces.json',
  diary: 'diary.json',
  definitions: 'definitions.json',
  learningState: 'learning-state.json',
  episodicMemory: 'episodic-memory.json'
} as const;

export class FilePersistenceStore implements PersistenceStore {
  readonly kind: PersistenceKind = 'file';
  private readonly dataDir: string;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    mkdirSync(dataDir, { recursive: true });
  }

  /**
   * WRITING MUST NOT MAKE THE SERVER DEAF. These records are hundreds of
   * megabytes at deck scale (measured 2026-09-10: traces.json 154 MB,
   * word-states.json 118 MB), and `writeFileSync` blocked the event loop
   * for the whole write — the HTTP server answered nothing while it ran, so
   * the browser's reachability probe timed out and the app declared the
   * server offline several times a minute. The write is now awaited, which
   * hands the loop back between chunks. The `JSON.stringify` above it still
   * blocks (docs/TASKS.md #85 is the fix for that).
   */
  /** Run one write on the serial chain so two saves cannot interleave. */
  private enqueue(work: () => Promise<void>): Promise<void> {
    const run = this.writeChain.then(work);
    this.writeChain = run.catch(() => {});
    return run;
  }

  private async writeNow(name: string, value: unknown): Promise<void> {
    const target = join(this.dataDir, name);
    const tmp = `${target}.tmp`;
    // The constructor creates the directory, but a caller may remove it
    // between writes (tests do); recreating is cheap and keeps a write
    // from failing on a vanished directory.
    mkdirSync(dirname(target), { recursive: true });
    await writeFile(tmp, JSON.stringify(value), 'utf8');
    await rename(tmp, target);
  }

  /** A pure overwrite: NO read of the previous file. Reading it would mean
   *  a synchronous `readFileSync` + `JSON.parse` of a file that is 118–154 MB
   *  at deck scale on every autosave — the exact event-loop stall this
   *  store's async writes exist to avoid. */
  private atomicWrite(name: string, value: unknown): Promise<void> {
    return this.enqueue(() => this.writeNow(name, value));
  }

  /** Read-modify-write (appends/merges): the read runs INSIDE the chain so
   *  concurrent calls merge instead of losing one another. */
  private atomicTransform(name: string, transform: (current: unknown) => unknown): Promise<void> {
    return this.enqueue(async () => {
      const current = this.readJson<unknown>(name);
      const value = transform(current);
      await this.writeNow(name, value);
    });
  }

  private readJson<T>(name: string): T | null {
    try {
      const raw = readFileSync(join(this.dataDir, name), 'utf8');
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async saveWordStates(states: WordState[]): Promise<void> {
    await this.atomicWrite(LEGACY_FILES.wordStates, states);
  }

  async loadWordStates(): Promise<WordState[] | null> {
    return this.readJson<WordState[]>(LEGACY_FILES.wordStates);
  }

  async saveTraces(traces: SerializedTrace[]): Promise<void> {
    await this.atomicWrite(LEGACY_FILES.traces, traces);
  }

  async loadTraces(): Promise<SerializedTrace[]> {
    return this.readJson<SerializedTrace[]>(LEGACY_FILES.traces) ?? [];
  }

  async appendDiary(signals: ObserverSignal[]): Promise<void> {
    await this.atomicTransform(LEGACY_FILES.diary, (current) => {
      const existing = Array.isArray(current) ? (current as ObserverSignal[]) : [];
      return [...existing, ...signals].slice(-MAX_DIARY_ROWS);
    });
  }

  async loadDiary(): Promise<ObserverSignal[]> {
    return this.readJson<ObserverSignal[]>(LEGACY_FILES.diary) ?? [];
  }

  async saveDefinitions(definitions: ChaperonedDefinition[]): Promise<void> {
    await this.atomicTransform(LEGACY_FILES.definitions, (current) => {
      const byWord = new Map<string, ChaperonedDefinition>();
      if (Array.isArray(current)) {
        for (const definition of current as ChaperonedDefinition[]) {
          byWord.set(definition.word, definition);
        }
      }
      for (const definition of definitions) byWord.set(definition.word, definition);
      return [...byWord.values()];
    });
  }

  async loadDefinitions(): Promise<ChaperonedDefinition[]> {
    return this.readJson<ChaperonedDefinition[]>(LEGACY_FILES.definitions) ?? [];
  }

  async saveLearningState(state: Record<string, unknown>): Promise<void> {
    await this.atomicWrite(LEGACY_FILES.learningState, state);
  }

  async loadLearningState(): Promise<Record<string, unknown> | null> {
    return this.readJson<Record<string, unknown>>(LEGACY_FILES.learningState);
  }

  async saveEpisodicMemory(snapshot: EpisodicMemorySnapshot): Promise<void> {
    await this.atomicWrite(LEGACY_FILES.episodicMemory, snapshot);
  }

  async loadEpisodicMemory(): Promise<EpisodicMemorySnapshot | null> {
    return this.readJson<EpisodicMemorySnapshot>(LEGACY_FILES.episodicMemory);
  }

  /** Wait for all queued writes (the server's shutdown drain). */
  async drain(): Promise<void> {
    await this.writeChain;
  }

  /** No OS handle to release; the drain is the whole shutdown. */
  close(): void {
    // Files need no explicit close.
  }
}
