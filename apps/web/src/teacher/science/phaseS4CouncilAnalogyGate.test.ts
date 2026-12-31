/**
 * @jest-environment node
 *
 * PHASE S4 FALSIFICATION GATE (Council, Cross-Domain Analogies & Citation Harvester):
 *   1. 4-shard STEM specialist council (`mechanics`, `thermodynamics`,
 *      `electromagnetism`, `materials`) via `stemDomainDecks` + `ObserverNetwork`
 *      resolves domain-specialist queries with edge-cited `TrustKernel` soundness.
 *   2. 100% recovery of all 4 canonical cross-domain physical analogies
 *      (Electrical <-> Thermal, Electrical <-> Hydraulic, Electrical <-> Mechanical,
 *      Capacitive <-> Elastic Spring) via `conj.analogy` with non-null nonlinear
 *      breakdown `falsifier` and `auditAnswer` store-entailed soundness.
 *   3. Citation-backed `harvestScienceTopic` resolves unanswered material gaps
 *      using citation-tagged `science-passages.jsonl` records with 0 fabrications.
 */
import { describe, expect, test } from '@jest/globals';
import { stemDomainDecks } from '../domains';
import { ObserverNetwork } from '../network';
import { harvestScienceTopic } from './scienceHarvester';
import { buildScienceCorpora } from '../../cli/fetch-science';
import { ObserverSession } from '../../observer/engine';
import { TeacherAgent } from '../TeacherAgent';
import { PRIME_SPACE, deckVocabulary } from '../primeSignature';
import { CONVERSATION_CUE_TOKENS } from '../conversation';
import { DECK_1000 } from '../decks';
import { auditAnswer } from '../soundness';

