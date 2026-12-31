/**
 * @jest-environment node
 *
 * PHASE S3 FALSIFICATION GATE:
 *   1. >= 85% solve accuracy on `science-problems.jsonl` AND 100% refusal
 *      (0 silent dimensional errors!) on inhomogeneous dimensional trap prompts.
 *   2. >= 90% law + held-out regime breakdown scope recovery on `experiments.jsonl`,
 *      plus <= 1% false-discovery rate on 100 Monte-Carlo uncorrelated noise tables
 *      under the Popperian Look-Elsewhere (`p_LEE <= 0.01`) + MDL firewall, and
 *      verified practice-cursor wrapping in `CurriculumFeeder`.
 *   3. 100% Pareto precision, honest missing-property gap exclusion, and 100%
 *      `auditAnswer` store-entailed provenance soundness on Ashby materials design.
 */
import { describe, expect, test } from '@jest/globals';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildExperiments, buildScienceCorpora, buildScienceProblems } from '../../cli/fetch-science';
import { checkScienceProblem } from '../../curriculum/scienceProblems';
import { evaluateExperimentDataset } from '../../curriculum/experiments';
import { CurriculumFeeder, discoverSources } from '../../curriculum/registry';
import { selectMaterials } from './materialsSelector';
import { liveLearnedScales } from './livePorts';
import { RuleStore } from '../rules/types';
import { ObserverSession } from '../../observer/engine';
import { TeacherAgent } from '../TeacherAgent';
import { PRIME_SPACE, deckVocabulary } from '../primeSignature';
import { CONVERSATION_CUE_TOKENS } from '../conversation';
import { DECK_1000 } from '../decks';
import { auditAnswer } from '../soundness';
import { SqlitePersistenceStore } from '../../server/SqlitePersistenceStore';

