/**
 * @jest-environment node
 *
 * LIVE SCIENCE PORTS & POPPERIAN CONJECTURE MODE (TASKS #97 & #103).
 *
 * Verifies that:
 *   1. `liveScienceScales` starts at `DEFINITIONAL_ONLY`, acquires `60` and
 *      `1/1000` only after `convert-time` / `convert-mass` drills induce rules,
 *      and reverts to `null` if an induced conversion rule is stopped.
 *   2. `liveScienceQuantities` reads `measured-in` edges from the live graph,
 *      and `chatAnswer` speaks `mode: 'conjecture'` (`meter: 'conjectured'`)
 *      for `conj.dim` + `check.units` (pendulum law + experimental falsifiers)
 *      and `conj.inherit` + `check.counter` (penguin counterexample refutation),
 *      all passing `auditAnswer`.
 *   3. `liveScienceMagnitudeBounds` starts empty (`NO_BOUNDS`), acquires ranges
 *      only when taught or observed (>= 3 sightings), blocks unit conversions
 *      until learned, and flags unit slips once learned.
 */
import { describe, expect, test } from '@jest/globals';
import { ObserverSession } from '../../observer/engine';
import { TeacherAgent } from '../TeacherAgent';
import { PRIME_SPACE, deckVocabulary } from '../primeSignature';
import { CONVERSATION_CUE_TOKENS } from '../conversation';
import { auditAnswer } from '../soundness';
import type { ChatAnswer } from '../agent/support';
import { runDrill } from '../technical/drill';
import { MEASUREMENT_CONCEPTS } from '../technical/measurement';
import { rational } from '../rules/rat';
import { unitFor } from './dimensions';
import type { DeckWord } from '../deck';

const textOf = (answer: ChatAnswer): string => (answer.mode === 'decline' ? '' : answer.response);

const DECK: readonly DeckWord[] = [
  { word: 'bird', definition: 'a warm-blooded animal with wings and feathers', example: 'A bird builds a nest.' },
  { word: 'robin', definition: 'a small songbird with a red breast', example: 'A robin perches on a branch.' },
  { word: 'sparrow', definition: 'a small brown bird common in towns', example: 'A sparrow hops on the ground.' },
  { word: 'crow', definition: 'a large black bird with a loud call', example: 'A crow sits in a tree.' },
  { word: 'penguin', definition: 'a flightless seabird of the southern hemisphere', example: 'A penguin swims in cold water.' },
  { word: 'birds', definition: 'plural of bird', example: 'Birds build nests in spring.' },
  { word: 'fly', definition: 'to move through the air with wings', example: 'Eagles fly high.' },
  { word: 'perch', definition: 'to rest on a branch or bar', example: 'Songbirds perch in trees.' },
  { word: 'length', definition: 'how long something is from end to end', example: 'The length is two meters.' },
  { word: 'mass', definition: 'the amount of matter in an object', example: 'The mass is five kilograms.' },
  { word: 'time', definition: 'how long something lasts', example: 'The time is ten seconds.' },
  { word: 'second', definition: 'the base unit of time', example: 'One second passed.' },
  { word: 'minute', definition: 'a unit of time', example: 'Wait one minute.' },
  { word: 'kilogram', definition: 'the base unit of mass', example: 'The bag weighs two kilograms.' },
  { word: 'gram', definition: 'a metric unit of mass', example: 'A paperclip has a mass of one gram.' },
  { word: 'meter', definition: 'the base unit of length', example: 'The table is one meter wide.' },
  { word: 'magnitude', definition: 'how large a quantity is, written as a number of units', example: 'The magnitude is 5 kilograms.' }
];

const OPTIONS = {
  primeCount: 64,
  gridSize: 128,
  memoryMode: 'compact' as const,
  smfWidth: 128,
  vocabulary: deckVocabulary([...DECK, ...CONVERSATION_CUE_TOKENS.map((w) => ({ word: w }))], PRIME_SPACE)
};

async function makeTeacher(rewriteInduction = false): Promise<TeacherAgent> {
  const session = new ObserverSession(OPTIONS, 100);
  await session.initialize();
  const teacher = new TeacherAgent(session, DECK, null, 500, 2, 7, undefined, undefined, undefined, rewriteInduction);
  for (const entry of DECK) teacher.teach(entry.word);
  return teacher;
}

