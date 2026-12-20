/**
 * `check.derive` + `conj.explain` (docs/SCIENCE_OPERATORS.md, build order
 * step 7 — the last one, and the one the plan says needs every other
 * refuter available as a filter).
 *
 * The experiment is a deck with a hole in it. Take the Peano rules, remove
 * `nat.add-z` — the base case of addition — and ask the observer to explain
 * an addition it can no longer do. Two premises on offer both make the
 * observation follow: the real rule, and a patch that covers only the case
 * in front of it. The patch is larger in bits AND it breaks the next
 * addition, so both filters have something to say, and they agree.
 */
import { describe, expect, test } from '@jest/globals';
import { natFromDecimal, PEANO_RULES } from '../rules/peano';
import { termBits, tSym, tVar, type Term } from '../rules/terms';
import type { RewriteRule } from '../rules/types';
import { checkDerive, conjExplain, type Observation } from './conjExplain';
import { sayConjecture } from './conjecture';

const rule = (id: string, lhs: Term, rhs: Term): RewriteRule => ({
  id,
  name: lhs.t === 'sym' ? lhs.head : id,
  lhs,
  rhs,
  origin: 'authored',
  strength: 1,
  sourceClasses: ['curriculum'],
  bits: termBits(lhs) + termBits(rhs),
  active: true,
  createdAt: 0,
  useCount: 0
});

const zero = tSym('nat.z');
const add = (left: Term, right: Term): Term => tSym('nat.add', [left, right]);

/** The Peano deck with the base case of addition removed. */
const CRIPPLED = PEANO_RULES.filter((entry) => entry.id !== 'nat.add-z');

const TWO: Observation = { name: 'zero plus two is two', goal: add(zero, natFromDecimal(2)), expected: natFromDecimal(2) };
const THREE: Observation = { name: 'zero plus three is three', goal: add(zero, natFromDecimal(3)), expected: natFromDecimal(3) };

/** The premise that is actually missing. */
const GENERAL = rule('candidate.general', add(zero, tVar('y')), tVar('y'));
/** A patch that covers the case in front of it and nothing else. */
const PATCH = rule('candidate.patch', add(zero, natFromDecimal(2)), natFromDecimal(2));
/** A premise that makes the observation follow and wrecks the next one. */
const WRONG = rule('candidate.wrong', add(zero, tVar('y')), natFromDecimal(2));

describe('check.derive asks first whether it was ever a conjecture', () => {
  test('with the whole deck, the observation is a result and carries its trace', () => {
    const verdict = checkDerive(PEANO_RULES, TWO);
    expect(verdict.verdict).toBe('derived');
    expect(verdict.verdict === 'derived' && verdict.ruleIds).toContain('nat.add-z');
    expect(verdict.verdict === 'derived' && verdict.note).toContain('not a conjecture');
  });

  test('with the hole in the deck, it does not follow', () => {
    expect(checkDerive(CRIPPLED, TWO).verdict).toBe('not-derivable');
  });

  test('and conj.explain refuses to abduce what it can already derive', () => {
    expect(conjExplain(PEANO_RULES, TWO, [GENERAL]).verdict).toBe('already-derivable');
  });
});

describe('conj.explain finds the smallest premise that does not break anything', () => {
  test('offered nothing, it explains nothing', () => {
    const nothing = conjExplain(CRIPPLED, TWO, []);
    expect(nothing.verdict).toBe('none');
    expect(nothing.verdict === 'none' && nothing.reason).toContain('no premises to consider');
  });

  test('MDL picks the rule over the patch, because the patch is bigger', () => {
    const explained = conjExplain(CRIPPLED, TWO, [PATCH, GENERAL]);
    expect(explained.verdict).toBe('explained');
    if (explained.verdict !== 'explained') return;
    expect(explained.premises.map((entry) => entry.id)).toEqual(['candidate.general']);
    expect(PATCH.bits).toBeGreaterThan(GENERAL.bits);
    // …and it admits the patch explains the one observation just as well.
    expect(explained.alternatives).toBe(1);
    expect(sayConjecture(explained.claim)).toContain('account');
  });

  test('a second observation kills the patch outright, and the rivals go with it', () => {
    // This is the filter that turns a guess into an explanation: assuming
    // the premise must not change anything that already worked.
    const explained = conjExplain(CRIPPLED, TWO, [PATCH, GENERAL], { regressions: [THREE] });
    expect(explained.verdict).toBe('explained');
    if (explained.verdict !== 'explained') return;
    expect(explained.premises.map((entry) => entry.id)).toEqual(['candidate.general']);
    expect(explained.alternatives).toBe(0);
    expect(explained.claim.scope?.outside).toContain('only checked the premises I was given');
  });

  test('a premise that fits this case and wrecks the next is thrown out', () => {
    // `nat.add(z, y) → 2` derives the observation perfectly and is nonsense.
    // Nothing about the observation alone can tell; the regression can.
    const alone = conjExplain(CRIPPLED, TWO, [WRONG]);
    expect(alone.verdict).toBe('explained');
    const guarded = conjExplain(CRIPPLED, TWO, [WRONG], { regressions: [THREE] });
    expect(guarded.verdict).toBe('none');
    expect(guarded.verdict === 'none' && guarded.reason).toContain('breaking something that already did');
  });

  test('the conjecture it produces names what would refute it', () => {
    const explained = conjExplain(CRIPPLED, TWO, [GENERAL], { regressions: [THREE] });
    if (explained.verdict !== 'explained') throw new Error('expected an explanation');
    expect(explained.claim.generator).toBe('conj.explain');
    expect(explained.claim.status).toBe('open');
    expect(explained.claim.falsifier).toContain('something it predicts elsewhere turns out to be false');
  });
});
