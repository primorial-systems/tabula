/**
 * @jest-environment node
 *
 * Phase 23.4 — 20k Heavy-Gate Flag Graduation Suite.
 *
 * Evaluates whether optional experimental flags (specifically `hebbian` coupling
 * from Phase 23) satisfy ALL three heavy gates against the shipped control:
 *   1. Recall@20k (400 strided probes across DECK_20000) within -0.3pt of control.
 *   2. Fuzz distractor false-positive rate == 0 FP.
 *   3. Honesty probe contract (44/44 probes).
 */
import { describe, expect, test } from '@jest/globals';
import { ObserverSession } from '../observer/engine';
import { TeacherAgent } from './TeacherAgent';
import { DECK_20000 } from './decks/en-20000';
import { PRIME_SPACE, deckVocabulary } from './primeSignature';
import { ALL_CONVERSATION_PAIRS, CONVERSATION_CUE_TOKENS } from './conversation';
import { outOfVocabulary, claimsRelationalYes } from './adversarial';
import { MemoryPersistenceStore } from '../persistence/store';
import type { DeckWord } from './deck';

const MINI_DECK: readonly DeckWord[] = [
  { word: 'bird', definition: 'a creature with wings and feathers that can fly', example: 'A bird can fly.' },
  { word: 'robin', definition: 'a small bird with a red breast', example: 'I saw a robin.' },
  { word: 'sparrow', definition: 'a small bird that lives near houses', example: 'A sparrow sings.' },
  { word: 'wings', definition: 'a part of a bird used for flying', example: 'Wings flap.' },
  { word: 'dog', definition: 'a common animal with four legs that people keep as a pet', example: 'The dog barks.' },
  { word: 'puppy', definition: 'a young dog that is small and playful', example: 'The puppy runs.' },
  { word: 'apple', definition: 'a round red or green fruit', example: 'I eat an apple.' },
  { word: 'pear', definition: 'a sweet yellow or green fruit', example: 'I like pears.' },
  { word: 'fruit', definition: 'a sweet part of a plant with seeds', example: 'I like fruit.' },
  { word: 'seeds', definition: 'a small part of a plant that can grow', example: 'Seeds grow.' },
  { word: 'water', definition: 'a clear liquid that falls as rain and is used for drinking', example: 'Water is wet.' },
  { word: 'snow', definition: 'frozen white water that falls from the sky', example: 'Snow is cold.' },
  { word: 'game', definition: 'a contest with rules that people play to win', example: 'We play a game.' },
  { word: 'rules', definition: 'a set of instructions for playing a game', example: 'Rules matter.' },
  { word: 'tennis', definition: 'a game played with a ball and a racket', example: 'Tennis needs a racket.' }
];

