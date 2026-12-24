/**
 * @jest-environment node
 *
 * Phase 15 (P10 Replay / Sleep Consolidation) + Phase 20.7 (TrustKernel
 * Corroboration & Council Member Unification) + Enterprise Auto-Discovery Gates.
 */
import { describe, expect, test } from '@jest/globals';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ObserverSession } from '../observer/engine';
import { TeacherAgent } from './TeacherAgent';
import { ObserverNetwork } from './network';
import { PRIME_SPACE, deckVocabulary } from './primeSignature';
import { CONVERSATION_CUE_TOKENS } from './conversation';
import { detectConfusedNearDuplicates } from './consolidation';
import {
  JUDGE_CORROBORATION_EDGE,
  JUDGE_CORROBORATION_RULE,
  councilJudgeId,
  councilTrustCriteria,
  edgeTrustCriteria,
  ruleTrustCriteria
} from './trust';
import type { DeckWord } from './deck';

const DECK: readonly DeckWord[] = [
  { word: 'bird', definition: 'a creature with wings and feathers that can fly', example: 'A bird can fly.' },
  { word: 'robin', definition: 'a small bird with a red breast', example: 'I saw a robin.' },
  { word: 'sparrow', definition: 'a small bird that lives near houses', example: 'A sparrow sings.' },
  { word: 'dog', definition: 'a common animal with four legs that people keep as a pet', example: 'The dog barks.' },
  { word: 'puppy', definition: 'a young dog that is small and playful', example: 'The puppy runs.' },
  { word: 'whale', definition: 'a large mammal that lives in the ocean', example: 'A whale swims.' },
  { word: 'fish', definition: 'an animal that lives in water and has gills', example: 'A fish swims.' }
];

function makeOptions() {
  return {
    primeCount: 64,
    gridSize: 128,
    memoryMode: 'compact' as const,
    smfWidth: 128,
    vocabulary: deckVocabulary(
      [...DECK, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))],
      PRIME_SPACE
    )
  };
}

