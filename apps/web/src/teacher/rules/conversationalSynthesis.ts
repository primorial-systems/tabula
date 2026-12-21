/**
 * CONVERSATIONAL EXAMPLE-TO-RULE PROGRAM SYNTHESIS (Phase 16C).
 *
 * Allows a teacher or user to define an unauthored operator (such as `gcf` /
 * `gcd` or any custom algebraic function `combine(x, y)`, `score(a, b)`, `f(x)`)
 * directly by giving input-output examples in natural conversation:
 *
 *   - "The gcf of 12 and 8 is 4. The gcf of 15 and 10 is 5. The gcf of 21 and 14 is 7. The gcf of 18 and 12 is 6."
 *   - "Suppose combine(2, 3) = 7, combine(4, 5) = 13, combine(1, 6) = 8, and combine(5, 2) = 12."
 *
 * Once `>= 3` consistent examples accumulate for a function head, runs
 * `induceRuleSet` (structural, measure/Euclidean, scalar, and Zipper algebraic
 * enumerator) with strict MDL compression and leave-one-out generalization
 * verification before registering the induced `RewriteRule` into `RuleStore`.
 */

import { reduce } from './engine';
import { induceRuleSet, type InductionInstance } from './induction';
import { natFromDecimal } from './peano';
import { prettyTerm, tSym, termBits, termToString, type Term } from './terms';
import { RuleStore, type RewriteRule } from './types';

export interface ParsedFunctionExample {
  /** Surface operator name as spoken ("gcf", "combine", "f"). */
  readonly displayName: string;
  /** Canonical rewrite head ("nat.gcd" for gcf/gcd, or "user.<name>"). */
  readonly ruleHead: string;
  /** Drill slot cleared on adoption, if any ("gcf" for nat.gcd). */
  readonly drillSlot: string | null;
  readonly args: readonly number[];
  readonly output: number;
}

export interface ConversationalSynthesisResult {
  readonly adopted: boolean;
  readonly pendingCount: number;
  readonly displayName: string;
  readonly ruleHead: string;
  readonly drillSlot: string | null;
  readonly rules: readonly RewriteRule[];
  readonly response: string;
}

const RESERVED_BUILTIN_OP_NAMES = new Set([
  'sum',
  'total',
  'product',
  'difference',
  'quotient',
  'remainder',
  'square',
  'cube',
  'average',
  'mean',
  'area',
  'volume',
  'speed',
  'density',
  'force',
  'sin',
  'cos',
  'tan',
  'log'
]);

const GCF_ALIASES = new Set(['gcf', 'gcd', 'greatest common factor', 'greatest common divisor']);

function canonicalizeOpName(raw: string): { displayName: string; ruleHead: string; drillSlot: string | null } | null {
  const norm = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (GCF_ALIASES.has(norm)) {
    return { displayName: norm === 'gcd' ? 'gcd' : 'gcf', ruleHead: 'nat.gcd', drillSlot: 'gcf' };
  }
  if (!/^[a-z][a-z0-9_]{0,20}$/.test(norm)) return null;
  if (RESERVED_BUILTIN_OP_NAMES.has(norm)) return null;
  return { displayName: norm, ruleHead: `user.${norm}`, drillSlot: null };
}

function validSmallNat(n: number): boolean {
  return Number.isInteger(n) && n >= 0 && n <= 200;
}

/**
 * Extract one or more `(op, args, output)` examples from a declarative turn.
 * Returns `[]` on questions or unrelated prose.
 */