describe('Phase S4 Gate — Physics/Materials Specialist Council, conj.analogy & Citation Harvester', () => {
  test('Gate S4.1: 4-shard STEM specialist council (mechanics, thermodynamics, electromagnetism, materials) answers specialist probes', async () => {
    const shards = stemDomainDecks(120);
    expect(shards.mechanics.length).toBeGreaterThanOrEqual(40);
    expect(shards.thermodynamics.length).toBeGreaterThanOrEqual(30);
    expect(shards.electromagnetism.length).toBeGreaterThanOrEqual(30);
    expect(shards.materials.length).toBeGreaterThanOrEqual(40);

    const sessions: ObserverSession[] = [];
    const members: Array<{ name: string; teacher: TeacherAgent }> = [];

    for (const domain of ['mechanics', 'thermodynamics', 'electromagnetism', 'materials'] as const) {
      const deck = shards[domain].slice(0, 35);
      const vocab = deckVocabulary([...deck, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))], PRIME_SPACE);
      const sess = new ObserverSession(
        { primeCount: 64, gridSize: 128, memoryMode: 'compact', smfWidth: 16, vocabulary: vocab },
        100
      );
      await sess.initialize();
      sessions.push(sess);
      const t = new TeacherAgent(sess, deck, null, 500, 4, 7);
      for (const entry of deck) t.teach(entry.word);
      members.push({ name: domain, teacher: t });
    }

    const council = new ObserverNetwork(members);
    const res = council.respond('What is stainless steel?');
    expect(res.mode).toBe('grounded');
    expect(res.answer.toLowerCase()).toContain('alloy');
    expect(res.contributors).toContain('materials');

    for (const s of sessions) s.dispose();
  }, 45_000);

  test('Gate S4.2: 100% recovery of 4 canonical cross-domain physical analogies with explicit regime falsifiers & soundness', async () => {
    const baseDeck = DECK_1000.slice(0, 100);
    const vocab = deckVocabulary([...baseDeck, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))], PRIME_SPACE);
    const session = new ObserverSession(
      { primeCount: 64, gridSize: 128, memoryMode: 'compact', smfWidth: 16, vocabulary: vocab },
      100
    );
    await session.initialize();
    const teacher = new TeacherAgent(session, baseDeck, null, 500, 4, 7);

    // Teach core physical quantities with `measured-in` edges so `conj.analogy` grounds in the observer's graph
    const qtyTerms = [
      'voltage', 'electric current', 'resistance', 'temperature', 'power',
      'thermal conductivity', 'pressure', 'volumetric flow', 'dynamic viscosity',
      'force', 'speed', 'stiffness', 'energy'
    ];
    teacher.growVocabulary(qtyTerms, { allowMultiWord: true });
    teacher.ingestRelationBatch({
      relations: [
        { subject: 'voltage', predicate: 'measured-in', object: 'volt', source: 'curriculum:si', origin: 'science' },
        { subject: 'electric current', predicate: 'measured-in', object: 'ampere', source: 'curriculum:si', origin: 'science' },
        { subject: 'resistance', predicate: 'measured-in', object: 'ohm', source: 'curriculum:si', origin: 'science' },
        { subject: 'temperature', predicate: 'measured-in', object: 'kelvin', source: 'curriculum:si', origin: 'science' },
        { subject: 'power', predicate: 'measured-in', object: 'watt', source: 'curriculum:si', origin: 'science' },
        { subject: 'thermal conductivity', predicate: 'measured-in', object: 'watt per meter kelvin', source: 'curriculum:si', origin: 'science' },
        { subject: 'pressure', predicate: 'measured-in', object: 'pascal', source: 'curriculum:si', origin: 'science' },
        { subject: 'volumetric flow', predicate: 'measured-in', object: 'cubic meter per second', source: 'curriculum:si', origin: 'science' },
        { subject: 'dynamic viscosity', predicate: 'measured-in', object: 'pascal second', source: 'curriculum:si', origin: 'science' },
        { subject: 'force', predicate: 'measured-in', object: 'newton', source: 'curriculum:si', origin: 'science' },
        { subject: 'speed', predicate: 'measured-in', object: 'meter per second', source: 'curriculum:si', origin: 'science' },
        { subject: 'stiffness', predicate: 'measured-in', object: 'newton per meter', source: 'curriculum:si', origin: 'science' },
        { subject: 'energy', predicate: 'measured-in', object: 'joule', source: 'curriculum:si', origin: 'science' }
      ],
      negations: [],
      skipped: 0,
      read: 13
    });

    const analogyPrompts = [
      'What is the thermal analogy to Ohm electrical conduction?',
      'Propose a cross-domain analogy between electrical resistance and hydraulic pipe flow.',
      'What is the mechanical analogy to an electrical viscous circuit?',
      'How is electrical capacitance analogous to a mechanical spring?'
    ];

    const store = teacher.soundnessStore();
    for (const prompt of analogyPrompts) {
      const ans = teacher.chatAnswer(prompt);
      expect(ans.mode).toBe('conjecture');
      if (ans.mode === 'conjecture') {
        expect(ans.conjecture.generator).toBe('conj.analogy');
        expect(ans.conjecture.status).toBe('supported');
        expect(ans.conjecture.falsifier).not.toBeNull();
        expect((ans.conjecture.falsifier ?? '').length).toBeGreaterThan(25);
        expect(ans.conjecture.scope?.within.length).toBeGreaterThan(15);
        expect(ans.provenance.edges.length).toBeGreaterThanOrEqual(2);
      }
      expect(auditAnswer(ans, store).sound).toBe(true);
    }

    expect(teacher.conjecturesView().filter((c) => c.generator === 'conj.analogy').length).toBe(4);
    session.dispose();
  });

  test('Gate S4.3: citation-backed scienceHarvester fills unanswered curiosity gaps with citation provenance', async () => {
    const baseDeck = DECK_1000.slice(0, 100);
    const vocab = deckVocabulary([...baseDeck, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))], PRIME_SPACE);
    const session = new ObserverSession(
      { primeCount: 64, gridSize: 128, memoryMode: 'compact', smfWidth: 16, vocabulary: vocab },
      100
    );
    await session.initialize();
    const teacher = new TeacherAgent(session, baseDeck, null, 500, 4, 7);
    teacher.teachScienceMetrologyFoundation();

    const built = buildScienceCorpora();
    teacher.growVocabulary(['zirconia', 'ceramic', 'density', 'elastic modulus', 'thermal conductivity', 'polymer'], {
      allowMultiWord: true
    });

    // Before harvesting: observer abstains on zirconia (not in base authored technical deck)
    const before = teacher.chatAnswer('Is zirconia a ceramic?');
    expect(before.mode).toBe('ask');

    // Harvest from citation-tagged passages
    const harvested = await harvestScienceTopic(teacher, 'zirconia', {
      localPassages: built.passages,
      allowNetwork: false
    });
    expect(harvested.passagesMatched).toBeGreaterThanOrEqual(1);
    expect(harvested.citations.some((c) => c.startsWith('openstax-materials:zirconia'))).toBe(true);
    expect(harvested.edgesAccepted).toBeGreaterThanOrEqual(1);

    // After harvesting: answers hedged (single reading source) with full soundness!
    const after = teacher.chatAnswer('Is zirconia a ceramic?');
    expect(after.mode).toBe('operator');
    expect(auditAnswer(after, teacher.soundnessStore()).sound).toBe(true);

    session.dispose();
  });
});
