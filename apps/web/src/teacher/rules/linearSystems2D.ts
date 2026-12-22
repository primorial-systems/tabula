/**
 * EXACT `rat.dq` 2-VARIABLE SIMULTANEOUS LINEAR SYSTEMS & COMPARISON WORD PROBLEMS (Phase 18C).
 *
 * Lowers three natural-language and symbolic 2-unknown problem classes into
 * authored digit-backed exact rational (`rat.dq`) Cramér-elimination rewrite
 * terms so `reduce()` derives the exact answer with a full small-step proof
 * (`"How did you get that?"`) and zero floating-point approximation:
 *
 *   1. Symbolic 2-variable linear systems (`2x + 3y = 19 and 4x - y = 3, what is x?`)
 *   2. Simultaneous 2-item bundle word problems (`3 apples and 2 bananas cost 13 dollars.
 *      2 apples and 3 bananas cost 12 dollars. How much does 1 apple cost?` /
 *      `How much do 4 apples and 1 banana cost?`)
 *   3. Two-entity sum + difference / multiplicative-ratio comparison word problems
 *      (`Alice and Bob have 42 marbles together. Alice has 8 more marbles than Bob.
 *      How many marbles does Alice have?` / `A jacket and a shirt cost 120 dollars
 *      together. The jacket costs 3 times as much as the shirt...`)
 *
 * Honesty gates:
 *   - Singular / collinear / inconsistent systems (`det === 0`) return `null` (`[ask]`);
 *   - Negative physical quantities or fractional discrete entity counts return `null`.
 */

import { digitsFromDecimal } from './digits';
import { natFromDecimal } from './peano';
import { rationalFromDecimal, type Rational } from './rat';
import { tSym, type Term } from './terms';

export interface LinearSystem2DRewrite {
  readonly drill: string;
  readonly term: Term;
  readonly fuel: number;
}

const SYSTEM_2D_RAT_FUEL = 300_000;
const MAX_SAFE_TERM_INT = 1_000_000_000n;

function gcdBig(a0: bigint, b0: bigint): bigint {
  let a = a0 < 0n ? -a0 : a0;
  let b = b0 < 0n ? -b0 : b0;
  while (b > 0n) {
    const next = a % b;
    a = b;
    b = next;
  }
  return a === 0n ? 1n : a;
}

function lcmBig(a: bigint, b: bigint): bigint {
  if (a === 0n || b === 0n) return 1n;
  return ((a < 0n ? -a : a) / gcdBig(a, b)) * (b < 0n ? -b : b);
}

function dqBig(n: bigint): Term | null {
  if (n < 0n || n > MAX_SAFE_TERM_INT) return null;
  return tSym('rat.dq', [digitsFromDecimal(Number(n)), digitsFromDecimal(1)]);
}

interface SignedRatTerm {
  readonly sign: -1 | 0 | 1;
  readonly mag: bigint;
  readonly term: Term;
}

function signedProdTerm(u: bigint, v: bigint): SignedRatTerm | null {
  const absU = u < 0n ? -u : u;
  const absV = v < 0n ? -v : v;
  const mag = absU * absV;
  if (absU > MAX_SAFE_TERM_INT || absV > MAX_SAFE_TERM_INT || mag > MAX_SAFE_TERM_INT) return null;
  const tU = dqBig(absU);
  const tV = dqBig(absV);
  if (tU === null || tV === null) return null;
  if (mag === 0n) {
    return { sign: 0, mag: 0n, term: dqBig(0n)! };
  }
  const sign: -1 | 1 = (u < 0n) === (v < 0n) ? 1 : -1;
  return { sign, mag, term: tSym('rat.mul', [tU, tV]) };
}

/** Build exact `rat.dq` term for `p1 - p2` along with its exact sign and magnitude. */
function signedDiffTerm(p1: SignedRatTerm, p2: SignedRatTerm): SignedRatTerm | null {
  if (p2.sign === 0) return p1;
  const negP2Sign: -1 | 1 = p2.sign === 1 ? -1 : 1;
  if (p1.sign === 0) {
    return { sign: negP2Sign, mag: p2.mag, term: p2.term };
  }
  if (p1.sign === negP2Sign) {
    const sumMag = p1.mag + p2.mag;
    if (sumMag > MAX_SAFE_TERM_INT) return null;
    return { sign: p1.sign, mag: sumMag, term: tSym('rat.add', [p1.term, p2.term]) };
  }
  if (p1.mag === p2.mag) {
    return { sign: 0, mag: 0n, term: dqBig(0n)! };
  }
  if (p1.mag > p2.mag) {
    return { sign: p1.sign, mag: p1.mag - p2.mag, term: tSym('rat.sub', [p1.term, p2.term]) };
  }
  return { sign: negP2Sign, mag: p2.mag - p1.mag, term: tSym('rat.sub', [p2.term, p1.term]) };
}

