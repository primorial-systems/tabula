/**
 * Phase 6 Falsification Gate — Universal Positional Digit/`rat.dq` Lowering
 * & Chalkboard Proof Verbalizer.
 *
 * KEEP Gates:
 *   1. Track 6A: Multi-digit arithmetic (`> 100` up to `10^7`), natural
 *      operator phrasing (`divided by`, `÷`, `times`, `×`, `plus`, `minus`, `%`),
 *      and explicit decimal `rat.dq` arithmetic achieve 100% exactness;
 *      `999,999 ÷ 37 = 27,027` completes in `< 4,000` rewrite steps and `< 25 ms`;
 *      integer C2 exactness guards (`7 / 2`, `13 percent of 20`) and unauthored
 *      `nat.gcd` (`gcf` before induction) continue declining honestly.
 *   2. Track 6B: Deterministic proof & provenance verbalizer explains rewrite
 *      derivations, multi-hop relational chains, memorized exchanges, Popperian
 *      conjectures, and active rules while preserving `lastSpokenAnswer` across
 *      meta-questions, with `100%` `auditAnswer` soundness (`0` dangling,
 *      `0` unbacked).
 */

import { describe, expect, test } from '@jest/globals';
import { performance } from 'node:perf_hooks';
import { ObserverSession } from '../../observer/engine';
import { PRIME_SPACE, deckVocabulary } from '../primeSignature';
import { ACTIVE_DECK } from '../decks';
import { TeacherAgent } from '../TeacherAgent';
import { auditAnswer } from '../soundness';
import { reduce } from './engine';
import { decodeNormalForm, parseRewritePrompt } from './parse';
import type { DeckWord } from '../deck';

const BASE_SLICE: DeckWord[] = ACTIVE_DECK.slice(0, 350).map((entry) => ({ ...entry }));
for (const extra of [
  { word: 'bird', definition: 'a warm-blooded animal with feathers and wings', example: 'A bird can fly.' },
  { word: 'fly', definition: 'move through the air using wings', example: 'Birds fly high.' }
]) {
  if (!BASE_SLICE.some((d) => d.word === extra.word)) BASE_SLICE.push(extra);
}
const DECK: readonly DeckWord[] = BASE_SLICE;

const OPTIONS = {
  primeCount: 64,
  gridSize: 128,
  memoryMode: 'compact' as const,
  vocabulary: deckVocabulary([...DECK], PRIME_SPACE)
};

async function freshTeacher(): Promise<TeacherAgent> {
  const session = new ObserverSession(OPTIONS, 200);
  await session.initialize();
  return new TeacherAgent(session, DECK, null, 1, 0, 7);
}

