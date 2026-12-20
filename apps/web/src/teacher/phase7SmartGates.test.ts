/**
 * Phase 7 Falsification Gates — Kron `R_eff` Surgical Blame, Active
 * `ΔH_Kirchhoff` Curiosity & `PrimorialVectorRingSSM` Episodic Operators.
 *
 * KEEP Gates:
 *   1. Track 7A: Across 20 corrupted multi-hop chains, Kron `R_eff` surgical
 *      blame isolates the faulty single-source edge in >= 90% of chains with
 *      >= 3.0x lower collateral strength loss on corroborated backbone edges
 *      vs. uniform `-0.45` blame control.
 *   2. Track 7B: On a 500-node fragmented knowledge graph under a 50-question
 *      curiosity budget, `E[ΔH_Kirchhoff]` question selection reduces closure
 *      entropy >= 25% faster and unlocks >= 1.5x more multi-hop queries than
 *      frequency/deficit selection in < 10 ms per ranking call.
 *   3. Track 7C: Across a 1,000-turn stream (exceeding `MAX_EPISODIC_FACTS=64`
 *      and `MAX_TOPIC_COUNTERS=256`), `PrimorialVectorRingSSM` episodic
 *      operators achieve >= 95% recall & exact turn-lag localization with
 *      0.0% false positives on unseen distractors and 100% `auditAnswer`
 *      soundness.
 */

import { describe, expect, test } from '@jest/globals';
import { performance } from 'node:perf_hooks';
import { mulberry32 } from '@primorial/tabula-core';
import { ObserverSession } from '../observer/engine';
import { PRIME_SPACE, deckVocabulary } from './primeSignature';
import { ACTIVE_DECK } from './decks';
import { TeacherAgent } from './TeacherAgent';
import { EpisodicMemory } from './episodic';
import { auditAnswer } from './soundness';
import {
  computeKronSurgicalBlameWeights,
  kirchhoffClosureEntropy,
  rankKirchhoffCuriosityCandidates,
  type KirchhoffCuriosityCandidate,
  type SurgicalEdgeRef
} from './kirchhoffClosure';
import type { Relation, RelationPredicate } from './relations';
import type { DeckWord } from './deck';