interface ExactRow {
  readonly a: Rational;
  readonly b: Rational;
  readonly c: Rational;
}

function scaleRowToBigInt(row: ExactRow): { A: bigint; B: bigint; C: bigint } {
  const dA = BigInt(row.a.denominator);
  const dB = BigInt(row.b.denominator);
  const dC = BigInt(row.c.denominator);
  const L = lcmBig(lcmBig(dA, dB), dC);
  return {
    A: BigInt(row.a.numerator) * (L / dA),
    B: BigInt(row.b.numerator) * (L / dB),
    C: BigInt(row.c.numerator) * (L / dC)
  };
}

/**
 * Lower `a1*x + b1*y = c1`, `a2*x + b2*y = c2` with target functional `w1*x + w2*y`
 * into an authored `rat.dq` Cramér-elimination term.
 */
function lowerCramer2x2(
  row1: ExactRow,
  row2: ExactRow,
  w1: Rational,
  w2: Rational,
  options: {
    readonly drill: string;
    readonly requireNonNegativeVars: boolean;
    readonly requireIntegerVars: boolean;
  }
): LinearSystem2DRewrite | null {
  const { A: A1, B: B1, C: C1 } = scaleRowToBigInt(row1);
  const { A: A2, B: B2, C: C2 } = scaleRowToBigInt(row2);

  const det = A1 * B2 - A2 * B1;
  if (det === 0n) return null; // Singular / parallel / collinear -> honest ask!

  const detX = C1 * B2 - C2 * B1;
  const detY = A1 * C2 - A2 * C1;

  // Normalize sign of `det` for numeric checks:
  const sDet = det > 0n ? 1n : -1n;
  const nX = detX * sDet;
  const nY = detY * sDet;
  const absDet = det * sDet;

  if (options.requireNonNegativeVars && (nX < 0n || nY < 0n)) {
    return null;
  }
  if (options.requireIntegerVars && (nX % absDet !== 0n || nY % absDet !== 0n)) {
    return null;
  }

  const pA1B2 = signedProdTerm(A1, B2);
  const pA2B1 = signedProdTerm(A2, B1);
  const pC1B2 = signedProdTerm(C1, B2);
  const pC2B1 = signedProdTerm(C2, B1);
  const pA1C2 = signedProdTerm(A1, C2);
  const pA2C1 = signedProdTerm(A2, C1);
  if (!pA1B2 || !pA2B1 || !pC1B2 || !pC2B1 || !pA1C2 || !pA2C1) return null;

  const detT = signedDiffTerm(pA1B2, pA2B1);
  const numXT = signedDiffTerm(pC1B2, pC2B1);
  const numYT = signedDiffTerm(pA1C2, pA2C1);
  if (!detT || !numXT || !numYT || detT.sign === 0) return null;

  // Pure single-variable query `(1, 0)` or `(0, 1)`:
  if (w1.numerator === 1 && w1.denominator === 1 && w2.numerator === 0) {
    if (nX >= 0n) {
      return {
        drill: options.drill,
        term: tSym('rat.div', [numXT.term, detT.term]),
        fuel: SYSTEM_2D_RAT_FUEL
      };
    }
    // Negative integer root in symbolic algebra (`-k` for `k <= 500`):
    if ((-nX) % absDet === 0n) {
      const k = (-nX) / absDet;
      if (k <= 500n) {
        return {
          drill: options.drill,
          term: tSym('int.neg', [natFromDecimal(Number(k))]),
          fuel: SYSTEM_2D_RAT_FUEL
        };
      }
    }
    return null;
  }

  if (w2.numerator === 1 && w2.denominator === 1 && w1.numerator === 0) {
    if (nY >= 0n) {
      return {
        drill: options.drill,
        term: tSym('rat.div', [numYT.term, detT.term]),
        fuel: SYSTEM_2D_RAT_FUEL
      };
    }
    if ((-nY) % absDet === 0n) {
      const k = (-nY) / absDet;
      if (k <= 500n) {
        return {
          drill: options.drill,
          term: tSym('int.neg', [natFromDecimal(Number(k))]),
          fuel: SYSTEM_2D_RAT_FUEL
        };
      }
    }
    return null;
  }

  // Positive linear combination `w1 * x + w2 * y` (`"How much do 4 apples and 1 banana cost?"`):
  if (nX >= 0n && nY >= 0n && w1.numerator >= 0 && w2.numerator >= 0) {
    const termX = tSym('rat.div', [numXT.term, detT.term]);
    const termY = tSym('rat.div', [numYT.term, detT.term]);
    const tW1 = tSym('rat.dq', [digitsFromDecimal(w1.numerator), digitsFromDecimal(w1.denominator)]);
    const tW2 = tSym('rat.dq', [digitsFromDecimal(w2.numerator), digitsFromDecimal(w2.denominator)]);
    const part1 = w1.numerator === 0 ? dqBig(0n)! : tSym('rat.mul', [tW1, termX]);
    const part2 = w2.numerator === 0 ? dqBig(0n)! : tSym('rat.mul', [tW2, termY]);
    return {
      drill: options.drill,
      term: tSym('rat.add', [part1, part2]),
      fuel: SYSTEM_2D_RAT_FUEL
    };
  }

  return null;
}

