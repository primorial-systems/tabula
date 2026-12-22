/**
 * PROMPT → TERM → ANSWER — the dispatch boundary of the rewrite engine.
 *
 * Authored parsers lift the curriculum's drill prompts into terms (reusing
 * the DSL's `matchArgs` for the arithmetic families), the engine reduces
 * them with the rule decks, and the decoder turns the normal form back into
 * a spoken answer. Every prompt that does not parse returns null — the
 * engine never speaks, and the dispatch falls through untouched (the
 * byte-identical control).
 *
 * Fuel is per-family: Peano multiplication of two 2-digit operands costs
 * thousands of steps and percent crosses tens of thousands — an exhausted
 * budget is an ASK, so the cost is coverage, never honesty.
 */

import { matchArgs, type DSLValue } from '../technical/dsl';
import { natFromDecimal, natToDecimal } from './peano';
import { parseStory, type StoryWorld } from './story';
import { rational, rationalFromDecimal, ratTerm, ratToDecimal } from './rat';
import { DIG_UNDEFINED, digitsFromDecimal, digitsToDecimal } from './digits';
import { intToDecimal } from './int';
import { parseLogicDrill } from './logic';
import { tLit, tSym, type Term } from './terms';
import { RULE_DEFAULT_FUEL } from './engine';
import type { RuleStore } from './types';
import { parseSynthesizedFunctionQuery } from './conversationalSynthesis';
import { parseLinearSystem2DPrompt } from './linearSystems2D';
import { parseSequentialStoryPrompt } from './sequentialStory';

export interface ParsedRewritePrompt {
  drill: string;
  term: Term;
  /** Fuel budget override for the family (default RULE_DEFAULT_FUEL). */
  fuel: number;
}

/** Families whose Peano derivation exceeds the default budget (measured:
 *  structural duplication in mul makes exponent and percent cross 10k
 *  steps; an exhausted budget is an ASK, so the fuel is coverage, not
 *  honesty). */
const FAMILY_FUEL: Record<string, number> = {
  percent: 100_000,
  exponent: 100_000,
  // The sqrt search's lt(n, k·k) chains cost ~n steps per level (measured
  // ~11k for sqrt(400)).
  'square-root': 60_000,
  gcf: 80_000,
  lcm: 80_000
};

/** The budget for a story that came out fractional (TASKS #67). */
const STORY_RAT_FUEL = 200_000;
/** Phase 6A: positional digit / digit-backed rational derivation fuel budget. */
const POSITIONAL_FUEL = 80_000;
/** Operands above this threshold lower automatically from unary Peano `nat.*` to positional `dig.*`. */
const POSITIONAL_CUTOFF = 100;
const MAX_POSITIONAL_INT = 1_000_000_000;

const nat = (n: number): Term => natFromDecimal(n);
const dig = (n: number): Term => digitsFromDecimal(n);
const gcdTerm = (a: Term, b: Term): Term => tSym('nat.gcd', [a, b]);
const validPos = (...vals: number[]): boolean =>
  vals.every((v) => Number.isInteger(v) && v >= 0 && v <= MAX_POSITIONAL_INT);

function normalizeNumericGrouping(text: string): string {
  let current = text;
  for (;;) {
    const next = current.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
    if (next === current) return current;
    current = next;
  }
}