describe('Phase 15 (P10 consolidation) & Phase 20.7 (unified TrustKernel)', () => {
  test('15.1-15.4: conversation relation re-mining, contrastive near-duplicate differentiation, deterministic pattern promotion & idempotency', async () => {
    const setupAgent = async () => {
      const session = new ObserverSession(makeOptions(), 100);
      await session.initialize();
      const teacher = new TeacherAgent(session, DECK, null, 500, 4, 7);
      for (const entry of DECK) teacher.teach(entry.word);

      // Conversation traces: positive declarative + a negated claim (must NOT be mined as positive)
      teacher.teachResponse({ cue: 'tell me about dogs', response: 'A dog can bark. A puppy is a dog.' });
      teacher.teachResponse({ cue: 'tell me about whales', response: 'A whale is not a fish.' });
      teacher.storeNegation('whale', 'is-a', 'fish', 'A whale is not a fish.');

      // Seed a creative trace for pattern promotion replay (15.3)
      const bank = session.observer.getMemoryBank();
      session.observeText('robin');
      session.observer.tick(0.02);
      session.storeMemory('A robin is a small bird.', {
        metadata: { kind: 'creative', uttered: 'what is a robin', score: 0.9 }
      });
      expect(bank.size).toBeGreaterThan(0);
      return { session, teacher };
    };

    const a = await setupAgent();
    const b = await setupAgent();
    try {
      // Detect confused near-duplicates among taught words so 15.2 is deterministically exercised
      const bankA = a.session.observer.getMemoryBank();
      const wordsByName = new Map(a.teacher.listWords().map((w) => [w.word.word, w]));
      const vecs = DECK.map((d) => {
        const st = wordsByName.get(d.word)!;
        return { word: d.word, vector: bankA.get(st.traceId!)!.smf.toArray() };
      });
      const nearPairs = detectConfusedNearDuplicates(vecs, new Set(), 0.25, 2);
      expect(nearPairs.length).toBeGreaterThan(0);

      const rep1 = a.teacher.consolidate({ similarityThreshold: 0.25, maxPairs: 32, delta: 0.08 });
      const rep2 = a.teacher.consolidate({ similarityThreshold: 0.25, maxPairs: 32, delta: 0.08 });
      const repB = b.teacher.consolidate({ similarityThreshold: 0.25, maxPairs: 32, delta: 0.08 });

      // 15.1: conversation trace re-mined with origin 'consolidated', excluding negated whale is-a fish
      expect(rep1.relationsAdded).toBeGreaterThanOrEqual(1);
      expect(
        rep1.consolidatedEdges.some((e) => e.origin === 'consolidated' && e.subject === 'puppy' && e.predicate === 'is-a' && e.object === 'dog')
      ).toBe(true);
      expect(
        rep1.consolidatedEdges.some((e) => e.subject === 'whale' && e.predicate === 'is-a' && e.object === 'fish')
      ).toBe(false);
      expect(
        a.teacher.relations().some((e) => e.subject === 'puppy' && e.predicate === 'is-a' && e.object === 'dog')
      ).toBe(true);

      // 15.2: contrastive ±δ applied + belief stored once
      expect(rep1.pairsDifferentiated).toBeGreaterThanOrEqual(1);
      const firstPair = rep1.differentiatedPairs[0];
      expect(firstPair.similarityAfter).toBeLessThan(firstPair.similarityBefore);
      const belief = a.teacher.latestBelief(firstPair.pairKey);
      expect(belief).not.toBeNull();
      expect(belief?.beliefKind).toBe('contrastive');

      // 15.3: deterministic & idempotent across second call and across twin instance `b`
      expect(rep1.deterministicDigest).toBe(repB.deterministicDigest);
      expect(rep2.relationsAdded).toBe(0);
      expect(rep2.pairsDifferentiated).toBe(0);
      expect(rep2.patternsPromoted).toBe(0);

      // 15.4: honesty & recall regression check
      const robinAns = a.teacher.chatAnswer('is a robin a bird');
      expect(robinAns.mode).toBe('operator');
      const unknownAns = a.teacher.chatAnswer('what is a quargle');
      expect(unknownAns.mode).toBe('ask');
    } finally {
      a.session.dispose();
      b.session.dispose();
    }
  });

  test('20.7: edge corroboration, rule corroboration & council member trust unify onto TrustKernel', async () => {
    const s1 = new ObserverSession(makeOptions(), 100);
    const s2 = new ObserverSession(makeOptions(), 200);
    await s1.initialize();
    await s2.initialize();

    const t1 = new TeacherAgent(s1, DECK);
    const t2 = new TeacherAgent(s2, DECK);
    for (const entry of DECK) {
      t1.teach(entry.word);
      t2.teach(entry.word);
    }

    try {
      // Edge corroboration & confidence bump flow into TrustKernel
      t1.addEdgeSource('robin', 'is-a', 'bird', 'conversation');
      t1.addEdgeSource('robin', 'is-a', 'bird', 'world-feedback');
      t1.bumpEdge('robin', 'is-a', 'bird', +0.2);

      // Rule corroboration & weakening flow into TrustKernel
      t1.teachRewriteRule(
        'to add a and b: if b is zero the answer is a; otherwise it is the successor of the add of a and the predecessor of b.',
        'add'
      );
      const rules = t1.rewriteRuleStore().all().filter((r) => r.origin === 'taught');
      if (rules.length > 0) {
        t1.weakenRule(rules[0].id, 1.0);
        const ruleCrit = ruleTrustCriteria(rules[0].id, rules[0].origin);
        const ruleEv = t1['reliabilityModel'].trustKernel().evidence(JUDGE_CORROBORATION_RULE, ruleCrit, 0);
        expect(ruleEv.samples).toBeGreaterThan(0);
      }

      const trustView = t1.corroborationTrustReport('is-a');
      expect(trustView.edgeTrustLB).toBeGreaterThan(0);
      expect(trustView.edgeReliability).toBeGreaterThan(0.25);

      // Additional positive corroborations raise Wilson trustLB monotonically
      t1.bumpEdge('sparrow', 'is-a', 'bird', +0.5);
      t1.bumpEdge('dog', 'capable-of', 'bark', +0.5);
      const trustViewAfter = t1.corroborationTrustReport('is-a');
      expect(trustViewAfter.edgeTrustLB).toBeGreaterThanOrEqual(trustView.edgeTrustLB);

      const edgeEv = t1['reliabilityModel'].trustKernel().evidence(
        JUDGE_CORROBORATION_EDGE,
        edgeTrustCriteria('is-a', 'conversation'),
        0
      );
      expect(edgeEv.samples).toBeGreaterThanOrEqual(1);

      // Council member trust flows into ObserverNetwork.networkTrustKernel()
      const net = new ObserverNetwork([
        { name: 'ornithologist', teacher: t1 },
        { name: 'generalist', teacher: t2 }
      ]);
      const res = net.respond('is a robin a bird');
      expect(res.mode).toBe('grounded');
      const winner = res.contributors[0];
      const lb = net.councilMemberTrustLB(winner, 'grounded');
      expect(lb).toBeGreaterThan(0);
      const netEv = net.networkTrustKernel().evidence(councilJudgeId(winner), councilTrustCriteria('grounded'), 0.5);
      expect(netEv.samples).toBeGreaterThanOrEqual(1);

      // Auto-discovery of optional @primorial/tabula-enterprise extension suite
      const entDist = resolve(process.cwd(), '../../tabula-enterprise/dist/index.js');
      const suite = await t1.attachOptionalEnterpriseExtensions({ fallbackModulePath: entDist });
      const netSuite = await net.attachOptionalEnterpriseExtensions({ fallbackModulePath: entDist });
      if (existsSync(entDist)) {
        expect(suite.suiteName).toBe('tabula-enterprise-v2');
        expect(netSuite.suiteName).toBe('tabula-enterprise-v2');
      } else {
        expect(suite.suiteName).toBe('tabula-open-core-v2');
      }
      expect(t1.getExtensionSuite().suiteName).toBe(suite.suiteName);
    } finally {
      s1.dispose();
      s2.dispose();
    }
  });
});