function singularItem(raw: string): string {
  const w = raw.trim().toLowerCase().replace(/^(?:a|an|the)\s+/, '');
  if (w === 'boxes') return 'box';
  if (w === 'loaves') return 'loaf';
  if (w === 'berries') return 'berry';
  if (w === 'cherries') return 'cherry';
  if (w === 'puppies') return 'puppy';
  if (w === 'pennies') return 'penny';
  if (w === 'knives') return 'knife';
  if (w === 'shelves') return 'shelf';
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ches') || w.endsWith('shes') || w.endsWith('xes') || w.endsWith('sses')) {
    return w.slice(0, -2);
  }
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 2) return w.slice(0, -1);
  return w;
}

const R_ZERO: Rational = { numerator: 0, denominator: 1 };
const R_ONE: Rational = { numerator: 1, denominator: 1 };
const R_NEG_ONE: Rational = { numerator: -1, denominator: 1 };

// ── 1. Symbolic 2-Variable Linear Systems (`2x + 3y = 19 and 4x - y = 3`) ───

function parse2VarLinearSide(
  raw: string,
  var1: string,
  var2: string
): { a: number; b: number; c: number } | null {
  const compact = raw.replace(/\s+/g, '').toLowerCase();
  if (compact.length === 0) return null;
  const tokens = compact.match(/[+-]?[^+-]+/g);
  if (tokens === null || tokens.join('') !== compact) return null;
  let a = 0;
  let b = 0;
  let c = 0;
  for (const tok of tokens) {
    let sign = 1;
    let body = tok;
    if (body.startsWith('+')) body = body.slice(1);
    else if (body.startsWith('-')) {
      sign = -1;
      body = body.slice(1);
    }
    if (body.length === 0) return null;
    if (body === var1) {
      a += sign;
      continue;
    }
    if (body === var2) {
      b += sign;
      continue;
    }
    const m1 = body.match(new RegExp(`^(\\d+)\\*?${var1}$`));
    if (m1 !== null) {
      a += sign * Number(m1[1]);
      continue;
    }
    const m2 = body.match(new RegExp(`^(\\d+)\\*?${var2}$`));
    if (m2 !== null) {
      b += sign * Number(m2[1]);
      continue;
    }
    if (/^\d+$/.test(body)) {
      c += sign * Number(body);
      continue;
    }
    return null;
  }
  return { a, b, c };
}

