/**
 * GSM8K-CLASS MULTI-STEP STATEFUL SEQUENTIAL ARITHMETIC STORY SOLVER (Phase 19C).
 *
 * Solves >= 3-quantity multi-step sequential inventory, budget, production,
 * and equal-sharing word problems that 2-number `parseGeneralStory` declines:
 *
 *   - Inventory & pack transitions:
 *       "A warehouse had 50 crates. It received 3 shipments of 12 crates each,
 *        and then shipped out 18 crates. How many crates are left?" -> `50 + 3*12 - 18 = 68`
 *   - Multi-purchase remaining-budget ledgers:
 *       "Maya had 80 dollars. She bought 4 books for 9 dollars each and a pen
 *        for 6 dollars. How much money does she have left?" -> `80 - 4*9 - 6 = 38`
 *   - Production + sale + restock + equal division:
 *       "Liam had 24 stickers. He got 16 more stickers, and then shared them
 *        equally among 5 friends. How many stickers did each friend get?" -> `(24 + 16) / 5 = 8`
 *
 * Lowers the verified state-transition ledger directly into authored digit-backed
 * exact rational (`rat.dq`) rewrite terms (`rat.add`, `rat.sub`, `rat.mul`, `rat.div`)
 * so `reduce()` computes the exact answer with an inspectable small-step proof
 * (`"How did you get that?"`).
 *
 * Honesty gates:
 *   - Only activates when the body carries `>= 3` numbers (leaving 1–2 number
 *     stories 100% owned by `parseStory` / `parseGeneralStory` / `parseProportionPrompt`);
 *   - Every numeric quantity in the body must be accounted for by a parsed step;
 *   - Intermediate and final balances must never drop below `0` (`rat.sub` underflow check);
 *   - Discrete items must evaluate to an exact integer when shared/divided.
 */

import { digitsFromDecimal } from './digits';
import { rationalFromDecimal, type Rational } from './rat';
import { tSym, type Term } from './terms';

export interface SequentialStoryRewrite {
  readonly drill: string;
  readonly term: Term;
  readonly fuel: number;
}

const SEQ_STORY_RAT_FUEL = 250_000;

function ratDq(r: Rational): Term {
  return tSym('rat.dq', [digitsFromDecimal(r.numerator), digitsFromDecimal(r.denominator)]);
}

function evalRat(r: Rational): number {
  return r.numerator / r.denominator;
}

function addRatExact(x: Rational, y: Rational): Rational {
  const num = x.numerator * y.denominator + y.numerator * x.denominator;
  const den = x.denominator * y.denominator;
  let a = Math.abs(num);
  let b = den;
  while (b > 0) {
    const t = a % b;
    a = b;
    b = t;
  }
  const g = a === 0 ? 1 : a;
  return { numerator: num / g, denominator: den / g };
}

function subRatExact(x: Rational, y: Rational): Rational {
  return addRatExact(x, { numerator: -y.numerator, denominator: y.denominator });
}

function mulRatExact(x: Rational, y: Rational): Rational {
  const num = x.numerator * y.numerator;
  const den = x.denominator * y.denominator;
  let a = Math.abs(num);
  let b = den;
  while (b > 0) {
    const t = a % b;
    a = b;
    b = t;
  }
  const g = a === 0 ? 1 : a;
  return { numerator: num / g, denominator: den / g };
}

function divRatExact(x: Rational, y: Rational): Rational | null {
  if (y.numerator === 0) return null;
  const sign = y.numerator < 0 ? -1 : 1;
  return mulRatExact(x, { numerator: sign * y.denominator, denominator: Math.abs(y.numerator) });
}

type StepOp =
  | { readonly kind: 'init'; readonly val: Rational; readonly term: Term; readonly numsUsed: number }
  | { readonly kind: 'add'; readonly val: Rational; readonly term: Term; readonly numsUsed: number }
  | { readonly kind: 'sub'; readonly val: Rational; readonly term: Term; readonly numsUsed: number }
  | { readonly kind: 'div'; readonly divisor: Rational; readonly term: Term; readonly numsUsed: number };

const GAIN_VERB_RE =
  /\b(?:received|receives|got|gets|found|finds|baked|bakes|made|makes|earned|earns|collected|collects|added|adds|picked|picks|harvested|harvests|produced|produces|saved|saves|deposited|deposits|arrived|joined|came|grew|won|bought\s+\d+\s+more)\b/i;

const LOSS_VERB_RE =
  /\b(?:gave\s+away|gives\s+away|shipped(?:\s+out)?|ships(?:\s+out)?|sold|sells|ate|eats|lost|loses|spent|spends|paid|pays|used(?:\s+up)?|uses(?:\s+up)?|dropped|drops|donated|donates|handed\s+out|threw\s+away|removed|removes|left|flew\s+away|walked\s+away|drank|broke)\b/i;

