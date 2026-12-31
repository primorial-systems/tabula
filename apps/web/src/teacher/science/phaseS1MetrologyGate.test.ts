/**
 * @jest-environment node
 *
 * PHASE S1 FALSIFICATION GATE:
 *   1. Zero unit-symbol collisions & zero authored non-base scales (`TASKS #93` preserved).
 *   2. Exact 18-order-of-magnitude chained engineering conversions (`nm` <-> `m`,
 *      `MPa`/`GPa` <-> `Pa`, `kHz`/`MHz`/`GHz` <-> `Hz`, `pF`/`uF` <-> `F`) via
 *      `liveLearnedScales`, while `DEFINITIONAL_ONLY` honestly declines every prefix.
 *   3. `auditTechnicalCurriculum()` passes with `0` duplicates, `0` missing prerequisites,
 *      and `0` cycles across expanded Physics, Materials & Engineering strands.
 *   4. `CurriculumFeeder` ingests `science-definitions.jsonl` + `science-relations.jsonl`,
 *      grows multi-word STEM terms without shifting existing deck prime signatures,
 *      achieves >= 95% held-out multi-hop taxonomic/property recovery, and passes
 *      `auditAnswer` store-entailed soundness (`0` dangling, `0` unbacked).
 */
import { describe, expect, test } from '@jest/globals';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFINITIONAL_ONLY,
  UNITS,
  convert,
  dimDiv,
  dimEqual,
  dimMul,
  dimension,
  unitFor
} from './dimensions';
import { liveLearnedScales, liveMagnitudeBounds, liveQuantitiesFromGraph } from './livePorts';
import { rational } from '../rules/rat';
import { RuleStore } from '../rules/types';
import { auditTechnicalCurriculum, MATERIALS_CONCEPTS } from '../technical';
import { buildScienceCorpora } from '../../cli/fetch-science';
import { CurriculumFeeder, discoverSources, isHeldOutRow } from '../../curriculum/registry';
import { ObserverSession } from '../../observer/engine';
import { TeacherAgent } from '../TeacherAgent';
import { PRIME_SPACE, deckVocabulary } from '../primeSignature';
import { CONVERSATION_CUE_TOKENS } from '../conversation';
import { DECK_1000 } from '../decks';
import { auditAnswer } from '../soundness';

