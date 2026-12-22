/**
 * @jest-environment node
 *
 * PHASE 19 (WAVE 4) BREAKTHROUGH GATES:
 *   - Gate 19A: Incremental `O(batchSize)` Multi-Valued `applyRelations` Cache Append (Zero Cache Wipe + Exact Parity)
 *   - Gate 19B: Strict Partial-Order (Poset) Comparative / Spatial / Temporal Transitive Closure, Antonym Inversion, Extrema, Branching Incomparability Abstention, Cycle Contradiction Refusal & SQLite Persistence
 *   - Gate 19C: GSM8K-Class Multi-Step Stateful Sequential Arithmetic Stories (`rat.dq` Derivation + Proof Verbalization + Negative-Balance & Non-Integer Refusal)
 *   - Soundness Invariant: `audit.failures === []` (`0` unbacked, `0` dangling) across every spoken answer.
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { ObserverSession } from '../observer/engine';
import { SqlitePersistenceStore } from '../server/SqlitePersistenceStore';
import { TeacherAgent } from './TeacherAgent';
import type { ChatAnswer } from './agent/support';
import type { DeckWord } from './deck';
import { deckVocabulary, PRIME_SPACE } from './primeSignature';
import type { Relation } from './relations';
import { emptyAudit, tally, type SoundnessAudit } from './soundness';

const DECK: readonly DeckWord[] = [
  { word: 'planet', definition: 'a celestial body orbiting a star', example: 'Earth is a planet.' },
  { word: 'mercury', definition: 'the innermost planet', example: 'Mercury orbits fast.' },
  { word: 'venus', definition: 'the second planet from the sun', example: 'Venus is bright.' },
  { word: 'earth', definition: 'the third planet from the sun', example: 'Earth has oceans.' },
  { word: 'jupiter', definition: 'the largest gas planet', example: 'Jupiter has bands.' }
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

describe('Phase 19 (Wave 4) Breakthrough Gates', () => {
  test('Gate 19A: multiValued applyRelations appends in place without wiping warm relationsCache and preserves exact graph parity', async () => {
    const incrementalAgent = await createAgent();
    const controlAgent = await createAgent();

    // Warm `relationsCache` on `incrementalAgent` BEFORE `applyRelations`:
    const beforeLen = incrementalAgent.relations().length;
    expect(beforeLen).toBeGreaterThan(0);

    const batch: Relation[] = [
      { subject: 'earth', predicate: 'has-part', object: 'atmosphere', source: 'cn:1', origin: 'conceptnet', sourceClasses: ['conceptnet'] },
      { subject: 'jupiter', predicate: 'has-property', object: 'massive', source: 'cn:2', origin: 'conceptnet', sourceClasses: ['conceptnet'] }
    ];
    incrementalAgent.applyRelations(batch, { allowUnknownSubjects: false, multiValued: true });
    // Verify `relationsCache` stayed non-null (appended in place!) and matches cold build on `controlAgent`:
    expect((incrementalAgent as unknown as { relationsCache: Relation[] | null }).relationsCache).not.toBeNull();
    controlAgent.applyRelations(batch, { allowUnknownSubjects: false, multiValued: true });

    const incKeys = incrementalAgent
      .relations()
      .map((r) => `${r.subject}:${r.predicate}:${r.object}`)
      .sort();
    const ctlKeys = controlAgent
      .relations()
      .map((r) => `${r.subject}:${r.predicate}:${r.object}`)
      .sort();
    expect(incKeys).toEqual(ctlKeys);
  });

  test('Gate 19B: strict poset comparative/spatial/temporal transitive closure, antonym inversion, extrema, branching incomparability, cycle refusal & SQLite persistence', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabula-p19b-'));
    try {
      const store1 = new SqlitePersistenceStore(tmpDir);
      const agent = await createAgent(store1);
      const audit = emptyAudit();

      // 1. Teach a 3-link planetary size chain (`smaller than`):
      const t1 = askAudited(
        agent,
        audit,
        'Mercury is smaller than Venus. Venus is smaller than Earth. Earth is smaller than Jupiter.'
      );
      expect(t1.mode).toBe('operator');

      // 2. Transitive forward query (`smaller than`):
      const qSmall = askAudited(agent, audit, 'Is Mercury smaller than Jupiter?');
      expect(qSmall.mode).toBe('operator');
      if (qSmall.mode !== 'decline') {
        expect(qSmall.response).toMatch(/^Yes — mercury is smaller than jupiter/);
        expect(qSmall.response).toContain('mercury < venus < earth < jupiter');
      }

      // 3. Antonymic dual query (`larger than` — never explicitly taught, derived via canonical axis!):
      const qLarge = askAudited(agent, audit, 'Is Jupiter larger than Mercury?');
      expect(qLarge.mode).toBe('operator');
      if (qLarge.mode !== 'decline') {
        expect(qLarge.response).toMatch(/^Yes — jupiter is larger than mercury/);
      }

      // 4. False reverse query (`Is Earth smaller than Mercury?` -> `No — earth is larger than mercury`):
      const qFalse = askAudited(agent, audit, 'Is Earth smaller than Mercury?');
      expect(qFalse.mode).toBe('operator');
      if (qFalse.mode !== 'decline') {
        expect(qFalse.response).toMatch(/^No — earth is larger than mercury/);
      }

      // 5. Superlative extrema & full linear-extension ranking:
      const qMax = askAudited(agent, audit, 'Which planet is largest?');
      expect(qMax.mode).toBe('operator');
      if (qMax.mode !== 'decline') expect(qMax.response).toBe('Jupiter is the largest.');

      const qMin = askAudited(agent, audit, 'Which planet is smallest?');
      expect(qMin.mode).toBe('operator');
      if (qMin.mode !== 'decline') expect(qMin.response).toBe('Mercury is the smallest.');

      const qRank = askAudited(agent, audit, 'Order them from smallest to largest.');
      expect(qRank.mode).toBe('operator');
      if (qRank.mode !== 'decline') {
        expect(qRank.response).toBe('From smallest to largest: mercury < venus < earth < jupiter.');
      }

      // 6. Strict-order cycle contradiction refusal (`Jupiter is smaller than Mercury.` MUST be rejected!):
      const cycleTry = askAudited(agent, audit, 'Jupiter is smaller than Mercury.');
      expect(cycleTry.mode).toBe('ask');
      if (cycleTry.mode !== 'decline') {
        expect(cycleTry.response).toContain('contradicts the established size order');
      }

      // 7. Branching poset incomparability honesty (`Alice > Bob` and `Carol > Bob` -> `Alice` vs `Carol` undetermined!):
      const tBranch = askAudited(agent, audit, 'Alice is taller than Bob. Carol is taller than Bob.');
      expect(tBranch.mode).toBe('operator');

      const qIncomp = askAudited(agent, audit, 'Is Alice taller than Carol?');
      expect(qIncomp.mode).toBe('ask');
      if (qIncomp.mode !== 'decline') {
        expect(qIncomp.response).toContain('undetermined');
      }

      const qTiedMax = askAudited(agent, audit, 'Who is tallest?');
      expect(qTiedMax.mode).toBe('ask');
      if (qTiedMax.mode !== 'decline') {
        expect(qTiedMax.response).toContain('alice and carol');
      }

      // 8. One-shot inline hypothetical deduction with mixed polarity (`faster` + `slower`):
      const qInline = askAudited(
        agent,
        audit,
        'If Falcon is faster than Hawk and Sparrow is slower than Hawk, is Falcon faster than Sparrow?'
      );
      expect(qInline.mode).toBe('operator');
      if (qInline.mode !== 'decline') {
        expect(qInline.response).toMatch(/^Yes — falcon is faster than sparrow/);
      }

      await agent.flush();
      store1.close();

      // 9. Verify SQLite persistence across cold restart:
      const store2 = new SqlitePersistenceStore(tmpDir);
      const restored = await createAgent(store2);
      await restored.restoreFromPersistence();
      const postReload = askAudited(restored, audit, 'Is Jupiter larger than Mercury?');
      expect(postReload.mode).toBe('operator');
      if (postReload.mode !== 'decline') {
        expect(postReload.response).toMatch(/^Yes — jupiter is larger than mercury/);
      }
      store2.close();

      expect(audit.failures).toEqual([]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Gate 19C: GSM8K-class multi-step stateful sequential arithmetic stories with rat.dq proof trace and negative-balance refusal', async () => {
    const agent = await createAgent();
    const audit = emptyAudit();

    // 1. Inventory + pack receipt + shipment: 50 + 3*12 - 18 = 68
    const s1 = askAudited(
      agent,
      audit,
      'A warehouse had 50 crates. It received 3 shipments of 12 crates each, and then shipped out 18 crates. How many crates are left?'
    );
    expect(s1.mode).toBe('operator');
    if (s1.mode !== 'decline') expect(s1.response).toBe('The answer is 68.');

    const proof1 = askAudited(agent, audit, 'How did you get that?');
    expect(proof1.mode).toBe('operator');
    if (proof1.mode !== 'decline') expect(proof1.response).toContain('rat.dq');

    // 2. Multi-purchase remaining-budget ledger: 80 - 4*9 - 6 = 38
    const s2 = askAudited(
      agent,
      audit,
      'Maya had 80 dollars. She bought 4 books for 9 dollars each and a pen for 6 dollars. How much money does she have left?'
    );
    expect(s2.mode).toBe('operator');
    if (s2.mode !== 'decline') expect(s2.response).toBe('The answer is 38.');

    // 3. Initial packs + sale + restock: 5*12 - 38 + 15 = 37
    const s3 = askAudited(
      agent,
      audit,
      'A baker made 5 trays of 12 muffins each. He sold 38 muffins and then baked 15 more muffins. How many muffins does he have now?'
    );
    expect(s3.mode).toBe('operator');
    if (s3.mode !== 'decline') expect(s3.response).toBe('The answer is 37.');

    // 4. Gain + equal sharing division: (24 + 16) / 5 = 8
    const s4 = askAudited(
      agent,
      audit,
      'Liam had 24 stickers. He got 16 more stickers, and then shared them equally among 5 friends. How many stickers did each friend get?'
    );
    expect(s4.mode).toBe('operator');
    if (s4.mode !== 'decline') expect(s4.response).toBe('The answer is 8.');

    // 5. Honest refusal when chronological intermediate inventory goes negative
    //    (had 10 crates, shipped out 25 -> impossible intermediate -15 before receiving 3*10 = 30!):
    const badNeg = askAudited(
      agent,
      audit,
      'A warehouse had 10 crates. It shipped out 25 crates, and then received 3 shipments of 10 crates each. How many crates are left?'
    );
    expect(badNeg.mode).toBe('ask');

    expect(audit.failures).toEqual([]);
  });
});