function termFor(drill: string, args: DSLValue[]): Term | null {
  const [a, b, c] = args.map((v) => (typeof v === 'number' ? v : NaN));
  switch (drill) {
    case 'addition':
    case 'word-problem-add':
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF) && validPos(a, b)) {
        return tSym('dig.add', [dig(a), dig(b)]);
      }
      return tSym('nat.add', [nat(a), nat(b)]);
    case 'word-problem-mul':
    case 'multiplication':
    case 'area':
    case 'force':
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF || a * b > 400) && validPos(a, b)) {
        return tSym('dig.mul', [dig(a), dig(b)]);
      }
      return tSym('nat.mul', [nat(a), nat(b)]);
    case 'subtraction':
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF) && validPos(a, b)) {
        return tSym('dig.sub', [dig(a), dig(b)]);
      }
      return tSym('nat.sub', [nat(a), nat(b)]);
    case 'division':
    case 'density':
    case 'speed':
      // REVIEW FIX (C2): the generator only asks exact quotients; a typed
      // "What is 7 / 2?" must DECLINE — nat.div / dig.div would speak the
      // truncated floor as the exact answer. b = 0 is declined by the same guard.
      if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0 || a % b !== 0) return null;
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF) && validPos(a, b)) {
        return tSym('dig.div', [dig(a), dig(b)]);
      }
      return tSym('nat.div', [nat(a), nat(b)]);
    case 'remainder':
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF) && validPos(a, b)) {
        return b === 0 ? DIG_UNDEFINED : tSym('dig.mod', [dig(a), dig(b)]);
      }
      return tSym('nat.mod', [nat(a), nat(b)]);
    case 'order-of-operations':
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF || c > POSITIONAL_CUTOFF || b * c > 400) && validPos(a, b, c)) {
        return tSym('dig.add', [dig(a), tSym('dig.mul', [dig(b), dig(c)])]);
      }
      return tSym('nat.add', [nat(a), tSym('nat.mul', [nat(b), nat(c)])]);
    case 'comparison':
      // REVIEW FIX: a tie ("Which is greater, 5 or 5?") has no answer in
      // this form — decline rather than speak one operand.
      if (a === b) return null;
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF) && validPos(a, b)) {
        return tSym('ite', [tSym('dig.lt', [dig(b), dig(a)]), tLit(String(a)), tLit(String(b))]);
      }
      return tSym('ite', [tSym('nat.gt', [nat(a), nat(b)]), tLit(String(a)), tLit(String(b))]);
    case 'parity':
      if (a > POSITIONAL_CUTOFF && validPos(a)) {
        return tSym('ite', [tSym('dig.isZero', [tSym('dig.mod', [dig(a), dig(2)])]), tLit('even'), tLit('odd')]);
      }
      return tSym('ite', [
        tSym('nat.eq', [tSym('nat.mod', [nat(a), nat(2)]), tSym('nat.z')]),
        tLit('even'),
        tLit('odd')
      ]);
    case 'factor':
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF) && validPos(a, b)) {
        if (a === 0) return DIG_UNDEFINED;
        return tSym('ite', [tSym('dig.isZero', [tSym('dig.mod', [dig(b), dig(a)])]), tLit('yes'), tLit('no')]);
      }
      return tSym('ite', [
        tSym('nat.eq', [tSym('nat.mod', [nat(b), nat(a)]), tSym('nat.z')]),
        tLit('yes'),
        tLit('no')
      ]);
    case 'percent':
      // REVIEW FIX (C2): only exact percentages derive — nat.div would
      // truncate "13 percent of 20" to 2 instead of declining.
      if (!Number.isFinite(a) || !Number.isFinite(b) || (a * b) % 100 !== 0) return null;
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF || a * b > 400) && validPos(a, b)) {
        return tSym('dig.div', [tSym('dig.mul', [dig(a), dig(b)]), dig(100)]);
      }
      return tSym('nat.div', [tSym('nat.mul', [nat(a), nat(b)]), nat(100)]);
    case 'exponent':
      return tSym('nat.pow', [nat(a), nat(b)]);
    case 'square':
      if (a > 20 && validPos(a)) {
        return tSym('dig.mul', [dig(a), dig(a)]);
      }
      return tSym('nat.mul', [nat(a), nat(a)]);
    case 'square-root':
      // REVIEW FIX (C2): the induced search derives the FLOOR root; only
      // perfect squares have an exact one. "What is the square root of
      // 50?" must decline, never speak 7 as if it were exact.
      if (!Number.isInteger(Math.sqrt(a))) return null;
      return tSym('nat.sqrt', [nat(a)]);
    case 'place-value': {
      // The digit is unique in the value (the generator draws distinct
      // digits). Position from the LEFT; the digit list is
      // least-significant-first, so the list index counts from the right.
      const digits = String(a);
      const left = digits.indexOf(String(b));
      if (left === -1) return null;
      const index = digits.length - 1 - left;
      return tSym('dig.placeVal', [digitsFromDecimal(a), natFromDecimal(index)]);
    }
    case 'rounding':
      // REVIEW FIX (M1): an odd target ("round 47 to the nearest 5") made
      // natFromDecimal(b/2) throw out of chatAnswer. The generator emits
      // 10/100 only; any even positive target would be ℕ-safe, anything
      // else declines.
      if (!Number.isFinite(b) || b <= 0 || b % 2 !== 0) return null;
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF) && validPos(a, b)) {
        return tSym('dig.mul', [
          tSym('dig.div', [tSym('dig.add', [dig(a), dig(b / 2)]), dig(b)]),
          dig(b)
        ]);
      }
      // round(a / to) * to == ((a + to/2) div to) * to — all ℕ-safe.
      return tSym('nat.mul', [
        tSym('nat.div', [tSym('nat.add', [nat(a), nat(b / 2)]), nat(b)]),
        nat(b)
      ]);
    case 'gcf':
      return gcdTerm(nat(a), nat(b));
    case 'lcm':
      return tSym('nat.div', [tSym('nat.mul', [nat(a), nat(b)]), gcdTerm(nat(a), nat(b))]);
    case 'absolute-value': {
      if (Math.abs(a) > POSITIONAL_CUTOFF && Number.isInteger(a) && Math.abs(a) <= MAX_POSITIONAL_INT) {
        return a >= 0 ? tSym('dig.nonEmpty', [dig(a)]) : tSym('int.abs', [tSym('int.neg', [dig(-a)])]);
      }
      const encoded = a >= 0 ? nat(a) : tSym('int.neg', [nat(-a)]);
      return tSym('int.abs', [encoded]);
    }
    case 'temperature': {
      if (Math.abs(a) > POSITIONAL_CUTOFF && Number.isInteger(a) && a >= -273 && a <= MAX_POSITIONAL_INT) {
        return a >= 0 ? tSym('dig.add', [dig(a), dig(273)]) : tSym('dig.sub', [dig(273), dig(-a)]);
      }
      const celsius = a >= 0 ? nat(a) : tSym('int.neg', [nat(-a)]);
      return tSym('int.add', [celsius, nat(273)]);
    }
    case 'convert-time':
    case 'convert-mass':
    case 'convert-volume':
      // R13: the family's rule head — the constant multiplier is INDUCED
      // from the drill's instances (conv.convert-time -> x * 60), never
      // authored in the parser. Until the rule is learned the prompt is
      // underivable and the observer asks.
      return tSym(`conv.${drill}`, [nat(a)]);
    case 'volume':
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF || c > POSITIONAL_CUTOFF || a * b * c > 400) && validPos(a, b, c)) {
        return tSym('dig.mul', [tSym('dig.mul', [dig(a), dig(b)]), dig(c)]);
      }
      return tSym('nat.mul', [tSym('nat.mul', [nat(a), nat(b)]), nat(c)]);
    case 'solve-x-add':
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF) && validPos(a, b)) {
        return tSym('alg.solve', [
          tSym('eq.rel', [tSym('eq.dplus', [tSym('var.x'), dig(a)]), dig(b)])
        ]);
      }
      return tSym('alg.solve', [
        tSym('eq.rel', [tSym('eq.plus', [tSym('var.x'), nat(a)]), nat(b)])
      ]);
    case 'solve-x-mul':
      // REVIEW FIX (C2): "If 3 * x = 10" has no integer solution — nat.div
      // would speak the truncated 3 as exact. Decline instead.
      if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0 || b % a !== 0) return null;
      if ((a > POSITIONAL_CUTOFF || b > POSITIONAL_CUTOFF) && validPos(a, b)) {
        return tSym('alg.solve', [
          tSym('eq.rel', [tSym('eq.dtimes', [dig(a), tSym('var.x')]), dig(b)])
        ]);
      }
      return tSym('alg.solve', [
        tSym('eq.rel', [tSym('eq.times', [nat(a), tSym('var.x')]), nat(b)])
      ]);
    default:
      return null;
  }
}