const PURCHASE_COST_RE =
  /\b(?:bought|buys|purchased|purchases|ordered|orders)\b[\s\S]*?\b(?:for|at|costing)\s+\$?\d/i;

const SHARE_DIV_RE =
  /\b(?:shared|shares|divided|divides|split|splits|packed|packs|distributed|distributes|put|puts|placed|places)\b[\s\S]*?\b(?:equally\s+)?(?:among|between|into)\s+(\d+(?:\.\d+)?)\b/i;

function parsePackOrSingleAmount(
  fragment: string
): { val: Rational; term: Term; numsUsed: number } | null {
  const nums = [...fragment.matchAll(/\$?(\d+(?:\.\d+)?)/g)];
  if (nums.length === 1) {
    const r = rationalFromDecimal(nums[0][1]);
    if (!r || r.numerator < 0) return null;
    return { val: r, term: ratDq(r), numsUsed: 1 };
  }
  if (nums.length === 2) {
    // Must carry a multiplicative group/unit cue (`of`, `each`, `apiece`, `per`, `for $X each`, `with Y in each`):
    if (
      !/\b(?:each|apiece|per|every)\b/i.test(fragment) &&
      !/\d+\s+[a-z][a-z-]*\s+of\s+\d+/i.test(fragment) &&
      !/\d+\s+[a-z][a-z-]*\s+with\s+\d+/i.test(fragment)
    ) {
      return null;
    }
    const r1 = rationalFromDecimal(nums[0][1]);
    const r2 = rationalFromDecimal(nums[1][1]);
    if (!r1 || !r2 || r1.numerator < 0 || r2.numerator < 0) return null;
    return {
      val: mulRatExact(r1, r2),
      term: tSym('rat.mul', [ratDq(r1), ratDq(r2)]),
      numsUsed: 2
    };
  }
  return null;
}