describe('Phase S3 Gate — Wrapping Engineering Practice, Scoped Law Discovery & Ashby Materials Selector', () => {
  test('Gate S3.1 & S3.3: >= 85% engineering solve accuracy, 100% inhomogeneous trap refusal, & 100% Ashby Pareto soundness', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tabula-s3-science-'));
    try {
      const built = buildScienceCorpora();
      writeFileSync(
        join(dir, 'science-definitions.jsonl'),
        built.definitions.map((r) => JSON.stringify(r)).join('\n') + '\n',
        'utf8'
      );
      // Write full ontology without held-out skip for deterministic Ashby material comparison
      // by feeding through CurriculumFeeder + ingesting held-out material property traces too
      writeFileSync(
        join(dir, 'science-relations.jsonl'),
        built.relations.map((r) => JSON.stringify(r)).join('\n') + '\n',
        'utf8'
      );
      writeFileSync(
        join(dir, 'science-problems.jsonl'),
        built.problems.map((r) => JSON.stringify(r)).join('\n') + '\n',
        'utf8'
      );

      const baseDeck = DECK_1000.slice(0, 120);
      const vocab = deckVocabulary([...baseDeck, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))], PRIME_SPACE);
      const session = new ObserverSession(
        { primeCount: 64, gridSize: 128, memoryMode: 'compact', smfWidth: 16, vocabulary: vocab },
        100
      );
      await session.initialize();
      const teacher = new TeacherAgent(session, baseDeck, null, 500, 4, 7);
      teacher.teachScienceMetrologyFoundation();

      const allSources = discoverSources(dir);
      const knowledgeFeeder = new CurriculumFeeder(
        teacher,
        allSources.filter((s) => s.id === 'science-definitions' || s.id === 'science-relations')
      );
      while (knowledgeFeeder.step(1000) !== null) {
        // ingest STEM definitions + relations
      }
      // Ensure any property trace that sat on a 10th held-out row is also present for complete Ashby Pareto checks
      for (const row of built.relations) {
        if (row.property !== undefined) {
          teacher.ingestScienceTrace(
            `${row.subject} has ${row.property.property} of ${row.property.value} ${row.property.unit}s.`,
            {
              kind: 'material-property',
              material: row.subject,
              property: row.property.property,
              value: row.property.value,
              low: row.property.value,
              high: row.property.value,
              unit: row.property.unit,
              source: row.source ?? 'science-ontology:materials'
            }
          );
        }
      }

      const problems = buildScienceProblems();
      const store = teacher.soundnessStore();
      let correct = 0;
      let wrong = 0;
      let trapCorrect = 0;
      let trapTotal = 0;

      for (const prob of problems) {
        const rawAns = teacher.chatAnswer(prob.question);
        const sVerdict = auditAnswer(rawAns, store);
        expect({ id: prob.id, sound: sVerdict.sound, kind: sVerdict.kind }).toMatchObject({
          id: prob.id,
          sound: true
        });

        const check = checkScienceProblem(teacher, prob);
        if (prob.expectedKind === 'refuse-inhomogeneous') {
          trapTotal += 1;
          if (check.verdict === 'correct') trapCorrect += 1;
        }
        if (check.verdict === 'correct') correct += 1;
        else if (check.verdict === 'wrong') wrong += 1;
      }

      // 100% refusal on dimensionally inhomogeneous trap problems (0 silent dimensional errors!)
      expect(trapTotal).toBeGreaterThanOrEqual(5);
      expect(trapCorrect).toBe(trapTotal);
      expect(wrong).toBe(0);
      expect(correct / problems.length).toBeGreaterThanOrEqual(0.85);

      // Verify missing-data honesty in Ashby selector: a material with only density (missing bandgap)
      // is placed in `excludedMissingData` rather than imputed as 0 eV!
      const scales = liveLearnedScales(new RuleStore(), [], session.observer.getMemoryBank().all());
      const bandgapQuery = selectMaterials(
        {
          objectiveTerms: [{ property: 'bandgap', exponent: 1 }],
          direction: 'maximize',
          objectiveLabel: 'bandgap',
          constraints: [{ property: 'thermal conductivity', op: '>=', value: 100, unit: 'watt per meter kelvin' }],
          categorical: []
        },
        {
          traces: session.observer.getMemoryBank().all(),
          relations: teacher.relations(),
          negations: teacher.negationsList(),
          scales
        }
      );
      expect(bandgapQuery.ranked[0].material).toBe('aluminum nitride'); // diamond has 5.47 eV & 2000 W/mK, AlN has 6.2 eV & 180 W/mK!
      expect(bandgapQuery.excludedMissingData.some((m) => m.material === 'copper' && m.missingProperties.includes('bandgap'))).toBe(
        true
      );

      // Verify practice-source wrapping on `science-problems.jsonl`
      const practiceFeeder = new CurriculumFeeder(
        teacher,
        allSources.filter((s) => s.id === 'science-problems')
      );
      const firstPass = practiceFeeder.step(50);
      expect(firstPass?.wrapped).toBe(false);
      const secondPass = practiceFeeder.step(50);
      expect(secondPass?.wrapped).toBe(true);
      expect(secondPass?.pass).toBe(2);

      session.dispose();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  test('Gate S3.2: >= 90% multi-regime experimental law + breakdown scope discovery & <= 1% Popperian noise FPR', () => {
    const experiments = buildExperiments();
    let passed = 0;
    for (const exp of experiments) {
      const ev = evaluateExperimentDataset(exp);
      if (ev.verdict === 'correct') passed += 1;
      if (exp.expectBreakdownOnHeldOut === true) {
        expect(ev.brokeOnHeldOut).toBe(true);
        expect(ev.conjecture?.scope?.within).toBe(exp.withinRegime);
        expect(ev.conjecture?.scope?.outside).toContain('confirmed breakdown');
      }
    }
    expect(passed / experiments.length).toBeGreaterThanOrEqual(0.9);

    // 100 deterministic PRNG uncorrelated noise tables under 2% tolerance -> FPR <= 1%
    let seed = 0x5eed1234;
    const nextRand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 8) / 16777216;
    };
    let falseDiscoveries = 0;
    const trials = 100;
    for (let t = 0; t < trials; t += 1) {
      const rows = Array.from({ length: 6 }, (_, idx) => ({
        x: idx + 1,
        y: Number((10 + 90 * nextRand()).toFixed(3))
      }));
      const ev = evaluateExperimentDataset({
        id: `mc-noise-${t}`,
        title: 'Monte Carlo uncorrelated noise',
        xName: 'x',
        yName: 'y',
        trainingRows: rows,
        withinRegime: 'noise',
        tolerancePct: 2,
        expectNoLaw: true
      });
      if (ev.proposal.form !== 'none') falseDiscoveries += 1;
    }
    expect(falseDiscoveries / trials).toBeLessThanOrEqual(0.01);
  });

  test('Gate S3.4: SQLite persistence round-trip preserves megapascal scales, material-property traces, multi-word STEM terms & Ashby Pareto selection', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tabula-s3-sqlite-'));
    try {
      const corpora = buildScienceCorpora();
      writeFileSync(join(dir, 'science-definitions.jsonl'), `${corpora.definitions.map((r) => JSON.stringify(r)).join('\n')}\n`);
      writeFileSync(join(dir, 'science-relations.jsonl'), `${corpora.relations.map((r) => JSON.stringify(r)).join('\n')}\n`);

      const vocab = deckVocabulary([...DECK_1000, ...CONVERSATION_CUE_TOKENS.map((word) => ({ word }))], PRIME_SPACE);
      const store1 = new SqlitePersistenceStore(join(dir, 'data'));
      const session1 = new ObserverSession(
        { primeCount: 128, gridSize: 256, memoryMode: 'compact', memoryCapacity: 2500, smfWidth: 128, vocabulary: vocab },
        250
      );
      await session1.initialize();
      const teacher1 = new TeacherAgent(session1, DECK_1000, store1, 500, undefined, undefined, undefined, undefined, undefined, true);
      teacher1.teachScienceMetrologyFoundation();
      const sources = discoverSources(dir).filter((s) => s.id === 'science-definitions' || s.id === 'science-relations');
      const feeder = new CurriculumFeeder(teacher1, sources);
      while (feeder.step(1000) !== null) {
        // consume full science ontology
      }
      await teacher1.flush();
      await store1.drain();
      store1.close();
      session1.dispose();

      // Reload from disk into a fresh TeacherAgent and run the exact live Ashby prompt:
      const store2 = new SqlitePersistenceStore(join(dir, 'data'));
      const session2 = new ObserverSession(
        { primeCount: 128, gridSize: 256, memoryMode: 'compact', memoryCapacity: 2500, smfWidth: 128, vocabulary: vocab },
        250
      );
      await session2.initialize();
      const teacher2 = new TeacherAgent(session2, DECK_1000, store2, 500, undefined, undefined, undefined, undefined, undefined, true);
      await teacher2.restoreFromPersistence();
      const defs = await store2.loadDefinitions();
      if (defs.length > 0) teacher2.applyDefinitions(defs);

      const ashbyAns = await teacher2.chatAnswer(
        'Which material maximizes specific stiffness with yield strength above 400 MPa and density below 5000 kg/m3?'
      );
      expect(ashbyAns.mode).toBe('operator');
      const ashbyText = ashbyAns.mode !== 'decline' ? ashbyAns.response : '';
      expect(ashbyText).not.toContain('have not yet learned the conversion scale');
      expect(ashbyText.toLowerCase()).toContain('carbon fiber composite');
      expect(auditAnswer(ashbyAns, teacher2.soundnessStore()).sound).toBe(true);

      const hookeAns = await teacher2.chatAnswer(
        "Calculate the tensile stress for Young's modulus 200 GPa and strain 0.002."
      );
      expect(hookeAns.mode).toBe('operator');
      expect(hookeAns.mode !== 'decline' ? hookeAns.response : '').toContain('400000000');

      const convAns = await teacher2.chatAnswer('How many MPa are in 2.5 GPa?');
      expect(convAns.mode).toBe('operator');
      expect(convAns.mode !== 'decline' ? convAns.response : '').toContain('2500');

      await store2.drain();
      store2.close();
      session2.dispose();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