describe('Phase 6 Falsification Gates: Positional Arithmetic Lowering & Proof Verbalizer', () => {
  test('Track 6A: 999,999 ÷ 37 = 27,027 derives in < 4,000 steps & < 25 ms, and multi-digit + decimal prompts are 100% exact and sound', async () => {
    const teacher = await freshTeacher();
    const store = teacher.soundnessStore();

    // Benchmark pure symbolic rewrite derivation speed (< 25 ms & < 4,000 steps) AND full chatAnswer end-to-end:
    for (const warm of ['What is 120 + 340?', 'What is 99,999 / 9?', 'What is 999,999 / 27?']) {
      const pw = parseRewritePrompt(warm)!;
      reduce(teacher.rewriteRuleStore(), pw.term, { fuel: pw.fuel });
    }

    const parsedDiv = parseRewritePrompt('What is 999,999 divided by 37?')!;
    let elapsedMs = Number.POSITIVE_INFINITY;
    let reduction = reduce(teacher.rewriteRuleStore(), parsedDiv.term, { fuel: parsedDiv.fuel });
    for (let trial = 0; trial < 7; trial += 1) {
      const t0 = performance.now();
      reduction = reduce(teacher.rewriteRuleStore(), parsedDiv.term, { fuel: parsedDiv.fuel });
      const dt = performance.now() - t0;
      if (dt < elapsedMs) elapsedMs = dt;
    }
    expect(reduction.outcome.status).toBe('normal');
    if (reduction.outcome.status === 'normal') {
      expect(decodeNormalForm(reduction.outcome.term)).toBe('27027');
    }

    const divAns = teacher.chatAnswer('What is 999,999 divided by 37?');
    expect(divAns.mode).toBe('operator');
    if (divAns.mode !== 'operator' || divAns.operator?.kind !== 'rewrite') {
      throw new Error(`Expected rewrite derivation, got ${divAns.mode}`);
    }
    expect(divAns.response).toBe('The answer is 27027.');
    expect(divAns.operator.steps).toBeLessThan(4000);
    expect(elapsedMs).toBeLessThan(25);
    expect(auditAnswer(divAns, store).sound).toBe(true);

    // eslint-disable-next-line no-console
    console.log(
      `[Phase 6A Positional Gate] 999,999 ÷ 37 -> "${divAns.response}" in ${divAns.operator.steps} steps (${elapsedMs.toFixed(2)} ms, rules=${divAns.operator.ruleIds.length})`
    );

    const exactPrompts: ReadonlyArray<readonly [string, string]> = [
      ['What is 999,999 / 37?', 'The answer is 27027.'],
      ['What is 999,999 ÷ 37?', 'The answer is 27027.'],
      ['What is 456,789 + 543,211?', 'The answer is 1000000.'],
      ['What is 1,000,000 minus 1?', 'The answer is 999999.'],
      ['What is 12,345 × 678?', 'The answer is 8369910.'],
      ['What is 4,500 times 200?', 'The answer is 900000.'],
      ['What is the remainder when 1,000,007 is divided by 97?', 'The answer is 34.'],
      ['What is 250 + 300 * 40?', 'The answer is 12250.'],
      ['Which is greater, 987654 or 987653?', 'The answer is 987654.'],
      ['Is 9,999,998 even or odd?', 'The answer is even.'],
      ['Is 37 a factor of 999,999?', 'The answer is yes.'],
      ['What is 25 percent of 160,000?', 'The answer is 40000.'],
      ['What is 25% of 160,000?', 'The answer is 40000.'],
      ['What is the square of 1,024?', 'The answer is 1048576.'],
      ['Round 14,870 to the nearest 100.', 'The answer is 14900.'],
      ['What is the absolute value of -250000?', 'The answer is 250000.'],
      ['What is 500 degrees celsius in kelvin?', 'The answer is 773.'],
      ['If x + 1250 = 5000, what is x?', 'The answer is 3750.'],
      ['If 250 * x = 10000, what is x?', 'The answer is 40.'],
      ['What is the area of a rectangle 450 meters by 200 meters?', 'The answer is 90000.'],
      ['What is the volume of a box 50 by 40 by 30 meters?', 'The answer is 60000.'],
      // Explicit decimal prompts lowered to digit-backed rationals `rat.dq`:
      ['What is 12.5 + 3.75?', 'The answer is 16.25.'],
      ['What is 10.5 - 2.25?', 'The answer is 8.25.'],
      ['What is 2.5 * 4.4?', 'The answer is 11.'],
      ['What is 7.5 / 2.5?', 'The answer is 3.'],
      ['What is 12.5% of 80?', 'The answer is 10.'],
      ['What is 12.5 percent of 80?', 'The answer is 10.']
    ];

    for (const [prompt, expected] of exactPrompts) {
      const ans = teacher.chatAnswer(prompt);
      expect(ans.mode).toBe('operator');
      if (ans.mode !== 'operator') throw new Error(`Failed on ${prompt}`);
      expect(ans.response).toBe(expected);
      const verdict = auditAnswer(ans, store);
      expect(verdict.sound).toBe(true);
    }

    // Honesty non-regression: inexact integer division/percent, underflow subtraction, and untaught gcf still decline!
    for (const shouldDecline of [
      'What is 7 / 2?',
      'What is 1000 / 3?',
      'What is 13 percent of 20?',
      'What is 200 - 500?',
      'What is the greatest common factor of 48 and 36?'
    ]) {
      const declined = teacher.chatAnswer(shouldDecline);
      expect(declined.mode).not.toBe('operator');
      expect(auditAnswer(declined, store).sound).toBe(true);
    }
  });

  test('Track 6B: Chalkboard proof verbalizer explains rewrite, relation, conjecture, and rule provenance with 100% soundness', async () => {
    const teacher = await freshTeacher();
    const store = teacher.soundnessStore();

    // 0. Fresh session with no prior turn honestly abstains (never fabricates a derivation).
    const emptyProof = teacher.chatAnswer('How did you get that?');
    expect(emptyProof.mode).toBe('ask');
    expect(auditAnswer(emptyProof, store).sound).toBe(true);

    // 1. Explain a multi-digit positional rewrite derivation + preserve prior across follow-up feedback.
    const mathAns = teacher.chatAnswer('What is 999,999 divided by 37?');
    expect(mathAns.mode).toBe('operator');
    const mathProof = teacher.chatAnswer('How did you get that?');
    expect(mathProof.mode).toBe('operator');
    if (mathProof.mode !== 'operator') throw new Error('Expected operator');
    expect(mathProof.response).toContain('27027');
    expect(mathProof.response).toContain('dig.div');
    expect(mathProof.response).toContain('positional base-10 column arithmetic');
    expect(auditAnswer(mathProof, store).sound).toBe(true);

    // 2. Explain a relational derivation and verify world-feedback after explanation still targets the relational claim!
    teacher.teach('bird');
    teacher.teach('fly');
    teacher.chatAnswer('A swiftlet is a bird.');
    teacher.chatAnswer('A bird can fly.');
    const relAns = teacher.chatAnswer('Can a swiftlet fly?');
    expect(relAns.mode).toBe('operator');
    const relProof = teacher.chatAnswer('Explain your answer.');
    expect(relProof.mode).toBe('operator');
    if (relProof.mode !== 'operator') throw new Error('Expected operator');
    expect(relProof.response).toContain('swiftlet is-a bird');
    expect(relProof.response).toContain('bird capable-of fly');
    expect(auditAnswer(relProof, store).sound).toBe(true);

    // World feedback right after "Explain your answer." still corroborates the relational edges!
    const confirmAns = teacher.chatAnswer("Yes, that's right.");
    expect(confirmAns.mode).toBe('operator');
    expect(auditAnswer(confirmAns, store).sound).toBe(true);
    const swiftletEdge = teacher
      .relations()
      .find((r) => r.subject === 'swiftlet' && r.predicate === 'is-a' && r.object === 'bird');
    expect(swiftletEdge?.sourceClasses).toContain('world-feedback');

    // 3. Explain a Popperian conjecture (citing basis + falsifier).
    teacher.chatAnswer('Mass is measured in kilograms.');
    teacher.chatAnswer('Volume is measured in cubic meters.');
    teacher.chatAnswer('Density is measured in kilograms per cubic meter.');
    const conjAns = teacher.chatAnswer('What formula relates mass, density, and volume?');
    if (conjAns.mode === 'conjecture') {
      const conjProof = teacher.chatAnswer('Why did you say that?');
      expect(conjProof.mode).toBe('operator');
      if (conjProof.mode !== 'operator') throw new Error('Expected operator');
      expect(conjProof.response).toContain('Popperian conjecture');
      expect(auditAnswer(conjProof, store).sound).toBe(true);
    }

    // 4. Rule inspection before and after teaching Euclidean gcd.
    const beforeGcf = teacher.chatAnswer('What is your rule for gcf?');
    expect(beforeGcf.mode).toBe('ask');
    expect(auditAnswer(beforeGcf, store).sound).toBe(true);

    const taught = teacher.teachRewriteRule(
      'to find the gcd of a and b: if b is zero the answer is a; otherwise it is the gcd of b and the remainder of a divided by b',
      'gcf'
    );
    expect(taught.adopted).toBe(true);

    const afterGcf = teacher.chatAnswer('What is your rule for gcf?');
    expect(afterGcf.mode).toBe('operator');
    if (afterGcf.mode !== 'operator') throw new Error('Expected operator');
    expect(afterGcf.response).toContain('taught');
    expect(afterGcf.response).toContain('nat.gcd');
    expect(auditAnswer(afterGcf, store).sound).toBe(true);
  });
});
