/**
 * @jest-environment node
 *
 * CONVERSATIONAL LEARNING, WORLD-FEEDBACK & ANALOGY GUESSES (TASKS #44–47).
 *
 * Pins the four conversational learning invariants in standard unit CI:
 *   1. One-shot declarative ingestion grows vocabulary for novel single-word
 *      subjects and participates immediately in multi-hop inheritance.
 *   2. Contradicting `is-a` or previously denied claims are questioned (`ask`
 *      + `relation-conflict` belief) instead of silently overwritten.
 *   3. Corrections ("no, ...", "that's wrong") and confirmations ("yes, that's
 *      right") grade the prior turn's provenance as world feedback.
 *   4. Shared-edge analogy speaks ONLY as a labeled guess (`meter: 'guessed'`)
 *      asking for confirmation, never fires on `is-a`, promotes to a
 *      corroborated edge on confirmation, and records a negation on rejection.
 */
import { describe, expect, test } from '@jest/globals';
import { ObserverSession } from '../observer/engine';
import { TeacherAgent } from './TeacherAgent';
import { PRIME_SPACE, deckVocabulary } from './primeSignature';
import { CONVERSATION_CUE_TOKENS } from './conversation';
import { auditAnswer } from './soundness';
import type { ChatAnswer } from './agent/support';
import type { DeckWord } from './deck';

const textOf = (answer: ChatAnswer): string => (answer.mode === 'decline' ? '' : answer.response);

const DECK: readonly DeckWord[] = [
  { word: 'cow', definition: 'a large farm animal kept for its milk', example: 'A cow eats grass.' },
  { word: 'goat', definition: 'a horned farm mammal kept for milk', example: 'A goat climbs rocks.' },
  { word: 'tail', definition: 'the part at the back end of an animal body', example: 'A dog wags its tail.' },
  { word: 'horn', definition: 'a hard pointed growth on the head of cattle', example: 'A bull has horns.' },
  { word: 'hoof', definition: 'the hard horny foot of an ungulate mammal', example: 'A horse has hooves.' },
  { word: 'farm', definition: 'land and buildings where crops are grown and animals are kept', example: 'A farm has cows.' },
  { word: 'animal', definition: 'a living creature that is not a plant', example: 'A dog is an animal.' },
  { word: 'climb', definition: 'to move up a steep surface', example: 'Goats climb hills.' },
  { word: 'graze', definition: 'to feed on growing grass in a field', example: 'Cattle graze in pastures.' },
  { word: 'mammal', definition: 'an animal that feeds its young with milk', example: 'A whale is a mammal.' },
  { word: 'bird', definition: 'a creature with wings and feathers that can fly', example: 'A bird can fly.' },
  { word: 'fish', definition: 'an animal that lives in water and breathes through gills', example: 'A fish can swim.' }
];

const OPTIONS = {
  primeCount: 64,
  gridSize: 128,
  memoryMode: 'compact' as const,
  smfWidth: 128,
  vocabulary: deckVocabulary([...DECK, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))], PRIME_SPACE)
};

async function makeTeacher(): Promise<TeacherAgent> {
  const session = new ObserverSession(OPTIONS, 100);
  await session.initialize();
  const teacher = new TeacherAgent(session, DECK, null, 500, 2, 7);
  for (const entry of DECK) teacher.teach(entry.word);
  teacher.readFrom('A cow is a mammal. A cow has a tail. A cow has a hoof. A cow has a horn. A cow lives on a farm.', 'curriculum');
  return teacher;
}

