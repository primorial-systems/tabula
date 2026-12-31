/**
 * @jest-environment node
 *
 * PHASE S2 FALSIFICATION GATE:
 *   1. >= 3.0x higher verifiable scientific claim yield on Physics & Materials
 *      textbook/abstract prose compared to the single-word baseline reader.
 *   2. 0.0% critic fabrication rate (`criticize` & `auditAnswer` = 0 unbacked)
 *      across all newly read multi-word STEM edges, measured-in metrology,
 *      causal verbs, and negations.
 *   3. Quantitative property bounds & explicit regime scopes (`within`) extracted
 *      from prose directly populate `liveMagnitudeBounds` so `checkMagnitudeOf`
 *      automatically refutes unphysical engineering claims (e.g. polymer modulus
 *      50 TPa, passive vacuum wave speed > c, negative-scale anomalies).
 */
import { describe, expect, test } from '@jest/globals';
import { readSentence, readText } from '../reading';
import { criticize, framesFor } from '../groundedFrames';
import { checkMagnitudeOf } from './checkMagnitude';
import { liveLearnedScales, liveMagnitudeBounds } from './livePorts';
import { rational } from '../rules/rat';
import { RuleStore } from '../rules/types';
import { unitFor } from './dimensions';
import { buildScienceCorpora } from '../../cli/fetch-science';
import { ObserverSession } from '../../observer/engine';
import { TeacherAgent } from '../TeacherAgent';
import { PRIME_SPACE, deckVocabulary } from '../primeSignature';
import { CONVERSATION_CUE_TOKENS } from '../conversation';
import { DECK_1000 } from '../decks';
import { auditAnswer } from '../soundness';

