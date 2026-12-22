/**
 * @jest-environment node
 *
 * PHASE 18 (WAVE 3) BREAKTHROUGH GATES:
 *   - Gate 18A: Incremental Per-Word Definition Extraction Parity & Structured Teach-Reply Passthrough
 *   - Gate 18B: Pearlian `do`-Calculus Causal & Counterfactual Intervention Engine (Single-Cut vs Redundant Parallel Paths + SQLite Persistence)
 *   - Gate 18C: Exact `rat.dq` 2-Variable Simultaneous Linear Systems & Item-Bundle Word Problems (+ Singular Refusal & Proof Verbalization)
 *   - Gate 18D: Sum-and-Difference & Multiplicative-Ratio Comparison Word Problems (+ Discrete Non-Integer Refusal)
 *   - Soundness Invariant: `audit.failures === []` (`0` unbacked, `0` dangling) across every spoken answer.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { ObserverSession } from '../observer/engine';
import { ServerSession } from '../server/ServerSession';
import { SqlitePersistenceStore } from '../server/SqlitePersistenceStore';
import { TeacherAgent } from './TeacherAgent';
import type { ChatAnswer } from './agent/support';
import type { DeckWord } from './deck';
import { deckVocabulary, PRIME_SPACE } from './primeSignature';
import { emptyAudit, tally, type SoundnessAudit } from './soundness';

const DECK: readonly DeckWord[] = [
  { word: 'animal', definition: 'a living organism that can move', example: 'A dog is an animal.' },
  { word: 'vertebrate', definition: 'an animal with a backbone', example: 'A bird is a vertebrate.' },
  { word: 'bird', definition: 'a feathered vertebrate with wings', example: 'The bird flew overhead.' },
  { word: 'penguin', definition: 'a flightless aquatic bird', example: 'A penguin swims fast.' },
  { word: 'robin', definition: 'a small songbird with a red breast', example: 'A robin sang.' },
  { word: 'rain', definition: 'water falling in drops from clouds', example: 'Rain fell all night.' },
  { word: 'water', definition: 'a clear liquid essential for life', example: 'Water flows downhill.' }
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

function askAudited(agent: TeacherAgent, audit: SoundnessAudit, prompt: string): ChatAnswer {
  const ans = agent.chatAnswer(prompt);
  tally(audit, prompt, ans, agent.soundnessStore());
  return ans;
}

describe('Phase 18 (Wave 3) Breakthrough Gates', () => {
  test('Gate 18A: incremental definition extraction preserves exact graph parity on vocabulary growth & ServerSession passes structured teaching through stale gaps', async () => {
    const agent = await createAgent();
    const initialRels = agent.relations();
    expect(initialRels.some((r) => r.subject === 'animal' && r.object === 'organism')).toBe(false);

    // Growing `'organism'` incrementally re-extracts ONLY `'animal'` (`wordsByCandidateToken.get('organism')`)
    // and now surfaces `(animal, is-a, organism)`!
    agent.growVocabulary(['organism']);
    const afterGrow = agent.relations();
    expect(afterGrow.some((r) => r.subject === 'animal' && r.predicate === 'is-a' && r.object === 'organism')).toBe(
      true
    );

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabula-p18a-'));
    const server = new ServerSession({
      dataDir: tmpDir,
      words: 12,
      conversation: false,
      tickImmediately: false,
      train: false
    });
    await server.boot();
    try {
      await server.teacher!.chatAnswer('what is meters');
      expect(server.tryTeachReply('1 kilometer is 1000 meters.')).toBeNull();
      expect(server.tryTeachReply('A penguin cannot fly.')).toBeNull();
      expect(server.tryTeachReply('Heavy rain causes river flooding.')).toBeNull();
    } finally {
      await server.shutdown();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Gate 18B: Pearlian do-calculus causal & counterfactual intervention engine distinguishes total severance from redundant parallel pathways and persists across restarts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabula-p18b-'));
    try {
      const store1 = new SqlitePersistenceStore(tmpDir);
      const agent = await createAgent(store1);
      const audit = emptyAudit();

      // 1. Teach a 2-hop causal chain + an upstream inhibitor:
      const teach1 = askAudited(
        agent,
        audit,
        'Heavy rain causes river flooding. River flooding causes bridge closure. Floodgates prevent river flooding.'
      );
      expect(teach1.mode).toBe('operator');
      if (teach1.mode !== 'decline') {
        expect(teach1.response).toContain('heavy rain -> river flooding');
        expect(teach1.response).toContain('floodgates prevents river flooding');
      }

      // 2. Multi-hop transitive causal query:
      const qTrans = askAudited(agent, audit, 'Does heavy rain cause bridge closure?');
      expect(qTrans.mode).toBe('operator');
      if (qTrans.mode !== 'decline') {
        expect(qTrans.response).toMatch(/^Yes — heavy rain causes bridge closure/);
        expect(qTrans.response).toContain('heavy rain -> river flooding -> bridge closure');
      }

      // 3. Forward consequence projection:
      const qFwd = askAudited(agent, audit, 'What happens if heavy rain occurs?');
      expect(qFwd.mode).toBe('operator');
      if (qFwd.mode !== 'decline') {
        expect(qFwd.response).toContain('river flooding');
        expect(qFwd.response).toContain('bridge closure');
      }

      // 4. Counterfactual node intervention `do(¬river flooding)` -> total severance:
      const qCfCut = askAudited(
        agent,
        audit,
        'If river flooding is prevented, will heavy rain still cause bridge closure?'
      );
      expect(qCfCut.mode).toBe('operator');
      if (qCfCut.mode !== 'decline') {
        expect(qCfCut.response).toMatch(/^No — preventing river flooding blocks every known causal path/);
      }

      // 5. Active inhibitor intervention `do(Use(floodgates))` -> total severance:
      const qInhib = askAudited(
        agent,
        audit,
        'If floodgates are used, will heavy rain cause bridge closure?'
      );
      expect(qInhib.mode).toBe('operator');
      if (qInhib.mode !== 'decline') {
        expect(qInhib.response).toMatch(
          /^No — floodgates \(which prevents river flooding\) blocks every known causal path/
        );
      }

      // 6. Upstream prevention query:
      const qHowPrev = askAudited(agent, audit, 'How can bridge closure be prevented?');
      expect(qHowPrev.mode).toBe('operator');
      if (qHowPrev.mode !== 'decline') {
        expect(qHowPrev.response).toContain('floodgates');
      }

      // 7. Teach a REDUNDANT PARALLEL CAUSAL PATH (`heavy rain -> landslides -> bridge closure`):
      const teach2 = askAudited(
        agent,
        audit,
        'Heavy rain causes landslides. Landslides cause bridge closure.'
      );
      expect(teach2.mode).toBe('operator');

      const qParallel = askAudited(
        agent,
        audit,
        'If river flooding is prevented, will heavy rain still cause bridge closure?'
      );
      expect(qParallel.mode).toBe('operator');
      if (qParallel.mode !== 'decline') {
        expect(qParallel.response).toMatch(/^Yes — although preventing river flooding severs/);
        expect(qParallel.response).toContain('heavy rain -> landslides -> bridge closure');
      }

      const qBothCut = askAudited(
        agent,
        audit,
        'If river flooding and landslides are prevented, will heavy rain still cause bridge closure?'
      );
      expect(qBothCut.mode).toBe('operator');
      if (qBothCut.mode !== 'decline') {
        expect(qBothCut.response).toMatch(/^No —/);
      }

      await agent.flush();
      store1.close();

      // 8. Verify full SQLite persistence across cold reload:
      const store2 = new SqlitePersistenceStore(tmpDir);
      const restoredAgent = await createAgent(store2);
      await restoredAgent.restoreFromPersistence();
      const postReload = askAudited(
        restoredAgent,
        audit,
        'If river flooding is prevented, will heavy rain still cause bridge closure?'
      );
      expect(postReload.mode).toBe('operator');
      if (postReload.mode !== 'decline') {
        expect(postReload.response).toContain('heavy rain -> landslides -> bridge closure');
      }
      store2.close();

      expect(audit.failures).toEqual([]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Gate 18C: exact rat.dq 2-variable simultaneous linear systems & bundle word problems with proof trace and singular refusal', async () => {
    const agent = await createAgent();
    const audit = emptyAudit();

    const symX = askAudited(agent, audit, 'If 2x + 3y = 19 and 4x - y = 3, what is x?');
    expect(symX.mode).toBe('operator');
    if (symX.mode !== 'decline') expect(symX.response).toBe('The answer is 2.');

    const symY = askAudited(agent, audit, 'If 2x + 3y = 19 and 4x - y = 3, what is y?');
    expect(symY.mode).toBe('operator');
    if (symY.mode !== 'decline') expect(symY.response).toBe('The answer is 5.');

    const apple1 = askAudited(
      agent,
      audit,
      '3 apples and 2 bananas cost 13 dollars. 2 apples and 3 bananas cost 12 dollars. How much does 1 apple cost?'
    );
    expect(apple1.mode).toBe('operator');
    if (apple1.mode !== 'decline') expect(apple1.response).toBe('The answer is 3.');

    const proof = askAudited(agent, audit, 'How did you get that?');
    expect(proof.mode).toBe('operator');
    if (proof.mode !== 'decline') {
      expect(proof.response).toContain('rat.dq');
    }

    const combo = askAudited(
      agent,
      audit,
      '3 apples and 2 bananas cost 13 dollars. 2 apples and 3 bananas cost 12 dollars. How much do 4 apples and 1 banana cost?'
    );
    expect(combo.mode).toBe('operator');
    if (combo.mode !== 'decline') expect(combo.response).toBe('The answer is 14.');

    const crates = askAudited(
      agent,
      audit,
      '4 crates and 3 boxes weigh 38 kilograms. 2 crates and 5 boxes weigh 33 kilograms. How much does 1 crate weigh?'
    );
    expect(crates.mode).toBe('operator');
    if (crates.mode !== 'decline') expect(crates.response).toBe('The answer is 6.5.');

    const singular = askAudited(
      agent,
      audit,
      '2 apples and 4 bananas cost 10 dollars. 1 apple and 2 bananas cost 5 dollars. How much does 1 apple cost?'
    );
    expect(singular.mode).toBe('ask');

    expect(audit.failures).toEqual([]);
  });

  test('Gate 18D: sum-and-difference and sum-and-multiple comparison word problems with discrete non-integer refusal', async () => {
    const agent = await createAgent();
    const audit = emptyAudit();

    const alice = askAudited(
      agent,
      audit,
      'Alice and Bob have 42 marbles together. Alice has 8 more marbles than Bob. How many marbles does Alice have?'
    );
    expect(alice.mode).toBe('operator');
    if (alice.mode !== 'decline') expect(alice.response).toBe('The answer is 25.');

    const bob = askAudited(
      agent,
      audit,
      'Alice and Bob have 42 marbles together. Alice has 8 more marbles than Bob. How many marbles does Bob have?'
    );
    expect(bob.mode).toBe('operator');
    if (bob.mode !== 'decline') expect(bob.response).toBe('The answer is 17.');

    const jacket = askAudited(
      agent,
      audit,
      'A jacket and a shirt cost 120 dollars together. The jacket costs 3 times as much as the shirt. How much does the jacket cost?'
    );
    expect(jacket.mode).toBe('operator');
    if (jacket.mode !== 'decline') expect(jacket.response).toBe('The answer is 90.');

    const badMarbles = askAudited(
      agent,
      audit,
      'Alice and Bob have 42 marbles together. Alice has 9 more marbles than Bob. How many marbles does Alice have?'
    );
    expect(badMarbles.mode).toBe('ask');

    expect(audit.failures).toEqual([]);
  });
});