function splitStoryEvents(body: string): string[] {
  // First split by sentence terminators (`.` where NOT inside a decimal `3.5`!), `;`, `!`:
  const sentences = body
    .split(/(?<!\d)\.(?!\d)\s*|[!;]+\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const subClauses: string[] = [];
  for (const sent of sentences) {
    // Split coordinated event clauses:
    //   ", and then ...", " and then ...", ", then ...", " and a pen for 6 dollars"
    const parts = sent
      .split(
        /(?:,\s*and\s+then\s+|\s+and\s+then\s+|,\s*then\s+|,\s*and\s+(?=(?:he|she|it|they|[a-z]+)\s+|\b(?:shipped|sold|gave|ate|lost|spent|bought|received|got|baked|made|added|shared|divided|split)\b)|\s+and\s+(?=(?:a|an|\d+)\s+[a-z][a-z-]*\s+(?:for|at|costing)\s+\$?\d)|\s+and\s+(?=(?:shipped|sold|gave|ate|lost|spent|received|got|baked|made|shared|divided|split)\b))/i
      )
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    subClauses.push(...parts);
  }
  return subClauses;
}

export function parseSequentialStoryPrompt(text: string): SequentialStoryRewrite | null {
  const cleaned = text.trim();
  if (!/\?\s*$/.test(cleaned)) return null;

  const qIdx = cleaned.search(/\bhow\s+(?:many|much)\b(?![^]*\bhow\s+(?:many|much)\b)/i);
  if (qIdx < 0) return null;
  const body = cleaned.slice(0, qIdx).trim();
  const question = cleaned.slice(qIdx).trim();

  // Reject algebraic equations, ratios/proportions ("in 3 hours", "3 apples and 2 bananas cost 13"), and comparisons ("more than" / "times as"):
  if (/[=]/.test(body)) return null;
  if (/\b(?:more|fewer|less)\b[^.?]*\bthan\b/i.test(body) || /\btimes\s+as\s+(?:much|many)\b/i.test(body)) {
    return null;
  }
  if (/\d/.test(question)) return null;

  const allBodyNums = [...body.matchAll(/\d+(?:\.\d+)?/g)];
  // Strictly `>= 3` quantities in the body (1–2 quantity stories stay on existing parsers!):
  if (allBodyNums.length < 3) return null;

  const isMoneyBudget = /\b(?:dollars?|cents?|euros?|pounds?|money)\b/i.test(body) && /\b(?:how\s+much\s+(?:money|does|did|is)|dollars?\s+(?:left|remain|does))\b/i.test(question);

  const clauses = splitStoryEvents(body);
  if (clauses.length < 2) return null;

  const steps: StepOp[] = [];
  let totalNumsConsumed = 0;
  let lastActionSign: 'add' | 'sub' | null = null;

  for (let idx = 0; idx < clauses.length; idx += 1) {
    const clause = clauses[idx].replace(/^(?:then|next|after\s+that|later|finally)\s+/i, '').trim();
    const clauseNums = [...clause.matchAll(/\d+(?:\.\d+)?/g)];
    if (clauseNums.length === 0) continue;

    // Normalize `"a pen for 6 dollars"` / `"an eraser for $2"` -> `"1 pen for 6 dollars"` ONLY when no multiplier precedes `"for $N"`:
    const normalizedClause =
      clauseNums.length === 1 && /^(?:a|an)\s+[a-z][a-z-]*\s+(?:for|at|costing)\s+\$?\d/i.test(clause)
        ? clause
        : clause;

    if (idx === 0) {
      // Initial state clause: must NOT start with a pure loss/division without a prior balance
      if (SHARE_DIV_RE.test(normalizedClause) || LOSS_VERB_RE.test(normalizedClause)) return null;
      const amt = parsePackOrSingleAmount(normalizedClause);
      if (amt === null) return null;
      steps.push({ kind: 'init', val: amt.val, term: amt.term, numsUsed: amt.numsUsed });
      totalNumsConsumed += amt.numsUsed;
      continue;
    }

    // Equal-sharing division step ("shared them equally among 5 friends"):
    const shareMatch = normalizedClause.match(SHARE_DIV_RE);
    if (shareMatch !== null && clauseNums.length === 1) {
      const divR = rationalFromDecimal(shareMatch[1]);
      if (!divR || divR.numerator <= 0) return null;
      steps.push({ kind: 'div', divisor: divR, term: ratDq(divR), numsUsed: 1 });
      totalNumsConsumed += 1;
      lastActionSign = null;
      continue;
    }

    // Money budget purchase subtraction ("She bought 4 books for 9 dollars each", or coordinated "a pen for 6 dollars"):
    const isCoordinatedPurchase =
      isMoneyBudget &&
      (PURCHASE_COST_RE.test(normalizedClause) ||
        (lastActionSign === 'sub' && /^(?:a|an|\d+)\s+[a-z][a-z-]*\s+(?:for|at|costing)\s+\$?\d/i.test(normalizedClause)));

    if (isCoordinatedPurchase || LOSS_VERB_RE.test(normalizedClause)) {
      const amt = parsePackOrSingleAmount(normalizedClause);
      if (amt === null) return null;
      steps.push({ kind: 'sub', val: amt.val, term: amt.term, numsUsed: amt.numsUsed });
      totalNumsConsumed += amt.numsUsed;
      lastActionSign = 'sub';
      continue;
    }

    if (GAIN_VERB_RE.test(normalizedClause) || /\bmore\b/i.test(normalizedClause)) {
      const amt = parsePackOrSingleAmount(normalizedClause);
      if (amt === null) return null;
      steps.push({ kind: 'add', val: amt.val, term: amt.term, numsUsed: amt.numsUsed });
      totalNumsConsumed += amt.numsUsed;
      lastActionSign = 'add';
      continue;
    }

    // Unrecognized numeric event clause -> honestly abstain!
    return null;
  }

  // Every single number in `body` MUST be accounted for (`0` ignored quantities!):
  if (totalNumsConsumed !== allBodyNums.length || steps.length < 2 || steps[0].kind !== 'init') {
    return null;
  }

  // Question compatibility check:
  const hasDivStep = steps.some((s) => s.kind === 'div');
  const asksEachShare = /\b(?:each|per|every|apiece)\b/i.test(question);
  if (hasDivStep !== asksEachShare) return null;

  // Fold the ledger into a left-associated `rat.dq` term while checking non-negative invariant at EVERY step!
  let accVal = steps[0].val;
  let accTerm = steps[0].term;

  for (let i = 1; i < steps.length; i += 1) {
    const st = steps[i];
    if (st.kind === 'add') {
      accVal = addRatExact(accVal, st.val);
      accTerm = tSym('rat.add', [accTerm, st.term]);
    } else if (st.kind === 'sub') {
      accVal = subRatExact(accVal, st.val);
      if (evalRat(accVal) < 0) return null; // Negative intermediate inventory/money is invalid -> decline!
      accTerm = tSym('rat.sub', [accTerm, st.term]);
    } else if (st.kind === 'div') {
      const next = divRatExact(accVal, st.divisor);
      if (next === null || evalRat(next) < 0) return null;
      accVal = next;
      accTerm = tSym('rat.div', [accTerm, st.term]);
    }
  }

  // Discrete item queries ("how many crates / muffins / stickers") require exact integer final balance:
  if (/^how\s+many\b/i.test(question) && accVal.denominator !== 1) {
    return null;
  }

  return {
    drill: 'sequential-story-rat',
    term: accTerm,
    fuel: SEQ_STORY_RAT_FUEL
  };
}