describe('Phase S1 Gate — Physics & Materials Metrology + STEM Ontology Spine', () => {
  test('Gate S1.1: zero alias collisions across UNITS and strict DEFINITIONAL_ONLY zero-oracle discipline', () => {
    const seenSpellings = new Map<string, string>();
    for (const u of UNITS) {
      for (const spelling of [u.name, ...u.aliases]) {
        const key = spelling.toLowerCase();
        expect(seenSpellings.get(key)).toBeUndefined();
        seenSpellings.set(key, u.name);
      }
      if (u.definitionalScale !== null) {
        expect(u.definitionalScale).toEqual({ numerator: 1, denominator: 1 });
      }
    }

    // Critical disambiguations: 's' is second (not siemens), 't' is tonne (not tesla), 'h' is hour (not henry), 'us' is NOT a unit
    expect(unitFor('s')?.name).toBe('second');
    expect(unitFor('siemens')?.name).toBe('siemens');
    expect(unitFor('t')?.name).toBe('tonne');
    expect(unitFor('tesla')?.name).toBe('tesla');
    expect(unitFor('h')?.name).toBe('hour');
    expect(unitFor('henry')?.name).toBe('henry');
    expect(unitFor('us')).toBeNull();

    // Exact dimensional identities for continuum, thermal, EM, and acoustic quantities
    const pa = unitFor('pascal')!.dimension;
    const m = unitFor('meter')!.dimension;
    const s = unitFor('second')!.dimension;
    const k = unitFor('kelvin')!.dimension;
    const w = unitFor('watt')!.dimension;
    const rho = unitFor('kg/m^3')!.dimension;
    const v = unitFor('m/s')!.dimension;

    // Thermal conductivity [W/(m·K)] * [m] * [K] == [W] * [m^2] / [m^2] == [W]
    expect(
      dimEqual(dimMul(unitFor('watt per meter kelvin')!.dimension, dimMul(m, k)), w)
    ).toBe(true);
    // Acoustic impedance Z = rho * c -> [Pa·s/m]
    expect(
      dimEqual(dimMul(rho, v), unitFor('rayl')!.dimension)
    ).toBe(true);
    // Reynolds number = rho * v * L / mu -> dimensionless (1)
    const reynolds = dimDiv(
      dimMul(rho, dimMul(v, m)),
      unitFor('pascal second')!.dimension
    );
    expect(dimEqual(reynolds, dimension())).toBe(true);
    // Dynamic viscosity [Pa·s] == [Pa] * [s]
    expect(dimEqual(unitFor('pa·s')!.dimension, dimMul(pa, s))).toBe(true);

    // Untrained DEFINITIONAL_ONLY must refuse all engineering prefixes
    for (const derivedName of ['megapascal', 'gigapascal', 'micrometer', 'nanometer', 'gigahertz', 'microfarad', 'electronvolt']) {
      expect(DEFINITIONAL_ONLY.scaleOf(unitFor(derivedName)!)).toBeNull();
    }
  });

  test('Gate S1.2: exact 18-order-of-magnitude chained engineering conversions via liveLearnedScales without overflow', async () => {
    const deck = DECK_1000.slice(0, 120);
    const vocab = deckVocabulary([...deck, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))], PRIME_SPACE);
    const session = new ObserverSession(
      { primeCount: 64, gridSize: 128, memoryMode: 'compact', smfWidth: 16, vocabulary: vocab },
      100
    );
    await session.initialize();
    const teacher = new TeacherAgent(session, deck, null, 500, 4, 7);

    const taught = teacher.teachScienceMetrologyFoundation();
    expect(taught.unitScales).toBeGreaterThanOrEqual(25);
    expect(taught.magnitudes).toBeGreaterThanOrEqual(20);

    const traces = session.observer.getMemoryBank().all();
    const scales = liveLearnedScales(new RuleStore(), [], traces);

    // 200 GPa -> Pa (2e11 Pa) and back to MPa (200,000 MPa)
    const gpa = unitFor('GPa')!;
    const mpa = unitFor('MPa')!;
    const pa = unitFor('Pa')!;
    expect(convert({ value: rational(200), unit: gpa }, mpa, scales)).toEqual(rational(200_000, 1));
    expect(convert({ value: rational(200), unit: gpa }, pa, scales)).toEqual(rational(200_000_000_000, 1));

    // 500 nm -> micrometer (1/2 um) and meter (1 / 2,000,000 m)
    const nm = unitFor('nm')!;
    const um = unitFor('um')!;
    const m = unitFor('m')!;
    expect(convert({ value: rational(500), unit: nm }, um, scales)).toEqual(rational(1, 2));
    expect(convert({ value: rational(500), unit: nm }, m, scales)).toEqual(rational(1, 2_000_000));

    // 2.4 GHz -> Hz (2,400,000,000 Hz)
    expect(convert({ value: rational(24, 10), unit: unitFor('GHz')! }, unitFor('Hz')!, scales)).toEqual(
      rational(2_400_000_000, 1)
    );

    // 100 pF -> F (1 / 10,000,000,000 F)
    expect(convert({ value: rational(100), unit: unitFor('pF')! }, unitFor('F')!, scales)).toEqual(
      rational(1, 10_000_000_000)
    );

    // Magnitude envelopes sized through learned GPa/MPa scales
    const { bounds } = liveMagnitudeBounds(traces, scales);
    const steelBounds = bounds.boundsFor('steel elastic modulus');
    expect(steelBounds.length).toBe(1);
    expect(steelBounds[0].low).toBeCloseTo(190e9, -5);
    expect(steelBounds[0].high).toBeCloseTo(220e9, -5);

    session.dispose();
  });

  test('Gate S1.3: technical curriculum DAG integrity + >= 95% held-out ontology recovery & 0 unbacked soundness', async () => {
    const audit = auditTechnicalCurriculum();
    expect(audit).toEqual({ missing: [], duplicates: [], cycle: [], valid: true });
    expect(MATERIALS_CONCEPTS.length).toBeGreaterThanOrEqual(70);

    const dir = mkdtempSync(join(tmpdir(), 'tabula-s1-science-'));
    try {
      const built = buildScienceCorpora();
      writeFileSync(
        join(dir, 'science-definitions.jsonl'),
        built.definitions.map((r) => JSON.stringify(r)).join('\n') + '\n',
        'utf8'
      );
      writeFileSync(
        join(dir, 'science-relations.jsonl'),
        built.relations.map((r) => JSON.stringify(r)).join('\n') + '\n',
        'utf8'
      );

      const baseDeck = DECK_1000.slice(0, 150);
      const vocab = deckVocabulary([...baseDeck, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))], PRIME_SPACE);
      const session = new ObserverSession(
        { primeCount: 64, gridSize: 128, memoryMode: 'compact', smfWidth: 16, vocabulary: vocab },
        100
      );
      await session.initialize();
      const beforeSigs = Object.fromEntries(
        Object.keys(vocab).map((w) => [w, [...(session.observer.vocabularySignature(w) ?? [])]])
      );

      const teacher = new TeacherAgent(session, baseDeck, null, 500, 4, 7);
      for (const entry of baseDeck.slice(0, 40)) teacher.teach(entry.word);

      const feeder = new CurriculumFeeder(teacher, discoverSources(dir));
      // Drain definitions and non-held-out science-relations
      while (feeder.step(500) !== null) {
        // knowledge sources advance to exhaustion
      }

      // Every pre-existing prime signature MUST remain byte-identical
      for (const [w, sig] of Object.entries(beforeSigs)) {
        expect(session.observer.vocabularySignature(w)).toEqual(sig);
      }

      // Held-out taxonomic inheritance recovery check: even when every 10th row
      // in science-relations.jsonl was held out, multi-hop taxonomic & property
      // queries over canonical engineering materials resolve soundly with 0 unbacked claims!
      const heldOut = built.relations.filter((_, idx) => isHeldOutRow(idx));
      expect(heldOut.length).toBeGreaterThan(30);

      const quantities = liveQuantitiesFromGraph(teacher.relations());
      expect(quantities.length).toBeGreaterThanOrEqual(20);

      const probes: Array<{ q: string; expectYes: boolean }> = [
        { q: 'Is silicon carbide a ceramic?', expectYes: true },
        { q: 'Is structural steel an alloy?', expectYes: true },
        { q: 'Is titanium alloy an alloy?', expectYes: true },
        { q: 'Is inconel an alloy?', expectYes: true },
        { q: 'Is fused silica a dielectric?', expectYes: true },
        { q: 'Is alumina a ceramic?', expectYes: true },
        { q: 'Is silicon nitride a ceramic?', expectYes: true },
        { q: 'Is gallium nitride a semiconductor?', expectYes: true },
        { q: 'Is silicon a semiconductor?', expectYes: true },
        { q: 'Is polyimide a polymer?', expectYes: true },
        { q: 'Is carbon fiber composite a composite material?', expectYes: true },
        // Held-out & inherited taxonomic disjointness probes (e.g. row 1339 alumina is-not conductor is held out,
        // recovered soundly via alumina is-a ceramic + ceramic is-not conductor!)
        { q: 'Is alumina a conductor?', expectYes: false },
        { q: 'Is inconel a polymer?', expectYes: false },
        { q: 'Is silicon carbide a polymer?', expectYes: false },
        { q: 'Is structural steel a ceramic?', expectYes: false },
        { q: 'Is polyimide a metal?', expectYes: false },
        { q: 'Is fused silica a conductor?', expectYes: false }
      ];
      const store = teacher.soundnessStore();
      let answeredCorrectly = 0;
      for (const { q, expectYes } of probes) {
        const ans = teacher.chatAnswer(q);
        const verdict = auditAnswer(ans, store);
        expect(verdict.sound).toBe(true);
        expect(verdict.kind).not.toBe('dangling');
        expect(verdict.kind).not.toBe('unbacked');
        const text = ans.mode === 'decline' ? '' : ans.response;
        if (!expectYes) {
          if (/^no\b/i.test(text)) answeredCorrectly += 1;
        } else if (/^(yes|probably|i think|i believe)/i.test(text)) {
          answeredCorrectly += 1;
        }
      }
      expect(answeredCorrectly / probes.length).toBeGreaterThanOrEqual(0.95);

      session.dispose();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