function parseSymbolic2VarSystem(text: string): LinearSystem2DRewrite | null {
  if (!text.includes('=')) return null;
  const cleaned = text.trim().replace(/[?.!]+$/, '').trim();
  const m =
    cleaned.match(
      /^(?:if\s+|solve\s+)?([^,=;]+?=[^,=;]+?)\s*(?:,\s*and\s+|\s+and\s+|,\s*|;\s*)([^,?;]+?=[^,?;]+?)\s*(?:,\s*|\.\s+|\s+)(?:then\s+)?(?:what\s+is|find|solve\s+for|for)\s+([a-z0-9*+\-\s]+)$/i
    );
  if (m === null) return null;
  const eq1Raw = m[1].trim();
  const eq2Raw = m[2].trim();
  const askRaw = m[3].trim().toLowerCase();

  const varsFound = [...new Set((`${eq1Raw} ${eq2Raw}`).toLowerCase().match(/[a-z]/g) ?? [])];
  if (varsFound.length !== 2) return null;
  varsFound.sort();
  const [v1, v2] = varsFound;

  const parseEq = (eqStr: string): ExactRow | null => {
    const parts = eqStr.split('=');
    if (parts.length !== 2) return null;
    const L = parse2VarLinearSide(parts[0], v1, v2);
    const R = parse2VarLinearSide(parts[1], v1, v2);
    if (L === null || R === null) return null;
    return {
      a: { numerator: L.a - R.a, denominator: 1 },
      b: { numerator: L.b - R.b, denominator: 1 },
      c: { numerator: R.c - L.c, denominator: 1 }
    };
  };

  const row1 = parseEq(eq1Raw);
  const row2 = parseEq(eq2Raw);
  if (row1 === null || row2 === null) return null;

  const targetExpr = parse2VarLinearSide(askRaw, v1, v2);
  if (targetExpr === null || targetExpr.c !== 0) return null;
  if (targetExpr.a === 0 && targetExpr.b === 0) return null;

  return lowerCramer2x2(
    row1,
    row2,
    { numerator: targetExpr.a, denominator: 1 },
    { numerator: targetExpr.b, denominator: 1 },
    {
      drill: 'linear-system-2d',
      requireNonNegativeVars: false,
      requireIntegerVars: false
    }
  );
}

// ── 2. Simultaneous Two-Item Bundle Word Problems ───────────────────────────

function parseBundleWordProblem(text: string): LinearSystem2DRewrite | null {
  const cleaned = text.trim();
  if (!/\?\s*$/.test(cleaned)) return null;

  // Split into sentences / clauses before the final question:
  const qIdx = cleaned.search(/\b(?:how\s+(?:much|many|heavy)|what\s+is\s+the\s+(?:cost|price|weight|mass|value))\b(?![^]*\b(?:how\s+(?:much|many|heavy)|what\s+is\s+the)\b)/i);
  if (qIdx < 0) return null;
  const body = cleaned.slice(0, qIdx).trim();
  const question = cleaned.slice(qIdx).trim();

  const bundleSentenceRe =
    /(?:if\s+)?(\d+(?:\.\d+)?)\s+([a-z][a-z-]{1,20})\s+and\s+(\d+(?:\.\d+)?)\s+([a-z][a-z-]{1,20})\s+(?:cost|costs|weigh|weighs|total|totals|equal|equals|hold|holds|worth|are\s+worth|score|scores)\s+\$?(\d+(?:\.\d+)?)(?:\s+[a-z][a-z-]{1,20})?/gi;

  const matches = [...body.matchAll(bundleSentenceRe)];
  if (matches.length !== 2) return null;

  const q1A = rationalFromDecimal(matches[0][1]);
  const item1A = singularItem(matches[0][2]);
  const q1B = rationalFromDecimal(matches[0][3]);
  const item1B = singularItem(matches[0][4]);
  const tot1 = rationalFromDecimal(matches[0][5]);

  const q2L = rationalFromDecimal(matches[1][1]);
  const item2L = singularItem(matches[1][2]);
  const q2R = rationalFromDecimal(matches[1][3]);
  const item2R = singularItem(matches[1][4]);
  const tot2 = rationalFromDecimal(matches[1][5]);

  if (!q1A || !q1B || !tot1 || !q2L || !q2R || !tot2) return null;
  if (item1A === item1B) return null;

  // Align second equation's item order even if swapped ("3 bananas and 2 apples"):
  let q2A: Rational;
  let q2B: Rational;
  if (item2L === item1A && item2R === item1B) {
    q2A = q2L;
    q2B = q2R;
  } else if (item2L === item1B && item2R === item1A) {
    q2A = q2R;
    q2B = q2L;
  } else {
    return null;
  }

  // Parse question target:
  //   - Combination: "How much do 4 apples and 1 banana cost?"
  //   - Single item: "How much does 1 apple cost?" / "How much does an apple cost?" / "What is the cost of a banana?"
  let w1: Rational | null = null;
  let w2: Rational | null = null;

  const comboQ = question.match(
    /\b(\d+(?:\.\d+)?)\s+([a-z][a-z-]{1,20})\s+and\s+(\d+(?:\.\d+)?)\s+([a-z][a-z-]{1,20})\b/i
  );
  if (comboQ !== null) {
    const cL = rationalFromDecimal(comboQ[1]);
    const nL = singularItem(comboQ[2]);
    const cR = rationalFromDecimal(comboQ[3]);
    const nR = singularItem(comboQ[4]);
    if (!cL || !cR) return null;
    if (nL === item1A && nR === item1B) {
      w1 = cL;
      w2 = cR;
    } else if (nL === item1B && nR === item1A) {
      w1 = cR;
      w2 = cL;
    } else {
      return null;
    }
  } else {
    const singleCountQ = question.match(
      /\b(?:do|does|will|would|of|for)\s+(\d+(?:\.\d+)?|a|an|one|each)\s+([a-z][a-z-]{1,20})\b/i
    );
    if (singleCountQ === null) return null;
    const rawMult = singleCountQ[1].toLowerCase();
    const mult =
      rawMult === 'a' || rawMult === 'an' || rawMult === 'one' || rawMult === 'each'
        ? R_ONE
        : rationalFromDecimal(rawMult);
    const targetItem = singularItem(singleCountQ[2]);
    if (!mult) return null;
    if (targetItem === item1A) {
      w1 = mult;
      w2 = R_ZERO;
    } else if (targetItem === item1B) {
      w1 = R_ZERO;
      w2 = mult;
    } else {
      return null;
    }
  }

  return lowerCramer2x2(
    { a: q1A, b: q1B, c: tot1 },
    { a: q2A, b: q2B, c: tot2 },
    w1,
    w2,
    {
      drill: 'simultaneous-bundle-2d',
      requireNonNegativeVars: true,
      requireIntegerVars: false
    }
  );
}