/**
 * Phase 6A: Natural arithmetic phrasing ("divided by", "÷", "times", "×",
 * "plus", "minus", "%") and explicit decimal arithmetic lowered directly to
 * digit-backed rationals (`rat.dq` / `rat.dgcd`). Preserves C2 integer
 * exactness guards on integer-only division and percentage prompts.
 */
function parseExtendedArithmeticPrompt(text: string): ParsedRewritePrompt | null {
  // 1. Explicit decimal or `%`-shorthand percentage: "What is 12.5% of 80?" or "What is 25% of 1600?"
  const pctHit = /^what is (\d+(?:\.\d+)?)\s*(%|percent) of (\d+(?:\.\d+)?)\??$/i.exec(text);
  if (pctHit !== null) {
    const rawA = pctHit[1];
    const sym = pctHit[2];
    const rawB = pctHit[3];
    const hasDecimal = rawA.includes('.') || rawB.includes('.');
    if (hasDecimal) {
      const ra = rationalFromDecimal(rawA);
      const rb = rationalFromDecimal(rawB);
      const ta = ra !== null ? ratTerm(ra) : null;
      const tb = rb !== null ? ratTerm(rb) : null;
      const t100 = ratTerm(rational(100, 1));
      if (ta !== null && tb !== null && t100 !== null) {
        return {
          drill: 'percent',
          term: tSym('rat.div', [tSym('rat.mul', [ta, tb]), t100]),
          fuel: POSITIONAL_FUEL
        };
      }
    } else if (sym === '%') {
      const a = Number(rawA);
      const b = Number(rawB);
      const term = termFor('percent', [a, b]);
      if (term !== null) return { drill: 'percent', term, fuel: POSITIONAL_FUEL };
    }
  }

  // 2. Binary arithmetic with natural English operators, Unicode symbols, or explicit decimals.
  const binHit =
    /^what is (\d+(?:\.\d+)?)\s*(\+|plus|-|minus|\*|×|times|multiplied by|\/|÷|divided by)\s*(\d+(?:\.\d+)?)\??$/i.exec(
      text
    );
  if (binHit === null) return null;
  const rawA = binHit[1];
  const op = binHit[2].toLowerCase();
  const rawB = binHit[3];
  const hasDecimal = rawA.includes('.') || rawB.includes('.');

  if (hasDecimal) {
    const ra = rationalFromDecimal(rawA);
    const rb = rationalFromDecimal(rawB);
    const ta = ra !== null ? ratTerm(ra) : null;
    const tb = rb !== null ? ratTerm(rb) : null;
    if (ta === null || tb === null) return null;
    if (op === '+' || op === 'plus') {
      return { drill: 'addition', term: tSym('rat.add', [ta, tb]), fuel: POSITIONAL_FUEL };
    }
    if (op === '-' || op === 'minus') {
      return { drill: 'subtraction', term: tSym('rat.sub', [ta, tb]), fuel: POSITIONAL_FUEL };
    }
    if (op === '*' || op === '×' || op === 'times' || op === 'multiplied by') {
      return { drill: 'multiplication', term: tSym('rat.mul', [ta, tb]), fuel: POSITIONAL_FUEL };
    }
    if (op === '/' || op === '÷' || op === 'divided by') {
      return { drill: 'division', term: tSym('rat.div', [ta, tb]), fuel: POSITIONAL_FUEL };
    }
    return null;
  }

  const a = Number(rawA);
  const b = Number(rawB);
  if (!validPos(a, b)) return null;
  let drill: string | null = null;
  if (op === '+' || op === 'plus') drill = 'addition';
  else if (op === '-' || op === 'minus') drill = 'subtraction';
  else if (op === '*' || op === '×' || op === 'times' || op === 'multiplied by') drill = 'multiplication';
  else if (op === '/' || op === '÷' || op === 'divided by') drill = 'division';
  if (drill === null) return null;
  const term = termFor(drill, [a, b]);
  return term === null ? null : { drill, term, fuel: POSITIONAL_FUEL };
}

/**
 * Phase 16D: Natural-language symbolic linear equations in one variable (`x`)
 * requiring an explicit `=` symbol:
 *   - "If 4x + 9 = 45, what is x?"
 *   - "Solve 4x - 7 = 29" / "4x + 9 = 45"
 *   - "If 5x + 3 = 2x + 24, what is x?" / "Solve 3x + 5 = x + 19"
 *   - "Solve 2x + 1 = 8" (exact rational 3.5) / "Solve 2x + 10 = 4" (-3)
 *
 * Strictly declines degenerate `0x = c` (`x + 3 = x + 5`) and non-linear forms.
 */
function parseLinearSide(sideRaw: string): { a: number; b: number } | null {
  const compact = sideRaw.replace(/\s+/g, '').replace(/×/g, '*');
  if (compact.length === 0 || /[^0-9x*+-]/i.test(compact)) return null;
  // Reject `x*x` or `xx` or multiple `/`
  if (/xx|x\*x/i.test(compact)) return null;
  // Tokenize into signed additive terms `[+-]?[^+-]+`
  const tokens = compact.match(/[+-]?[^+-]+/g);
  if (tokens === null || tokens.length === 0 || tokens.some((t) => t === '+' || t === '-')) return null;
  if (tokens.join('') !== compact) return null;

  let a = 0;
  let b = 0;
  for (const tok of tokens) {
    let sign = 1;
    let body = tok;
    if (body.startsWith('+')) body = body.slice(1);
    else if (body.startsWith('-')) {
      sign = -1;
      body = body.slice(1);
    }
    if (body.length === 0) return null;
    if (/^[xX]$/.test(body)) {
      a += sign;
      continue;
    }
    const coeffLeft = body.match(/^(\d+)\*?[xX]$/);
    if (coeffLeft !== null) {
      a += sign * Number(coeffLeft[1]);
      continue;
    }
    const coeffRight = body.match(/^[xX]\*(\d+)$/);
    if (coeffRight !== null) {
      a += sign * Number(coeffRight[1]);
      continue;
    }
    if (/^\d+$/.test(body)) {
      b += sign * Number(body);
      continue;
    }
    return null;
  }
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return null;
  if (Math.abs(a) > MAX_POSITIONAL_INT || Math.abs(b) > MAX_POSITIONAL_INT) return null;
  return { a, b };
}

