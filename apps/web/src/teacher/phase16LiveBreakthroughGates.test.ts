import { describe, expect, test } from '@jest/globals';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ObserverSession } from '../observer/engine';
import { PRIME_SPACE, deckVocabulary } from './primeSignature';
import { ACTIVE_DECK } from './decks';
import { TeacherAgent } from './TeacherAgent';
import { auditAnswer } from './soundness';
import { SqlitePersistenceStore } from '../server/SqlitePersistenceStore';
import { CurriculumFeeder } from '../curriculum/registry';
import { checkProblem } from '../curriculum/problems';

const DECK = ACTIVE_DECK.slice(0, 400).map((entry) => ({ ...entry }));
const SESSION_OPTIONS = {
  primeCount: 64,
  gridSize: 128,
  memoryMode: 'compact' as const,
  vocabulary: deckVocabulary([...DECK], PRIME_SPACE)
};

async function freshTeacher(store: SqlitePersistenceStore | null = null): Promise<{
  session: ObserverSession;
  teacher: TeacherAgent;
}> {
  const session = new ObserverSession(SESSION_OPTIONS, 100);
  await session.initialize();
  const teacher = new TeacherAgent(session, DECK, store, 1, 0, 7);
  for (const w of DECK.slice(0, 120)) teacher.teach(w.word);
  return { session, teacher };
}