// ── 3. Sum + Difference & Sum + Multiplicative-Ratio Comparison Problems ────

const DISCRETE_COUNT_ITEMS = new Set([
  'marble', 'cookie', 'apple', 'banana', 'book', 'notebook', 'pencil', 'pen', 'coin', 'sticker',
  'card', 'stamp', 'ball', 'balloon', 'ticket', 'student', 'child', 'bird', 'dog', 'cat', 'toy', 'flower', 'shell'
]);

function cleanEntityName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^(?:a|an|the)\s+/, '')
    .replace(/\s+/g, ' ');
}

function parseSumComparisonProblem(text: string): LinearSystem2DRewrite | null {
  const cleaned = text.trim();
  if (!/\?\s*$/.test(cleaned)) return null;

  const qIdx = cleaned.search(/\b(?:how\s+(?:many|much|old)|what\s+is)\b(?![^]*\b(?:how\s+(?:many|much|old)|what\s+is)\b)/i);
  if (qIdx < 0) return null;
  const body = cleaned.slice(0, qIdx).trim();
  const question = cleaned.slice(qIdx).trim();

  const clauses = body
    .split(/[.!;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (clauses.length !== 2) return null;

  // Clause 1: "<E1> and <E2> (have|cost|weigh|baked|collected|scored|earned) <S> <unit> (together|in total|altogether|combined|in all)?"
  const sumMatch = clauses[0].match(
    /^([a-z][a-z\s-]{0,22}?)\s+and\s+([a-z][a-z\s-]{0,22}?)\s+(?:have|has|had|cost|costs|weigh|weighs|baked|bakes|made|makes|collected|collects|scored|scores|earned|earns|bought|hold|holds)\s+(?:a\s+total\s+of\s+)?\$?(\d+(?:\.\d+)?)\s*([a-z][a-z-]{1,20})?(?:\s+(?:together|in\s+total|altogether|all\s+together|combined|in\s+all))?$/i
  );
  if (sumMatch === null) return null;

  const e1 = cleanEntityName(sumMatch[1]);
  const e2 = cleanEntityName(sumMatch[2]);
  const sumVal = rationalFromDecimal(sumMatch[3]);
  const unitNoun = sumMatch[4] !== undefined ? singularItem(sumMatch[4]) : 'dollar';
  if (!sumVal || e1.length === 0 || e2.length === 0 || e1 === e2) return null;

  const resolveWhich = (phrase: string): 1 | 2 | null => {
    const c = cleanEntityName(phrase);
    if (c === e1) return 1;
    if (c === e2) return 2;
    return null;
  };

  // Clause 2A: Additive difference ("Alice has 8 more marbles than Bob" / "The book costs 12 dollars more than the notebook")
  let row2: ExactRow | null = null;
  const diffMatch =
    clauses[1].match(
      /^([a-z][a-z\s-]{0,24}?)\s+(?:has|have|had|costs?|weighs?|baked|made|collected|scored|earned|holds?)\s+\$?(\d+(?:\.\d+)?)\s*(?:[a-z][a-z-]{1,20}\s+)?(more|fewer|less)(?:\s+[a-z][a-z-]{1,20})?\s+than\s+([a-z][a-z\s-]{0,24})$/i
    );
  if (diffMatch !== null) {
    const leftWho = resolveWhich(diffMatch[1]);
    const diffVal = rationalFromDecimal(diffMatch[2]);
    const dir = diffMatch[3].toLowerCase();
    const rightWho = resolveWhich(diffMatch[4]);
    if (leftWho === null || rightWho === null || leftWho === rightWho || !diffVal) return null;
    // `left - right = +diff` (for 'more') or `right - left = +diff` (for 'fewer'/'less'):
    const posWho = dir === 'more' ? leftWho : rightWho;
    row2 =
      posWho === 1
        ? { a: R_ONE, b: R_NEG_ONE, c: diffVal }
        : { a: R_NEG_ONE, b: R_ONE, c: diffVal };
  }

  // Clause 2B: Multiplicative ratio ("The jacket costs 3 times as much as the shirt" / "Mia baked twice as many cookies as Leo")
  if (row2 === null) {
    const multMatch = clauses[1].match(
      /^([a-z][a-z\s-]{0,24}?)\s+(?:has|have|had|costs?|weighs?|baked|made|collected|scored|earned|holds?)\s+(twice|triple|\d+(?:\.\d+)?\s+times)\s+as\s+(?:much|many|heavy)(?:\s+[a-z][a-z-]{1,20})?\s+as\s+([a-z][a-z\s-]{0,24})$/i
    );
    if (multMatch !== null) {
      const leftWho = resolveWhich(multMatch[1]);
      const rawFactor = multMatch[2].toLowerCase();
      const factor =
        rawFactor === 'twice'
          ? { numerator: 2, denominator: 1 }
          : rawFactor === 'triple'
            ? { numerator: 3, denominator: 1 }
            : rationalFromDecimal(rawFactor.replace(/\s*times$/, '').trim());
      const rightWho = resolveWhich(multMatch[3]);
      if (leftWho === null || rightWho === null || leftWho === rightWho || !factor) return null;
      // `left - factor * right = 0`:
      const negFactor: Rational = { numerator: -factor.numerator, denominator: factor.denominator };
      row2 =
        leftWho === 1
          ? { a: R_ONE, b: negFactor, c: R_ZERO }
          : { a: negFactor, b: R_ONE, c: R_ZERO };
    }
  }

  if (row2 === null) return null;

  // Identify which entity the question asks about:
  const qLower = question.toLowerCase();
  const mentions1 = new RegExp(`\\b${e1.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(qLower);
  const mentions2 = new RegExp(`\\b${e2.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(qLower);
  if (mentions1 === mentions2) return null; // ambiguous or mentions neither

  const requireInt =
    /^how\s+many\b/i.test(question) && DISCRETE_COUNT_ITEMS.has(unitNoun);

  return lowerCramer2x2(
    { a: R_ONE, b: R_ONE, c: sumVal },
    row2,
    mentions1 ? R_ONE : R_ZERO,
    mentions2 ? R_ONE : R_ZERO,
    {
      drill: 'comparison-system-2d',
      requireNonNegativeVars: true,
      requireIntegerVars: requireInt
    }
  );
}

export function parseLinearSystem2DPrompt(text: string): LinearSystem2DRewrite | null {
  return (
    parseSymbolic2VarSystem(text) ??
    parseBundleWordProblem(text) ??
    parseSumComparisonProblem(text)
  );
}