describe('Port 1: liveScienceScales from induced and compiled conversion rules', () => {
  test('untrained observer knows base units only; drills unlock minute and gram; stopping a rule revokes its scale', async () => {
    const teacher = await makeTeacher(true);
    const minute = unitFor('minute')!;
    const hour = unitFor('hour')!;
    const gram = unitFor('gram')!;
    const meter = unitFor('meter')!;

    // Untrained: base unit = 1, derived units = null.
    expect(teacher.liveScienceScales().scaleOf(meter)).toEqual(rational(1));
    expect(teacher.liveScienceScales().scaleOf(minute)).toBeNull();
    expect(teacher.liveScienceScales().scaleOf(gram)).toBeNull();

    // Run the real convert-time drill on the rewrite-induction arm (×60).
    const minuteConcept = MEASUREMENT_CONCEPTS.find((c) => c.drill === 'convert-time')!;
    const timeDrill = runDrill(teacher, minuteConcept, 0);
    expect(timeDrill.verdict).toBe('rule-induced');

    expect(teacher.liveScienceScales().scaleOf(minute)).toEqual(rational(60));
    expect(teacher.liveScienceScales().scaleOf(hour)).toEqual(rational(3600));

    // Stopping the induced convert-time rule (strength weakened to floor + 2 denials)
    // revokes minute/hour scales without deleting the rule.
    const store = teacher.rewriteRuleStore();
    const inducedTimeRule = store.all().find((r) => r.name === 'conv.convert-time')!;
    expect(inducedTimeRule).toBeDefined();
    store.adjustStrength(inducedTimeRule.id, -1);
    store.recordDenial({ ruleId: inducedTimeRule.id, evidence: 'graded-wrong', at: 1 });
    store.recordDenial({ ruleId: inducedTimeRule.id, evidence: 'graded-wrong', at: 2 });
    expect(store.isStopped(inducedTimeRule.id)).toBe(true);
    expect(teacher.liveScienceScales().scaleOf(minute)).toBeNull();
  });

  test('DSL compiled conversion arm populates minute, hour, and gram scales', async () => {
    const teacher = await makeTeacher(false);
    const minuteConcept = MEASUREMENT_CONCEPTS.find((c) => c.drill === 'convert-time')!;
    const gramConcept = MEASUREMENT_CONCEPTS.find((c) => c.drill === 'convert-mass')!;
    expect(runDrill(teacher, minuteConcept, 0).verdict).toBe('rule-induced');
    expect(runDrill(teacher, gramConcept, 0).verdict).toBe('rule-induced');
    expect(teacher.liveScienceScales().scaleOf(unitFor('minute')!)).toEqual(rational(60));
    expect(teacher.liveScienceScales().scaleOf(unitFor('gram')!)).toEqual(rational(1, 1000));
  });
});