describe('Phase 16 — Wave 1 Live Breakthrough Gates', () => {
  test('Gate 16A: Per-field incremental SQLite persistence skips unchanged 35MB relation tables on word teach + silentPractice isolates working memory', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tabula-p16a-'));
    const store = new SqlitePersistenceStore(dir);
    const { session, teacher } = await freshTeacher(store);
    try {
      // Seed relations & initial full flush:
      teacher.applyRelations(
        [
          { subject: 'robin', predicate: 'is-a', object: 'bird', source: 'test', origin: 'chaperone' },
          { subject: 'bird', predicate: 'capable-of', object: 'fly', source: 'test', origin: 'chaperone' }
        ],
        { allowUnknownSubjects: true, multiValued: true }
      );
      await teacher.flush();

      // Spy on saveLearningState vs upsertLearningState when teaching new words (invalidates relationsCache, NOT chaperoneRelations!):
      let fullSaves = 0;
      let upsertedKeys: string[][] = [];
      const origSave = store.saveLearningState.bind(store);
      const origUpsert = store.upsertLearningState.bind(store);
      store.saveLearningState = async (state) => {
        fullSaves += 1;
        return origSave(state);
      };
      store.upsertLearningState = async (changed, allKeys) => {
        upsertedKeys.push(Object.keys(changed));
        return origUpsert(changed, allKeys);
      };

      // Teach 3 words (simulating an autonomous training cycle):
      for (const w of DECK.slice(120, 123)) teacher.teach(w.word);
      await teacher.flush();

      expect(fullSaves).toBe(0);
      expect(upsertedKeys.length).toBe(1);
      // Heavy static relation maps MUST NOT be re-encoded when only deck word states were taught!
      expect(upsertedKeys[0]).not.toContain('relations');
      expect(upsertedKeys[0]).not.toContain('grownWords');
      expect(upsertedKeys[0]).not.toContain('edgeConfidence');

      // Verify background SVAMP checkProblem(silentPractice) NEVER pollutes user workingMemory or lastSpokenAnswer:
      const userTurn = teacher.chatAnswer('Can a robin fly?');
      expect(userTurn.mode).toBe('operator');
      const wmBefore = teacher.chatAnswer('Why did you say that?');
      expect(wmBefore.mode).toBe('operator');

      const practice = checkProblem(teacher, {
        body: 'Rachel picked 7 apples and bought 5 more apples.',
        question: 'How many apples does Rachel have in all?',
        answer: '12'
      });
      expect(practice.verdict).toBe('correct');

      // User's prior turn provenance is still intact — NOT overwritten by Rachel's 12 apples!
      const wmAfter = teacher.chatAnswer('Why did you say that?');
      expect(wmAfter.mode).toBe('operator');
      if (wmAfter.mode !== 'decline') {
        expect(wmAfter.response.toLowerCase()).toContain('robin');
        expect(wmAfter.response.toLowerCase()).not.toContain('12');
      }

      // Verify cooperative async feeder yields cleanly:
      let yields = 0;
      const feeder = new CurriculumFeeder(teacher, []);
      const emptyStep = await feeder.stepAsync(100, async () => {
        yields += 1;
      });
      expect(emptyStep).toBeNull();
      expect(yields).toBe(0);
    } finally {
      session.dispose();
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('Gate 16B: One-shot quantitative part-count teaching, taxonomic is-a inheritance, and multi-entity compositional story math', async () => {
    const { session, teacher } = await freshTeacher();
    try {
      const sStore = teacher.soundnessStore();

      // 1. Before teaching part counts, multi-entity part word problem MUST abstain and name the missing fact (never 35 + 48 = 83!):
      const before = teacher.chatAnswer('There were 35 elephants and 48 tigers at the zoo. How many legs were there in all?');
      expect(before.mode).toBe('ask');
      if (before.mode !== 'decline') {
        expect(before.response).not.toContain('83');
        expect(before.response.toLowerCase()).toContain('how many legs an elephant has');
      }
      expect(auditAnswer(before, sStore).sound).toBe(true);

      // 2. Teach elephant & tiger part counts directly in conversation:
      const t1 = teacher.chatAnswer('An elephant has 4 legs.');
      expect(t1.mode).toBe('operator');
      expect(auditAnswer(t1, sStore).sound).toBe(true);

      const t2 = teacher.chatAnswer('Tigers have four legs.');
      expect(t2.mode).toBe('operator');
      expect(auditAnswer(t2, sStore).sound).toBe(true);

      // 3. Re-ask the exact zoo story -> 35*4 + 48*4 = 332 via positional rewrite rules!
      const zoo = teacher.chatAnswer('There were 35 elephants and 48 tigers at the zoo. How many legs were there in all?');
      expect(zoo.mode).toBe('operator');
      if (zoo.mode === 'operator' && zoo.operator !== null) {
        expect(zoo.operator.kind).toBe('rewrite');
        expect(zoo.response).toBe('The answer is 332.');
      }
      expect(auditAnswer(zoo, sStore).sound).toBe(true);

      // 4. Heterogeneous rates + subtraction ("14 cars and 9 bicycles; 2 cars left -> 14*4 + 9*2 = 74"):
      expect(teacher.chatAnswer('A car has 4 wheels.').mode).toBe('operator');
      expect(teacher.chatAnswer('A bicycle has 2 wheels.').mode).toBe('operator');
      const lot = teacher.chatAnswer('A parking lot has 14 cars and 9 bicycles. How many wheels are there in all?');
      expect(lot.mode).toBe('operator');
      if (lot.mode !== 'decline') expect(lot.response).toBe('The answer is 74.');
      expect(auditAnswer(lot, sStore).sound).toBe(true);

      // 5. Taxonomic inheritance: "An insect has 6 legs." + "A beetle is an insect." + "A spider has 8 legs."
      expect(teacher.chatAnswer('An insect has 6 legs.').mode).toBe('operator');
      expect(teacher.chatAnswer('A beetle is an insect.').mode).toBe('operator');
      expect(teacher.chatAnswer('A spider has 8 legs.').mode).toBe('operator');

      const beetleDirect = teacher.chatAnswer('How many legs does a beetle have?');
      expect(beetleDirect.mode).toBe('operator');
      if (beetleDirect.mode !== 'decline') {
        expect(beetleDirect.response).toContain('6 legs');
        expect(beetleDirect.response).toContain('via insect');
      }
      expect(auditAnswer(beetleDirect, sStore).sound).toBe(true);

      const terrarium = teacher.chatAnswer('A jar holds 7 beetles and 5 spiders. How many legs are there in all?');
      expect(terrarium.mode).toBe('operator');
      if (terrarium.mode !== 'decline') expect(terrarium.response).toBe('The answer is 82.'); // 7*6 + 5*8 = 82
      expect(auditAnswer(terrarium, sStore).sound).toBe(true);
    } finally {
      session.dispose();
    }
  });

  test('Gate 16C: Epistemic conflict confirmation ("Yes." beats memorized ESL deck) + Live Conversational Example-to-Rule Program Synthesis', async () => {
    const { session, teacher } = await freshTeacher();
    try {
      const sStore = teacher.soundnessStore();
      // Plant the notorious ESL distractor cue "yes" -> "That is a bank..."
      teacher.teachResponse({ cue: 'yes', response: 'That is a bank. The coffee shop is opposite the bank.' });
      teacher.respond('yes');

      // Seed mercury is-a poison, then teach mercury is-a metal -> triggers conflict ask:
      teacher.applyRelations(
        [
          { subject: 'poison', predicate: 'is-a', object: 'matter', source: 'seed', origin: 'chaperone' },
          { subject: 'metal', predicate: 'is-a', object: 'matter', source: 'seed', origin: 'chaperone' },
          { subject: 'mercury', predicate: 'is-a', object: 'poison', source: 'seed', origin: 'chaperone' }
        ],
        { allowUnknownSubjects: true, multiValued: true }
      );
      teacher.growVocabulary(['mercury', 'poison', 'metal']);
      teacher.teach('mercury');
      teacher.teach('poison');
      teacher.teach('metal');

      const conflict = teacher.chatAnswer('Mercury is a metal.');
      expect(conflict.mode).toBe('ask');
      if (conflict.mode !== 'decline') {
        expect(conflict.response.toLowerCase()).toContain('already have that');
      }

      // Bare "Yes." MUST confirm mercury is-a metal instead of returning "That is a bank..."!
      const confirmed = teacher.chatAnswer('Yes.');
      expect(confirmed.mode).toBe('operator');
      if (confirmed.mode !== 'decline') {
        expect(confirmed.response.toLowerCase()).toContain('mercury is a metal');
        expect(confirmed.response.toLowerCase()).not.toContain('coffee shop');
      }
      expect(auditAnswer(confirmed, sStore).sound).toBe(true);

      const verifyMetal = teacher.chatAnswer('Is mercury a metal?');
      expect(verifyMetal.mode).toBe('operator');
      if (verifyMetal.mode !== 'decline') expect(verifyMetal.response).toMatch(/^Yes/i);

      // Live Conversational Example-to-Rule Program Synthesis:
      // 1) Synthesize recursive Euclidean GCD (`nat.gcd`) from 4 natural-English examples:
      const gcdTeach = teacher.chatAnswer(
        'The gcf of 12 and 8 is 4. The gcf of 15 and 10 is 5. The gcf of 21 and 14 is 7. The gcf of 18 and 12 is 6.'
      );
      expect(gcdTeach.mode).toBe('operator');
      expect(auditAnswer(gcdTeach, sStore).sound).toBe(true);

      // Immediately compute an unseen large pair: gcd(1071, 462) = 21!
      const gcdEval = teacher.chatAnswer('What is the gcf of 1071 and 462?');
      expect(gcdEval.mode).toBe('operator');
      if (gcdEval.mode !== 'decline') expect(gcdEval.response).toBe('I think the answer is 21.');
      expect(auditAnswer(gcdEval, sStore).sound).toBe(true);

      // 2) Synthesize a brand-new user-invented operator `combine(x, y) = 2x + y` via Zipper algebraic synthesis:
      const combineTeach = teacher.chatAnswer(
        'Suppose combine(2, 3) = 7, combine(4, 5) = 13, combine(1, 6) = 8, and combine(5, 2) = 12.'
      );
      expect(combineTeach.mode).toBe('operator');
      expect(auditAnswer(combineTeach, sStore).sound).toBe(true);

      const combineEval = teacher.chatAnswer('What is combine(9, 4)?');
      expect(combineEval.mode).toBe('operator');
      if (combineEval.mode !== 'decline') expect(combineEval.response).toBe('I think the answer is 22.');
      expect(auditAnswer(combineEval, sStore).sound).toBe(true);
    } finally {
      session.dispose();
    }
  });

  test('Gate 16D: Natural-language linear algebra, extended deductive/syllogistic logic, live conj.law Kepler discovery, and zero creative factual slop', async () => {
    const { session, teacher } = await freshTeacher();
    try {
      const sStore = teacher.soundnessStore();

      // 1. Implicit-multiplication & two-sided linear equations:
      const eq1 = teacher.chatAnswer('If 4x + 9 = 45, what is x?');
      expect(eq1.mode).toBe('operator');
      if (eq1.mode !== 'decline') expect(eq1.response).toBe('The answer is 9.');
      expect(auditAnswer(eq1, sStore).sound).toBe(true);

      const eq2 = teacher.chatAnswer('Solve 5x + 3 = 2x + 24');
      expect(eq2.mode).toBe('operator');
      if (eq2.mode !== 'decline') expect(eq2.response).toBe('The answer is 7.');
      expect(auditAnswer(eq2, sStore).sound).toBe(true);

      const eqNeg = teacher.chatAnswer('Solve 2x + 10 = 4');
      expect(eqNeg.mode).toBe('operator');
      if (eqNeg.mode !== 'decline') expect(eqNeg.response).toBe('The answer is -3.');
      expect(auditAnswer(eqNeg, sStore).sound).toBe(true);

      const eqRat = teacher.chatAnswer('Solve 2x + 1 = 8');
      expect(eqRat.mode).toBe('operator');
      if (eqRat.mode !== 'decline') expect(eqRat.response).toBe('The answer is 3.5.');
      expect(auditAnswer(eqRat, sStore).sound).toBe(true);

      // 2. Natural-language propositional & syllogistic logic (no rigid ", then" required):
      const affirmCons = teacher.chatAnswer('If it rains, the ground is wet. The ground is wet. Did it rain?');
      expect(affirmCons.mode).toBe('operator');
      if (affirmCons.mode !== 'decline') {
        expect(affirmCons.response).toBe('I cannot tell — the premises do not settle it.');
      }
      expect(auditAnswer(affirmCons, sStore).sound).toBe(true);

      const modusTollens = teacher.chatAnswer('If it rains, the ground is wet. The ground is not wet. Did it rain?');
      expect(modusTollens.mode).toBe('operator');
      if (modusTollens.mode !== 'decline') expect(modusTollens.response).toBe('The answer is no.');

      const chainMp = teacher.chatAnswer(
        'If the battery dies, the sensor stops. If the sensor stops, the alarm rings. The battery dies. Does the alarm ring?'
      );
      expect(chainMp.mode).toBe('operator');
      if (chainMp.mode !== 'decline') expect(chainMp.response).toBe('The answer is yes.');

      const celarent = teacher.chatAnswer('No reptiles are mammals. All snakes are reptiles. Are any snakes mammals?');
      expect(celarent.mode).toBe('operator');
      if (celarent.mode !== 'decline') expect(celarent.response).toBe('The answer is no.');

      // 3. Live `conj.law` empirical Kepler 3rd-law discovery (`T^2 ∝ a^3`) vs noisy random firewall refusal:
      const kepler = teacher.chatAnswer(
        'What law relates distance and period for (1, 1), (4, 8), (9, 27), (16, 64)?'
      );
      expect(kepler.mode).toBe('conjecture');
      if (kepler.mode !== 'decline') {
        expect(kepler.response.toLowerCase()).toContain('period squared is proportional to distance cubed');
      }
      expect(auditAnswer(kepler, sStore).sound).toBe(true);

      const noiseRefusal = teacher.chatAnswer(
        'What law fits distance and period within 5% error: (1, 3.1), (2, 19.4), (3, 7.2), (4, 41.8)?'
      );
      expect(noiseRefusal.mode).toBe('ask');

      // 4. Closed third-person polar question on untaught capability NEVER falls through to Markov creative slop:
      const boulder = teacher.chatAnswer('Can a granite boulder photosynthesize?');
      expect(boulder.mode).toBe('ask');
    } finally {
      session.dispose();
    }
  });

  test('Gate 16E: Standalone Kirchhoff/Hasse-LCA "Why...?" and "How are X and Y related?" store-entailed explanations', async () => {
    const { session, teacher } = await freshTeacher();
    try {
      const sStore = teacher.soundnessStore();
      teacher.growVocabulary(['eagle', 'penguin', 'bird', 'animal']);
      for (const w of ['eagle', 'penguin', 'bird', 'animal']) teacher.teach(w);
      teacher.applyRelations(
        [
          { subject: 'eagle', predicate: 'is-a', object: 'bird', source: 'seed', origin: 'chaperone' },
          { subject: 'penguin', predicate: 'is-a', object: 'bird', source: 'seed', origin: 'chaperone' },
          { subject: 'bird', predicate: 'is-a', object: 'animal', source: 'seed', origin: 'chaperone' },
          { subject: 'bird', predicate: 'capable-of', object: 'fly', source: 'seed', origin: 'chaperone' }
        ],
        { allowUnknownSubjects: true, multiValued: true }
      );
      teacher.chatAnswer('A penguin cannot fly.');

      const whyEagle = teacher.chatAnswer('Why can an eagle fly?');
      expect(whyEagle.mode).toBe('operator');
      if (whyEagle.mode !== 'decline') {
        expect(whyEagle.response).toContain('an eagle is a bird, and a bird can fly');
      }
      expect(auditAnswer(whyEagle, sStore).sound).toBe(true);

      const whyNotPenguin = teacher.chatAnswer("Why can't a penguin fly?");
      expect(whyNotPenguin.mode).toBe('operator');
      if (whyNotPenguin.mode !== 'decline') {
        expect(whyNotPenguin.response.toLowerCase()).toContain('overrides the general bird default');
      }
      expect(auditAnswer(whyNotPenguin, sStore).sound).toBe(true);

      const howRelated = teacher.chatAnswer('How are an eagle and a penguin related?');
      expect(howRelated.mode).toBe('operator');
      if (howRelated.mode !== 'decline') {
        expect(howRelated.response.toLowerCase()).toContain('both an eagle and a penguin are kinds of bird');
      }
      expect(auditAnswer(howRelated, sStore).sound).toBe(true);
    } finally {
      session.dispose();
    }
  });
});
