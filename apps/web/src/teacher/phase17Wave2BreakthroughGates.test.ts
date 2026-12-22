/**
 * @jest-environment node
 *
 * PHASE 17 (WAVE 2) BREAKTHROUGH GATES:
 *   - Gate 17A: Antisymmetric Hasse Reverse-Hyponym Cycle Suppression (`bird -/-> eagle`)
 *   - Gate 17B: Ordered Multi-Step Procedural Memory & Non-Commutative 8D Octonion Holonomy
 *   - Gate 17C: Live `CandidateDisambiguatorPort` Contextual Polysemy Disambiguation
 *   - Gate 17D: Delta-Epoch Learning State & Lossless Legacy `SqlitePersistenceStore` Split
 *   - Gate 17E: Exact Proportional-Scaling Word Problems & Multi-Hop / Decimal Unit Conversions
 *   - Soundness Invariant: `0` unbacked, `0` dangling across every spoken answer.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { ObserverSession } from '../observer/engine';
import { TeacherAgent } from './TeacherAgent';
import type { DeckWord } from './deck';
import { DivisorHasseLattice, suppressedReverseIsAEdges } from './hasseLattice';
import { deckVocabulary, PRIME_SPACE } from './primeSignature';
import type { Relation } from './relations';
import { emptyAudit, tally } from './soundness';
import { SqlitePersistenceStore } from '../server/SqlitePersistenceStore';

const DECK: readonly DeckWord[] = [
  { word: 'animal', definition: 'a living organism that can move', example: 'A dog is an animal.' },
  { word: 'vertebrate', definition: 'an animal with a backbone', example: 'A bird is a vertebrate.' },
  { word: 'bird', definition: 'a feathered vertebrate with wings', example: 'The bird flew overhead.' },
  { word: 'eagle', definition: 'a large predatory bird with keen vision', example: 'An eagle soared high.' },
  { word: 'penguin', definition: 'a flightless aquatic bird of the southern hemisphere', example: 'A penguin swims fast.' },
  { word: 'robin', definition: 'a small songbird with a red breast', example: 'A robin sang.' },
  { word: 'sparrow', definition: 'a small brown perching bird', example: 'A sparrow hopped.' },
  { word: 'bank', definition: 'a financial institution that keeps and lends money', example: 'The bank keeps money.' },
  { word: 'institution', definition: 'an organization established for a public or financial purpose', example: 'A bank is an institution.' },
  { word: 'slope', definition: 'rising or slanting ground beside water or a hill', example: 'A river bank is a slope.' },
  { word: 'river', definition: 'a large natural stream of flowing water', example: 'The river flows to the sea.' },
  { word: 'money', definition: 'currency used in finance and trade', example: 'She saved money at the bank.' },
  { word: 'mole', definition: 'a small burrowing animal that digs tunnels underground', example: 'A mole dug in the soil.' },
  { word: 'unit', definition: 'a standard quantity used in measurement and chemistry', example: 'A mole is a chemical unit.' }
];

async function createAgent(persistence: SqlitePersistenceStore | null = null): Promise<TeacherAgent> {
  const vocab = deckVocabulary(DECK, PRIME_SPACE);
  const session = new ObserverSession({
    primeCount: 64,
    gridSize: 128,
    memoryMode: 'compact',
    smfWidth: 128,
    vocabulary: vocab
  });
  await session.initialize();
  const agent = new TeacherAgent(session, DECK, persistence, 1);
  for (const d of DECK) {
    agent.teach(d.word);
  }
  return agent;
}

describe('Phase 17 (Wave 2) Breakthrough Gates', () => {
  test('Gate 17A: suppresses noisy ConceptNet reverse-hyponym cycles (bird -> eagle) while preserving 1-to-1 mutual synonyms', async () => {
    const audit = emptyAudit();
    const agent = await createAgent();

    // Inject taxonomy + noisy ConceptNet reverse exemplar edge `(bird, is-a, eagle)`:
    const edges: Relation[] = [
      { subject: 'bird', predicate: 'is-a', object: 'vertebrate', source: 'deck', origin: 'authored', sourceClasses: ['curriculum'] },
      { subject: 'vertebrate', predicate: 'is-a', object: 'animal', source: 'deck', origin: 'authored', sourceClasses: ['curriculum'] },
      { subject: 'eagle', predicate: 'is-a', object: 'bird', source: 'deck', origin: 'authored', sourceClasses: ['curriculum'] },
      { subject: 'penguin', predicate: 'is-a', object: 'bird', source: 'deck', origin: 'authored', sourceClasses: ['curriculum'] },
      { subject: 'robin', predicate: 'is-a', object: 'bird', source: 'deck', origin: 'authored', sourceClasses: ['curriculum'] },
      { subject: 'sparrow', predicate: 'is-a', object: 'bird', source: 'deck', origin: 'authored', sourceClasses: ['curriculum'] },
      // Noisy reverse edge from ConceptNet!
      { subject: 'bird', predicate: 'is-a', object: 'eagle', source: 'conceptnet: bird IsA eagle', origin: 'conceptnet', sourceClasses: ['conceptnet'] },
      // Genuine 1-to-1 mutual synonym cycle (`0` external children each):
      { subject: 'sofa', predicate: 'is-a', object: 'couch', source: 'syn', origin: 'conceptnet', sourceClasses: ['conceptnet'] },
      { subject: 'couch', predicate: 'is-a', object: 'sofa', source: 'syn', origin: 'conceptnet', sourceClasses: ['conceptnet'] }
    ];
    agent.growVocabulary(['sofa', 'couch']);
    agent.applyRelations(edges, { allowUnknownSubjects: true, multiValued: true });

    const rels = agent.relations();
    const suppressed = suppressedReverseIsAEdges(rels);
    expect(suppressed.has('bird\u0000eagle')).toBe(true);
    expect(suppressed.has('eagle\u0000bird')).toBe(false);
    expect(suppressed.has('sofa\u0000couch')).toBe(false);
    expect(suppressed.has('couch\u0000sofa')).toBe(false);

    const lattice = new DivisorHasseLattice(rels);
    expect(lattice.isSubkindOf('eagle', 'bird')).toBe(true);
    expect(lattice.isSubkindOf('bird', 'eagle')).toBe(false);
    expect(lattice.lowestCommonAncestors('eagle', 'penguin')).toEqual(['bird']);

    const store = agent.soundnessStore();
    const relatedAns = agent.chatAnswer('How are an eagle and a penguin related?');
    tally(audit, 'How are an eagle and a penguin related?', relatedAns, store);
    expect(relatedAns.mode).toBe('operator');
    expect(relatedAns.mode !== 'decline' ? relatedAns.response : '').toContain('Both an eagle and a penguin are kinds of bird');
    expect(relatedAns.mode !== 'decline' ? relatedAns.response : '').not.toContain('bird is an eagle');

    const trueSubkind = agent.chatAnswer('Is an eagle a bird?');
    tally(audit, 'Is an eagle a bird?', trueSubkind, store);
    expect(trueSubkind.mode).toBe('operator');
    expect(trueSubkind.mode !== 'decline' ? trueSubkind.response : '').toMatch(/^Yes, eagle is a bird/i);

    const falseReverse = agent.chatAnswer('Is a bird an eagle?');
    tally(audit, 'Is a bird an eagle?', falseReverse, store);
    expect(falseReverse.mode).toBe('ask');

    expect(audit.failures).toEqual([]);
  });

  test('Gate 17B: ordered multi-step procedural memory & non-commutative 8D octonion holonomy precedence verification', async () => {
    const audit = emptyAudit();
    const agent = await createAgent();
    const store = agent.soundnessStore();

    const teach1 = agent.chatAnswer(
      'To start the reactor: first seal the vessel, then purge the chamber, then heat the coil, finally ignite the plasma.'
    );
    tally(audit, 'teach reactor procedure', teach1, store);
    expect(teach1.mode).toBe('operator');
    expect(teach1.mode !== 'decline' ? teach1.response : '').toContain('4-step procedure to start the reactor');

    const unsafeOrder = agent.chatAnswer('Can I ignite the plasma before purging the chamber?');
    tally(audit, 'Can I ignite the plasma before purging the chamber?', unsafeOrder, store);
    expect(unsafeOrder.mode).toBe('operator');
    expect(unsafeOrder.mode !== 'decline' ? unsafeOrder.response : '').toMatch(
      /^No — in start the reactor, "purge the chamber" \(step 2\) must come before "ignite the plasma" \(step 4\)/
    );

    const validOrder = agent.chatAnswer('Can I seal the vessel before heating the coil?');
    tally(audit, 'Can I seal the vessel before heating the coil?', validOrder, store);
    expect(validOrder.mode).toBe('operator');
    expect(validOrder.mode !== 'decline' ? validOrder.response : '').toMatch(
      /^Yes — in start the reactor, "seal the vessel" \(step 1\) comes before "heat the coil" \(step 3\)/
    );

    const prereqs = agent.chatAnswer('What must happen before igniting the plasma?');
    tally(audit, 'What must happen before igniting the plasma?', prereqs, store);
    expect(prereqs.mode).toBe('operator');
    expect(prereqs.mode !== 'decline' ? prereqs.response : '').toContain('(1) seal the vessel, then (2) purge the chamber, then (3) heat the coil');

    const nextStep = agent.chatAnswer('What comes after purging the chamber?');
    tally(audit, 'What comes after purging the chamber?', nextStep, store);
    expect(nextStep.mode).toBe('operator');
    expect(nextStep.mode !== 'decline' ? nextStep.response : '').toContain('after "purge the chamber" (step 2) comes "heat the coil" (step 3)');

    const fullRecall = agent.chatAnswer('How do I start the reactor?');
    tally(audit, 'How do I start the reactor?', fullRecall, store);
    expect(fullRecall.mode).toBe('operator');
    expect(fullRecall.mode !== 'decline' ? fullRecall.response : '').toContain('(1) seal the vessel');
    expect(fullRecall.mode !== 'decline' ? fullRecall.response : '').toContain('(4) ignite the plasma');

    // Precedence-chain syntax:
    const teachChain = agent.chatAnswer(
      'In distillation: boiling the mixture comes before condensing the vapor, condensing the vapor comes before collecting the distillate.'
    );
    tally(audit, 'teach distillation chain', teachChain, store);
    expect(teachChain.mode).toBe('operator');

    const chainCheck = agent.chatAnswer('Does collecting the distillate come before boiling the mixture?');
    tally(audit, 'Does collecting the distillate come before boiling the mixture?', chainCheck, store);
    expect(chainCheck.mode).toBe('operator');
    expect(chainCheck.mode !== 'decline' ? chainCheck.response : '').toMatch(/^No — in distillation/);

    expect(audit.failures).toEqual([]);
  });

  test('Gate 17C: live CandidateDisambiguatorPort contextual polysemy disambiguation resolves context-framed senses and refuses cross-sense claims', async () => {
    const audit = emptyAudit();
    const agent = await createAgent();

    // Add second sense readings for `bank` (`slope` beside river/water) and `mole` (`unit` in chemistry):
    agent.applyRelations(
      [
        {
          subject: 'bank',
          predicate: 'is-a',
          object: 'institution',
          source: 'a financial institution that keeps and lends money',
          origin: 'authored',
          sourceClasses: ['curriculum']
        },
        {
          subject: 'bank',
          predicate: 'is-a',
          object: 'slope',
          source: 'sloping land beside a river or body of water',
          origin: 'chaperone',
          sourceClasses: ['definition']
        },
        {
          subject: 'mole',
          predicate: 'is-a',
          object: 'animal',
          source: 'a small burrowing animal underground',
          origin: 'authored',
          sourceClasses: ['curriculum']
        },
        {
          subject: 'mole',
          predicate: 'is-a',
          object: 'unit',
          source: 'a standard unit of chemical amount in chemistry',
          origin: 'chaperone',
          sourceClasses: ['definition']
        }
      ],
      { allowUnknownSubjects: true, multiValued: true }
    );

    const store = agent.soundnessStore();

    const financeBank = agent.chatAnswer('In finance and money, what is a bank?');
    tally(audit, 'In finance and money, what is a bank?', financeBank, store);
    expect(financeBank.mode).toBe('operator');
    expect(financeBank.mode !== 'decline' ? financeBank.response : '').toContain('institution');

    const riverBank = agent.chatAnswer('Near a river, what is a bank?');
    tally(audit, 'Near a river, what is a bank?', riverBank, store);
    expect(riverBank.mode).toBe('operator');
    expect(riverBank.mode !== 'decline' ? riverBank.response : '').toContain('slope');

    const financeIsInst = agent.chatAnswer('In finance, is a bank an institution?');
    tally(audit, 'In finance, is a bank an institution?', financeIsInst, store);
    expect(financeIsInst.mode).toBe('operator');
    expect(financeIsInst.mode !== 'decline' ? financeIsInst.response : '').toMatch(/^Yes — in the context of finance, a bank is an institution/);

    const riverIsInst = agent.chatAnswer('Near a river, is a bank an institution?');
    tally(audit, 'Near a river, is a bank an institution?', riverIsInst, store);
    expect(riverIsInst.mode).toBe('ask');

    const chemMole = agent.chatAnswer('What does mole mean in chemistry?');
    tally(audit, 'What does mole mean in chemistry?', chemMole, store);
    expect(chemMole.mode).toBe('operator');
    expect(chemMole.mode !== 'decline' ? chemMole.response : '').toContain('unit');

    expect(audit.failures).toEqual([]);
  });

  test('Gate 17D: lossless legacy SqlitePersistenceStore split + delta-epoch persistence preserves procedures and part counts across restarts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabula-phase17d-'));
    const dbPath = path.join(tmpDir, 'observer.sqlite');
    try {
      const store1 = new SqlitePersistenceStore(dbPath);
      const agent1 = await createAgent(store1);
      agent1.chatAnswer('A tricycle has 3 wheels.');
      agent1.chatAnswer('To calibrate the sensor: first zero the baseline, then apply the reference load.');
      await agent1.flush();
      await store1.close();

      // Reopen in fresh session, verify full restore & fast incremental delta upsert:
      const store2 = new SqlitePersistenceStore(dbPath);
      const vocab = deckVocabulary(DECK, PRIME_SPACE);
      const session2 = new ObserverSession({
        primeCount: 64,
        gridSize: 128,
        memoryMode: 'compact',
        smfWidth: 128,
        vocabulary: vocab
      });
      await session2.initialize();
      const agent2 = new TeacherAgent(session2, DECK, store2, 1);
      await agent2.restoreFromPersistence();

      const wheelAns = agent2.chatAnswer('How many wheels does a tricycle have?');
      expect(wheelAns.mode).toBe('operator');
      expect(wheelAns.mode !== 'decline' ? wheelAns.response : '').toContain('3 wheels');

      const procAns = agent2.chatAnswer('Can I apply the reference load before zeroing the baseline?');
      expect(procAns.mode).toBe('operator');
      expect(procAns.mode !== 'decline' ? procAns.response : '').toMatch(/^No — in calibrate the sensor/);

      // Spy on `upsertLearningState` during a pure word-review turn to confirm unchanged heavy maps are NOT re-sent:
      let lastDeltaKeys: string[] = [];
      const origUpsert = store2.upsertLearningState.bind(store2);
      store2.upsertLearningState = async (changed, allKeys) => {
        lastDeltaKeys = Object.keys(changed);
        return origUpsert(changed, allKeys);
      };
      // First flush settles post-boot retention delta:
      await agent2.persistAll();
      // Second flush after a simple word teach does NOT touch compositionWeights or relations!
      agent2.teach('eagle');
      await agent2.persistAll();
      expect(lastDeltaKeys).not.toContain('relations');
      expect(lastDeltaKeys).not.toContain('compositionWeights');
      expect(lastDeltaKeys).not.toContain('compositionWeightMeta');

      await store2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Gate 17E: exact proportional-scaling word problems (with inverse-rate refusal) & multi-hop / decimal unit conversions', async () => {
    const audit = emptyAudit();
    const agent = await createAgent();
    const store = agent.soundnessStore();

    // 1. Direct proportions via exact `rat.div` + `rat.mul`:
    const prop1 = agent.chatAnswer('If 3 notebooks cost 12 dollars, how much do 8 notebooks cost?');
    tally(audit, 'If 3 notebooks cost 12 dollars, how much do 8 notebooks cost?', prop1, store);
    expect(prop1.mode).toBe('operator');
    expect(prop1.mode !== 'decline' ? prop1.response : '').toBe('The answer is 32.');

    const propProof = agent.chatAnswer('How did you get that?');
    tally(audit, 'How did you get that?', propProof, store);
    expect(propProof.mode).toBe('operator');
    expect(propProof.mode !== 'decline' ? propProof.response : '').toContain('small-step rewrites');

    const prop2 = agent.chatAnswer('A train travels 180 kilometers in 3 hours. How far does it travel in 5 hours?');
    tally(audit, 'A train travels 180 kilometers in 3 hours. How far does it travel in 5 hours?', prop2, store);
    expect(prop2.mode).toBe('operator');
    expect(prop2.mode !== 'decline' ? prop2.response : '').toBe('The answer is 300.');

    const propDec = agent.chatAnswer('If 2 batches use 3.5 liters, how many liters do 6 batches use?');
    tally(audit, 'If 2 batches use 3.5 liters, how many liters do 6 batches use?', propDec, store);
    expect(propDec.mode).toBe('operator');
    expect(propDec.mode !== 'decline' ? propDec.response : '').toBe('The answer is 10.5.');

    // Inverse work-rate trap must honestly abstain instead of saying 24!
    const inverseTrap = agent.chatAnswer('If 3 workers take 12 hours, how much do 6 workers take?');
    tally(audit, 'If 3 workers take 12 hours, how much do 6 workers take?', inverseTrap, store);
    expect(inverseTrap.mode).toBe('ask');

    // 2. Multi-hop & decimal unit conversions strictly from learned scales:
    const unlearnedConv = agent.chatAnswer('How many millimeters are in 2.5 kilometers?');
    tally(audit, 'How many millimeters are in 2.5 kilometers? (before teaching)', unlearnedConv, store);
    expect(unlearnedConv.mode).toBe('ask');

    const t1 = agent.chatAnswer('1 kilometer is 1000 meters.');
    tally(audit, '1 kilometer is 1000 meters.', t1, store);
    const t2 = agent.chatAnswer('1 meter is 1000 millimeters.');
    tally(audit, '1 meter is 1000 millimeters.', t2, store);

    const twoHopConv = agent.chatAnswer('How many millimeters are in 2.5 kilometers?');
    tally(audit, 'How many millimeters are in 2.5 kilometers? (after teaching)', twoHopConv, store);
    expect(twoHopConv.mode).toBe('operator');
    expect(twoHopConv.mode !== 'decline' ? twoHopConv.response : '').toBe('2.5 kilometers is 2500000 millimeters.');

    const inverseConv = agent.chatAnswer('Convert 3500 meters to kilometers.');
    tally(audit, 'Convert 3500 meters to kilometers.', inverseConv, store);
    expect(inverseConv.mode).toBe('operator');
    expect(inverseConv.mode !== 'decline' ? inverseConv.response : '').toBe('3500 meters is 3.5 kilometers.');

    // Cross-dimension impossibility check:
    const badDim = agent.chatAnswer('Convert 5 kilograms to meters.');
    tally(audit, 'Convert 5 kilograms to meters.', badDim, store);
    expect(badDim.mode).toBe('ask');
    expect(badDim.mode !== 'decline' ? badDim.response : '').toContain('dimensions are incompatible');

    expect(audit.failures).toEqual([]);
  });
});