function parseExtendedLinearAlgebraPrompt(text: string): ParsedRewritePrompt | null {
  if (!text.includes('=')) return null;
  const cleaned = text.trim().replace(/[?.!]+$/, '').trim();
  let eqBody: string | null = null;

  const ifWhat = cleaned.match(/^if\s+([^,?]+?=.+?)(?:,\s*|\s+)(?:then\s+)?(?:what\s+is\s+x|find\s+x|solve(?:\s+for\s+x)?)$/i);
  if (ifWhat !== null) eqBody = ifWhat[1].trim();
  if (eqBody === null) {
    const solveLead = cleaned.match(/^(?:solve(?:\s+for\s+x)?|find\s+x(?:\s+in|\s+when|\s+if)?)\s*:?\s*([^,?]+?=.+)$/i);
    if (solveLead !== null) eqBody = solveLead[1].trim();
  }
  if (eqBody === null) {
    const trailingWhat = cleaned.match(/^([^,?]+?=.+?)(?:,\s*|\.\s+|\s+)(?:what\s+is\s+x|find\s+x|solve(?:\s+for\s+x)?)$/i);
    if (trailingWhat !== null) eqBody = trailingWhat[1].trim();
  }
  if (eqBody === null && /^[0-9xX*+\-\s]+=[0-9xX*+\-\s]+$/.test(cleaned) && /[xX]/.test(cleaned)) {
    eqBody = cleaned;
  }
  if (eqBody === null) return null;

  const parts = eqBody.split('=');
  if (parts.length !== 2) return null;
  const lhs = parseLinearSide(parts[0]);
  const rhs = parseLinearSide(parts[1]);
  if (lhs === null || rhs === null) return null;

  // Normalize orientation so net variable coefficient `netA = aL - aR > 0`:
  let aL = lhs.a;
  let bL = lhs.b;
  let aR = rhs.a;
  let bR = rhs.b;
  if (aL === aR) return null; // 0·x = const -> no unique solution, decline honestly!
  if (aL < aR) {
    [aL, aR] = [aR, aL];
    [bL, bR] = [bR, bL];
  }
  const netA = aL - aR;
  const netRhs = bR - bL; // netA * x = netRhs

  const X = tSym('var.x');
  // Both sides carry positive variable & non-negative offsets (`aL·x + bL = aR·x + bR` with exact non-negative integer root):
  if (
    aL > 0 &&
    aR > 0 &&
    bL >= 0 &&
    bR >= bL &&
    netRhs % netA === 0
  ) {
    return {
      drill: 'solve-x-linear',
      term: tSym('alg.solve', [
        tSym('eq.rel', [
          tSym('eq.dplus', [tSym('eq.dtimes', [dig(aL), X]), dig(bL)]),
          tSym('eq.dplus', [tSym('eq.dtimes', [dig(aR), X]), dig(bR)])
        ])
      ]),
      fuel: POSITIONAL_FUEL
    };
  }

  // Canonical single-variable reduced form `netA * x ± |offset| = target`:
  // Fold `aR` onto LHS so `netA * x + bL = bR` (when `aR === 0` or general linear reduction):
  const cOffset = bL;
  const target = bR;

  if (netRhs >= 0 && netRhs % netA === 0) {
    if (cOffset >= 0 && target >= cOffset) {
      if (netA === 1 && cOffset === 0) {
        return {
          drill: 'solve-x-add',
          term: tSym('alg.solve', [tSym('eq.rel', [tSym('eq.dplus', [X, dig(0)]), dig(target)])]),
          fuel: POSITIONAL_FUEL
        };
      }
      return {
        drill: 'solve-x-linear',
        term: tSym('alg.solve', [
          tSym('eq.rel', [
            tSym('eq.dplus', [tSym('eq.dtimes', [dig(netA), X]), dig(cOffset)]),
            dig(target)
          ])
        ]),
        fuel: POSITIONAL_FUEL
      };
    }
    if (cOffset < 0 && target >= 0) {
      return {
        drill: 'solve-x-linear',
        term: tSym('alg.solve', [
          tSym('eq.rel', [
            tSym('eq.dminus', [tSym('eq.dtimes', [dig(netA), X]), dig(-cOffset)]),
            dig(target)
          ])
        ]),
        fuel: POSITIONAL_FUEL
      };
    }
    // General non-negative integer root where `bL` and `bR` were negative: `netA * x + 0 = netRhs`
    return {
      drill: 'solve-x-linear',
      term: tSym('alg.solve', [
        tSym('eq.rel', [
          tSym('eq.dplus', [tSym('eq.dtimes', [dig(netA), X]), dig(0)]),
          dig(netRhs)
        ])
      ]),
      fuel: POSITIONAL_FUEL
    };
  }

  // Negative integer root (`netRhs < 0` and `(-netRhs) % netA === 0`), e.g. `2x + 10 = 4 -> x = -3`:
  if (netRhs < 0 && -netRhs % netA === 0) {
    const posOffset = cOffset >= 0 && target >= 0 && cOffset > target ? cOffset : -netRhs;
    const posTarget = cOffset >= 0 && target >= 0 && cOffset > target ? target : 0;
    return {
      drill: 'solve-x-linear',
      term: tSym('alg.solve', [
        tSym('eq.rel', [
          tSym('eq.dplusneg', [tSym('eq.dtimes', [dig(netA), X]), dig(posOffset)]),
          dig(posTarget)
        ])
      ]),
      fuel: POSITIONAL_FUEL
    };
  }

  // Non-integer positive rational root on explicit two-step equation (`2x + 1 = 8 -> 3.5`),
  // while leaving single-term `If 3 * x = 10, what is x?` untouched so C2 integer-only drill guard holds!
  const isBareSingleMul = (lhs.b === 0 && rhs.a === 0) || (rhs.b === 0 && lhs.a === 0);
  if (!isBareSingleMul && netRhs > 0) {
    const rA = ratTerm(rational(netA, 1));
    if (cOffset >= 0 && target >= cOffset) {
      const rB = ratTerm(rational(cOffset, 1));
      const rR = ratTerm(rational(target, 1));
      if (rA !== null && rB !== null && rR !== null) {
        return {
          drill: 'solve-x-linear',
          term: tSym('alg.solve', [tSym('eq.rel', [tSym('eq.rlinear', [rA, rB]), rR])]),
          fuel: STORY_RAT_FUEL
        };
      }
    } else if (cOffset < 0 && target >= 0) {
      const rB = ratTerm(rational(-cOffset, 1));
      const rR = ratTerm(rational(target, 1));
      if (rA !== null && rB !== null && rR !== null) {
        return {
          drill: 'solve-x-linear',
          term: tSym('alg.solve', [tSym('eq.rel', [tSym('eq.rlinearsub', [rA, rB]), rR])]),
          fuel: STORY_RAT_FUEL
        };
      }
    }
  }

  return null;
}