describe('Port 2 & Task 97: Popperian conjecture speech mode (conj.dim & conj.inherit)', () => {
  test('conj.dim + check.units declines when units are untaught, then proposes the pendulum law once taught', async () => {
    const teacher = await makeTeacher();

    // Before `period` and `gravity` have measured-in edges, observer honestly asks.
    const premature = teacher.chatAnswer('what could period depend on given length, mass, and gravity?');
    expect(premature.mode).toBe('ask');
    expect(textOf(premature)).toContain('measured in');

    // Teach measured-in edges conversationally.
    expect(teacher.chatAnswer('period is measured in seconds').mode).toBe('operator');
    expect(teacher.chatAnswer('length is measured in meters').mode).toBe('operator');
    expect(teacher.chatAnswer('mass is measured in kilograms').mode).toBe('operator');
    expect(teacher.chatAnswer('gravity is measured in meters per second squared').mode).toBe('operator');

    const conj = teacher.chatAnswer('what could period depend on given length, mass, and gravity?');
    expect(conj.mode).toBe('conjecture');
    if (conj.mode !== 'conjecture') throw new Error('expected conjecture mode');
    expect(conj.speech?.meter).toBe('conjectured');
    expect(conj.conjecture.generator).toBe('conj.dim');
    expect(conj.conjecture.status).toBe('supported');
    expect(conj.response).toContain('the period is proportional to the square root of length divided by gravity');
    expect(conj.response).toContain('multiplying length by 4 while holding gravity fixed');
    expect(conj.response).toContain('changing mass alone changes the period');
    expect(conj.response).toContain('check.units');
    expect(auditAnswer(conj, teacher.soundnessStore()).kind).toBe('derived');
  });

  test('conj.inherit + check.counter proposes universal claim from 3 witnesses and retires it on penguin counterexample', async () => {
    const teacher = await makeTeacher();
    teacher.chatAnswer('a robin is a bird');
    teacher.chatAnswer('a sparrow is a bird');
    teacher.chatAnswer('a crow is a bird');
    teacher.chatAnswer('a robin can perch');
    teacher.chatAnswer('a sparrow can perch');
    teacher.chatAnswer('a crow can perch');

    const openConj = teacher.chatAnswer('what can you conjecture about birds?');
    expect(openConj.mode).toBe('conjecture');
    if (openConj.mode !== 'conjecture') throw new Error('expected conjecture mode');
    expect(openConj.conjecture.claim).toBe('every bird can perch');
    expect(openConj.response).toContain('I conjecture that every bird can perch');
    expect(openConj.response).toContain('This would be wrong if I find a bird that cannot perch');
    expect(auditAnswer(openConj, teacher.soundnessStore()).kind).toBe('derived');

    // Now teach the penguin counterexample — the conjecture is retired, not deleted.
    teacher.chatAnswer('a penguin is a bird');
    teacher.chatAnswer('a penguin cannot perch');

    const refuted = teacher.chatAnswer('can every bird perch?');
    expect(refuted.mode).toBe('conjecture');
    if (refuted.mode !== 'conjecture') throw new Error('expected conjecture mode');
    expect(refuted.conjecture.status).toBe('refuted');
    expect(refuted.response).toContain('I conjectured that every bird can perch. That is wrong');
    expect(refuted.response).toContain('penguin');
    expect(teacher.conjecturesView().some((c) => c.id === refuted.conjecture.id && c.status === 'refuted')).toBe(true);
    expect(auditAnswer(refuted, teacher.soundnessStore()).kind).toBe('derived');
  });

  test('closed universal query ("Can all birds fly?") refutes via penguin even when class holds default edge and ConceptNet has plural subject noise', async () => {
    const teacher = await makeTeacher();
    // Simulate ConceptNet default `(bird, capable-of, fly)` plus plural surface noise `(birds, capable-of, fly)`.
    teacher.chatAnswer('a bird can fly');
    teacher.chatAnswer('birds can fly');
    teacher.chatAnswer('a penguin is a bird');
    teacher.chatAnswer('a penguin cannot fly');

    const ans = teacher.chatAnswer('Can all birds fly?');
    expect(ans.mode).toBe('conjecture');
    if (ans.mode !== 'conjecture') throw new Error('expected conjecture mode');
    expect(ans.conjecture.status).toBe('refuted');
    expect(ans.response).toContain('I conjectured that every bird can fly. That is wrong');
    expect(ans.response).toContain('penguin is a bird');
    expect(auditAnswer(ans, teacher.soundnessStore()).kind).toBe('derived');
  });
});

describe('Port 3: liveScienceMagnitudeBounds & check.magnitude in chat', () => {
  test('holds no opinion before teaching, catches unit slips once taught, and waits for gram scale before checking grams', async () => {
    const teacher = await makeTeacher(false);

    // Untaught: refuses to judge.
    const untaught = teacher.chatAnswer('is a human mass of 70000 kilograms plausible?');
    expect(untaught.mode).toBe('ask');
    expect(textOf(untaught)).toContain('no range for a human mass');

    // Teach magnitude bound in conversation.
    const taught = teacher.chatAnswer('A person has a mass between 1 and 300 kilograms.');
    expect(taught.mode).toBe('operator');
    expect(auditAnswer(taught, teacher.soundnessStore()).kind).toBe('derived');

    // 70,000 kg is refuted as a unit slip.
    const slip = teacher.chatAnswer('is a human mass of 70000 kilograms plausible?');
    expect(slip.mode).toBe('operator');
    expect(textOf(slip)).toMatch(/^No\b/);
    expect(textOf(slip)).toContain('unit slip');
    expect(auditAnswer(slip, teacher.soundnessStore()).kind).toBe('derived');

    // 70,000 grams cannot be checked until convert-mass is learned.
    const unscaledGrams = teacher.chatAnswer('could a human mass be 70000 grams?');
    expect(unscaledGrams.mode).toBe('ask');
    expect(textOf(unscaledGrams)).toContain('how big a gram is');

    // Run convert-mass drill -> 70,000 grams (= 70 kg) now survives!
    const gramConcept = MEASUREMENT_CONCEPTS.find((c) => c.drill === 'convert-mass')!;
    runDrill(teacher, gramConcept, 0);

    const scaledGrams = teacher.chatAnswer('could a human mass be 70000 grams?');
    expect(scaledGrams.mode).toBe('operator');
    expect(textOf(scaledGrams)).toMatch(/^Yes\b/);
    expect(auditAnswer(scaledGrams, teacher.soundnessStore()).kind).toBe('derived');
  });
});