export function parseConversationalRuleExamples(text: string): ParsedFunctionExample[] {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.includes('?')) return [];

  const stripLead = trimmed.replace(/^(?:suppose|let|given(?:\s+that)?|for\s+example|examples?:)\s+/i, '');
  const out: ParsedFunctionExample[] = [];
  const seenKeys = new Set<string>();

  const pushExample = (rawName: string, args: number[], output: number): void => {
    const op = canonicalizeOpName(rawName);
    if (op === null) return;
    if (args.length < 1 || args.length > 2) return;
    if (!args.every(validSmallNat) || !Number.isInteger(output) || output < 0 || output > 10_000) return;
    const key = `${op.ruleHead}(${args.join(',')})=${output}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    out.push({
      displayName: op.displayName,
      ruleHead: op.ruleHead,
      drillSlot: op.drillSlot,
      args,
      output
    });
  };

  // Shape 1: Functional call syntax `fn(a, b) = c` or `fn(a) is c` (supports multiple in one sentence).
  const callRegex = /\b([a-z][a-z0-9_]{0,20})\s*\(\s*(\d+)(?:\s*,\s*(\d+))?\s*\)\s*(?:=|equals|is)\s*(\d+)\b/gi;
  for (const hit of stripLead.matchAll(callRegex)) {
    const fnName = hit[1];
    const a = Number(hit[2]);
    const b = hit[3] !== undefined ? Number(hit[3]) : null;
    const res = Number(hit[4]);
    pushExample(fnName, b === null ? [a] : [a, b], res);
  }

  // Shape 2: Natural English phrasing per clause:
  // "the gcf of 12 and 8 is 4", "combine of 2 and 3 equals 7"
  const clauses = stripLead
    .split(/[.;]|,\s*(?:and\s+)?|\band\s+(?=(?:the\s+)?[a-z][a-z\s_]{0,28}\s+of\s+\d)/i)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

  for (const clause of clauses) {
    const englishBin = clause.match(
      /^(?:the\s+)?(greatest\s+common\s+(?:factor|divisor)|[a-z][a-z0-9_]{0,20})\s+of\s+(\d+)\s+and\s+(\d+)\s+(?:is|equals|=)\s+(\d+)$/i
    );
    if (englishBin !== null) {
      pushExample(englishBin[1], [Number(englishBin[2]), Number(englishBin[3])], Number(englishBin[4]));
      continue;
    }
    const englishUnary = clause.match(
      /^(?:the\s+)?([a-z][a-z0-9_]{0,20})\s+of\s+(\d+)\s+(?:is|equals|=)\s+(\d+)$/i
    );
    if (englishUnary !== null) {
      pushExample(englishUnary[1], [Number(englishUnary[2])], Number(englishUnary[3]));
    }
  }

  return out;
}

/**
 * Accumulate examples in `ledger` and attempt verified rule synthesis via
 * `induceRuleSet` + leave-one-out check when `>= 3` examples are available.
 */
export function ingestExamplesAndSynthesize(
  ruleStore: RuleStore,
  ledger: Map<string, Array<{ args: readonly number[]; output: number; displayName: string; drillSlot: string | null }>>,
  examples: readonly ParsedFunctionExample[]
): ConversationalSynthesisResult | null {
  if (examples.length === 0) return null;

  let touchedHead: string | null = null;
  for (const ex of examples) {
    touchedHead = ex.ruleHead;
    const list = ledger.get(ex.ruleHead) ?? [];
    const argKey = ex.args.join(',');
    const existingIdx = list.findIndex((item) => item.args.join(',') === argKey);
    const entry = { args: ex.args, output: ex.output, displayName: ex.displayName, drillSlot: ex.drillSlot };
    if (existingIdx >= 0) list[existingIdx] = entry;
    else list.push(entry);
    ledger.set(ex.ruleHead, list);
  }

  if (touchedHead === null) return null;
  const bucket = ledger.get(touchedHead) ?? [];
  if (bucket.length === 0) return null;
  const meta = bucket[bucket.length - 1];
  const arity = meta.args.length;
  const sameArity = bucket.filter((b) => b.args.length === arity);

  if (sameArity.length < 3) {
    return {
      adopted: false,
      pendingCount: sameArity.length,
      displayName: meta.displayName,
      ruleHead: touchedHead,
      drillSlot: meta.drillSlot,
      rules: [],
      response: `Noted ${sameArity.length} example${sameArity.length === 1 ? '' : 's'} for ${meta.displayName} — give me ${3 - sameArity.length} more so I can synthesize and verify a general rule.`
    };
  }

  const instances: InductionInstance[] = sameArity.map((row) => ({
    args: row.args.map((v) => natFromDecimal(v)),
    answer: natFromDecimal(row.output)
  }));

  const fullInstanceBits = instances.reduce(
    (sum, inst) => sum + termBits(tSym(touchedHead!, [...inst.args])) + termBits(inst.answer) + 16,
    0
  );

  const candidate = induceRuleSet(ruleStore, touchedHead, instances, {
    instanceBits: fullInstanceBits,
    baseline: 0.05,
    schema: 'auto'
  });

  if (candidate === null || candidate.length === 0) {
    return {
      adopted: false,
      pendingCount: sameArity.length,
      displayName: meta.displayName,
      ruleHead: touchedHead,
      drillSlot: meta.drillSlot,
      rules: [],
      response: `I recorded ${sameArity.length} examples for ${meta.displayName}, but no general rule in my library compresses them yet — another example may disambiguate it.`
    };
  }

  // Leave-One-Out Generalization Verification when >= 4 examples exist:
  // train on N-1 examples and verify the induced rule predicts the held-out Nth example!
  if (sameArity.length >= 4) {
    const heldOutIdx = sameArity.length - 1;
    const subTrain = instances.filter((_, idx) => idx !== heldOutIdx);
    const heldOut = instances[heldOutIdx];
    const subBits = subTrain.reduce(
      (sum, inst) => sum + termBits(tSym(touchedHead!, [...inst.args])) + termBits(inst.answer) + 16,
      0
    );
    const subCandidate = induceRuleSet(ruleStore, touchedHead, subTrain, {
      instanceBits: subBits,
      baseline: 0.05,
      schema: 'auto'
    });
    if (subCandidate === null) {
      return {
        adopted: false,
        pendingCount: sameArity.length,
        displayName: meta.displayName,
        ruleHead: touchedHead,
        drillSlot: meta.drillSlot,
        rules: [],
        response: `I recorded ${sameArity.length} examples for ${meta.displayName}, but the candidate rule did not yet generalize cleanly on held-out verification.`
      };
    }
    const candidateNames = new Set([touchedHead, ...subCandidate.map((r) => r.name)]);
    const lib = ruleStore.all().filter((r) => !candidateNames.has(r.name));
    const probe = new RuleStore([...lib, ...subCandidate], ruleStore.allDenials());
    const check = reduce(probe, tSym(touchedHead, [...heldOut.args]), { fuel: 10_000 });
    if (check.outcome.status !== 'normal' || termToString(check.outcome.term) !== termToString(heldOut.answer)) {
      return {
        adopted: false,
        pendingCount: sameArity.length,
        displayName: meta.displayName,
        ruleHead: touchedHead,
        drillSlot: meta.drillSlot,
        rules: [],
        response: `I recorded ${sameArity.length} examples for ${meta.displayName}, but held-out verification rejected the candidate rule — could you give one more example?`
      };
    }
  }

  const ruleText = candidate.map((r) => `${prettyTerm(r.lhs)} -> ${prettyTerm(r.rhs)}`).join('; ');
  return {
    adopted: true,
    pendingCount: sameArity.length,
    displayName: meta.displayName,
    ruleHead: touchedHead,
    drillSlot: meta.drillSlot,
    rules: candidate,
    response: `I think I synthesized a general rule for ${meta.displayName} from ${sameArity.length} examples (${ruleText}).`
  };
}

/**
 * Parse a query invoking a synthesized `user.<fn>` rule in `ruleStore`:
 *   - "What is combine(9, 4)?" / "Evaluate combine(9, 4)" / "combine(9, 4)"
 *   - "What is the combine of 9 and 4?"
 */
export function parseSynthesizedFunctionQuery(prompt: string, ruleStore?: RuleStore): { head: string; term: Term } | null {
  if (ruleStore === undefined) return null;
  const cleaned = prompt.trim().replace(/[?.!]+$/, '').trim();
  const callMatch = cleaned.match(
    /^(?:(?:what\s+is|compute|evaluate|calculate|find)\s+)?([a-z][a-z0-9_]{0,20})\s*\(\s*(\d+)(?:\s*,\s*(\d+))?\s*\)$/i
  );
  if (callMatch !== null) {
    const fn = callMatch[1].toLowerCase();
    const a = Number(callMatch[2]);
    const b = callMatch[3] !== undefined ? Number(callMatch[3]) : null;
    const args = b === null ? [a] : [a, b];
    if (!args.every((n) => Number.isInteger(n) && n >= 0 && n <= 2_000)) return null;
    const head = GCF_ALIASES.has(fn) ? 'nat.gcd' : `user.${fn}`;
    const exists = ruleStore.all().some((r) => r.name === head && r.active && !ruleStore.isStopped(r.id));
    if (!exists && head !== 'nat.gcd') return null;
    return { head, term: tSym(head, args.map((v) => natFromDecimal(v))) };
  }

  const englishMatch = cleaned.match(
    /^(?:what\s+is|compute|evaluate|calculate|find)\s+(?:the\s+)?([a-z][a-z0-9_]{0,20})\s+of\s+(\d+)(?:\s+and\s+(\d+))?$/i
  );
  if (englishMatch !== null) {
    const fn = englishMatch[1].toLowerCase();
    if (RESERVED_BUILTIN_OP_NAMES.has(fn) || GCF_ALIASES.has(fn)) return null;
    const a = Number(englishMatch[2]);
    const b = englishMatch[3] !== undefined ? Number(englishMatch[3]) : null;
    const args = b === null ? [a] : [a, b];
    if (!args.every((n) => Number.isInteger(n) && n >= 0 && n <= 2_000)) return null;
    const head = `user.${fn}`;
    const exists = ruleStore.all().some((r) => r.name === head && r.active && !ruleStore.isStopped(r.id));
    if (!exists) return null;
    return { head, term: tSym(head, args.map((v) => natFromDecimal(v))) };
  }

  return null;
}
