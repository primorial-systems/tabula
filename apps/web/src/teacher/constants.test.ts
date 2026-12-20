import { describe, test, expect } from '@jest/globals';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertAllAnchored,
  assertProgrammaticAnchor,
  CONSTANTS,
  constantsByClass,
  PROGRAMMATIC_BENCHES,
  tuningConstants,
  exportTunedConstants,
  readConstantsExport,
  driftAgainst,
  type ConstantClass
} from './constants';

const VALID_CLASSES: readonly ConstantClass[] = ['values', 'safety', 'tuning'];

describe('constants taxonomy registry', () => {
  test('the registry is non-empty', () => {
    expect(CONSTANTS.length).toBeGreaterThan(0);
  });

  test('every file:line pointer resolves (or names a documented object field)', () => {
    // The registry's file/line is documentation the operator trusts; it had
    // drifted 80/127 entries before this guard. Entries whose `name` is a
    // literal identifier must point within a few lines of it. Entries whose
    // name is a conceptual label (a field inside a defaults record) are
    // excused from symbol resolution but still must point into a real file.
    const repoRoot = resolve(__dirname, '../../../..');
    for (const entry of CONSTANTS) {
      const path = resolve(repoRoot, entry.file);
      expect(existsSync(path)).toBe(true);
      const lines = readFileSync(path, 'utf8').split(/\r?\n/);
      expect(entry.line).toBeGreaterThanOrEqual(1);
      expect(entry.line).toBeLessThanOrEqual(lines.length);
      const pattern = new RegExp(`\\b${entry.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
      const hits = lines
        .map((line, index) => (pattern.test(line) ? index + 1 : 0))
        .filter((line) => line > 0);
      if (hits.length === 0) continue; // conceptual label, not an identifier
      // Prefer a DECLARATION line: a re-export or import of the name is a
      // shim, not where the constant lives (the FSRS move left four entries
      // pointing at the fsrs.ts re-export block this guard now rejects).
      const declaration = new RegExp(
        `(?:export\\s+)?(?:const|function|class|interface|type)\\s+${entry.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`
      );
      const declared = lines
        .map((line, index) => (declaration.test(line) ? index + 1 : 0))
        .filter((line) => line > 0);
      const candidates = declared.length > 0 ? declared : hits;
      const nearest = Math.min(...candidates.map((hit) => Math.abs(hit - entry.line)));
      expect(nearest).toBeLessThanOrEqual(8);
    }
  });

  test('every entry has a valid class and a finite value', () => {
    for (const entry of CONSTANTS) {
      expect(VALID_CLASSES).toContain(entry.class);
      expect(Number.isFinite(entry.value)).toBe(true);
      expect(entry.name.length).toBeGreaterThan(0);
    }
  });

  test('every entry is unique by name', () => {
    const names = CONSTANTS.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
  });

  test('values and safety constants are never marked tunable', () => {
    for (const entry of constantsByClass('values').concat(constantsByClass('safety'))) {
      expect(entry.evidence).toBeUndefined();
    }
  });

  test('every tuning constant carries evidence and passes the programmatic anchor guard', () => {
    expect(tuningConstants().length).toBeGreaterThan(0);
    for (const entry of tuningConstants()) {
      expect(entry.evidence).toBeDefined();
      expect(entry.evidence!.sources.length).toBeGreaterThan(0);
      expect(() => assertProgrammaticAnchor(entry.evidence!)).not.toThrow();
    }
    expect(() => assertAllAnchored()).not.toThrow();
  });

  test('PROGRAMMATIC_BENCHES are exactly the four §5.4 anchors', () => {
    expect([...PROGRAMMATIC_BENCHES].sort()).toEqual(['adversarial', 'chain', 'fuzz', 'math']);
  });
});

describe('D.10 circularity guard', () => {
  test('a gate whose only evidence is LLM grades is refused', () => {
    expect(() =>
      assertProgrammaticAnchor({ sources: ['llm-grade'], mass: 100, note: 'graded only' })
    ).toThrow(/programmatic bench/);
  });

  test('a gate whose evidence is LLM grades plus calibration is still refused', () => {
    expect(() =>
      assertProgrammaticAnchor({ sources: ['llm-grade', 'calibration'], mass: 100, note: 'no anchor' })
    ).toThrow(/programmatic bench/);
  });

  test('a gate with no evidence is refused', () => {
    expect(() => assertProgrammaticAnchor({ sources: [], mass: 0, note: 'empty' })).toThrow(
      /programmatic bench/
    );
  });

  test('a gate with a programmatic bench passes', () => {
    expect(() => assertProgrammaticAnchor({ sources: ['fuzz'], mass: 100, note: 'anchored' })).not.toThrow();
    expect(() =>
      assertProgrammaticAnchor({ sources: ['llm-grade', 'math'], mass: 100, note: 'anchored' })
    ).not.toThrow();
  });
});

describe('export and drift', () => {
  test('exportTunedConstants snapshots every tuning constant', () => {
    const snapshot = exportTunedConstants(new Date('2026-01-01T00:00:00Z'));
    expect(snapshot.version).toBe(1);
    expect(snapshot.tuned).toHaveLength(tuningConstants().length);
    for (const entry of tuningConstants()) {
      expect(snapshot.tuned.find((t) => t.name === entry.name)).toBeDefined();
    }
  });

  test('readConstantsExport tolerates bare and bootstrap-record shapes', () => {
    const snapshot = exportTunedConstants(new Date('2026-01-01T00:00:00Z'));
    expect(readConstantsExport({ constantsExport: snapshot })).toEqual(snapshot);
    expect(readConstantsExport({ learningState: { constantsExport: snapshot } })).toEqual(snapshot);
    expect(readConstantsExport({ learningState: {} })).toBeNull();
    expect(readConstantsExport(null)).toBeNull();
  });

  test('driftAgainst reports null drift for constants absent from the snapshot', () => {
    const empty = exportTunedConstants(new Date('2026-01-01T00:00:00Z'));
    empty.tuned = [];
    const drift = driftAgainst(empty);
    expect(drift).toHaveLength(tuningConstants().length);
    for (const entry of drift) {
      expect(entry.exported).toBeNull();
      expect(entry.delta).toBeNull();
    }
  });
});