/**
 * Lift a prompt into the engine's term language. Null = unparseable or
 * outside the rewrite domain — the caller falls through.
 */
export function parseRewritePrompt(prompt: string, world?: StoryWorld, ruleStore?: RuleStore): ParsedRewritePrompt | null {
  const text = normalizeNumericGrouping(prompt.trim());
  const synthFn = parseSynthesizedFunctionQuery(text, ruleStore);
  if (synthFn !== null) return { drill: synthFn.head, term: synthFn.term, fuel: POSITIONAL_FUEL };
  const logic = parseLogicDrillFromText(text);
  if (logic !== null) return { drill: logic.drill, term: logic.term, fuel: RULE_DEFAULT_FUEL };
  const drills = [
    'addition',
    'subtraction',
    'multiplication',
    'division',
    'remainder',
    'order-of-operations',
    'comparison',
    'parity',
    'factor',
    'percent',
    'exponent',
    'square',
    'rounding',
    'gcf',
    'lcm',
    'absolute-value',
    'temperature',
    'word-problem-add',
    'word-problem-mul',
    'square-root',
    'place-value',
    'convert-time',
    'convert-mass',
    'convert-volume',
    'solve-x-add',
    'solve-x-mul',
    'area',
    'volume',
    'density',
    'speed',
    'force'
  ];
  for (const drill of drills) {
    const args = matchArgs(drill, text);
    if (args === null) continue;
    const term = termFor(drill, args);
    if (term === null) continue;
    const isPositional =
      term.t === 'sym' &&
      (term.head.startsWith('dig.') ||
        (term.head === 'alg.solve' &&
          term.args[0]?.t === 'sym' &&
          term.args[0].args[0]?.t === 'sym' &&
          term.args[0].args[0].head.startsWith('eq.d')) ||
        (term.head === 'ite' && term.args[0]?.t === 'sym' && term.args[0].head.startsWith('dig.')));
    return {
      drill,
      term,
      fuel: isPositional ? POSITIONAL_FUEL : (FAMILY_FUEL[drill] ?? RULE_DEFAULT_FUEL)
    };
  }
  const extended = parseExtendedArithmeticPrompt(text);
  if (extended !== null) return extended;
  const linearAlg = parseExtendedLinearAlgebraPrompt(text);
  if (linearAlg !== null) return linearAlg;
  const linearSys2D = parseLinearSystem2DPrompt(text);
  if (linearSys2D !== null) return linearSys2D;
  // THE STORY-STATE ENGINE (TASKS #64) — a word problem read as a state:
  // quantities with nouns, owners and roles (gained, lost, a later state, a
  // rate), a question kind (total, residual, start, change, difference,
  // share), and a derivation only when every quantity is accounted for.
  // It covers subtraction, division and equal groups, so it runs BEFORE the
  // two-number parser below; both decline far more often than they answer.
  const story = parseStory(text, world);
  if (story !== null) {
    // A RATIONAL COSTS MORE THAN A WHOLE NUMBER. `rat.*` normalises by gcd
    // after every step, and the gcd is Euclid over unary numerals: exact
    // and cheap in rules, expensive in steps (measured: 0.1 + 0.2 is 654,
    // and a story's numerators run into the thousands). The budget is
    // coverage, not honesty — an exhausted one is still an ASK.
    return {
      drill: `story-${story.shape.replace(/[^a-z]+/g, '-')}`,
      term: story.term,
      fuel: story.deck === 'rat' ? STORY_RAT_FUEL : story.deck === 'digits' ? POSITIONAL_FUEL : RULE_DEFAULT_FUEL
    };
  }
  // R9 stretch: a story no template anchors is still a story — the general
  // parser classifies it by its OPERATION CUES (each/every/per → mul;
  // two same-subject quantities joined by "and" → add) and lifts the two
  // numbers in order. Gated OFF unless it clears its held-out bar.
  if (GENERAL_STORY_PARSER_ENABLED) {
    const story = parseGeneralStory(text, world);
    if (story !== null) {
      const drillName = story.kind === 'add' ? 'word-problem-add' : 'word-problem-mul';
      const term = termFor(drillName, [story.a, story.b]);
      if (term !== null) {
        const isPos = term.t === 'sym' && term.head.startsWith('dig.');
        return { drill: drillName, term, fuel: isPos ? POSITIONAL_FUEL : RULE_DEFAULT_FUEL };
      }
    }
  }
  const proportion = parseProportionPrompt(text);
  if (proportion !== null) return proportion;
  const seqStory = parseSequentialStoryPrompt(text);
  if (seqStory !== null) return seqStory;
  return null;
}

const CONTINUOUS_PROPORTION_NOUNS = new Set([
  'dollar', 'cent', 'euro', 'pound', 'ounce', 'kilogram', 'gram', 'milligram', 'ton',
  'meter', 'metre', 'kilometer', 'kilometre', 'centimeter', 'millimeter', 'mile', 'yard', 'foot', 'feet', 'inch',
  'liter', 'litre', 'milliliter', 'gallon', 'quart', 'pint', 'cup',
  'second', 'minute', 'hour', 'day', 'week', 'year',
  'joule', 'kilojoule', 'calorie', 'watt', 'kilowatt', 'newton', 'volt', 'ampere', 'pascal'
]);

