/**
 * `conj.inherit` + `check.counter` (docs/SCIENCE_OPERATORS.md, build order
 * step 4) — the first genuinely inductive claim, and the refuter that can
 * kill it.
 *
 * The case is the oldest one there is, and it is here because every part of
 * it is a decision this system has to get right: three flying birds are
 * enough to propose a universal, one recorded penguin is enough to destroy
 * it, and a penguin with nothing recorded about it is enough to do NEITHER —
 * silence is not evidence, and a refuter that treats a gap in the graph as a
 * counterexample kills every claim the graph is merely incomplete about.
 */
import { describe, expect, test } from '@jest/globals';
import type { Negation, Relation, RelationPredicate } from '../relations';
import { checkCounter, instancesOf } from './checkCounter';
import { conjInherit, negatedVerb, proposeInherited } from './conjInherit';
import { sayConjecture } from './conjecture';

const rel = (subject: string, predicate: RelationPredicate, object: string): Relation => ({
  subject,
  predicate,
  object,
  source: 'test',
  origin: 'authored'
});

/** robin, sparrow and crow fly; the penguin is a bird and does not. */
const BIRDS: Relation[] = [
  rel('bird', 'is-a', 'animal'),
  rel('robin', 'is-a', 'bird'),
  rel('sparrow', 'is-a', 'bird'),
  rel('crow', 'is-a', 'bird'),
  rel('penguin', 'is-a', 'bird'),
  rel('robin', 'capable-of', 'fly'),
  rel('sparrow', 'capable-of', 'fly'),
  rel('crow', 'capable-of', 'fly'),
  rel('robin', 'has-part', 'feathers'),
  rel('sparrow', 'has-part', 'feathers'),
  rel('crow', 'has-part', 'feathers'),
  rel('penguin', 'has-part', 'feathers')
];

const PENGUIN_DENIED: Negation[] = [
  { subject: 'penguin', predicate: 'capable-of', object: 'fly', evidence: 'taught: a penguin cannot fly', origin: 'taught' }
];

describe('conj.inherit proposes a universal, and says what it generalised from', () => {
  test('three flying birds are a pattern', () => {
    const proposals = conjInherit(BIRDS, [], 'bird');
    const flight = proposals.find((entry) => entry.object === 'fly');
    expect(flight).not.toBeUndefined();
    if (flight === undefined) return;
    expect(flight.claim.claim).toBe('every bird can fly');
    expect(flight.witnesses).toEqual(['crow', 'robin', 'sparrow']);
    // The penguin is a known member that does not hold the edge. That is
    // not a counterexample, and it is not hidden either.
    expect(flight.silent).toEqual(['penguin']);
    expect(flight.claim.falsifier).toBe('I find a bird that cannot fly');
  });

  test('two are not', () => {
    const thin = BIRDS.filter((relation) => !(relation.subject === 'crow' && relation.predicate === 'capable-of'));
    expect(conjInherit(thin, [], 'bird').some((entry) => entry.object === 'fly')).toBe(false);
    // …unless the bar is lowered deliberately, which is a knob, not a truth.
    expect(conjInherit(thin, [], 'bird', { minWitnesses: 2 }).some((entry) => entry.object === 'fly')).toBe(true);
  });

  test('it does not "discover" what the class already says', () => {
    const known = [...BIRDS, rel('bird', 'capable-of', 'fly')];
    expect(conjInherit(known, [], 'bird').some((entry) => entry.object === 'fly')).toBe(false);
  });

  test('and it leaves is-a alone — that is transitive closure, not induction', () => {
    const withKinds = [...BIRDS, rel('robin', 'is-a', 'animal'), rel('sparrow', 'is-a', 'animal'), rel('crow', 'is-a', 'animal')];
    expect(conjInherit(withKinds, [], 'bird').every((entry) => entry.predicate !== 'is-a')).toBe(true);
  });

  test('instances are found through the chain, not just one hop', () => {
    const deep = [...BIRDS, rel('songbird', 'is-a', 'bird'), rel('nightingale', 'is-a', 'songbird')];
    expect(instancesOf(deep, 'bird')).toContain('nightingale');
  });
});

describe('check.counter decides it', () => {
  test('one recorded penguin kills the claim, and the penguin is kept with it', () => {
    const [flight] = proposeInherited(BIRDS, PENGUIN_DENIED, 'bird').filter((entry) => entry.object === 'fly');
    expect(flight.verdict.verdict).toBe('refuted');
    expect(flight.claim.status).toBe('refuted');
    const said = sayConjecture(flight.claim);
    expect(said).toContain('I conjectured that every bird can fly');
    expect(said).toContain('penguin');
    expect(said).toContain('a penguin cannot fly');
  });

  test('a penguin with nothing recorded about it refutes nothing — and confirms nothing', () => {
    // The distinction the refuter exists for. The graph not knowing whether
    // a penguin flies is a fact about the graph.
    const [flight] = proposeInherited(BIRDS, [], 'bird').filter((entry) => entry.object === 'fly');
    expect(flight.verdict.verdict).toBe('unknown');
    expect(flight.verdict.detail).toContain('says nothing either way');
    expect(flight.claim.status).toBe('open');
  });

  test('a member the generator did not use, which holds the property, is a real test', () => {
    const verdict = checkCounter(BIRDS, [], { klass: 'bird', predicate: 'capable-of', object: 'fly', witnesses: ['robin', 'sparrow'] });
    expect(verdict.verdict).toBe('survived');
    expect(verdict.detail).toContain('crow');
  });

  test('but the generator’s own witnesses are not a test', () => {
    // A refuter that hands back the witnesses and calls it corroboration is
    // the politest way to build a machine that agrees with itself.
    const flyersOnly = BIRDS.filter((relation) => relation.subject !== 'penguin');
    const verdict = checkCounter(flyersOnly, [], {
      klass: 'bird',
      predicate: 'capable-of',
      object: 'fly',
      witnesses: ['robin', 'sparrow', 'crow']
    });
    expect(verdict.verdict).toBe('unknown');
    expect(verdict.detail).toContain('every bird I know is one I generalised from');
  });

  test('a class with no known members decides nothing', () => {
    const verdict = checkCounter(BIRDS, [], { klass: 'mineral', predicate: 'has-property', object: 'hard' });
    expect(verdict.verdict).toBe('unknown');
    expect(verdict.detail).toContain('no mineral to test');
  });
});

describe('the falsifier reads as the observation that would make it wrong', () => {
  test('each predicate negates the way English does', () => {
    expect(negatedVerb('capable-of', 'fly')).toBe('cannot');
    expect(negatedVerb('has-part', 'feathers')).toBe('does not have');
    expect(negatedVerb('has-property', 'warm')).toBe('is not');
    expect(negatedVerb('is-a', 'animal')).toBe('is not an');
    expect(negatedVerb('causes', 'rust')).toBe('does not cause');
  });
});