describe('Phase 7 Falsification Gates: Kron Surgical Blame, Kirchhoff Curiosity & CRT Episodic Recall', () => {
  test('Track 7A: Kron R_eff surgical blame achieves >= 90% faulty-edge isolation and >= 3x lower collateral backbone loss across 20 corrupted chains', async () => {
    // Build a realistic corroborated taxonomic & anatomical backbone plus 20 distinct corrupted multi-hop chains.
    const backbone: Relation[] = [
      { subject: 'animal', predicate: 'has-part', object: 'cell', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'definition'] },
      { subject: 'vertebrate', predicate: 'is-a', object: 'animal', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'world-feedback'] },
      { subject: 'bird', predicate: 'is-a', object: 'vertebrate', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'definition'] },
      { subject: 'bird', predicate: 'capable-of', object: 'fly', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'world-feedback'] },
      { subject: 'bird', predicate: 'has-part', object: 'feather', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'definition'] },
      { subject: 'mammal', predicate: 'is-a', object: 'vertebrate', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'definition'] },
      { subject: 'mammal', predicate: 'has-part', object: 'heart', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'world-feedback'] },
      { subject: 'heart', predicate: 'capable-of', object: 'pump', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'definition'] },
      { subject: 'robin', predicate: 'is-a', object: 'bird', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'world-feedback'] },
      { subject: 'sparrow', predicate: 'is-a', object: 'bird', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'definition'] },
      { subject: 'eagle', predicate: 'is-a', object: 'bird', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'definition'] },
      { subject: 'whale', predicate: 'is-a', object: 'mammal', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'world-feedback'] },
      { subject: 'dolphin', predicate: 'is-a', object: 'mammal', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'definition'] },
      // Parallel corroborating `is-a` route for `eagle -> raptor -> bird`:
      { subject: 'raptor', predicate: 'is-a', object: 'bird', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'definition'] },
      { subject: 'eagle', predicate: 'is-a', object: 'raptor', source: 'def', origin: 'regex', sourceClasses: ['curriculum', 'definition'] }
    ];

    interface CorruptedCase {
      chain: SurgicalEdgeRef[];
      faultyIndex: number;
      faultyEdge: Relation;
    }

    const cases: CorruptedCase[] = [];
    for (let i = 0; i < 20; i += 1) {
      if (i % 3 === 0) {
        // Fault at hop 0: uncorroborated false classification `(artifact_i is-a bird)` -> `(bird capable-of fly)`
        const subj = `glider_${i}`;
        const faultyEdge: Relation = {
          subject: subj,
          predicate: 'is-a',
          object: 'bird',
          source: 'conv',
          origin: 'conversation',
          sourceClasses: ['conversation']
        };
        cases.push({
          faultyIndex: 0,
          faultyEdge,
          chain: [
            { subject: subj, predicate: 'is-a', object: 'bird' },
            { subject: 'bird', predicate: 'capable-of', object: 'fly' }
          ]
        });
      } else if (i % 3 === 1) {
        // Fault at terminal hop 2: `(whale is-a mammal)` -> `(mammal has-part heart)` -> uncorroborated `(heart capable-of glow_i)`
        const act = `glow_${i}`;
        const faultyEdge: Relation = {
          subject: 'heart',
          predicate: 'capable-of',
          object: act,
          source: 'conv',
          origin: 'conversation',
          sourceClasses: ['conversation']
        };
        // Note: `heart` here has 0 `is-a` children while `whale->mammal` and `mammal->heart` have 2 sourceClasses vs faultyEdge's 1!
        cases.push({
          faultyIndex: 2,
          faultyEdge,
          chain: [
            { subject: 'whale', predicate: 'is-a', object: 'mammal' },
            { subject: 'mammal', predicate: 'has-part', object: 'heart' },
            { subject: 'heart', predicate: 'capable-of', object: act }
          ]
        });
      } else {
        // Fault at middle bridge hop 1 in 3-hop chain: corroborated `(probe_i is-a drone_i)` -> faulty `(drone_i is-a bird)` -> corroborated `(bird has-part feather)`
        const leaf = `probe_${i}`;
        const mid = `drone_${i}`;
        backbone.push({
          subject: leaf,
          predicate: 'is-a',
          object: mid,
          source: 'def',
          origin: 'regex',
          sourceClasses: ['definition', 'world-feedback']
        });
        const faultyEdge: Relation = {
          subject: mid,
          predicate: 'is-a',
          object: 'bird',
          source: 'conv',
          origin: 'conversation',
          sourceClasses: ['conversation']
        };
        cases.push({
          faultyIndex: 1,
          faultyEdge,
          chain: [
            { subject: leaf, predicate: 'is-a', object: mid },
            { subject: mid, predicate: 'is-a', object: 'bird' },
            { subject: 'bird', predicate: 'has-part', object: 'feather' }
          ]
        });
      }
    }

    const allRelations: Relation[] = [...backbone, ...cases.map((c) => c.faultyEdge)];
    let isolatedCount = 0;
    let uniformBackboneLoss = 0;
    let surgicalBackboneLoss = 0;
    let backboneEdgeEvaluations = 0;

    for (const c of cases) {
      const weights = computeKronSurgicalBlameWeights(c.chain, allRelations);
      const faultyW = weights[c.faultyIndex];
      const strictlyTop = weights.every((w, idx) => idx === c.faultyIndex || faultyW > w + 1e-6);
      if (strictlyTop) isolatedCount += 1;

      for (let idx = 0; idx < c.chain.length; idx += 1) {
        if (idx === c.faultyIndex) continue;
        uniformBackboneLoss += 0.45;
        surgicalBackboneLoss += 0.45 * weights[idx];
        backboneEdgeEvaluations += 1;
      }
    }

    const isolationRate = isolatedCount / cases.length;
    const meanUniformLoss = uniformBackboneLoss / backboneEdgeEvaluations;
    const meanSurgicalLoss = surgicalBackboneLoss / backboneEdgeEvaluations;
    const collateralReductionRatio = meanUniformLoss / Math.max(1e-6, meanSurgicalLoss);

    // Also verify end-to-end inside `TeacherAgent` on a corrupted conversational 2-hop answer!
    const deck: DeckWord[] = [
      { word: 'bird', definition: 'a warm-blooded animal with feathers', example: 'A bird can fly.' },
      { word: 'robin', definition: 'a small songbird', example: 'A robin is a bird.' },
      { word: 'fly', definition: 'move through the air', example: 'Birds fly.' }
    ];
    const session = new ObserverSession(
      { primeCount: 64, gridSize: 128, memoryMode: 'compact', vocabulary: deckVocabulary(deck, PRIME_SPACE) },
      100
    );
    await session.initialize();
    const teacher = new TeacherAgent(session, deck, null, 1, 0, 7);
    for (const d of deck) teacher.teach(d.word);
    // Corroborate `bird capable-of fly` and `robin is-a bird`:
    teacher.chatAnswer('A robin is a bird.');
    teacher.chatAnswer('A bird can fly.');
    teacher.chatAnswer('Can a robin fly?');
    teacher.chatAnswer("Yes, that's right.");
    // Now inject an uncorroborated single-source false classification:
    teacher.chatAnswer('A toaster is a bird.');
    const badAns = teacher.chatAnswer('Can a toaster fly?');
    expect(badAns.mode).toBe('operator');
    teacher.chatAnswer("No, that's wrong.");
    const faultyStrength = teacher.edgeStrengthOf('toaster', 'is-a', 'bird');
    const backboneStrength = teacher.edgeStrengthOf('bird', 'capable-of', 'fly');
    expect(faultyStrength).toBeLessThan(0.6);
    expect(backboneStrength).toBeGreaterThan(0.95);
    session.dispose();

    // eslint-disable-next-line no-console
    console.log(
      `[Phase 7A Surgical Blame Gate] chains=${cases.length} · isolation=${(isolationRate * 100).toFixed(1)}% (gate >= 90%)\n` +
        `  mean backbone loss: uniform=${meanUniformLoss.toFixed(4)} vs Kron=${meanSurgicalLoss.toFixed(4)} (${collateralReductionRatio.toFixed(2)}x lower, gate >= 3.0x)`
    );

    expect(isolationRate).toBeGreaterThanOrEqual(0.9);
    expect(collateralReductionRatio).toBeGreaterThanOrEqual(3.0);
  });

  test('Track 7B: Active ΔH_Kirchhoff curiosity reduces closure entropy >= 25% faster and unlocks >= 1.5x more multi-hop queries than deficit control in < 10 ms', () => {
    // Build a 500-node fragmented knowledge graph:
    //   - 10 property-rich superclass roots (`super_0 .. super_9`), each carrying 6 distinct predicates (`60` properties)
    //   - 35 unrooted sub-hubs (`family_0 .. family_34`), each having 10 subkinds (`350` species + `35` hubs = `385` nodes)
    //   - 105 isolated low-degree peripheral words (`leaf_0 .. leaf_104`) that have higher superficial encounter counts!
    // Total concepts = 10 + 35 + 350 + 105 = 500 nodes.
    const words: Array<{ word: string; definition: string }> = [];
    const baseRelations: Relation[] = [];
    const preds: RelationPredicate[] = ['has-part', 'capable-of', 'used-for', 'made-of', 'located-in', 'requires'];

    for (let s = 0; s < 10; s += 1) {
      const sup = `super_${s}`;
      words.push({ word: sup, definition: `superclass ${s}` });
      for (let p = 0; p < preds.length; p += 1) {
        baseRelations.push({
          subject: sup,
          predicate: preds[p],
          object: `trait_${s}_${p}`,
          source: 'def',
          origin: 'regex',
          sourceClasses: ['curriculum', 'definition']
        });
      }
    }

    for (let f = 0; f < 35; f += 1) {
      const fam = `family_${f}`;
      words.push({ word: fam, definition: `family ${f}` });
      for (let k = 0; k < 10; k += 1) {
        const sp = `species_${f}_${k}`;
        words.push({ word: sp, definition: `species ${f} ${k}` });
        baseRelations.push({
          subject: sp,
          predicate: 'is-a',
          object: fam,
          source: 'def',
          origin: 'regex',
          sourceClasses: ['definition']
        });
      }
    }

    for (let l = 0; l < 105; l += 1) {
      words.push({ word: `peripheral_${l}`, definition: '' });
    }
    expect(words.length).toBe(500);

    // Candidate question pool: 35 true high-leverage family->super bridges + 105 high-encounter peripheral->super questions (140 candidates).
    const candidates: Array<KirchhoffCuriosityCandidate & { encounterCount: number }> = [];
    for (let f = 0; f < 35; f += 1) {
      const sup = `super_${f % 10}`;
      candidates.push({
        subject: `family_${f}`,
        predicate: 'is-a',
        object: sup,
        question: `Is family_${f} a kind of ${sup}?`,
        encounterCount: 2 + (f % 3)
      });
    }
    for (let l = 0; l < 105; l += 1) {
      const sup = `super_${l % 10}`;
      candidates.push({
        subject: `peripheral_${l}`,
        predicate: 'is-a',
        object: sup,
        question: `Is peripheral_${l} a kind of ${sup}?`,
        // Peripheral nouns appeared more often in surface chatter, fooling frequency/deficit selection!
        encounterCount: 5 + (l % 10)
      });
    }

    // Warm up once, then measure ranking latency on the 500-node graph:
    rankKirchhoffCuriosityCandidates({ relations: baseRelations, candidates });
    // Warm V8 JIT once, then measure un-preempted best-of-7 latency across passes:
    let kirchhoffRanked = rankKirchhoffCuriosityCandidates({ relations: baseRelations, candidates });
    let rankMs = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 7; run += 1) {
      const t0 = performance.now();
      kirchhoffRanked = rankKirchhoffCuriosityCandidates({ relations: baseRelations, candidates });
      const dt = performance.now() - t0;
      if (dt < rankMs) rankMs = dt;
    }

    const BUDGET = 50;
    const kirchhoffChosen = kirchhoffRanked.slice(0, BUDGET);
    const deficitChosen = [...candidates]
      .sort((a, b) => b.encounterCount - a.encounterCount)
      .slice(0, BUDGET);

    const hBefore = kirchhoffClosureEntropy({ words, relations: baseRelations, negations: [] }).totalBits;

    const relsKirchhoff: Relation[] = [
      ...baseRelations,
      ...kirchhoffChosen.map((c) => ({
        subject: c.subject,
        predicate: c.predicate,
        object: c.object,
        source: 'curiosity',
        origin: 'conversation' as const,
        sourceClasses: ['conversation' as const]
      }))
    ];
    const relsDeficit: Relation[] = [
      ...baseRelations,
      ...deficitChosen.map((c) => ({
        subject: c.subject,
        predicate: c.predicate,
        object: c.object,
        source: 'curiosity',
        origin: 'conversation' as const,
        sourceClasses: ['conversation' as const]
      }))
    ];

    const hAfterKirchhoff = kirchhoffClosureEntropy({ words, relations: relsKirchhoff, negations: [] }).totalBits;
    const hAfterDeficit = kirchhoffClosureEntropy({ words, relations: relsDeficit, negations: [] }).totalBits;

    const deltaKirchhoff = hBefore - hAfterKirchhoff;
    const deltaDeficit = hBefore - hAfterDeficit;

    // Count total derivable `(concept, predicate, object)` multi-hop facts unlocked across all 500 concepts:
    const countDerivableFacts = (rels: readonly Relation[]): number => {
      const parents = new Map<string, string[]>();
      const ownProps = new Map<string, number>();
      for (const r of rels) {
        if (r.predicate === 'is-a') {
          const list = parents.get(r.subject) ?? [];
          list.push(r.object);
          parents.set(r.subject, list);
        } else {
          ownProps.set(r.subject, (ownProps.get(r.subject) ?? 0) + 1);
        }
      }
      let unlocked = 0;
      for (const w of words) {
        const seen = new Set<string>([w.word]);
        const q = [w.word];
        while (q.length > 0) {
          const cur = q.shift()!;
          for (const p of parents.get(cur) ?? []) {
            if (!seen.has(p)) {
              seen.add(p);
              unlocked += ownProps.get(p) ?? 0;
              q.push(p);
            }
          }
        }
      }
      return unlocked;
    };

    const baseUnlocked = countDerivableFacts(baseRelations);
    const kirchhoffUnlocked = countDerivableFacts(relsKirchhoff) - baseUnlocked;
    const deficitUnlocked = Math.max(1, countDerivableFacts(relsDeficit) - baseUnlocked);

    const entropySpeedupRatio = deltaKirchhoff / Math.max(1e-6, deltaDeficit);
    const unlockedRatio = kirchhoffUnlocked / deficitUnlocked;

    // eslint-disable-next-line no-console
    console.log(
      `[Phase 7B Kirchhoff Curiosity Gate] 500 nodes, budget=${BUDGET}, rankLatency=${rankMs.toFixed(2)} ms (gate < 10 ms):\n` +
        `  ΔH_Kirchhoff reduced: Kirchhoff=${deltaKirchhoff.toFixed(1)} bits vs Deficit=${deltaDeficit.toFixed(1)} bits (${entropySpeedupRatio.toFixed(2)}x, gate >= 1.25x)\n` +
        `  multi-hop facts unlocked: Kirchhoff=${kirchhoffUnlocked} vs Deficit=${deficitUnlocked} (${unlockedRatio.toFixed(2)}x, gate >= 1.50x)`
    );

    expect(rankMs).toBeLessThan(10);
    expect(entropySpeedupRatio).toBeGreaterThanOrEqual(1.25);
    expect(unlockedRatio).toBeGreaterThanOrEqual(1.5);
  });

  test('Track 7C: PrimorialVectorRingSSM episodic operators achieve >= 95% 1,000-turn recall & exact lag with 0% unseen distractor FP and 100% soundness', async () => {
    const rng = mulberry32(7070);
    const memory = new EpisodicMemory();

    // 25 planted target topics distributed across a 1,000-turn conversation (spanning lags ~40 to ~980,
    // well beyond MAX_EPISODIC_FACTS=64 and MAX_TOPIC_COUNTERS=256!) + 25 unseen distractor topics.
    const plantedTopics = [
      'cephalopod', 'astrolabe', 'quasar', 'magnetar', 'trilobite',
      'obsidian', 'bathysphere', 'soliton', 'gyroscope', 'cinnabar',
      'lazulite', 'perovskite', 'tokamak', 'lichen', 'bryophyte',
      'nautilus', 'sextant', 'chronometer', 'calorimeter', 'bolometer',
      'interferometer', 'zeolite', 'fullerene', 'graphene', 'phosphorene'
    ];
    const unseenDistractors = [
      'unicorn', 'dragon', 'griffin', 'chimera', 'basilisk',
      'kraken', 'leviathan', 'phoenix', 'pegasus', 'minotaur',
      'centaur', 'hydra', 'manticore', 'wyvern', 'hippogriff',
      'jackalope', 'kelpie', 'selkie', 'wendigo', 'bunyip',
      'dropbear', 'wolpertinger', 'skvader', 'amphisbaena', 'catoblepas'
    ];

    // 1,200 distinct single-mention filler words so topicCounters (cap 256) and
    // facts (cap 64) genuinely evict early turns, forcing long-range recall to
    // rely exclusively on the bounded CRT temporal ring!
    const fillerPool = Array.from({ length: 1200 }, (_, idx) => `fillerconcept${idx}`);

    const plantedTurnByTopic = new Map<string, number>();
    for (let i = 0; i < plantedTopics.length; i += 1) {
      const turnIdx = 15 + i * 38; // turns 15, 53, ..., 927 inside [0..999]
      plantedTurnByTopic.set(plantedTopics[i], turnIdx);
    }
    const topicByTurn = new Map<number, string>();
    for (const [topic, turnIdx] of plantedTurnByTopic) topicByTurn.set(turnIdx, topic);

    const TOTAL_TURNS = 1_000;
    for (let t = 0; t < TOTAL_TURNS; t += 1) {
      const planted = topicByTurn.get(t);
      if (planted !== undefined) {
        memory.observeTurn('user', `Today I am studying ${planted}.`, 1_000 + t * 1000);
      } else {
        const f1 = fillerPool[t % fillerPool.length];
        const f2 = fillerPool[(t + 500 + Math.floor(rng() * 50)) % fillerPool.length];
        memory.observeTurn('user', `Notes on ${f1} and ${f2}.`, 1_000 + t * 1000);
      }
    }

    let exactRecallHits = 0;
    let exactLagHits = 0;
    for (const topic of plantedTopics) {
      const expectedLag = TOTAL_TURNS - plantedTurnByTopic.get(topic)!;
      const ans = memory.answerEpisodicRecallQuestion(`How many turns ago did we discuss ${topic}?`, 1500);
      expect(ans).not.toBeNull();
      if (ans !== null && ans.found) {
        exactRecallHits += 1;
        if (ans.lag === expectedLag) exactLagHits += 1;
      }
    }

    let falsePositives = 0;
    for (const distractor of unseenDistractors) {
      const ans1 = memory.answerEpisodicRecallQuestion(`Have we talked about ${distractor} before?`, 1500);
      expect(ans1).not.toBeNull();
      if (ans1?.found) falsePositives += 1;
    }

    const recallAccuracy = exactRecallHits / plantedTopics.length;
    const exactLagAccuracy = exactLagHits / plantedTopics.length;
    const fpRate = falsePositives / unseenDistractors.length;

    // End-to-end verification through `TeacherAgent.chatAnswer` + `auditAnswer` soundness check:
    const deck: readonly DeckWord[] = ACTIVE_DECK.slice(0, 120).map((d) => ({ ...d }));
    const session = new ObserverSession(
      { primeCount: 64, gridSize: 128, memoryMode: 'compact', vocabulary: deckVocabulary([...deck], PRIME_SPACE) },
      100
    );
    await session.initialize();
    const teacher = new TeacherAgent(session, deck, null, 1, 0, 7);
    const store = teacher.soundnessStore();

    // Asking about an unseen topic twice NEVER self-pollutes episodic memory:
    const unseen1 = teacher.chatAnswer('Have we talked about unicorns before?');
    const unseen2 = teacher.chatAnswer('Have we talked about unicorns before?');
    expect(unseen1.mode).toBe('operator');
    if (unseen1.mode !== 'operator' || unseen2.mode !== 'operator') throw new Error('Expected operator');
    expect(unseen1.response).toBe('No, we have not talked about unicorns yet.');
    expect(unseen2.response).toBe('No, we have not talked about unicorns yet.');
    expect(auditAnswer(unseen1, store).sound).toBe(true);
    expect(auditAnswer(unseen2, store).sound).toBe(true);

    // Discussing a topic and then advancing several turns reports the exact turn lag:
    teacher.chatAnswer('I am learning astrophysics.');
    teacher.chatAnswer('What is 12 + 30?');
    teacher.chatAnswer('What is 50 - 8?');
    const lagAns = teacher.chatAnswer('How many turns ago did we discuss astrophysics?');
    expect(lagAns.mode).toBe('operator');
    if (lagAns.mode !== 'operator') throw new Error('Expected operator');
    expect(lagAns.response).toContain('3 user turns ago');
    expect(auditAnswer(lagAns, store).sound).toBe(true);

    const yesAns = teacher.chatAnswer('Have we talked about astrophysics before?');
    expect(yesAns.mode).toBe('operator');
    if (yesAns.mode !== 'operator') throw new Error('Expected operator');
    expect(yesAns.response).toContain('Yes, we have talked about astrophysics before');
    expect(yesAns.response).toContain('4 user turns ago');
    expect(auditAnswer(yesAns, store).sound).toBe(true);
    session.dispose();

    // eslint-disable-next-line no-console
    console.log(
      `[Phase 7C CRT Episodic Gate] 1,000 turns (${plantedTopics.length} targets, ${unseenDistractors.length} unseen distractors):\n` +
        `  recall=${(recallAccuracy * 100).toFixed(1)}% · exactTurnLag=${(exactLagAccuracy * 100).toFixed(1)}% (gate >= 95.0%) · unseenFP=${(fpRate * 100).toFixed(1)}% (gate === 0.0%)`
    );

    expect(fpRate).toBe(0);
    expect(recallAccuracy).toBeGreaterThanOrEqual(0.95);
    expect(exactLagAccuracy).toBeGreaterThanOrEqual(0.95);
  });
});