const INVERSE_WORKERS_RE = /\b(?:workers?|painters?|builders?|plumbers?|pumps?|pipes?|hose|hoses|people|men|women|crews?|teams?)\b/i;
const INVERSE_TIME_VERB_RE = /\b(?:take|takes|took|need|needs|require|requires|finish|complete)\b/i;
const TIME_NOUN_RE = /^(?:second|minute|hour|day|week|month|year)s?$/i;

function singularUnitNoun(raw: string): string {
  const w = raw.trim().toLowerCase();
  if (w === 'feet') return 'foot';
  if (w === 'inches') return 'inch';
  if (w === 'batches') return 'batch';
  if (w === 'boxes') return 'box';
  if (w === 'loaves') return 'loaf';
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 2) return w.slice(0, -1);
  return w;
}

/**
 * Phase 17E: Exact direct-proportion 3-quantity word problems lowered to
 * normalized digit-backed rationals `rat.mul(rat.div(B, A), C)`.
 * Refuses inverse work-rate traps and non-integer outputs for discrete nouns.
 */
function parseProportionPrompt(text: string): ParsedRewritePrompt | null {
  const cleaned = text.trim();
  if (!/\?\s*$/.test(cleaned)) return null;
  if (
    INVERSE_WORKERS_RE.test(cleaned) &&
    INVERSE_TIME_VERB_RE.test(cleaned) &&
    /\b(?:hours?|minutes?|days?|weeks?)\b/i.test(cleaned)
  ) {
    return null;
  }

  let rawA: string | null = null;
  let nounA = '';
  let rawB: string | null = null;
  let nounB = '';
  let rawC: string | null = null;
  let nounC = '';

  const ifShape = cleaned.match(
    /^if\s+(\d+(?:\.\d+)?)\s+([a-z][a-z-]{1,20})\s+(?:cost|costs|weigh|weighs|hold|holds|contain|contains|use|uses|produce|produces|make|makes|bake|bakes|burn|burns|consume|consumes|cover|covers|carry|carries|earn|earns|yield|yields|travel|travels)\s+\$?(\d+(?:\.\d+)?)\s*([a-z][a-z-]{1,20})?\s*,\s*how\s+(?:much|many|far|heavy)(?:\s+([a-z][a-z-]{1,20}))?\s+(?:do|does|will|would|can)\s+(\d+(?:\.\d+)?)\s+([a-z][a-z-]{1,20})\b[^?]*\?$/i
  );
  if (ifShape !== null) {
    rawA = ifShape[1];
    nounA = singularUnitNoun(ifShape[2]);
    rawB = ifShape[3];
    nounB = singularUnitNoun(ifShape[4] ?? ifShape[5] ?? 'dollar');
    rawC = ifShape[6];
    nounC = singularUnitNoun(ifShape[7]);
  }

  if (rawA === null) {
    const rateShape = cleaned.match(
      /^[^.?!]+?\b(?:travels?|drives?|flies|runs?|walks?|makes?|bakes?|produces?|uses?|burns?|pumps?|earns?|prints?|fills?|packs?)\s+\$?(\d+(?:\.\d+)?)\s+([a-z][a-z-]{1,20})\s+(?:in|for|every|per|over)\s+(\d+(?:\.\d+)?)\s+([a-z][a-z-]{1,20})\s*[.,;]\s*how\s+(?:many|much|far)(?:\s+(?!(?:do|does|did|will|would|can|could|is|are|was|were)\b)([a-z][a-z-]{1,20}))?\s+[^?]*?\b(?:in|for|over|with)\s+(\d+(?:\.\d+)?)\s+([a-z][a-z-]{1,20})\s*\?$/i
    );
    if (rateShape !== null) {
      rawB = rateShape[1];
      nounB = singularUnitNoun(rateShape[2]);
      rawA = rateShape[3];
      nounA = singularUnitNoun(rateShape[4]);
      const askedB = rateShape[5] !== undefined ? singularUnitNoun(rateShape[5]) : null;
      rawC = rateShape[6];
      nounC = singularUnitNoun(rateShape[7]);
      if (askedB !== null && askedB !== nounB) return null;
      if (TIME_NOUN_RE.test(nounB) && INVERSE_WORKERS_RE.test(nounA)) return null;
    }
  }

  if (rawA === null || rawB === null || rawC === null) return null;
  if (nounA.length === 0 || nounA !== nounC) return null;

  const rA = rationalFromDecimal(rawA);
  const rB = rationalFromDecimal(rawB);
  const rC = rationalFromDecimal(rawC);
  if (rA === null || rB === null || rC === null) return null;
  if (rA.numerator <= 0 || rB.numerator < 0 || rC.numerator < 0) return null;

  if (!CONTINUOUS_PROPORTION_NOUNS.has(nounB)) {
    const numProd = BigInt(rB.numerator) * BigInt(rC.numerator) * BigInt(rA.denominator);
    const denProd = BigInt(rB.denominator) * BigInt(rC.denominator) * BigInt(rA.numerator);
    if (denProd === 0n || numProd % denProd !== 0n) return null;
  }

  const tA = ratTerm(rA);
  const tB = ratTerm(rB);
  const tC = ratTerm(rC);
  if (tA === null || tB === null || tC === null) return null;

  return {
    drill: 'proportion-scale',
    term: tSym('rat.mul', [tSym('rat.div', [tB, tA]), tC]),
    fuel: STORY_RAT_FUEL
  };
}

function parseLogicDrillFromText(text: string): { drill: string; term: Term } | null {
  for (const drill of ['logic-and', 'logic-or', 'logic-not', 'logic-if', 'syllogism']) {
    const term = parseLogicDrill(drill, text);
    if (term !== null) return { drill, term };
  }
  return null;
}

