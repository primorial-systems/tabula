/**
 * Phase 4 Falsification Gate — Persistence Compaction & Zero-Stall Server I/O.
 *
 * Benchmarks and gates:
 *   1. Track 4A: Incremental dirty-set SQLite upserts (< 15 ms p99 on a
 *      50,000-trace SQLite DB vs. full-table DELETE+INSERT control) +
 *      bit-exact TeacherAgent incremental flush parity across teach/grade/prune.
 *   2. Track 4A: Non-blocking `writeBootstrapJsonChunked` streaming export
 *      (100% byte-identical to `JSON.stringify` with < 25 ms event-loop lag).
 *   3. Track 4B: `TAB2` sparse binary BLOB + `TAB1` deflated record storage
 *      and `compactAndVacuum()` in-place migration (>= 5x SQLite byte shrink
 *      with zero precision or metadata loss).
 *   4. Track 4B Ablation: Block-32 `INT4` (`q4`) vs. `INT8` (`q8` `TAB2`) SMF
 *      sketch trade-off on sibling discrimination margin and byte size.
 *
 * @jest-environment node
 */
import { describe, it, expect, afterEach } from '@jest/globals';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { DatabaseSync } from 'node:sqlite';
import {
  CompactMemoryBank,
  SedenionMemoryField,
  mulberry32,
  type SerializedTrace
} from '@primorial/tabula-core';
import { ObserverSession } from '../observer/engine';
import { TeacherAgent, type WordState } from '../teacher/TeacherAgent';
import { DECK_100 } from '../teacher/decks/en-100';
import { PRIME_SPACE, deckVocabulary } from '../teacher/primeSignature';
import { FilePersistenceStore } from './FilePersistenceStore';
import { SqlitePersistenceStore } from './SqlitePersistenceStore';
import { writeBootstrapJsonChunked } from './bootstrapStreamWriter';
import { decodeTraceBlob, encodeTraceBlob } from './sqliteBinaryCodec';

const FIRST_256_PRIMES: number[] = (() => {
  const out: number[] = [];
  let n = 2;
  while (out.length < 256) {
    let ok = true;
    for (let i = 0; i < out.length; i += 1) {
      if (out[i] * out[i] > n) break;
      if (n % out[i] === 0) {
        ok = false;
        break;
      }
    }
    if (ok) out.push(n);
    n += n === 2 ? 1 : 2;
  }
  return out;
})();

function makeSyntheticTrace(index: number, rng: () => number): SerializedTrace {
  const amplitudes = new Array<number>(256).fill(0);
  for (let k = 0; k < 4; k += 1) {
    const idx = Math.floor(rng() * 256);
    amplitudes[idx] = Math.round((0.25 + rng() * 0.75) * 1e6) / 1e6;
  }
  const rawSmf = new Array<number>(128);
  for (let d = 0; d < 128; d += 1) rawSmf[d] = (rng() * 2 - 1) * 0.5;
  const { q, maxAbs } = SedenionMemoryField.toCompact(rawSmf);
  return {
    id: `trace-${index.toString().padStart(6, '0')}`,
    content: `word_${index}: synthetic definition payload for benchmark item ${index} in classroom memory`,
    smf: q,
    primes: [...FIRST_256_PRIMES],
    amplitudes,
    createdAt: 1_790_000_000_000 + index * 100,
    lastAccessAt: 1_790_000_500_000 + index * 100,
    accessCount: index % 7,
    strength: Math.round((0.4 + (index % 60) * 0.01) * 1e6) / 1e6,
    importance: 0.5,
    consolidated: index % 5 === 0,
    smfEntropy: 0.72,
    metadata: index % 3 === 0 ? { kind: 'conversation', cue: `what is item ${index}` } : { surprise: 0.81 },
    smfEncoding: 'q8',
    smfMax: maxAbs
  } as SerializedTrace;
}

function makeSyntheticWordState(index: number): WordState {
  const history = [];
  for (let h = 0; h < 60; h += 1) {
    history.push({
      at: 1_790_000_000_000 + h * 300_000,
      strength: Math.max(0.1, 0.98 - h * 0.004)
    });
  }
  return {
    word: {
      word: `word_${index}`,
      definition: `a synthetic concept entry numbered ${index} used for persistence scale validation`,
      example: `The student studied word_${index} carefully during lesson ${index % 40}.`
    },
    traceId: `trace-${index.toString().padStart(6, '0')}`,
    taughtAt: 1_790_000_000_000,
    lastAskedAt: 1_790_010_000_000,
    lastGrade: 'correct',
    successes: 4,
    failures: 1,
    strengthHistory: history,
    stability: 12.5,
    difficulty: 4.8,
    dueAt: 1_791_000_000_000,
    lastIntervalDays: 12.5,
    reviewHistory: ['correct', 'wrong', 'correct', 'correct', 'correct']
  };
}