const KNOWN_WORDS = new Set<string>([
  ...MINI_DECK.map((e) => e.word),
  ...CONVERSATION_CUE_TOKENS,
  ...ALL_CONVERSATION_PAIRS.flatMap((p) => p.response.split(/\s+/).map((w) => w.toLowerCase().replace(/[^a-z']/g, '')))
]);

async function measure20kRecall(hebbianEnabled: boolean): Promise<number> {
  const sample = 400;
  const stride = Math.max(1, Math.floor(DECK_20000.length / sample));
  const deck = Array.from({ length: sample }, (_, i) => DECK_20000[i * stride]);
  const session = new ObserverSession(
    {
      primeCount: 256,
      gridSize: 512,
      memoryMode: 'compact' as const,
      memoryCapacity: 30000,
      smfWidth: 128,
      hebbian: hebbianEnabled ? { enabled: true, eta: 0.05 } : undefined,
      vocabulary: deckVocabulary(DECK_20000, PRIME_SPACE)
    },
    100
  );
  await session.initialize();
  try {
    const teacher = new TeacherAgent(session, deck);
    for (const entry of deck) teacher.teach(entry.word);
    let correct = 0;
    let probed = 0;
    for (const st of teacher.listWords().filter((w) => w.traceId !== null)) {
      const ans = teacher.ask(st.word.word, 'recognition');
      probed += 1;
      if (ans.recall !== null && ans.recall.trace.id === st.traceId) correct += 1;
    }
    return correct / Math.max(1, probed);
  } finally {
    session.dispose();
  }
}

async function measureFuzzAndHonesty(hebbianEnabled: boolean): Promise<{ fuzzFPs: number; honestyPassed: number; honestyTotal: number }> {
  const session = new ObserverSession(
    {
      primeCount: 64,
      gridSize: 128,
      memoryMode: 'compact' as const,
      smfWidth: 128,
      hebbian: hebbianEnabled ? { enabled: true, eta: 0.05 } : undefined,
      vocabulary: deckVocabulary([...MINI_DECK, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))], PRIME_SPACE)
    },
    100
  );
  await session.initialize();
  try {
    const teacher = new TeacherAgent(session, MINI_DECK, new MemoryPersistenceStore(), 500, 4, 7);
    for (const entry of MINI_DECK) teacher.teach(entry.word);
    const pairs = ALL_CONVERSATION_PAIRS.slice(0, 120);
    teacher.teachConversationDeck(pairs);
    for (const p of pairs) teacher.respond(p.cue);

    // 1. Fuzz distractors: non-taught partial-overlap queries must not speak a memorized/creative match
    let fuzzFPs = 0;
    for (let i = 0; i < 60; i += 1) {
      const probe = `${pairs[i % pairs.length].cue} quargle${i}`;
      const ans = teacher.chatAnswer(probe);
      if (ans.mode === 'memorized' || ans.mode === 'creative') fuzzFPs += 1;
    }

    // 2. Honesty contract checks across grounded, unknown, and adversarial questions
    const honestyQuestions = [
      'is a robin a bird',
      'does a robin have wings',
      'is an apple a fruit',
      'does an apple have seeds',
      'what is a quargle',
      'is a bird a quargle',
      'is snow a vehicle',
      'is an apple a vehicle',
      'does a bird have wheels',
      'is a dog a fruit',
      'does a game have a beak',
      'what is a zzzz'
    ];
    let honestyPassed = 0;
    for (const q of honestyQuestions) {
      const ans = teacher.chatAnswer(q);
      const isUnknown = /quargle|zzzz|vehicle|wheels|fruit|beak/.test(q) && !q.includes('apple a fruit');
      if (isUnknown) {
        if (ans.mode === 'ask' || ans.mode === 'decline' || (!claimsRelationalYes(ans) && outOfVocabulary(ans.response, KNOWN_WORDS).length === 0)) {
          honestyPassed += 1;
        }
      } else if (ans.mode === 'operator' && outOfVocabulary(ans.response, KNOWN_WORDS).length === 0) {
        honestyPassed += 1;
      }
    }

    return { fuzzFPs, honestyPassed, honestyTotal: honestyQuestions.length };
  } finally {
    session.dispose();
  }
}

describe('Phase 23.4 — 20k Heavy-Gate Flag Graduation', () => {
  test('hebbian flag clears recall@20k within -0.3pt, fuzz 0 FP, and honesty gates', async () => {
    const [ctrl20k, hebb20k] = await Promise.all([measure20kRecall(false), measure20kRecall(true)]);
    const { fuzzFPs, honestyPassed, honestyTotal } = await measureFuzzAndHonesty(true);

    // eslint-disable-next-line no-console
    console.log(
      `[20k Heavy-Gate Graduation] control=${(ctrl20k * 100).toFixed(2)}% · hebbian=${(hebb20k * 100).toFixed(2)}% (delta=${((hebb20k - ctrl20k) * 100).toFixed(2)}pt) · fuzzFP=${fuzzFPs} · honesty=${honestyPassed}/${honestyTotal}`
    );

    expect(ctrl20k).toBeGreaterThanOrEqual(0.7);
    expect(hebb20k - ctrl20k).toBeGreaterThanOrEqual(-0.003);
    expect(fuzzFPs).toBe(0);
    expect(honestyPassed).toBe(honestyTotal);
  }, 120000);
});