/**
 * THE GENERAL STORY PARSER (R9 STRETCH) — classifies word problems the
 * anchored templates do not cover, by OPERATION CUES rather than fixed
 * text:
 *
 *   - multiplication: "each", "every", "per" (equal groups), or packs
 *     being bought;
 *   - addition: two same-story quantities joined by "and" (gets more,
 *     read yesterday/today, holds A and B, scored A and B).
 *
 * It lifts the two numbers IN ORDER from the body. This parser is NOT
 * written from the generator templates — it must clear its own held-out
 * bar (sentences none of the eight templates anchor) before it ships.
 *
 * ITS CONTRACT IS HONESTY, NOT COVERAGE: whatever it answers is exact, and
 * every shape it does not fully understand is declined — three or more
 * quantities, a number in the question, decimals, comparisons ("how many
 * more than"), shares ("each" in the question), periods and ratios ("every
 * 12 days", "7 eggs for every 2 cups"), take-aways, and a sum asked about
 * one of two kinds. The word-problem bench (curriculum/problemsBenchmark)
 * measures both rates against the SVAMP/ASDiv corpus.
 */
export interface GeneralStory {
  kind: 'add' | 'mul';
  a: number;
  b: number;
}

/** The word a quantity counts: the first token after the number that is not
 *  a continuation ("more", "other") or a preposition. `null` when the number
 *  stands alone ("borrows 2 more"). Singularised by stripping a plural s. */
const NOT_A_NOUN = /^(more|other|extra|new|additional|of|the|a|an|in|on|at|per|each|every|with|for|to|from|and|into|about|than)$/;
function quantityNoun(body: string, index: number): string | null {
  const tail = body.slice(index).replace(/^\d+(?:\.\d+)?\s*/, '');
  const words = tail.toLowerCase().match(/^[a-z]+(?:\s+[a-z]+){0,2}/)?.[0].split(/\s+/) ?? [];
  const noun = words.find((word) => !NOT_A_NOUN.test(word));
  return noun === undefined ? null : noun.replace(/s$/, '');
}

/** What the question counts: the word after "how many/much", singularised. */
function askedNoun(question: string): string | null {
  return question.match(/\bhow (?:many|much)\s+([a-z]+)/)?.[1]?.replace(/s$/, '') ?? null;
}

/** Anatomical / mechanical sub-part nouns that require a per-entity part
 *  multiplier rather than summing two distinct entity counts (`35 elephants +
 *  48 tigers != 83 legs`; `22 bicycles + 3 cars != 25 wheels`). */
const PART_COUNT_NOUNS: ReadonlySet<string> = new Set([
  'leg', 'wheel', 'wing', 'foot', 'feet', 'paw', 'claw', 'horn', 'tail',
  'eye', 'ear', 'toe', 'finger', 'arm', 'hand', 'head', 'fin', 'tentacle',
  'antenna', 'petal', 'leaf', 'leaves', 'branch', 'tire', 'pedal', 'window', 'door'
]);