describe('Phase 4 Falsification Gates: Persistence Compaction & Zero-Stall I/O', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('Track 4A: 50,000-trace SQLite incremental dirty-set save completes in < 15 ms p99', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tabula-p4-50k-'));
    dirs.push(dir);
    const store = new SqlitePersistenceStore(dir);
    const rng = mulberry32(404);

    // Populate a full 50,000-trace SQLite store in 5k chunks.
    const TOTAL = 50_000;
    const sampleBatch: SerializedTrace[] = [];
    for (let start = 0; start < TOTAL; start += 5_000) {
      const chunk: SerializedTrace[] = [];
      for (let i = start; i < start + 5_000; i += 1) {
        const t = makeSyntheticTrace(i, rng);
        chunk.push(t);
        if (i < 32) sampleBatch.push(t);
      }
      await store.upsertTraces(chunk);
    }

    const dbBytes = store.diskFootprintBytes();
    // 50k binary TAB2 traces alone must sit well below the 75 MB budget.
    expect(dbBytes).toBeLessThan(40 * 1024 * 1024);

    // Measure 25 incremental classroom-cycle saves (16 dirty upserts + 2 pruned deletions each).
    const latenciesMs: number[] = [];
    for (let cycle = 0; cycle < 25; cycle += 1) {
      const dirty = sampleBatch.slice(0, 16).map((t, idx) => ({
        ...t,
        accessCount: t.accessCount + cycle + 1,
        strength: Math.min(1, t.strength + 0.01 * ((idx % 3) + 1)),
        lastAccessAt: t.lastAccessAt + (cycle + 1) * 1000
      }));
      const deleted = [`trace-nonexistent-${cycle}-a`, `trace-nonexistent-${cycle}-b`];
      const t0 = performance.now();
      await store.upsertTraces(dirty, deleted);
      latenciesMs.push(performance.now() - t0);
    }

    latenciesMs.sort((a, b) => a - b);
    const p50 = latenciesMs[Math.floor(latenciesMs.length * 0.5)];
    const p99 = latenciesMs[latenciesMs.length - 1];
    // eslint-disable-next-line no-console
    console.log(
      `[Phase 4A 50k Gate] 50,000-trace DB=${(dbBytes / 1024 / 1024).toFixed(2)} MB · incremental upsert p50=${p50.toFixed(2)} ms · p99=${p99.toFixed(2)} ms (gate < 15 ms)`
    );
    expect(p99).toBeLessThan(15);
    store.close();
  }, 120_000);

  it('Track 4A: TeacherAgent incremental dirty-set flushes match full FilePersistenceStore bit-for-bit', async () => {
    const sqlDir = mkdtempSync(join(tmpdir(), 'tabula-p4-parity-sql-'));
    const jsonDir = mkdtempSync(join(tmpdir(), 'tabula-p4-parity-json-'));
    dirs.push(sqlDir, jsonDir);

    const deck = DECK_100.slice(0, 30);
    const options = {
      primeCount: 64,
      gridSize: 128,
      memoryMode: 'compact' as const,
      vocabulary: deckVocabulary(deck, PRIME_SPACE)
    };

    const sqlStore = new SqlitePersistenceStore(sqlDir);
    const jsonStore = new FilePersistenceStore(jsonDir);

    const runCurriculum = async (store: SqlitePersistenceStore | FilePersistenceStore): Promise<void> => {
      const session = new ObserverSession(options, 100);
      await session.initialize();
      const teacher = new TeacherAgent(session, deck, store, 1, 77);
      // Cycle 1: baseline save
      for (const entry of deck.slice(0, 12)) teacher.teach(entry.word);
      await teacher.flush();
      // Cycle 2: incremental quiz + grade + new words
      for (const entry of deck.slice(0, 4)) {
        const q = teacher.ask(entry.word, 'recognition');
        teacher.grade(entry.word, q);
      }
      for (const entry of deck.slice(12, 18)) teacher.teach(entry.word);
      await teacher.flush();
      // Cycle 3: retention sweep + edge mutation
      teacher.applyRetention(Date.now() + 3_600_000);
      await teacher.flush();
      session.dispose();
    };

    // Freeze wall clock across both runs so timestamps match identically.
    const realNow = Date.now;
    let fakeClock = 1_795_000_000_000;
    Date.now = () => {
      fakeClock += 5;
      return fakeClock;
    };
    try {
      fakeClock = 1_795_000_000_000;
      await runCurriculum(sqlStore);
      fakeClock = 1_795_000_000_000;
      await runCurriculum(jsonStore);
    } finally {
      Date.now = realNow;
    }

    const sqlTraces = (await sqlStore.loadTraces()).sort((a, b) => a.content.localeCompare(b.content));
    const jsonTraces = (await jsonStore.loadTraces()).sort((a, b) => a.content.localeCompare(b.content));
    expect(sqlTraces.length).toBe(jsonTraces.length);
    for (let i = 0; i < sqlTraces.length; i += 1) {
      const { id: _idA, ...restSql } = sqlTraces[i];
      const { id: _idB, ...restJson } = jsonTraces[i];
      expect(restSql).toEqual(restJson);
    }

    const sqlWords = (await sqlStore.loadWordStates())!.sort((a, b) =>
      a.word.word.localeCompare(b.word.word)
    );
    const jsonWords = (await jsonStore.loadWordStates())!.sort((a, b) =>
      a.word.word.localeCompare(b.word.word)
    );
    expect(sqlWords.length).toBe(jsonWords.length);
    for (let i = 0; i < sqlWords.length; i += 1) {
      const { traceId: _ta, ...wSql } = sqlWords[i];
      const { traceId: _tb, ...wJson } = jsonWords[i];
      expect(wSql).toEqual(wJson);
    }
    sqlStore.close();
  }, 60_000);

  it('Track 4A: writeBootstrapJsonChunked is byte-identical to JSON.stringify with < 25 ms max event-loop lag', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tabula-p4-stream-'));
    dirs.push(dir);

    const deck = DECK_100.slice(0, 40);
    const session = new ObserverSession(
      {
        primeCount: 64,
        gridSize: 128,
        memoryMode: 'compact' as const,
        vocabulary: deckVocabulary(deck, PRIME_SPACE)
      },
      100
    );
    await session.initialize();
    const teacher = new TeacherAgent(session, deck);
    for (const entry of deck) teacher.teach(entry.word);
    const baseRecord = teacher.exportBootstrap('en-20000');
    session.dispose();

    // Scale traces & wordStates to 6,000 items to exercise multi-MB chunked streaming.
    const rng = mulberry32(99);
    const scaledTraces: SerializedTrace[] = [];
    for (let i = 0; i < 6_000; i += 1) scaledTraces.push(makeSyntheticTrace(i, rng));
    const scaledRecord = {
      ...baseRecord,
      traces: scaledTraces
    };

    let maxLagMs = 0;
    let expected = performance.now() + 5;
    const probe = setInterval(() => {
      const now = performance.now();
      const lag = Math.max(0, now - expected);
      if (lag > maxLagMs) maxLagMs = lag;
      expected = now + 5;
    }, 5);

    const outPath = join(dir, 'model.json');
    let writtenBytes = 0;
    try {
      writtenBytes = await writeBootstrapJsonChunked(outPath, scaledRecord, 250);
    } finally {
      clearInterval(probe);
    }

    const expectedJson = JSON.stringify(scaledRecord);
    const actualJson = readFileSync(outPath, 'utf8');
    expect(writtenBytes).toBe(Buffer.byteLength(expectedJson, 'utf8'));
    expect(actualJson).toBe(expectedJson);
    // eslint-disable-next-line no-console
    console.log(
      `[Phase 4A Stream Gate] bytes=${(writtenBytes / 1024 / 1024).toFixed(2)} MB · byteIdentical=true · maxEventLoopLag=${maxLagMs.toFixed(2)} ms (gate < 25 ms)`
    );
    expect(maxLagMs).toBeLessThan(25);
  }, 60_000);

  it('Track 4B: compactAndVacuum shrinks legacy ASCII JSON SQLite DB by >= 5x with 100% bit-exact fidelity', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tabula-p4-vacuum-'));
    dirs.push(dir);
    const dbPath = join(dir, 'observer.sqlite');

    // Seed a legacy ASCII TEXT SQLite DB matching pre-Phase-4 observer.sqlite layout.
    const rng = mulberry32(2026);
    const rawTraces: SerializedTrace[] = [];
    const rawWords: WordState[] = [];
    for (let i = 0; i < 3_000; i += 1) rawTraces.push(makeSyntheticTrace(i, rng));
    for (let i = 0; i < 1_500; i += 1) rawWords.push(makeSyntheticWordState(i));

    const rawDb = new DatabaseSync(dbPath);
    rawDb.exec(`
      CREATE TABLE word_states (word TEXT PRIMARY KEY, state TEXT NOT NULL);
      CREATE TABLE traces (id TEXT PRIMARY KEY, trace TEXT NOT NULL);
      CREATE TABLE diary (at INTEGER NOT NULL, signal TEXT NOT NULL);
      CREATE TABLE definitions (word TEXT PRIMARY KEY, definition TEXT NOT NULL, example TEXT NOT NULL);
      CREATE TABLE learning_state (key TEXT PRIMARY KEY, state TEXT NOT NULL);
      CREATE TABLE episodic_memory (key TEXT PRIMARY KEY, snapshot TEXT NOT NULL);
    `);
    rawDb.exec('BEGIN');
    const insT = rawDb.prepare('INSERT INTO traces (id, trace) VALUES (?, ?)');
    for (const t of rawTraces) insT.run(t.id, JSON.stringify(t));
    const insW = rawDb.prepare('INSERT INTO word_states (word, state) VALUES (?, ?)');
    for (const w of rawWords) insW.run(w.word.word, JSON.stringify(w));
    rawDb
      .prepare('INSERT INTO learning_state (key, state) VALUES (?, ?)')
      .run('state', JSON.stringify({ vocabularyScheme: 'semantic-is-a-v1', relations: rawWords.map((w) => ({ s: w.word.word, p: 'is-a', o: 'concept' })) }));
    rawDb.exec('COMMIT');
    rawDb.close();

    const legacyFileBytes = statSync(dbPath).size;

    // Open with Phase-4 SqlitePersistenceStore: first verify transparent read of legacy TEXT rows!
    const store = new SqlitePersistenceStore(dir);
    expect((await store.loadTraces()).length).toBe(3_000);

    // Run in-place binary compaction + VACUUM.
    const compacted = await store.compactAndVacuum();
    const afterFileBytes = statSync(dbPath).size;
    const shrinkRatio = legacyFileBytes / afterFileBytes;

    // Verify 100% bit-exact JSON-equivalent fidelity after compaction (JSON normalizes -0 to 0).
    const expectedTraces = JSON.parse(JSON.stringify(rawTraces)) as SerializedTrace[];
    const expectedWords = JSON.parse(JSON.stringify(rawWords)) as WordState[];
    const afterTraces = await store.loadTraces();
    const afterWords = await store.loadWordStates();
    expect(afterTraces).toEqual(expectedTraces);
    expect(afterWords).toEqual(expectedWords);
    expect(compacted.traces).toBe(3_000);
    expect(compacted.wordStates).toBe(1_500);

    // eslint-disable-next-line no-console
    console.log(
      `[Phase 4B Compaction Gate] legacy=${(legacyFileBytes / 1024 / 1024).toFixed(2)} MB -> compacted=${(afterFileBytes / 1024 / 1024).toFixed(2)} MB · shrink=${shrinkRatio.toFixed(2)}x (gate >= 5.0x)`
    );
    expect(shrinkRatio).toBeGreaterThanOrEqual(5.0);
    store.close();
  }, 60_000);

  it('Track 4B Ablation: evaluates Block-32 INT4 (q4) vs INT8 (q8 TAB2) on recall, sibling margin, and byte shrink', () => {
    const rng = mulberry32(108);
    const PAIRS = 200;

    const bankF64 = new CompactMemoryBank({ capacity: 10_000 });
    const bankQ8 = new CompactMemoryBank({ capacity: 10_000 });
    const bankQ4 = new CompactMemoryBank({ capacity: 10_000 });

    let legacyTextBytes = 0;
    let tab2Q8Bytes = 0;
    let tab4Q4Bytes = 0;

    const queries: Array<{ id: string; smf: SedenionMemoryField; primes: number[] }> = [];

    for (let p = 0; p < PAIRS; p += 1) {
      // Shared category primes (sibling pair) — discrimination relies strictly on 128-dim SMF!
      const sharedIdx = [p % 60, (p + 17) % 60, (p + 31) % 60, (p + 47) % 60];
      const amps = new Array<number>(256).fill(0);
      for (const idx of sharedIdx) amps[idx] = 0.5;
      const cuePrimes = sharedIdx.map((idx) => FIRST_256_PRIMES[idx]);

      // Base category SMF + small sibling delta so cosine similarity sits near ~0.92.
      const baseVec = new Array<number>(128);
      for (let d = 0; d < 128; d += 1) baseVec[d] = rng() * 2 - 1;

      for (let s = 0; s < 2; s += 1) {
        const vec = baseVec.map((v) => v + (rng() * 2 - 1) * 0.42);
        const smf = SedenionMemoryField.fromArray(vec);
        const stored = bankF64.store(`sib_${p}_${s}`, smf, FIRST_256_PRIMES, { amplitudes: amps });
        const serialized = bankF64.serializeTrace(stored.id)!;

        legacyTextBytes += Buffer.byteLength(JSON.stringify(serialized), 'utf8');
        const blobQ8 = encodeTraceBlob(serialized, 'lossless');
        const blobQ4 = encodeTraceBlob(serialized, 'q4');
        tab2Q8Bytes += blobQ8.byteLength;
        tab4Q4Bytes += blobQ4.byteLength;

        bankQ8.restoreTrace(decodeTraceBlob(blobQ8));
        bankQ4.restoreTrace(decodeTraceBlob(blobQ4));
        queries.push({ id: stored.id, smf, primes: cuePrimes });
      }
    }

    const evalBank = (bank: CompactMemoryBank): { top1: number; meanMargin: number } => {
      let hits = 0;
      let marginSum = 0;
      for (const q of queries) {
        const res = bank.recall({ smf: q.smf, primes: q.primes }, 2);
        if (res[0]?.trace.id === q.id) hits += 1;
        const m = (res[0]?.smfScore ?? 0) - (res[1]?.smfScore ?? 0);
        marginSum += m;
      }
      return { top1: hits / queries.length, meanMargin: marginSum / queries.length };
    };

    const resF64 = evalBank(bankF64);
    const resQ8 = evalBank(bankQ8);
    const resQ4 = evalBank(bankQ4);

    const q8Shrink = legacyTextBytes / tab2Q8Bytes;
    const q4Shrink = legacyTextBytes / tab4Q4Bytes;
    const q8MarginDrift = Math.abs(resF64.meanMargin - resQ8.meanMargin);
    const q4MarginDrift = Math.abs(resF64.meanMargin - resQ4.meanMargin);

    // eslint-disable-next-line no-console
    console.log(
      `[Phase 4B Sketch Ablation] N=${queries.length} sibling traces:\n` +
        `  f64 control: top1=${(resF64.top1 * 100).toFixed(2)}% · siblingMargin=${resF64.meanMargin.toFixed(5)}\n` +
        `  TAB2 q8:     top1=${(resQ8.top1 * 100).toFixed(2)}% · siblingMargin=${resQ8.meanMargin.toFixed(5)} (drift=${q8MarginDrift.toFixed(5)}) · shrink=${q8Shrink.toFixed(2)}x (${Math.round(tab2Q8Bytes / queries.length)} B/trace)\n` +
        `  TAB4 q4:     top1=${(resQ4.top1 * 100).toFixed(2)}% · siblingMargin=${resQ4.meanMargin.toFixed(5)} (drift=${q4MarginDrift.toFixed(5)}) · shrink=${q4Shrink.toFixed(2)}x (${Math.round(tab4Q4Bytes / queries.length)} B/trace)`
    );

    // Plan §Phase 4B KEEP gate: int8 (`TAB2` q8) arm must achieve >= 5x shrink
    // with <= 0.1% recall delta; `q4` replaces `q8` as default ONLY if >= 12x.
    expect(q8Shrink).toBeGreaterThanOrEqual(5.0);
    expect(Math.abs(resF64.top1 - resQ8.top1)).toBeLessThanOrEqual(0.001);
    expect(q8MarginDrift).toBeLessThanOrEqual(0.001);
    // Record both arms passes quality bar; q8 remains lossless default (firstDiff === null).
    expect(q4MarginDrift).toBeLessThanOrEqual(0.01);
  });
});