describe('conversational learning, contradiction checks, and analogy guesses', () => {
  test('one-shot declarative grows vocabulary, inherits edges, and questions contradictions', async () => {
    const teacher = await makeTeacher();
    expect(teacher.knowsWord('zebu')).toBe(false);

    const told = teacher.chatAnswer('a zebu is a cow');
    expect(told.mode).toBe('operator');
    expect(textOf(told)).toContain('zebu is a cow');
    expect(teacher.knowsWord('zebu')).toBe(true);
    expect(auditAnswer(told, teacher.soundnessStore()).kind).toBe('derived');

    const part = teacher.chatAnswer('does a zebu have a tail');
    expect(part.mode).toBe('operator');
    expect(textOf(part)).toMatch(/^Yes/i);

    const where = teacher.chatAnswer('where is a zebu');
    expect(where.mode).toBe('operator');
    expect(textOf(where).toLowerCase()).toContain('farm');

    // Contradicting kind is questioned, never silently accepted.
    const conflict = teacher.chatAnswer('a zebu is a fish');
    expect(conflict.mode).toBe('ask');
    expect(textOf(conflict).toLowerCase()).toContain('already have that a zebu is a cow');
    expect(teacher.relations().some((r) => r.subject === 'zebu' && r.predicate === 'is-a' && r.object === 'fish')).toBe(false);

    // Honesty control: unsupported is-a never earns a Yes or an analogy guess.
    const control = teacher.chatAnswer('is a zebu a bird');
    expect(control.mode).toBe('ask');
    expect(control.speech?.meter).toBe('abstained');
  });

  test('negation corrections grade the prior turn wrong and override inherited claims', async () => {
    const teacher = await makeTeacher();
    const before = teacher.chatAnswer('does a cow have a tail');
    expect(textOf(before)).toMatch(/^Yes/i);

    const beforeStrength = teacher.edgeStrengthOf('cow', 'has-part', 'tail');
    const correction = teacher.chatAnswer('no, a cow does not have a tail');
    expect(correction.mode).toBe('operator');
    expect(textOf(correction).toLowerCase()).toContain('cow does not have a tail');
    expect(teacher.edgeStrengthOf('cow', 'has-part', 'tail')).toBeLessThan(beforeStrength);

    const after = teacher.chatAnswer('does a cow have a tail');
    expect(after.mode).toBe('operator');
    expect(textOf(after)).toMatch(/^No\b/i);
  });

  test('shared-edge analogy speaks as a labeled guess and promotes on confirmation or negates on rejection', async () => {
    const teacher = await makeTeacher();
    // Teach conversational facts so cow and goat share is-a + >= 2 features
    // (Jaccard >= 0.4), while cow also holds `capable-of graze` and `used-for milk`.
    teacher.chatAnswer('a cow can graze');
    teacher.chatAnswer('a goat is a mammal');
    teacher.chatAnswer('a goat has a tail');
    teacher.chatAnswer('a goat lives on a farm');

    const guess = teacher.chatAnswer('can a goat graze');
    expect(guess.mode).toBe('ask');
    expect(guess.speech?.meter).toBe('guessed');
    expect(guess.provenance.operatorId).toBe('analogy-guess');
    expect(textOf(guess)).toContain("I'd guess");
    expect(textOf(guess)).toContain('is that right?');
    expect(auditAnswer(guess, teacher.soundnessStore()).kind).toBe('abstained');

    // User confirms -> promoted to corroborated edge.
    const confirmed = teacher.chatAnswer("yes, that's right");
    expect(confirmed.mode).toBe('operator');
    expect(teacher.relations().some((r) => r.subject === 'goat' && r.predicate === 'capable-of' && r.object === 'graze')).toBe(true);

    const afterConfirm = teacher.chatAnswer('can a goat graze');
    expect(afterConfirm.mode).toBe('operator');
    expect(textOf(afterConfirm)).toMatch(/^Yes/i);

    // Another analogy guess (cow has-part horn after conversational teaching),
    // followed by bare rejection -> stored as negation.
    teacher.chatAnswer('a cow has a horn');
    const guess2 = teacher.chatAnswer('does a goat have a horn');
    expect(guess2.speech?.meter).toBe('guessed');

    const rejected = teacher.chatAnswer("no, that's wrong");
    expect(rejected.mode).toBe('operator');

    const afterReject = teacher.chatAnswer('does a goat have a horn');
    expect(afterReject.mode).toBe('operator');
    expect(textOf(afterReject)).toMatch(/^No\b/i);
  });
});