describe('Phase S2 Gate — Reversible Multi-Word STEM Reader, Bounds & Regime Scopes', () => {
  test('Gate S2.1: >= 3.0x verifiable claim yield on Physics & Materials passages vs single-word baseline', () => {
    const built = buildScienceCorpora();
    const stemVocab = new Set<string>([
      ...DECK_1000.map((d) => d.word.toLowerCase()),
      ...built.definitions.map((d) => d.word.toLowerCase()),
      'travel',
      'vacuum'
    ]);
    // Baseline control: single-word-only vocabulary (pre-Phase-S1/S2 WordNet shape) + legacy 6 predicates
    const legacySingleWordVocab = new Set<string>([...stemVocab].filter((w) => !w.includes(' ')));
    const legacyPredicates = new Set(['is-a', 'has-part', 'located-in', 'made-of', 'capable-of', 'used-for']);

    const fullCorpusText = built.passages.map((p) => p.text).join(' ');
    const upgraded = readText(fullCorpusText, { vocabulary: stemVocab, source: 'openstax-physics' });
    const upgradedClaimsCount =
      upgraded.relations.length + upgraded.negations.length + (upgraded.quantitativeProperties?.length ?? 0);

    // Baseline single-word + legacy-predicate yield on the exact same scientific passages:
    let legacyClaimsCount = 0;
    for (const rel of readText(fullCorpusText, { vocabulary: legacySingleWordVocab, source: 'baseline' }).relations) {
      if (legacyPredicates.has(rel.predicate)) legacyClaimsCount += 1;
    }

    expect(upgradedClaimsCount).toBeGreaterThanOrEqual(80);
    expect(upgradedClaimsCount / Math.max(1, legacyClaimsCount)).toBeGreaterThanOrEqual(3.0);
  });

  test('Gate S2.2: explicit regime scope extraction + 0% reversible critic fabrication rate', () => {
    const vocab = new Set<string>([
      'mechanical stress',
      'elastic modulus',
      'hooke law',
      'scientific law',
      'dislocation',
      'plastic deformation',
      'thermal conductivity',
      'fourier law',
      'conduction',
      'matter',
      'sound',
      'wave',
      'travel',
      'silicon carbide',
      'ceramic',
      'dielectric',
      'fused silica',
      'conductor'
    ]);

    const scoped = readSentence(
      'Within the elastic limit, hooke law is a scientific law.',
      vocab,
      null
    );
    expect(scoped).toHaveLength(1);
    expect(scoped[0]).toMatchObject({
      subject: 'hooke law',
      predicate: 'is-a',
      object: 'scientific law',
      negated: false,
      scope: { within: 'within the elastic limit', outside: null }
    });

    const vacuumNeg = readSentence('Sound cannot travel in vacuum.', vocab, null);
    expect(vacuumNeg).toHaveLength(1);
    expect(vacuumNeg[0]).toMatchObject({
      subject: 'sound',
      predicate: 'capable-of',
      object: 'travel',
      negated: true,
      scope: { within: 'in vacuum', outside: null }
    });

    const passage =
      'Silicon carbide is a ceramic. Fused silica is a dielectric. Fused silica is not a conductor. ' +
      'Thermal conductivity is measured in watts per meter kelvin. Dislocation causes plastic deformation. ' +
      'Conduction requires matter. Sound cannot travel.';
    const read = readText(passage, { vocabulary: vocab, source: 'arxiv:2612.01080' });
    expect(read.relations.length).toBeGreaterThanOrEqual(5);
    expect(read.negations.length).toBe(2);

    const negObjects = read.negations.map((n, idx) => ({
      subject: n.subject,
      predicate: n.predicate,
      object: n.object,
      evidence: n.sentence,
      origin: 'reading' as const,
      recordedAt: idx
    }));

    // Every generated grounded frame over the read graph must pass `criticize` with 0 unbacked claims!
    for (const subj of ['silicon carbide', 'fused silica', 'thermal conductivity', 'dislocation', 'conduction']) {
      const frames = framesFor(subj, read.relations, { negations: negObjects });
      expect(frames.length).toBeGreaterThan(0);
      for (const frame of frames) {
        const verdict = criticize(frame, read.relations, negObjects);
        expect({ frame, grounded: verdict.grounded, unbacked: verdict.unbacked }).toEqual({
          frame,
          grounded: true,
          unbacked: []
        });
      }
    }
  });

  test('Gate S2.3: reading quantitative passages populates liveMagnitudeBounds and refutes unphysical engineering claims', async () => {
    const baseDeck = DECK_1000.slice(0, 100);
    const vocab = deckVocabulary([...baseDeck, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))], PRIME_SPACE);
    const session = new ObserverSession(
      { primeCount: 64, gridSize: 128, memoryMode: 'compact', smfWidth: 16, vocabulary: vocab },
      100
    );
    await session.initialize();
    const teacher = new TeacherAgent(session, baseDeck, null, 500, 4, 7);
    teacher.teachScienceMetrologyFoundation();

    teacher.growVocabulary(
      [
        'titanium alloy',
        'yield strength',
        'polyethylene',
        'elastic modulus',
        'silicon carbide',
        'thermal conductivity',
        'ceramic',
        'polymer',
        'alloy'
      ],
      { allowMultiWord: true }
    );

    const report = teacher.readFrom(
      'Titanium alloy is an alloy. Titanium alloy has a yield strength between 800 and 1100 megapascals. ' +
        'Polyethylene is a polymer. Polyethylene has an elastic modulus between 0.5 and 1.5 gigapascals. ' +
        'Silicon carbide is a ceramic. Silicon carbide has a thermal conductivity of 120 watts per meter kelvin.',
      'arxiv:2612.04200'
    );
    expect(report.sentencesParsed).toBe(6);

    const traces = session.observer.getMemoryBank().all();
    const scales = liveLearnedScales(new RuleStore(), [], traces);
    const { bounds } = liveMagnitudeBounds(traces, scales);

    // Valid physical reading survives checkMagnitudeOf
    const validTi = checkMagnitudeOf(
      'titanium alloy yield strength',
      rational(900),
      'MPa',
      bounds,
      scales
    );
    expect(validTi.verdict).toBe('survived');

    // Unphysical 50,000 GPa (50 TPa) polymer stiffness is automatically REFUTED from read prose bounds!
    const absurdPolymer = checkMagnitudeOf(
      'polyethylene elastic modulus',
      rational(50_000),
      'GPa',
      bounds,
      scales
    );
    expect(absurdPolymer.verdict).toBe('refuted');

    // Unphysical passive wave speed in vacuum > c (5e8 m/s) is REFUTED!
    const superluminal = checkMagnitudeOf(
      'speed of light',
      rational(500_000_000),
      'm/s',
      bounds,
      scales
    );
    expect(superluminal.verdict).toBe('refuted');

    // Single-paper arXiv claim speaks hedged until corroborated, and passes auditAnswer
    const ans = teacher.chatAnswer('Is silicon carbide a ceramic?');
    expect(auditAnswer(ans, teacher.soundnessStore()).sound).toBe(true);

    session.dispose();
  });
});