export function parseGeneralStory(text: string, world?: StoryWorld): GeneralStory | null {
  // The question is the last "how many/much/far" clause; the body is
  // everything before it. Splitting on sentence punctuation is not enough —
  // corpus problems run "If there are 19 houses on a block How many…".
  const questionAt = text.search(/\bhow (many|much|far)\b(?![^]*\bhow (many|much|far)\b)/i);
  if (questionAt < 0) return null;
  const body = text.slice(0, questionAt);
  const question = text.slice(questionAt);
  // EXACTLY two quantities IN THE WHOLE BODY — a story with three (10
  // cookies, ate 4, baked 6 more; 56 aquariums and 10 aquariums, 39 in
  // each) is a different problem shape; answering it with any two would be
  // a confident guess. The 2026-09-09 bench found 19 of 24 answers wrong for
  // exactly that reason, so the count covers every sentence of the body and
  // a number in the question ("already has 16 square feet") declines too.
  // Decimals and fractions are not in the naturals engine: decline.
  const numbers = [...body.matchAll(/\d+(?:\.\d+)?/g)];
  if (numbers.length !== 2 || /\d/.test(question) || numbers.some((hit) => hit[0].includes('.')) || /\d\s*\/\s*\d/.test(text)) return null;
  const [a, b] = [Number(numbers[0][0]), Number(numbers[1][0])];
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0) return null;
  const lower = body.toLowerCase();
  const questionLower = question.toLowerCase();
  const asked = askedNoun(questionLower);
  // COMPARISON questions ("how many more … than", "how much longer", "the
  // difference", "how much additional") ask for a difference, which this
  // parser cannot form; "each/every/per" IN THE QUESTION asks for a share
  // (division). Decline both — the bench's wrong answers were sums and
  // products given to exactly these.
  if (/\b(more|fewer|less|additional|longer|shorter|taller|heavier|older|younger|bigger|smaller|farther|further|difference)\b/.test(questionLower)) return null;
  if (/\b(each|every|per|apiece)\b/.test(questionLower)) return null;
  // "how many students will NOT be on a team" is a remainder: decline.
  if (/\b(not|without|n't)\b/.test(questionLower)) return null;
  // AN UNKNOWN START OR CHANGE: "Tommy had some balloons … then had 60. How
  // many to start with?", "after some more arrived he had 8. How many new
  // customers?" — the two stated numbers are a change and an end state; the
  // unknown is the third quantity the story leaves out. Decline.
  if (/\bsome (more|of the|[a-z]+s)\b/.test(lower) || /\b(to start with|to begin with|at first|originally|initially|new)\b/.test(questionLower)) return null;
  // The BODY can also give the shape away: "every 12 days" and "7 eggs for
  // every 2 cups" are periods and ratios, not equal groups (an equal-groups
  // cue never precedes a number); "Tara had $4 more than Megan" states a
  // difference; "together their strawberries weighed 37" / "a total of 36
  // points" states the WHOLE, so the unknown is a part or a share.
  if (/\b(each|every|per)\s+\d/.test(lower) || /\b(every|each) (other|few|several|second|third)\b/.test(lower)) return null;
  if (/\b(more|fewer|less)\b[^.?]*\bthan\b/.test(lower)) return null;
  if (/\b(total|in all|altogether|all together|together|combined)\b/.test(lower)) return null;
  // DECLINE, NEVER GUESS: a change-of-state story (gives away, ate, lost,
  // sold, used…) is subtraction — but without a subtraction term domain
  // this parser must refuse it. A question asking what is LEFT/REMAINING/
  // STILL is the take-away signature and nets decrease verbs outside the
  // lexicon. "The jar had 10 cookies and Noor ate 4 of them. How many
  // cookies are left?" answered as 14 was the review finding; both nets
  // are the fix. (Deliberately NOT in the residual set: "now" and "away"
  // follow additive stories too — "…and baked 5 more. How many now?")
  const decrease =
    /\b(gives?|gave) away\b|\b(ate|eats|eat)\b|\b(lost|loses|lose)\b|\b(sold|sells|sell)\b|\b(used|uses|use) up\b|\b(took|takes?)\b|\b(removed|removes?)\b|\b(paid|spent|spends?)\b|\b(dropped|drops?)\b|\b(runs? out of|ran out of)\b/i;
  const residual = /\b(left|remain|remaining|still)\b/i;
  if (decrease.test(lower) || residual.test(questionLower)) return null;
  const nounA = quantityNoun(body, numbers[0].index ?? 0);
  const nounB = quantityNoun(body, numbers[1].index ?? 0);
  // EQUAL GROUPS: N groups × M in each = the items. The answer counts the
  // ITEMS — "17 apples in each basket … how many apples". A question that
  // counts the GROUPS ("each bucket holds 9 apples … how many buckets",
  // "each van holds 9 students … how many vans") is a division, and a
  // question counting something neither quantity counts is a shape this
  // parser does not understand. Both decline.
  const groups = lower.match(/\b(?:each|every|per)\s+(?:[a-z]+\s+)?([a-z]+)/)?.[1]?.replace(/s$/, '') ?? null;
  if (/\b(each|every|per)\b/.test(lower) || (/\bpacks?\b/.test(lower) && /\bbuys?\b/.test(lower))) {
    if (asked !== null) {
      if (asked === groups) return null;
      if (asked !== nounA && asked !== nounB) return null;
    }
    return { kind: 'mul', a, b };
  }
  // ADD: two same-story quantities JOINED — "A and B", "A … then B more",
  // "A … If B more got on" — the held-out additive shapes all carry a join
  // between the two numbers. "Allan and Jake brought 3 balloons. If Allan
  // brought 2 …" has no join between the numbers: it is a part of a whole,
  // and the sum would be wrong. Then "4 birds and 46 storks … How many
  // birds?" asks about ONE of two kinds: when the quantities count
  // different things and the question names one of them, decline. A
  // question naming neither (girls and boys → pupils; geese and ducks →
  // birds) or carrying a total cue is the sum.
  if (/\bplus\b/.test(lower)) return null;
  const secondAt = numbers[1].index ?? 0;
  const between = lower.slice((numbers[0].index ?? 0) + numbers[0][0].length, secondAt);
  const secondTail = lower.slice(secondAt + numbers[1][0].length).trimStart();
  if (!/\b(and|then|more|also|another)\b/.test(between) && !/^(more|other|additional|extra)\b/.test(secondTail)) return null;
  if (asked !== null && ((nounA !== null && asked !== nounA) || (nounB !== null && asked !== nounB))) {
    // Reject cross-kind part counts even when a total cue ("in all") is present.
    if (PART_COUNT_NOUNS.has(asked)) return null;
    if (
      world !== undefined &&
      ((nounA !== null && world.hasPart?.(nounA, asked) === true) ||
        (nounB !== null && world.hasPart?.(nounB, asked) === true))
    ) {
      return null;
    }
  }
  if (nounA !== null && nounB !== null && nounA !== nounB) {
    const totalCue = /\b(in all|altogether|all together|in total|total|combined|together)\b/.test(questionLower);
    if (!totalCue && asked !== null && (asked === nounA || asked === nounB)) return null;
    // A THIRD noun without a total cue: "girls and boys → how many pupils"
    // is the sum, but "35 elephants and 48 tigers → how many legs" and "22
    // bicycles and 3 cars → how many wheels" are not — they need the world
    // (legs per elephant), which this parser does not have. The honest
    // reading needs the relation store (is "pupil" a kind both quantities
    // fall under?) — until the parser can ask it, decline.
    if (!totalCue && asked !== null && asked !== nounA && asked !== nounB) return null;
  }
  return { kind: 'add', a, b };
}

/**
 * The general parser's ship gate (R9): it is exercised against held-out
 * stories that NONE of the eight anchored templates match. When it clears
 * the bar (100% on the held-out set) it flips on; a miss keeps it OFF —
 * the negative result is recorded in the roadmap, not papered over.
 */
export const GENERAL_STORY_PARSER_ENABLED = true;

/**
 * The normal form → spoken value. Literals speak directly; Peano numerals
 * and int-wrapped numerals decode to decimals; anything else is not an
 * answer (decline).
 */
export function decodeNormalForm(term: Term): string | null {
  if (term.t === 'lit') {
    if (typeof term.value === 'number') return String(term.value);
    return String(term.value);
  }
  if (term.t === 'sym') {
    const natural = natToDecimal(term);
    if (natural !== null) return String(natural);
    const integer = intToDecimal(term);
    if (integer !== null) return String(integer);
    // The DIGITS deck's normal form is a digit list (least-significant
    // first). Until this branch existed the whole deck was unreachable from
    // a spoken answer — every column-wise derivation decoded to null and
    // became an ASK (TASKS #69).
    const digits = digitsToDecimal(term);
    if (digits !== null) return String(digits);
    // The RAT deck's normal form is a normalised pair: it speaks as a whole
    // number, as an exact decimal where one exists, and otherwise as the
    // fraction itself — never as a rounded decimal the observer did not
    // derive (TASKS #67).
    const ratio = ratToDecimal(term);
    if (ratio !== null) return ratio;
  }
  return null;
}
