/**
 * SQLite-backed PersistenceStore for the observer server (node:sqlite — zero
 * dependencies, built into Node 22).
 *
 * One database file (`observer.sqlite`, WAL journal) under the data
 * directory, one table per record kind. Semantics mirror the JSON file
 * store exactly — save-all replaces the table, incremental `upsertTraces` /
 * `upsertWordStates` mutate only dirty rows, definitions upsert by word,
 * the diary keeps a rolling window, every write is transactional and
 * write-chained so overlapping saves cannot interleave — with compact
 * lossless binary BLOB payloads (`TAB2` sparse trace frames + `TAB1` deflated
 * JSON records) and `wal_autocheckpoint = 1000`.
 *
 * ONE-TIME MIGRATION: when the database is empty and the legacy JSON files
 * exist in the same directory, the constructor imports them into SQLite
 * (the JSON files are left untouched as a backup). Existing legacy `TEXT`
 * rows inside `observer.sqlite` decode transparently alongside new `BLOB`
 * rows and can be compacted in place via `compactAndVacuum()`.
 */
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ObserverSignal, SerializedTrace } from '@primorial/tabula-core';
import type { WordState } from '../teacher/TeacherAgent';
import type { EpisodicMemorySnapshot } from '../teacher/episodic';
import { MAX_DIARY_ROWS, type ChaperonedDefinition, type PersistenceKind, type PersistenceStore } from '../persistence/store';
import { LEGACY_FILES } from './FilePersistenceStore';
import {
  decodeJsonBlob,
  decodeTraceBlob,
  encodeJsonBlob,
  encodeTraceBlob,
  type TraceBinaryEncodingMode
} from './sqliteBinaryCodec';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS word_states (word TEXT PRIMARY KEY, state BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS traces (id TEXT PRIMARY KEY, trace BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS diary (at INTEGER NOT NULL, signal BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS definitions (word TEXT PRIMARY KEY, definition TEXT NOT NULL, example TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS learning_state (key TEXT PRIMARY KEY, state BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS episodic_memory (key TEXT PRIMARY KEY, snapshot BLOB NOT NULL);
`;

export interface SqlitePersistenceOptions {
  /** Trace binary encoding mode: `'lossless'` (`TAB2`, default) or `'q4'` (`TAB4` block-32 INT4 SMF sketch ablation). */
  traceEncoding?: TraceBinaryEncodingMode;
}

export class SqlitePersistenceStore implements PersistenceStore {
  readonly kind: PersistenceKind = 'sqlite';
  private readonly db: DatabaseSync;
  private readonly dataDir: string;
  private readonly dbPath: string;
  private readonly traceEncoding: TraceBinaryEncodingMode;
  private writeChain: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(dataDir: string, options: SqlitePersistenceOptions = {}) {
    this.dataDir = dataDir;
    this.dbPath = join(dataDir, 'observer.sqlite');
    this.traceEncoding = options.traceEncoding ?? 'lossless';
    mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec(SCHEMA);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA wal_autocheckpoint = 1000;');
    this.migrateLegacyJsonOnce();
  }

  /** Total on-disk footprint of `observer.sqlite` + `-wal` + `-shm` in bytes. */
  diskFootprintBytes(): number {
    let total = 0;
    for (const suffix of ['', '-wal', '-shm']) {
      const candidate = `${this.dbPath}${suffix}`;
      if (existsSync(candidate)) {
        try {
          total += statSync(candidate).size;
        } catch {
          // Concurrent WAL unlink during checkpoint is harmless.
        }
      }
    }
    return total;
  }

  /** Import the legacy JSON files exactly once — an empty database and
   *  existing legacy files mean this is the first SQLite boot over a JSON
   *  dataset; the files stay as a backup. */
  private migrateLegacyJsonOnce(): void {
    const migrated = this.db.prepare('SELECT COUNT(*) AS n FROM traces').get() as { n: number };
    if (migrated.n > 0) return;
    const legacyFiles = Object.values(LEGACY_FILES);
    if (!legacyFiles.some((file) => existsSync(join(this.dataDir, file)))) return;

    const readJson = <T>(name: string): T | null => {
      try {
        return JSON.parse(readFileSync(join(this.dataDir, name), 'utf8')) as T;
      } catch {
        return null;
      }
    };

    this.transaction(() => {
      const states = readJson<WordState[]>(LEGACY_FILES.wordStates) ?? [];
      if (states.length > 0) {
        const insert = this.db.prepare('INSERT INTO word_states (word, state) VALUES (?, ?)');
        for (const state of states) insert.run(state.word.word, encodeJsonBlob(state));
      }
      const traces = readJson<SerializedTrace[]>(LEGACY_FILES.traces) ?? [];
      if (traces.length > 0) {
        const insert = this.db.prepare('INSERT INTO traces (id, trace) VALUES (?, ?)');
        for (const trace of traces) insert.run(trace.id, encodeTraceBlob(trace, this.traceEncoding));
      }
      const definitions = readJson<ChaperonedDefinition[]>(LEGACY_FILES.definitions) ?? [];
      if (definitions.length > 0) {
        const insert = this.db.prepare('INSERT INTO definitions (word, definition, example) VALUES (?, ?, ?)');
        for (const definition of definitions) insert.run(definition.word, definition.definition, definition.example);
      }
      const learning = readJson<Record<string, unknown>>(LEGACY_FILES.learningState);
      if (learning !== null) {
        const definedKeys = Object.keys(learning).filter((k) => learning[k] !== undefined);
        const insert = this.db.prepare('INSERT INTO learning_state (key, state) VALUES (?, ?)');
        insert.run('__keys__', encodeJsonBlob(definedKeys));
        for (const k of definedKeys) insert.run(`field:${k}`, encodeJsonBlob(learning[k]));
      }
      const episodic = readJson<EpisodicMemorySnapshot>(LEGACY_FILES.episodicMemory);
      if (episodic !== null) {
        this.db.prepare('INSERT INTO episodic_memory (key, snapshot) VALUES (?, ?)').run('state', encodeJsonBlob(episodic));
      }
      const diary = readJson<ObserverSignal[]>(LEGACY_FILES.diary) ?? [];
      if (diary.length > 0) {
        const insert = this.db.prepare('INSERT INTO diary (at, signal) VALUES (?, ?)');
        for (const signal of diary.slice(-MAX_DIARY_ROWS)) insert.run(signal.at, encodeJsonBlob(signal));
      }
    });
  }

  /** One transaction shape for every write: BEGIN / work / COMMIT, rolling
   *  back on any throw. */
  private transaction(work: () => void): void {
    this.db.exec('BEGIN');
    try {
      work();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** All writes are chained (never interleaved) and surfaced, never thrown
   *  into the observer loop — the same failure contract as the JSON store. */
  private chain(work: () => void): Promise<void> {
    if (this.closed) return Promise.resolve();
    const run = this.writeChain.then(() => {
      if (this.closed) return;
      this.transaction(work);
    });
    this.writeChain = run.catch(() => {});
    return run;
  }

  /** Serialized async write chain allowing cooperative event-loop yields between micro-transactions. */
  private chainAsync(work: () => Promise<void>): Promise<void> {
    if (this.closed) return Promise.resolve();
    const run = this.writeChain.then(async () => {
      if (this.closed) return;
      await work();
    });
    this.writeChain = run.catch(() => {});
    return run;
  }

  private yieldEventLoop(): Promise<void> {
    return new Promise<void>((resolve) =>
      typeof setImmediate === 'function' ? setImmediate(resolve) : setTimeout(resolve, 0)
    );
  }

  async saveWordStates(states: WordState[]): Promise<void> {
    await this.chain(() => {
      this.db.exec('DELETE FROM word_states');
      const insert = this.db.prepare('INSERT INTO word_states (word, state) VALUES (?, ?)');
      for (const state of states) insert.run(state.word.word, encodeJsonBlob(state));
    });
  }

  async upsertWordStates(states: WordState[], deletedWords: readonly string[] = []): Promise<void> {
    if (states.length === 0 && deletedWords.length === 0) return;
    const CHUNK = 400;
    await this.chainAsync(async () => {
      if (deletedWords.length > 0 && !this.closed) {
        this.transaction(() => {
          const del = this.db.prepare('DELETE FROM word_states WHERE word = ?');
          for (const word of deletedWords) del.run(word);
        });
      }
      for (let start = 0; start < states.length && !this.closed; start += CHUNK) {
        const end = Math.min(states.length, start + CHUNK);
        const encoded: Array<[string, Uint8Array]> = [];
        for (let i = start; i < end; i += 1) {
          const st = states[i];
          encoded.push([st.word.word, encodeJsonBlob(st)]);
        }
        if (this.closed) return;
        this.transaction(() => {
          const upsert = this.db.prepare(
            'INSERT INTO word_states (word, state) VALUES (?, ?) ON CONFLICT(word) DO UPDATE SET state = excluded.state'
          );
          for (const [word, blob] of encoded) upsert.run(word, blob);
        });
        if (end < states.length) await this.yieldEventLoop();
      }
    });
  }

  async loadWordStates(): Promise<WordState[] | null> {
    const rows = this.db.prepare('SELECT state FROM word_states').all() as Array<{ state: string | Uint8Array }>;
    if (rows.length === 0) return null;
    return rows.map((row) => decodeJsonBlob<WordState>(row.state));
  }

  async saveTraces(traces: SerializedTrace[]): Promise<void> {
    await this.chain(() => {
      this.db.exec('DELETE FROM traces');
      const insert = this.db.prepare('INSERT INTO traces (id, trace) VALUES (?, ?)');
      for (const trace of traces) insert.run(trace.id, encodeTraceBlob(trace, this.traceEncoding));
    });
  }

  async upsertTraces(traces: SerializedTrace[], deletedIds: readonly string[] = []): Promise<void> {
    if (traces.length === 0 && deletedIds.length === 0) return;
    const CHUNK = 500;
    await this.chainAsync(async () => {
      if (deletedIds.length > 0 && !this.closed) {
        this.transaction(() => {
          const del = this.db.prepare('DELETE FROM traces WHERE id = ?');
          for (const id of deletedIds) del.run(id);
        });
      }
      for (let start = 0; start < traces.length && !this.closed; start += CHUNK) {
        const end = Math.min(traces.length, start + CHUNK);
        const encoded: Array<[string, Uint8Array]> = [];
        for (let i = start; i < end; i += 1) {
          const tr = traces[i];
          encoded.push([tr.id, encodeTraceBlob(tr, this.traceEncoding)]);
        }
        if (this.closed) return;
        this.transaction(() => {
          const upsert = this.db.prepare(
            'INSERT INTO traces (id, trace) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET trace = excluded.trace'
          );
          for (const [id, blob] of encoded) upsert.run(id, blob);
        });
        if (end < traces.length) await this.yieldEventLoop();
      }
    });
  }

  async loadTraces(): Promise<SerializedTrace[]> {
    const rows = this.db.prepare('SELECT trace FROM traces').all() as Array<{ trace: string | Uint8Array }>;
    return rows.map((row) => decodeTraceBlob(row.trace));
  }

  async appendDiary(signals: ObserverSignal[]): Promise<void> {
    await this.chain(() => {
      const insert = this.db.prepare('INSERT INTO diary (at, signal) VALUES (?, ?)');
      for (const signal of signals) insert.run(signal.at, encodeJsonBlob(signal));
      this.db.exec(`DELETE FROM diary WHERE at NOT IN (SELECT at FROM diary ORDER BY at DESC LIMIT ${MAX_DIARY_ROWS})`);
    });
  }

  async loadDiary(): Promise<ObserverSignal[]> {
    const rows = this.db.prepare('SELECT signal FROM diary ORDER BY at ASC').all() as Array<{ signal: string | Uint8Array }>;
    return rows.map((row) => decodeJsonBlob<ObserverSignal>(row.signal));
  }

  async saveDefinitions(definitions: ChaperonedDefinition[]): Promise<void> {
    await this.chain(() => {
      const upsert = this.db.prepare(
        'INSERT INTO definitions (word, definition, example) VALUES (?, ?, ?) ON CONFLICT(word) DO UPDATE SET definition = excluded.definition, example = excluded.example'
      );
      for (const definition of definitions) upsert.run(definition.word, definition.definition, definition.example);
    });
  }

  async loadDefinitions(): Promise<ChaperonedDefinition[]> {
    const rows = this.db.prepare('SELECT word, definition, example FROM definitions').all() as unknown as ChaperonedDefinition[];
    return rows;
  }

  async saveLearningState(state: Record<string, unknown>): Promise<void> {
    await this.chain(() => {
      const definedKeys = Object.keys(state).filter((k) => state[k] !== undefined);
      this.db.exec('DELETE FROM learning_state');
      const insert = this.db.prepare('INSERT INTO learning_state (key, state) VALUES (?, ?)');
      insert.run('__keys__', encodeJsonBlob(definedKeys));
      for (const k of definedKeys) {
        insert.run(`field:${k}`, encodeJsonBlob(state[k]));
      }
    });
  }

  async upsertLearningState(
    changedFields: Record<string, unknown>,
    allKeys: readonly string[]
  ): Promise<void> {
    const changedKeys = Object.keys(changedFields);
    if (changedKeys.length === 0) return;
    await this.chainAsync(async () => {
      if (this.closed) return;
      const mergedFields: Record<string, unknown> = { ...changedFields };
      const hasSplitIndex =
        this.db.prepare("SELECT 1 FROM learning_state WHERE key = '__keys__'").get() !== undefined;
      if (!hasSplitIndex) {
        const legacyRow = this.db
          .prepare("SELECT state FROM learning_state WHERE key = 'state'")
          .get() as { state: string | Uint8Array } | undefined;
        if (legacyRow !== undefined) {
          const legacyState = decodeJsonBlob<Record<string, unknown>>(legacyRow.state);
          for (const [k, v] of Object.entries(legacyState)) {
            if (!(k in mergedFields)) mergedFields[k] = v;
          }
        }
      }

      const keysBlob = encodeJsonBlob(allKeys);
      const encodedEntries: Array<[string, Uint8Array | null]> = [];
      let sliceStart = Date.now();
      for (const k of Object.keys(mergedFields)) {
        const val = mergedFields[k];
        encodedEntries.push([k, val === undefined ? null : encodeJsonBlob(val)]);
        if (Date.now() - sliceStart >= 10) {
          await this.yieldEventLoop();
          sliceStart = Date.now();
        }
      }
      if (this.closed) return;

      this.transaction(() => {
        const upsert = this.db.prepare(
          'INSERT INTO learning_state (key, state) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET state = excluded.state'
        );
        const del = this.db.prepare('DELETE FROM learning_state WHERE key = ?');
        del.run('state');
        upsert.run('__keys__', keysBlob);
        for (const [k, blob] of encodedEntries) {
          if (blob === null) del.run(`field:${k}`);
          else upsert.run(`field:${k}`, blob);
        }
      });
    });
  }

  async loadLearningState(): Promise<Record<string, unknown> | null> {
    const rows = this.db.prepare('SELECT key, state FROM learning_state').all() as Array<{
      key: string;
      state: string | Uint8Array;
    }>;
    if (rows.length === 0) return null;
    const byKey = new Map<string, string | Uint8Array>();
    for (const row of rows) byKey.set(row.key, row.state);
    const keysBlob = byKey.get('__keys__');
    if (keysBlob !== undefined) {
      const keyOrder = decodeJsonBlob<string[]>(keysBlob);
      const out: Record<string, unknown> = {};
      for (const k of keyOrder) {
        const rawField = byKey.get(`field:${k}`);
        if (rawField !== undefined) {
          out[k] = decodeJsonBlob<unknown>(rawField);
        }
      }
      return out;
    }
    const legacy = byKey.get('state');
    return legacy === undefined ? null : decodeJsonBlob<Record<string, unknown>>(legacy);
  }

  async saveEpisodicMemory(snapshot: EpisodicMemorySnapshot): Promise<void> {
    await this.chain(() => {
      this.db
        .prepare('INSERT INTO episodic_memory (key, snapshot) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET snapshot = excluded.snapshot')
        .run('state', encodeJsonBlob(snapshot));
    });
  }

  async loadEpisodicMemory(): Promise<EpisodicMemorySnapshot | null> {
    const row = this.db.prepare('SELECT snapshot FROM episodic_memory WHERE key = ?').get('state') as
      | { snapshot: string | Uint8Array }
      | undefined;
    return row === undefined ? null : decodeJsonBlob<EpisodicMemorySnapshot>(row.snapshot);
  }

  /**
   * One-shot in-place compaction & VACUUM: converts any legacy ASCII JSON
   * `TEXT` rows in `traces`, `word_states`, `learning_state`,
   * `episodic_memory`, and `diary` into compact binary `BLOB` frames,
   * checkpoints & truncates the WAL, and runs `VACUUM`.
   */
  async compactAndVacuum(): Promise<{
    beforeBytes: number;
    afterBytes: number;
    traces: number;
    wordStates: number;
  }> {
    await this.writeChain;
    const beforeBytes = this.diskFootprintBytes();
    let traceCount = 0;
    let wordStateCount = 0;

    this.transaction(() => {
      const legacyTraces = this.db
        .prepare("SELECT id, trace FROM traces WHERE typeof(trace) = 'text'")
        .all() as Array<{ id: string; trace: string }>;
      if (legacyTraces.length > 0) {
        const updateTrace = this.db.prepare('UPDATE traces SET trace = ? WHERE id = ?');
        for (const row of legacyTraces) {
          const decoded = decodeTraceBlob(row.trace);
          updateTrace.run(encodeTraceBlob(decoded, this.traceEncoding), row.id);
        }
      }

      const legacyWords = this.db
        .prepare("SELECT word, state FROM word_states WHERE typeof(state) = 'text'")
        .all() as Array<{ word: string; state: string }>;
      if (legacyWords.length > 0) {
        const updateWord = this.db.prepare('UPDATE word_states SET state = ? WHERE word = ?');
        for (const row of legacyWords) {
          const decoded = decodeJsonBlob<WordState>(row.state);
          // Cap legacy unbounded strengthHistory arrays during one-time compaction.
          if (Array.isArray(decoded.strengthHistory) && decoded.strengthHistory.length > 100) {
            decoded.strengthHistory = decoded.strengthHistory.slice(-100);
          }
          updateWord.run(encodeJsonBlob(decoded), row.word);
        }
      }

      const legacyLearning = this.db
        .prepare("SELECT key, state FROM learning_state WHERE typeof(state) = 'text'")
        .all() as Array<{ key: string; state: string }>;
      for (const row of legacyLearning) {
        if (row.key === 'state') {
          const parsed = decodeJsonBlob<Record<string, unknown>>(row.state);
          const definedKeys = Object.keys(parsed).filter((k) => parsed[k] !== undefined);
          this.db.prepare('DELETE FROM learning_state WHERE key = ?').run('state');
          const upsert = this.db.prepare(
            'INSERT INTO learning_state (key, state) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET state = excluded.state'
          );
          upsert.run('__keys__', encodeJsonBlob(definedKeys));
          for (const k of definedKeys) upsert.run(`field:${k}`, encodeJsonBlob(parsed[k]));
        } else {
          this.db
            .prepare('UPDATE learning_state SET state = ? WHERE key = ?')
            .run(encodeJsonBlob(decodeJsonBlob(row.state)), row.key);
        }
      }

      const legacyEpisodic = this.db
        .prepare("SELECT key, snapshot FROM episodic_memory WHERE typeof(snapshot) = 'text'")
        .all() as Array<{ key: string; snapshot: string }>;
      for (const row of legacyEpisodic) {
        this.db
          .prepare('UPDATE episodic_memory SET snapshot = ? WHERE key = ?')
          .run(encodeJsonBlob(decodeJsonBlob(row.snapshot)), row.key);
      }

      const legacyDiary = this.db
        .prepare("SELECT rowid AS rid, signal FROM diary WHERE typeof(signal) = 'text'")
        .all() as Array<{ rid: number; signal: string }>;
      if (legacyDiary.length > 0) {
        const updateDiary = this.db.prepare('UPDATE diary SET signal = ? WHERE rowid = ?');
        for (const row of legacyDiary) {
          updateDiary.run(encodeJsonBlob(decodeJsonBlob(row.signal)), row.rid);
        }
      }

      traceCount = (this.db.prepare('SELECT COUNT(*) AS n FROM traces').get() as { n: number }).n;
      wordStateCount = (this.db.prepare('SELECT COUNT(*) AS n FROM word_states').get() as { n: number }).n;
    });

    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    this.db.exec('VACUUM;');
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');

    const afterBytes = this.diskFootprintBytes();
    return { beforeBytes, afterBytes, traces: traceCount, wordStates: wordStateCount };
  }

  /** Wait for all queued writes (the server's shutdown drain). */
  async drain(): Promise<void> {
    await this.writeChain;
  }

  close(): void {
    this.closed = true;
    try {
      this.db.close();
    } catch {
      // Closing an already-closed handle is a no-op.
    }
  }
}
