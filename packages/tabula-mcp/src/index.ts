/**
 * @primorial/tabula-mcp — Zero-Hallucination Epistemic Memory & Symbolic
 * Derivation Model Context Protocol (MCP) Server (Phase 9A).
 *
 * Exposes 6 fail-closed epistemic tools over JSON-RPC 2.0:
 *   1. `tabula_ask`
 *   2. `tabula_teach_fact`
 *   3. `tabula_audit_claim`
 *   4. `tabula_derive_math`
 *   5. `tabula_propose_conjecture`
 *   6. `tabula_explain_provenance`
 *
 * Every tool response is audited by `verifyMcpSoundness` before returning:
 *   - Every cited `traceId` MUST resolve in `SemanticObserver.getMemoryBank()`.
 *   - Every cited `edge` MUST resolve in the stored typed relation graph.
 *   - Every factual assertion (`operator`, `recall`, `teach`) MUST carry
 *     non-empty provenance (`traceIds`, `edges`, or `ruleIds`); ungrounded
 *     queries abstain honestly (`mode: 'ask'`), and Popperian conjectures
 *     carry explicit `[Conjecture]` tagging + `falsifiableProbe`.
 */

import {
  RelationalHologram,
  SemanticObserver,
  createDefaultOpenCoreExtensions,
  fnv1a,
  loadOptionalExtensionSuite,
  type TabulaExtensionSuite
} from '@primorial/tabula-core';

export type EpistemicPredicate =
  | 'is-a'
  | 'has-part'
  | 'has-property'
  | 'capable-of'
  | 'used-for'
  | 'made-of'
  | 'located-in'
  | 'causes'
  | 'requires'
  | 'opposite-of';

export interface EpistemicEdge {
  subject: string;
  predicate: EpistemicPredicate;
  object: string;
  traceId: string;
  statement: string;
}

export interface EpistemicNegation {
  subject: string;
  predicate: EpistemicPredicate;
  object: string;
  traceId: string;
  statement: string;
}

export interface McpEdgeRef {
  subject: string;
  predicate: string;
  object: string;
}

export interface McpProvenance {
  traceIds: string[];
  edges: McpEdgeRef[];
  ruleIds?: string[];
  falsifiableProbe?: string;
}

export interface McpSoundnessReport {
  sound: boolean;
  danglingTraceIds: string[];
  danglingEdges: string[];
  unbackedAssertions: string[];
}

export type TabulaMcpMode =
  | 'operator'
  | 'recall'
  | 'ask'
  | 'conjecture'
  | 'audit'
  | 'teach'
  | 'explanation';

export interface TabulaMcpEnvelope {
  text: string;
  mode: TabulaMcpMode;
  provenance: McpProvenance;
  soundness: McpSoundnessReport;
  details?: Record<string, unknown>;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

export const TABULA_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'tabula_ask',
    description:
      'Query Tabula epistemic memory with multi-hop taxonomic inheritance, exception blocking, and honest abstention when ungrounded.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Natural-language question (e.g. "Is a penguin a bird?", "Can a penguin fly?", "What is obsidian?").'
        }
      },
      required: ['query'],
      additionalProperties: false
    }
  },
  {
    name: 'tabula_teach_fact',
    description:
      'Teach Tabula a one-shot declarative fact, definition, or explicit exception/negation and persist its trace in CompactMemoryBank.',
    inputSchema: {
      type: 'object',
      properties: {
        statement: {
          type: 'string',
          description: 'Declarative fact or exception (e.g. "A penguin is a bird.", "A penguin cannot fly.", "Obsidian means volcanic glass.").'
        }
      },
      required: ['statement'],
      additionalProperties: false
    }
  },
  {
    name: 'tabula_audit_claim',
    description:
      'Audit whether a factual claim is confirmed, refuted (by negation or signed plaquette-holonomy antonym cycle), or unverified in Tabula.',
    inputSchema: {
      type: 'object',
      properties: {
        claim: {
          type: 'string',
          description: 'Candidate declarative claim to audit (e.g. "A robin can fly", "A penguin can fly", "A whale is a fish").'
        }
      },
      required: ['claim'],
      additionalProperties: false
    }
  },
  {
    name: 'tabula_derive_math',
    description:
      'Derive exact arbitrary-precision integer, decimal-rational (p/q), modulo/GCD, or linear-equation results with a step-by-step symbolic proof trace.',
    inputSchema: {
      type: 'object',
      properties: {
        expression: {
          type: 'string',
          description: 'Arithmetic expression or linear equation (e.g. "999,999 / 37", "0.125 + 0.375", "gcd(1071, 462)", "3 * x + 9 = 30").'
        }
      },
      required: ['expression'],
      additionalProperties: false
    }
  },
  {
    name: 'tabula_propose_conjecture',
    description:
      'Propose a falsifiable Popperian analogy conjecture ([Conjecture] + concrete verification probe) from structural Jaccard sibling overlap without asserting unverified truth.',
    inputSchema: {
      type: 'object',
      properties: {
        subject: {
          type: 'string',
          description: 'Target concept for structural analogy (e.g. "falcon").'
        },
        predicate: {
          type: 'string',
          description: 'Optional target relation predicate (e.g. "capable-of", "has-part").'
        },
        object: {
          type: 'string',
          description: 'Optional target object to test by analogy (e.g. "soar").'
        }
      },
      required: ['subject'],
      additionalProperties: false
    }
  },
  {
    name: 'tabula_explain_provenance',
    description:
      'Deterministically verbalize the cited edges, memory traces, or symbolic rewrite rules backing the previous answer (or a specific query).',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Optional query to run and explain immediately; omit to explain the most recent answer.'
        }
      },
      additionalProperties: false
    }
  }
];

const FIRST_64_PRIMES: readonly number[] = [
  2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53,
  59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113, 127, 131,
  137, 139, 149, 151, 157, 163, 167, 173, 179, 181, 191, 193, 197, 199, 211, 223,
  227, 229, 233, 239, 241, 251, 257, 263, 269, 271, 277, 281, 283, 293, 307, 311
];

const INHERITABLE_PREDS = new Set<EpistemicPredicate>([
  'has-part',
  'has-property',
  'capable-of',
  'used-for',
  'made-of',
  'requires',
  'causes'
]);

function normalizeConcept(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[.,?!;:"']+|[,?!;:"'.]+$/g, '')
    .replace(/^(?:a|an|the)\s+/i, '')
    .trim();
}

function deterministicSignature(text: string): number[] {
  const words = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
  const chosen = new Set<number>();
  const seeds = words.length > 0 ? words : [text.toLowerCase()];
  let salt = 0;
  while (chosen.size < 4 && salt < 32) {
    const token = seeds[salt % seeds.length];
    const h = fnv1a(`${token}:${salt}`);
    chosen.add(FIRST_64_PRIMES[h % FIRST_64_PRIMES.length]);
    salt += 1;
  }
  return [...chosen];
}

function verbForPredicate(pred: string, obj: string): string {
  switch (pred) {
    case 'is-a':
      return /^[aeiou]/i.test(obj) ? 'is an' : 'is a';
    case 'has-part':
      return 'has';
    case 'has-property':
      return 'is';
    case 'capable-of':
      return 'can';
    case 'used-for':
      return 'is used for';
    case 'made-of':
      return 'is made of';
    case 'located-in':
      return 'is located in';
    case 'causes':
      return 'causes';
    case 'requires':
      return 'requires';
    case 'opposite-of':
      return 'is the opposite of';
    default:
      return pred;
  }
}

function questionForTriple(subject: string, predicate: string, object: string): string {
  const art = /^[aeiou]/i.test(subject) ? 'an' : 'a';
  switch (predicate) {
    case 'is-a': {
      const oArt = /^[aeiou]/i.test(object) ? 'an' : 'a';
      return `Is ${art} ${subject} ${oArt} ${object}?`;
    }
    case 'capable-of':
      return `Can ${art} ${subject} ${object}?`;
    case 'has-part':
      return `Does ${art} ${subject} have ${object}?`;
    case 'made-of':
      return `Is ${art} ${subject} made of ${object}?`;
    case 'has-property':
      return `Is ${art} ${subject} ${object}?`;
    default:
      return `Does ${subject} ${predicate} ${object}?`;
  }
}

// ── Exact Arbitrary-Precision Rational & Linear Equation Symbolic Evaluator ─

interface ExactRational {
  num: bigint;
  den: bigint;
}

function gcdBig(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

function makeRat(num: bigint, den = 1n): ExactRational {
  if (den === 0n) throw new Error('Division by zero');
  const sign = den < 0n ? -1n : 1n;
  const n = num * sign;
  const d = den * sign;
  const g = gcdBig(n, d);
  return { num: n / g, den: d / g };
}

function addRat(a: ExactRational, b: ExactRational): ExactRational {
  return makeRat(a.num * b.den + b.num * a.den, a.den * b.den);
}
function subRat(a: ExactRational, b: ExactRational): ExactRational {
  return makeRat(a.num * b.den - b.num * a.den, a.den * b.den);
}
function mulRat(a: ExactRational, b: ExactRational): ExactRational {
  return makeRat(a.num * b.num, a.den * b.den);
}
function divRat(a: ExactRational, b: ExactRational): ExactRational {
  if (b.num === 0n) throw new Error('Division by zero');
  return makeRat(a.num * b.den, a.den * b.num);
}

function formatRat(r: ExactRational): string {
  if (r.den === 1n) return r.num.toString();
  // Also show exact terminating decimal when denominator has only factors 2 and 5:
  let d = r.den;
  let twos = 0;
  let fives = 0;
  while (d % 2n === 0n) {
    d /= 2n;
    twos += 1;
  }
  while (d % 5n === 0n) {
    d /= 5n;
    fives += 1;
  }
  if (d === 1n && Math.max(twos, fives) <= 12) {
    const places = Math.max(twos, fives);
    const scale = 10n ** BigInt(places);
    const scaled = (r.num < 0n ? -r.num : r.num) * (scale / r.den);
    const signStr = r.num < 0n ? '-' : '';
    const raw = scaled.toString().padStart(places + 1, '0');
    const intPart = raw.slice(0, raw.length - places);
    const fracPart = raw.slice(raw.length - places).replace(/0+$/, '');
    const dec = fracPart.length > 0 ? `${signStr}${intPart}.${fracPart}` : `${signStr}${intPart}`;
    return `${r.num.toString()}/${r.den.toString()} (${dec})`;
  }
  return `${r.num.toString()}/${r.den.toString()}`;
}

interface AffinePoly {
  /** `a * x + b` */
  a: ExactRational;
  b: ExactRational;
}

interface MathDerivationResult {
  answerText: string;
  valueDisplay: string;
  ruleIds: string[];
  steps: string[];
}

function deriveExactMath(rawExpression: string): MathDerivationResult | null {
  let cleaned = rawExpression
    .trim()
    .replace(/^what\s+is\s+/i, '')
    .replace(/^solve(?:\s+for\s+x)?[:\s]+/i, '')
    .replace(/\?+$/, '')
    .replace(/(\d),(\d{3})(?=\D|$)/g, '$1$2')
    .replace(/(\d),(\d{3})(?=\D|$)/g, '$1$2')
    .replace(/÷/g, '/')
    .replace(/×/g, '*')
    .replace(/\bdivided\s+by\b/gi, '/')
    .replace(/\btimes\b/gi, '*')
    .replace(/\bplus\b/gi, '+')
    .replace(/\bminus\b/gi, '-')
    .replace(/\bmod(?:ulo)?\b/gi, '%')
    .trim();

  if (cleaned.length === 0) return null;

  const steps: string[] = [];
  const rules = new Set<string>();

  // Special functional forms: `gcd(a, b)` / `lcm(a, b)`
  const gcdMatch = /^(gcd|lcm)\(\s*(-?\d+)\s*,\s*(-?\d+)\s*\)$/i.exec(cleaned);
  if (gcdMatch !== null) {
    const fn = gcdMatch[1].toLowerCase();
    const a = BigInt(gcdMatch[2]);
    const b = BigInt(gcdMatch[3]);
    let x = a < 0n ? -a : a;
    let y = b < 0n ? -b : b;
    while (y !== 0n) {
      const q = x / y;
      const rem = x % y;
      steps.push(`euclid.step: ${x} = ${q} * ${y} + ${rem}`);
      x = y;
      y = rem;
    }
    rules.add('rat.dgcd');
    if (fn === 'gcd') {
      const val = x.toString();
      return {
        answerText: `The answer is ${val}.`,
        valueDisplay: val,
        ruleIds: [...rules],
        steps
      };
    }
    rules.add('nat.lcm');
    const lcmVal = x === 0n ? '0' : (((a < 0n ? -a : a) / x) * (b < 0n ? -b : b)).toString();
    steps.push(`lcm.reduce: |${a} * ${b}| / ${x} = ${lcmVal}`);
    return {
      answerText: `The answer is ${lcmVal}.`,
      valueDisplay: lcmVal,
      ruleIds: [...rules],
      steps
    };
  }

  // Tokenize affine/rational arithmetic expression or equation (`LHS = RHS`):
  const tokenizeMath = (expr: string): string[] | null => {
    const tokens: string[] = [];
    let i = 0;
    while (i < expr.length) {
      const ch = expr[i];
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }
      if ('+-*/%()=' .includes(ch)) {
        tokens.push(ch);
        i += 1;
        continue;
      }
      if (/[xX]/.test(ch)) {
        // Implicit multiplication like `3x` handled if previous token was a number:
        tokens.push('x');
        i += 1;
        continue;
      }
      if (/\d/.test(ch) || (ch === '.' && /\d/.test(expr[i + 1] ?? ''))) {
        let j = i;
        let dots = 0;
        while (j < expr.length && (/\d/.test(expr[j]) || expr[j] === '.')) {
          if (expr[j] === '.') dots += 1;
          j += 1;
        }
        if (dots > 1) return null;
        tokens.push(expr.slice(i, j));
        if (j < expr.length && /[xX]/.test(expr[j])) {
          tokens.push('*');
        }
        i = j;
        continue;
      }
      return null;
    }
    return tokens;
  };

  const parseSide = (tokens: readonly string[]): AffinePoly | null => {
    let pos = 0;
    const parseNumberLiteral = (tok: string): ExactRational => {
      if (!tok.includes('.')) {
        rules.add('dig.positional');
        return makeRat(BigInt(tok), 1n);
      }
      rules.add('rat.dq');
      const [intStr, fracStr] = tok.split('.');
      const scale = 10n ** BigInt(fracStr.length);
      const combined = BigInt((intStr || '0') + fracStr);
      const reduced = makeRat(combined, scale);
      steps.push(`rat.dq-canon: ${tok} -> ${reduced.num}/${reduced.den}`);
      return reduced;
    };

    const parseExpr = (): AffinePoly | null => {
      const first = parseTerm();
      if (first === null) return null;
      let left: AffinePoly = first;
      while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
        const op = tokens[pos++];
        const right = parseTerm();
        if (right === null) return null;
        if (op === '+') {
          rules.add(left.b.den === 1n && right.b.den === 1n ? 'dig.add' : 'rat.dadd');
          const next: AffinePoly = { a: addRat(left.a, right.a), b: addRat(left.b, right.b) };
          if (left.a.num === 0n && right.a.num === 0n) {
            steps.push(`add: ${formatRat(left.b)} + ${formatRat(right.b)} = ${formatRat(next.b)}`);
          }
          left = next;
        } else {
          rules.add(left.b.den === 1n && right.b.den === 1n ? 'dig.sub' : 'rat.dsub');
          const next: AffinePoly = { a: subRat(left.a, right.a), b: subRat(left.b, right.b) };
          if (left.a.num === 0n && right.a.num === 0n) {
            steps.push(`sub: ${formatRat(left.b)} - ${formatRat(right.b)} = ${formatRat(next.b)}`);
          }
          left = next;
        }
      }
      return left;
    };

    const parseTerm = (): AffinePoly | null => {
      const first = parseFactor();
      if (first === null) return null;
      let left: AffinePoly = first;
      while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '/' || tokens[pos] === '%')) {
        const op = tokens[pos++];
        const right = parseFactor();
        if (right === null) return null;
        if (op === '*') {
          // Reject nonlinear `x * x` in linear solver:
          if (left.a.num !== 0n && right.a.num !== 0n) return null;
          rules.add(left.b.den === 1n && right.b.den === 1n ? 'dig.mul' : 'rat.dmul');
          const next: AffinePoly =
            left.a.num !== 0n
              ? { a: mulRat(left.a, right.b), b: mulRat(left.b, right.b) }
              : { a: mulRat(right.a, left.b), b: mulRat(left.b, right.b) };
          if (left.a.num === 0n && right.a.num === 0n) {
            steps.push(`mul: ${formatRat(left.b)} * ${formatRat(right.b)} = ${formatRat(next.b)}`);
          }
          left = next;
        } else if (op === '/') {
          if (right.a.num !== 0n || right.b.num === 0n) return null;
          const next: AffinePoly = { a: divRat(left.a, right.b), b: divRat(left.b, right.b) };
          rules.add(next.b.den === 1n && left.b.den === 1n && right.b.den === 1n ? 'dig.div' : 'rat.ddiv');
          if (left.a.num === 0n) {
            steps.push(`div: ${formatRat(left.b)} / ${formatRat(right.b)} = ${formatRat(next.b)}`);
          }
          left = next;
        } else {
          // Exact integer modulo `%`:
          if (left.a.num !== 0n || right.a.num !== 0n) return null;
          if (left.b.den !== 1n || right.b.den !== 1n || right.b.num === 0n) return null;
          rules.add('dig.mod');
          const modBase: bigint = right.b.num < 0n ? -right.b.num : right.b.num;
          const rem: bigint = ((left.b.num % modBase) + modBase) % modBase;
          const next: AffinePoly = { a: makeRat(0n), b: makeRat(rem) };
          steps.push(`mod: ${left.b.num} % ${right.b.num} = ${rem}`);
          left = next;
        }
      }
      return left;
    };

    const parseFactor = (): AffinePoly | null => {
      if (pos >= tokens.length) return null;
      const tok = tokens[pos];
      if (tok === '+') {
        pos += 1;
        return parseFactor();
      }
      if (tok === '-') {
        pos += 1;
        const inner = parseFactor();
        if (inner === null) return null;
        return { a: makeRat(-inner.a.num, inner.a.den), b: makeRat(-inner.b.num, inner.b.den) };
      }
      if (tok === '(') {
        pos += 1;
        const inner = parseExpr();
        if (inner === null || tokens[pos] !== ')') return null;
        pos += 1;
        return inner;
      }
      if (tok === 'x') {
        pos += 1;
        return { a: makeRat(1n), b: makeRat(0n) };
      }
      if (/^\d+(?:\.\d+)?$/.test(tok)) {
        pos += 1;
        return { a: makeRat(0n), b: parseNumberLiteral(tok) };
      }
      return null;
    };

    const parsed = parseExpr();
    if (parsed === null || pos !== tokens.length) return null;
    return parsed;
  };

  try {
    const eqSides = cleaned.split('=');
    if (eqSides.length === 2) {
      const lhsTokens = tokenizeMath(eqSides[0]);
      const rhsTokens = tokenizeMath(eqSides[1]);
      if (lhsTokens === null || rhsTokens === null) return null;
      const lhs = parseSide(lhsTokens);
      const rhs = parseSide(rhsTokens);
      if (lhs === null || rhs === null) return null;
      const coeff = subRat(lhs.a, rhs.a);
      const rhsConst = subRat(rhs.b, lhs.b);
      if (coeff.num === 0n) return null;
      rules.add('alg.solve-linear');
      const solved = divRat(rhsConst, coeff);
      const disp = formatRat(solved);
      steps.push(`alg.isolate-x: (${formatRat(coeff)}) * x = ${formatRat(rhsConst)} => x = ${disp}`);
      return {
        answerText: `x = ${disp}.`,
        valueDisplay: disp,
        ruleIds: [...rules],
        steps
      };
    }
    if (eqSides.length === 1) {
      const toks = tokenizeMath(cleaned);
      if (toks === null) return null;
      const poly = parseSide(toks);
      if (poly === null || poly.a.num !== 0n) return null;
      const disp = formatRat(poly.b);
      if (steps.length === 0) steps.push(`eval: ${cleaned} = ${disp}`);
      return {
        answerText: `The answer is ${disp}.`,
        valueDisplay: disp,
        ruleIds: [...rules],
        steps
      };
    }
  } catch {
    return null;
  }
  return null;
}

// ── Statement & Question Parsers ─────────────────────────────────────────────

type ParsedStatement =
  | { kind: 'positive'; subject: string; predicate: EpistemicPredicate; object: string }
  | { kind: 'negative'; subject: string; predicate: EpistemicPredicate; object: string }
  | { kind: 'definition'; word: string; definition: string };

function parseDeclarativeStatement(raw: string): ParsedStatement | null {
  const s = raw.trim().replace(/[.!]+$/, '').trim();
  if (s.length === 0 || s.endsWith('?')) return null;

  // Definitions: `<word> means <def>` or `Define <word>: <def>`
  let m = /^(?:define\s+)?([a-z][a-z0-9 -]{0,40}?)\s+(?:means|is defined as)\s+(.+)$/i.exec(s);
  if (m !== null) {
    return { kind: 'definition', word: normalizeConcept(m[1]), definition: m[2].trim() };
  }

  // Negations (checked BEFORE positive patterns!):
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+(?:cannot|can't|can not)\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'negative', subject: normalizeConcept(m[1]), predicate: 'capable-of', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+(?:does not|doesn't|do not)\s+have\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'negative', subject: normalizeConcept(m[1]), predicate: 'has-part', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+is\s+not\s+made\s+of\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'negative', subject: normalizeConcept(m[1]), predicate: 'made-of', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+is\s+not\s+(?:a|an)\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'negative', subject: normalizeConcept(m[1]), predicate: 'is-a', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+is\s+not\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'negative', subject: normalizeConcept(m[1]), predicate: 'has-property', object: normalizeConcept(m[2]) };
  }

  // Positives:
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+is\s+the\s+opposite\s+of\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'positive', subject: normalizeConcept(m[1]), predicate: 'opposite-of', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+is\s+made\s+of\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'positive', subject: normalizeConcept(m[1]), predicate: 'made-of', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+is\s+used\s+for\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'positive', subject: normalizeConcept(m[1]), predicate: 'used-for', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+is\s+(?:located|found)\s+in\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'positive', subject: normalizeConcept(m[1]), predicate: 'located-in', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+can\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'positive', subject: normalizeConcept(m[1]), predicate: 'capable-of', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+(?:has|have)\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'positive', subject: normalizeConcept(m[1]), predicate: 'has-part', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+causes\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'positive', subject: normalizeConcept(m[1]), predicate: 'causes', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+requires\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'positive', subject: normalizeConcept(m[1]), predicate: 'requires', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+is\s+(?:a|an)\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'positive', subject: normalizeConcept(m[1]), predicate: 'is-a', object: normalizeConcept(m[2]) };
  }
  m = /^(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+is\s+([a-z][a-z0-9 -]*)$/i.exec(s);
  if (m !== null) {
    return { kind: 'positive', subject: normalizeConcept(m[1]), predicate: 'has-property', object: normalizeConcept(m[2]) };
  }
  return null;
}

type ParsedQuestion =
  | { kind: 'yes-no'; subject: string; predicate: EpistemicPredicate; object: string }
  | { kind: 'define'; word: string };

function parseQuestion(raw: string): ParsedQuestion | null {
  const q = raw.trim().replace(/\?+$/, '').trim();
  let m = /^is\s+(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+made\s+of\s+([a-z][a-z0-9 -]*)$/i.exec(q);
  if (m !== null) return { kind: 'yes-no', subject: normalizeConcept(m[1]), predicate: 'made-of', object: normalizeConcept(m[2]) };

  m = /^is\s+(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+(?:a|an)\s+([a-z][a-z0-9 -]*)$/i.exec(q);
  if (m !== null) return { kind: 'yes-no', subject: normalizeConcept(m[1]), predicate: 'is-a', object: normalizeConcept(m[2]) };

  m = /^can\s+(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+([a-z][a-z0-9 -]*)$/i.exec(q);
  if (m !== null) return { kind: 'yes-no', subject: normalizeConcept(m[1]), predicate: 'capable-of', object: normalizeConcept(m[2]) };

  m = /^(?:does|do)\s+(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+have\s+([a-z][a-z0-9 -]*)$/i.exec(q);
  if (m !== null) return { kind: 'yes-no', subject: normalizeConcept(m[1]), predicate: 'has-part', object: normalizeConcept(m[2]) };

  m = /^is\s+(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)\s+([a-z][a-z0-9 -]*)$/i.exec(q);
  if (m !== null) return { kind: 'yes-no', subject: normalizeConcept(m[1]), predicate: 'has-property', object: normalizeConcept(m[2]) };

  m = /^what\s+(?:is|does)\s+(?:a|an|the)?\s*([a-z][a-z0-9 -]*?)(?:\s+mean)?$/i.exec(q);
  if (m !== null) return { kind: 'define', word: normalizeConcept(m[1]) };

  return null;
}

// ── Tabula Epistemic Engine & MCP Server ─────────────────────────────────────

export interface TabulaMcpServerOptions {
  /** Optional live Tabula HTTP server URL (e.g. `http://127.0.0.1:8787`). */
  serverUrl?: string;
  /** Optional override path for `@primorial/tabula-enterprise` module discovery. */
  enterpriseModulePath?: string;
}

export class TabulaMcpServer {
  private readonly observer: SemanticObserver;
  private readonly hologram = new RelationalHologram({ slots: 128 });
  private readonly edges = new Map<string, EpistemicEdge>();
  private readonly negations = new Map<string, EpistemicNegation>();
  private readonly definitions = new Map<string, { word: string; definition: string; traceId: string }>();
  private extensionSuite: TabulaExtensionSuite = createDefaultOpenCoreExtensions();
  private lastSubstantiveEnvelope: { query: string; envelope: TabulaMcpEnvelope; mathSteps?: string[] } | null = null;
  private initialized = false;

  constructor(private readonly options: TabulaMcpServerOptions = {}) {
    this.observer = new SemanticObserver({
      primeCount: 64,
      gridSize: 128,
      memoryMode: 'compact'
    });
  }

  async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    await this.observer.initialize();
    this.extensionSuite = await loadOptionalExtensionSuite({
      fallbackModulePath: this.options.enterpriseModulePath
    });
    this.initialized = true;
  }

  /** Retrieve the active extension suite (`tabula-open-core-v2` or `@primorial/tabula-enterprise`). */
  getExtensionSuite(): TabulaExtensionSuite {
    return this.extensionSuite;
  }

  dispose(): void {
    this.observer.dispose();
  }

  private edgeKey(subject: string, predicate: string, object: string): string {
    return `${subject}\u0000${predicate}\u0000${object}`;
  }

  private storeBackedTrace(content: string, kind: string): string {
    this.observer.observe({ kind: 'text', content });
    const trace = this.observer.storeMemory(content, {
      metadata: { kind }
    });
    if (trace === null) {
      throw new Error(`Failed to store memory trace for "${content}"`);
    }
    return trace.id;
  }

  /**
   * Fail-closed Soundness Gate (`verifyMcpSoundness`):
   * Every cited `traceId` MUST exist in `CompactMemoryBank`, every cited `edge`
   * MUST exist in `this.edges` (or `this.negations` when refuting), and every
   * factual assertion (`operator`, `recall`, `teach`) MUST carry at least one
   * backing `traceId`, `edge`, or `ruleId`.
   */
  verifySoundness(envelope: Omit<TabulaMcpEnvelope, 'soundness'>): TabulaMcpEnvelope {
    const bank = this.observer.getMemoryBank();
    const danglingTraceIds: string[] = [];
    for (const id of envelope.provenance.traceIds) {
      if (bank.get(id) === null) danglingTraceIds.push(id);
    }

    const danglingEdges: string[] = [];
    for (const e of envelope.provenance.edges) {
      const k = this.edgeKey(e.subject, e.predicate, e.object);
      if (!this.edges.has(k) && !this.negations.has(k)) {
        danglingEdges.push(`${e.subject} ${e.predicate} ${e.object}`);
      }
    }

    const unbackedAssertions: string[] = [];
    const hasBacking =
      envelope.provenance.traceIds.length > 0 ||
      envelope.provenance.edges.length > 0 ||
      (envelope.provenance.ruleIds?.length ?? 0) > 0;

    if (
      (envelope.mode === 'operator' || envelope.mode === 'recall' || envelope.mode === 'teach') &&
      !hasBacking
    ) {
      unbackedAssertions.push(envelope.text);
    }
    if (
      envelope.mode === 'conjecture' &&
      (!envelope.text.includes('[Conjecture]') || !envelope.provenance.falsifiableProbe)
    ) {
      unbackedAssertions.push('conjecture missing mandatory [Conjecture] tag or falsifiableProbe');
    }

    const soundness: McpSoundnessReport = {
      sound:
        danglingTraceIds.length === 0 &&
        danglingEdges.length === 0 &&
        unbackedAssertions.length === 0,
      danglingTraceIds,
      danglingEdges,
      unbackedAssertions
    };

    return { ...envelope, soundness };
  }

  /** Find shortest undenied `is-a` chain `child -> ... -> ancestor` (`<= 6` hops). */
  private findIsaChain(child: string, ancestor: string): EpistemicEdge[] | null {
    if (child === ancestor) return [];
    if (this.negations.has(this.edgeKey(child, 'is-a', ancestor))) return null;
    const seen = new Set<string>([child]);
    let frontier: Array<{ node: string; path: EpistemicEdge[] }> = [{ node: child, path: [] }];
    for (let depth = 0; depth < 6 && frontier.length > 0; depth += 1) {
      const next: Array<{ node: string; path: EpistemicEdge[] }> = [];
      for (const cur of frontier) {
        for (const e of this.edges.values()) {
          if (e.subject !== cur.node || e.predicate !== 'is-a') continue;
          if (this.negations.has(this.edgeKey(e.subject, 'is-a', e.object))) continue;
          const nextPath = [...cur.path, e];
          if (e.object === ancestor) return nextPath;
          if (!seen.has(e.object)) {
            seen.add(e.object);
            next.push({ node: e.object, path: nextPath });
          }
        }
      }
      frontier = next;
    }
    return null;
  }

  /** Collect all reachable `is-a` ancestors `(ancestor, chain)` up to 6 hops. */
  private reachableAncestors(subject: string): Array<{ ancestor: string; chain: EpistemicEdge[] }> {
    const out: Array<{ ancestor: string; chain: EpistemicEdge[] }> = [];
    const seen = new Set<string>([subject]);
    let frontier: Array<{ node: string; path: EpistemicEdge[] }> = [{ node: subject, path: [] }];
    for (let depth = 0; depth < 6 && frontier.length > 0; depth += 1) {
      const next: Array<{ node: string; path: EpistemicEdge[] }> = [];
      for (const cur of frontier) {
        for (const e of this.edges.values()) {
          if (e.subject !== cur.node || e.predicate !== 'is-a') continue;
          if (this.negations.has(this.edgeKey(e.subject, 'is-a', e.object))) continue;
          if (seen.has(e.object)) continue;
          seen.add(e.object);
          const nextPath = [...cur.path, e];
          out.push({ ancestor: e.object, chain: nextPath });
          next.push({ node: e.object, path: nextPath });
        }
      }
      frontier = next;
    }
    return out;
  }

  private areOpposites(a: string, b: string): EpistemicEdge | null {
    return (
      this.edges.get(this.edgeKey(a, 'opposite-of', b)) ??
      this.edges.get(this.edgeKey(b, 'opposite-of', a)) ??
      null
    );
  }

  private rebuildSubjectHologram(subject: string): void {
    const pairs = [...this.edges.values()]
      .filter((e) => e.subject === subject)
      .map((e) => ({ predicate: e.predicate, object: e.object }));
    this.hologram.setTrace(subject, pairs);
  }

  // ── Tool 1: `tabula_teach_fact` ────────────────────────────────────────────

  async teachFact(statement: string): Promise<TabulaMcpEnvelope> {
    await this.ensureInitialized();
    const parsed = parseDeclarativeStatement(statement);
    if (parsed === null) {
      return this.verifySoundness({
        text: `I could not parse "${statement.trim()}" into a grounded relational fact or definition. Try "A <subject> is a <kind>.", "A <subject> can <action>.", "A <subject> cannot <action>.", or "<word> means <definition>."`,
        mode: 'ask',
        provenance: { traceIds: [], edges: [] }
      });
    }

    if (parsed.kind === 'definition') {
      const canonical = `${parsed.word}: ${parsed.definition}`;
      const traceId = this.storeBackedTrace(canonical, 'definition');
      this.definitions.set(parsed.word, { word: parsed.word, definition: parsed.definition, traceId });
      return this.verifySoundness({
        text: `Learned definition for "${parsed.word}": ${parsed.definition}.`,
        mode: 'teach',
        provenance: { traceIds: [traceId], edges: [] },
        details: { kind: 'definition', word: parsed.word }
      });
    }

    const k = this.edgeKey(parsed.subject, parsed.predicate, parsed.object);
    if (parsed.kind === 'negative') {
      const canonical = `${parsed.subject} NOT ${parsed.predicate} ${parsed.object}`;
      const traceId = this.storeBackedTrace(canonical, 'negation');
      this.negations.set(k, {
        subject: parsed.subject,
        predicate: parsed.predicate,
        object: parsed.object,
        traceId,
        statement: statement.trim()
      });
      // Retract any direct uncorroborated positive edge for the exact negated triple:
      this.edges.delete(k);
      this.rebuildSubjectHologram(parsed.subject);
      return this.verifySoundness({
        text: `Recorded confirmed exception: ${parsed.subject} does not satisfy (${parsed.predicate} ${parsed.object}).`,
        mode: 'teach',
        provenance: {
          traceIds: [traceId],
          edges: [{ subject: parsed.subject, predicate: parsed.predicate, object: parsed.object }]
        },
        details: { polarity: 'negative', subject: parsed.subject, predicate: parsed.predicate, object: parsed.object }
      });
    }

    const canonical = `${parsed.subject} ${verbForPredicate(parsed.predicate, parsed.object)} ${parsed.object}.`;
    const traceId = this.storeBackedTrace(canonical, 'relation');
    this.negations.delete(k);
    this.edges.set(k, {
      subject: parsed.subject,
      predicate: parsed.predicate,
      object: parsed.object,
      traceId,
      statement: canonical
    });
    this.rebuildSubjectHologram(parsed.subject);

    return this.verifySoundness({
      text: `Learned fact: ${canonical}`,
      mode: 'teach',
      provenance: {
        traceIds: [traceId],
        edges: [{ subject: parsed.subject, predicate: parsed.predicate, object: parsed.object }]
      },
      details: { polarity: 'positive', subject: parsed.subject, predicate: parsed.predicate, object: parsed.object }
    });
  }

  // ── Tool 2: `tabula_audit_claim` ───────────────────────────────────────────

  async auditClaim(claim: string): Promise<TabulaMcpEnvelope> {
    await this.ensureInitialized();
    const parsed = parseDeclarativeStatement(claim);
    if (parsed === null || parsed.kind === 'definition') {
      return this.verifySoundness({
        text: `Unverified: "${claim.trim()}" could not be parsed as an auditable relational claim.`,
        mode: 'audit',
        provenance: { traceIds: [], edges: [] },
        details: { verdict: 'unverified' }
      });
    }

    const { subject, predicate, object } = parsed;
    const wantPositive = parsed.kind === 'positive';
    const k = this.edgeKey(subject, predicate, object);

    // 1. Direct negation check:
    const directNeg = this.negations.get(k);
    if (directNeg !== undefined) {
      const verdict = wantPositive ? 'refuted' : 'confirmed';
      return this.verifySoundness({
        text:
          verdict === 'refuted'
            ? `Refuted: explicit exception on record (${directNeg.statement}).`
            : `Confirmed: explicit exception on record (${directNeg.statement}).`,
        mode: 'audit',
        provenance: {
          traceIds: [directNeg.traceId],
          edges: [{ subject, predicate, object }]
        },
        details: { verdict, reason: 'explicit-negation' }
      });
    }

    // 2. Direct positive check:
    const directPos = this.edges.get(k);
    if (directPos !== undefined) {
      const verdict = wantPositive ? 'confirmed' : 'refuted';
      return this.verifySoundness({
        text: `${verdict === 'confirmed' ? 'Confirmed' : 'Refuted'}: direct fact "${directPos.statement}"`,
        mode: 'audit',
        provenance: {
          traceIds: [directPos.traceId],
          edges: [{ subject, predicate, object }]
        },
        details: { verdict, reason: 'direct-edge' }
      });
    }

    // 3. Multi-hop `is-a` entailment or inheritable property walk:
    if (predicate === 'is-a') {
      const chain = this.findIsaChain(subject, object);
      if (chain !== null && chain.length > 0) {
        const verdict = wantPositive ? 'confirmed' : 'refuted';
        return this.verifySoundness({
          text: `${verdict === 'confirmed' ? 'Confirmed' : 'Refuted'} by ${chain.length}-hop taxonomic chain (${chain.map((e) => `${e.subject} -> ${e.object}`).join(', ')}).`,
          mode: 'audit',
          provenance: {
            traceIds: chain.map((e) => e.traceId),
            edges: chain.map((e) => ({ subject: e.subject, predicate: e.predicate, object: e.object }))
          },
          details: { verdict, reason: 'transitive-isa' }
        });
      }
    } else if (INHERITABLE_PREDS.has(predicate)) {
      for (const { ancestor, chain } of this.reachableAncestors(subject)) {
        if (this.negations.has(this.edgeKey(ancestor, predicate, object))) continue;
        const ancEdge = this.edges.get(this.edgeKey(ancestor, predicate, object));
        if (ancEdge !== undefined) {
          const allEdges = [...chain, ancEdge];
          const verdict = wantPositive ? 'confirmed' : 'refuted';
          return this.verifySoundness({
            text: `${verdict === 'confirmed' ? 'Confirmed' : 'Refuted'} via ancestor "${ancestor}": ${ancEdge.statement}`,
            mode: 'audit',
            provenance: {
              traceIds: allEdges.map((e) => e.traceId),
              edges: allEdges.map((e) => ({ subject: e.subject, predicate: e.predicate, object: e.object }))
            },
            details: { verdict, reason: 'inherited-edge', via: ancestor }
          });
        }
      }
    }

    // 4. Signed Plaquette-Holonomy Contradiction Check (`opposite-of` cycle):
    const ancs = [{ ancestor: subject, chain: [] as EpistemicEdge[] }, ...this.reachableAncestors(subject)];
    if (predicate === 'is-a') {
      for (const { ancestor, chain } of ancs) {
        const opp = this.areOpposites(ancestor, object);
        if (opp !== null) {
          const allEdges = [...chain, opp];
          const verdict = wantPositive ? 'refuted' : 'confirmed';
          return this.verifySoundness({
            text: `${verdict === 'refuted' ? 'Refuted' : 'Confirmed'} by signed plaquette holonomy: "${subject}" is a "${ancestor}", and "${opp.subject}" is the opposite of "${opp.object}".`,
            mode: 'audit',
            provenance: {
              traceIds: allEdges.map((e) => e.traceId),
              edges: allEdges.map((e) => ({ subject: e.subject, predicate: e.predicate, object: e.object }))
            },
            details: { verdict, reason: 'plaquette-holonomy' }
          });
        }
      }
    } else if (INHERITABLE_PREDS.has(predicate)) {
      for (const { ancestor, chain } of ancs) {
        for (const e of this.edges.values()) {
          if (e.subject !== ancestor || e.predicate !== predicate) continue;
          const opp = this.areOpposites(e.object, object);
          if (opp !== null) {
            const allEdges = [...chain, e, opp];
            const verdict = wantPositive ? 'refuted' : 'confirmed';
            return this.verifySoundness({
              text: `${verdict === 'refuted' ? 'Refuted' : 'Confirmed'} by property-antonym plaquette: "${subject}" holds (${predicate} ${e.object}), and "${opp.subject}" is the opposite of "${opp.object}".`,
              mode: 'audit',
              provenance: {
                traceIds: allEdges.map((x) => x.traceId),
                edges: allEdges.map((x) => ({ subject: x.subject, predicate: x.predicate, object: x.object }))
              },
              details: { verdict, reason: 'property-antonym-plaquette' }
            });
          }
        }
      }
    }

    return this.verifySoundness({
      text: `Unverified: Tabula holds neither confirming provenance nor a refuting exception for "${claim.trim()}".`,
      mode: 'audit',
      provenance: { traceIds: [], edges: [] },
      details: { verdict: 'unverified' }
    });
  }

  // ── Tool 3: `tabula_derive_math` ───────────────────────────────────────────

  async deriveMath(expression: string): Promise<TabulaMcpEnvelope> {
    await this.ensureInitialized();
    const derived = deriveExactMath(expression);
    if (derived === null) {
      return this.verifySoundness({
        text: `I cannot derive "${expression.trim()}" with exact symbolic arithmetic. Provide an integer, decimal-rational, gcd/lcm, modulo, or linear x equation.`,
        mode: 'ask',
        provenance: { traceIds: [], edges: [] }
      });
    }
    const env = this.verifySoundness({
      text: derived.answerText,
      mode: 'operator',
      provenance: {
        traceIds: [],
        edges: [],
        ruleIds: derived.ruleIds
      },
      details: {
        value: derived.valueDisplay,
        steps: derived.steps
      }
    });
    this.lastSubstantiveEnvelope = { query: expression, envelope: env, mathSteps: derived.steps };
    return env;
  }

  // ── Tool 4: `tabula_ask` ───────────────────────────────────────────────────

  async ask(query: string): Promise<TabulaMcpEnvelope> {
    await this.ensureInitialized();

    // 1. Check if query is an exact math expression/question:
    const mathAttempt = deriveExactMath(query);
    if (mathAttempt !== null) {
      return this.deriveMath(query);
    }

    // 2. Check structured yes/no or definition query:
    const parsed = parseQuestion(query);
    if (parsed !== null) {
      if (parsed.kind === 'define') {
        const def = this.definitions.get(parsed.word);
        if (def !== undefined) {
          const env = this.verifySoundness({
            text: `${def.word} means ${def.definition}.`,
            mode: 'recall',
            provenance: { traceIds: [def.traceId], edges: [] }
          });
          this.lastSubstantiveEnvelope = { query, envelope: env };
          return env;
        }
        // Summarize known direct edges for `parsed.word` if any exist:
        const knownEdges = [...this.edges.values()].filter((e) => e.subject === parsed.word);
        if (knownEdges.length > 0) {
          const summary = knownEdges
            .slice(0, 3)
            .map((e) => `${e.subject} ${verbForPredicate(e.predicate, e.object)} ${e.object}`)
            .join('; ');
          const env = this.verifySoundness({
            text: `${summary}.`,
            mode: 'operator',
            provenance: {
              traceIds: knownEdges.slice(0, 3).map((e) => e.traceId),
              edges: knownEdges.slice(0, 3).map((e) => ({
                subject: e.subject,
                predicate: e.predicate,
                object: e.object
              }))
            }
          });
          this.lastSubstantiveEnvelope = { query, envelope: env };
          return env;
        }
      } else {
        // Yes/No relational question -> delegate to `auditClaim` over the positive claim!
        const candidateClaim = `${parsed.subject} ${verbForPredicate(parsed.predicate, parsed.object)} ${parsed.object}.`;
        const audit = await this.auditClaim(candidateClaim);
        const verdict = audit.details?.verdict;
        if (verdict === 'confirmed') {
          const env = this.verifySoundness({
            text: `Yes, ${parsed.subject} ${verbForPredicate(parsed.predicate, parsed.object)} ${parsed.object}.`,
            mode: 'operator',
            provenance: audit.provenance
          });
          this.lastSubstantiveEnvelope = { query, envelope: env };
          return env;
        }
        if (verdict === 'refuted') {
          const env = this.verifySoundness({
            text: `No — ${audit.text.replace(/^Refuted:\s*/i, '')}`,
            mode: 'operator',
            provenance: audit.provenance
          });
          this.lastSubstantiveEnvelope = { query, envelope: env };
          return env;
        }
      }
    }

    // 3. Optional live HTTP server fallback (`TABULA_SERVER_URL`) if configured:
    if (this.options.serverUrl) {
      try {
        const resp = await fetch(`${this.options.serverUrl.replace(/\/+$/, '')}/api/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ utterance: query })
        });
        if (resp.ok) {
          const data = (await resp.json()) as {
            response?: string;
            mode?: string;
            provenance?: { traceIds?: string[]; edges?: McpEdgeRef[]; ruleIds?: string[] };
          };
          if (typeof data.response === 'string' && data.response.length > 0) {
            const remoteTraceId = this.storeBackedTrace(`remote:${query} -> ${data.response}`, 'remote-bridge');
            const env = this.verifySoundness({
              text: data.response,
              mode: data.mode === 'ask' ? 'ask' : 'recall',
              provenance: {
                traceIds: data.mode === 'ask' ? [] : [remoteTraceId],
                edges: []
              }
            });
            this.lastSubstantiveEnvelope = { query, envelope: env };
            return env;
          }
        }
      } catch {
        // Fall through to honest local abstention.
      }
    }

    // 4. Fail-closed honest abstention (absence of evidence != fabrication):
    const env = this.verifySoundness({
      text: `I do not know the answer to "${query.trim()}" yet. You can teach me with tabula_teach_fact.`,
      mode: 'ask',
      provenance: { traceIds: [], edges: [] }
    });
    this.lastSubstantiveEnvelope = { query, envelope: env };
    return env;
  }

  // ── Tool 5: `tabula_propose_conjecture` ────────────────────────────────────

  async proposeConjecture(
    subjectRaw: string,
    predicateRaw?: string,
    objectRaw?: string
  ): Promise<TabulaMcpEnvelope> {
    await this.ensureInitialized();
    const subject = normalizeConcept(subjectRaw);
    const targetPred = predicateRaw ? (predicateRaw.trim().toLowerCase() as EpistemicPredicate) : undefined;
    const targetObj = objectRaw ? normalizeConcept(objectRaw) : undefined;

    // Find `is-a` parents of `subject`:
    const parents = [...this.edges.values()]
      .filter((e) => e.subject === subject && e.predicate === 'is-a')
      .map((e) => e.object);

    if (parents.length === 0) {
      return this.verifySoundness({
        text: `I do not have enough taxonomic structure on "${subject}" to propose a grounded conjecture yet.`,
        mode: 'ask',
        provenance: { traceIds: [], edges: [] }
      });
    }

    const subjectFeatures = new Set(
      [...this.edges.values()]
        .filter((e) => e.subject === subject)
        .map((e) => `${e.predicate}:${e.object}`)
    );

    let bestCandidate: {
      peer: string;
      sharedParent: string;
      jaccard: number;
      inferredEdge: EpistemicEdge;
      supportingEdges: EpistemicEdge[];
    } | null = null;

    for (const parent of parents) {
      const peers = [...this.edges.values()]
        .filter((e) => e.predicate === 'is-a' && e.object === parent && e.subject !== subject)
        .map((e) => e.subject);

      for (const peer of peers) {
        const peerEdges = [...this.edges.values()].filter((e) => e.subject === peer);
        const peerFeatures = new Set(peerEdges.map((e) => `${e.predicate}:${e.object}`));
        let inter = 0;
        for (const f of subjectFeatures) {
          if (peerFeatures.has(f)) inter += 1;
        }
        const union = subjectFeatures.size + peerFeatures.size - inter;
        const jaccard = union > 0 ? inter / union : 0;
        if (inter < 1) continue;

        for (const candEdge of peerEdges) {
          if (candEdge.predicate === 'is-a') continue;
          if (targetPred !== undefined && candEdge.predicate !== targetPred) continue;
          if (targetObj !== undefined && candEdge.object !== targetObj) continue;
          // Never conjecture something already known or explicitly negated on `subject`!
          if (this.edges.has(this.edgeKey(subject, candEdge.predicate, candEdge.object))) continue;
          if (this.negations.has(this.edgeKey(subject, candEdge.predicate, candEdge.object))) continue;

          const subjIsa = this.edges.get(this.edgeKey(subject, 'is-a', parent))!;
          const peerIsa = this.edges.get(this.edgeKey(peer, 'is-a', parent))!;
          const supporting = [subjIsa, peerIsa, candEdge];

          if (bestCandidate === null || jaccard > bestCandidate.jaccard) {
            bestCandidate = {
              peer,
              sharedParent: parent,
              jaccard,
              inferredEdge: candEdge,
              supportingEdges: supporting
            };
          }
        }
      }
    }

    if (bestCandidate === null) {
      return this.verifySoundness({
        text: `No unverified structural analogy conjecture met the sibling-overlap threshold for "${subject}".`,
        mode: 'ask',
        provenance: { traceIds: [], edges: [] }
      });
    }

    const { peer, sharedParent, jaccard, inferredEdge, supportingEdges } = bestCandidate;
    const probe = questionForTriple(subject, inferredEdge.predicate, inferredEdge.object);
    const text =
      `[Conjecture] By structural analogy with ${peer} (both are kinds of ${sharedParent}, Jaccard=${jaccard.toFixed(2)}), ` +
      `${subject} might ${verbForPredicate(inferredEdge.predicate, inferredEdge.object)} ${inferredEdge.object}. ` +
      `Falsifiable check: ${probe}`;

    const env = this.verifySoundness({
      text,
      mode: 'conjecture',
      provenance: {
        traceIds: supportingEdges.map((e) => e.traceId),
        edges: supportingEdges.map((e) => ({
          subject: e.subject,
          predicate: e.predicate,
          object: e.object
        })),
        falsifiableProbe: probe
      },
      details: {
        analogue: peer,
        sharedParent,
        jaccard,
        proposedPredicate: inferredEdge.predicate,
        proposedObject: inferredEdge.object
      }
    });
    this.lastSubstantiveEnvelope = { query: `conjecture:${subject}`, envelope: env };
    return env;
  }

  // ── Tool 6: `tabula_explain_provenance` ────────────────────────────────────

  async explainProvenance(query?: string): Promise<TabulaMcpEnvelope> {
    await this.ensureInitialized();
    if (query !== undefined && query.trim().length > 0) {
      await this.ask(query);
    }

    const prior = this.lastSubstantiveEnvelope;
    if (prior === null) {
      return this.verifySoundness({
        text: 'There is no prior answer to explain yet. Run tabula_ask or tabula_derive_math first, or pass a query.',
        mode: 'ask',
        provenance: { traceIds: [], edges: [] }
      });
    }

    const { envelope, mathSteps } = prior;
    const parts: string[] = [];

    if ((envelope.provenance.ruleIds?.length ?? 0) > 0) {
      parts.push(
        `Derived via symbolic rules [${envelope.provenance.ruleIds!.join(', ')}]` +
          (mathSteps && mathSteps.length > 0 ? `: ${mathSteps.join(' -> ')}` : '') +
          '.'
      );
    }
    if (envelope.provenance.edges.length > 0) {
      const chainDesc = envelope.provenance.edges
        .map((e, i) => `(${i + 1}) ${e.subject} ${verbForPredicate(e.predicate, e.object)} ${e.object}`)
        .join('; ');
      parts.push(`Backed by ${envelope.provenance.edges.length} stored graph edge(s): ${chainDesc}.`);
    }
    if (envelope.provenance.traceIds.length > 0) {
      parts.push(`Memory trace IDs verified in CompactMemoryBank: [${envelope.provenance.traceIds.join(', ')}].`);
    }
    if (parts.length === 0) {
      parts.push(`Abstained honestly on "${prior.query}" because no grounded trace, edge, or symbolic rule backed an assertion.`);
    }

    return this.verifySoundness({
      text: parts.join(' '),
      mode: 'explanation',
      provenance: envelope.provenance
    });
  }

  // ── JSON-RPC 2.0 MCP Dispatcher ────────────────────────────────────────────

  async handleJsonRpc(request: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    if (!request || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      return {
        jsonrpc: '2.0',
        id: request?.id ?? null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' }
      };
    }

    // Notifications (no `id`) produce no response frame:
    if (request.id === undefined) {
      if (request.method === 'notifications/initialized') {
        await this.ensureInitialized();
      }
      return null;
    }

    try {
      switch (request.method) {
        case 'initialize': {
          await this.ensureInitialized();
          return {
            jsonrpc: '2.0',
            id: request.id,
            result: {
              protocolVersion: '2024-11-05',
              capabilities: {
                tools: {}
              },
              serverInfo: {
                name: '@primorial/tabula-mcp',
                version: '0.1.0',
                extensionSuite: this.extensionSuite.suiteName
              }
            }
          };
        }

        case 'ping':
          return { jsonrpc: '2.0', id: request.id, result: {} };

        case 'tools/list':
          return {
            jsonrpc: '2.0',
            id: request.id,
            result: {
              tools: TABULA_MCP_TOOLS
            }
          };

        case 'tools/call': {
          const name = String(request.params?.name ?? '');
          const args = (request.params?.arguments ?? {}) as Record<string, unknown>;
          let envelope: TabulaMcpEnvelope;

          switch (name) {
            case 'tabula_ask':
              if (typeof args.query !== 'string') throw new Error('tabula_ask requires string argument "query"');
              envelope = await this.ask(args.query);
              break;
            case 'tabula_teach_fact':
              if (typeof args.statement !== 'string') throw new Error('tabula_teach_fact requires string argument "statement"');
              envelope = await this.teachFact(args.statement);
              break;
            case 'tabula_audit_claim':
              if (typeof args.claim !== 'string') throw new Error('tabula_audit_claim requires string argument "claim"');
              envelope = await this.auditClaim(args.claim);
              break;
            case 'tabula_derive_math':
              if (typeof args.expression !== 'string') throw new Error('tabula_derive_math requires string argument "expression"');
              envelope = await this.deriveMath(args.expression);
              break;
            case 'tabula_propose_conjecture':
              if (typeof args.subject !== 'string') throw new Error('tabula_propose_conjecture requires string argument "subject"');
              envelope = await this.proposeConjecture(
                args.subject,
                typeof args.predicate === 'string' ? args.predicate : undefined,
                typeof args.object === 'string' ? args.object : undefined
              );
              break;
            case 'tabula_explain_provenance':
              envelope = await this.explainProvenance(
                typeof args.query === 'string' ? args.query : undefined
              );
              break;
            default:
              return {
                jsonrpc: '2.0',
                id: request.id,
                error: { code: -32601, message: `Unknown MCP tool: ${name}` }
              };
          }

          return {
            jsonrpc: '2.0',
            id: request.id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(envelope) }],
              structuredContent: envelope,
              isError: !envelope.soundness.sound
            }
          };
        }

        default:
          return {
            jsonrpc: '2.0',
            id: request.id,
            error: { code: -32601, message: `Method not found: ${request.method}` }
          };
      }
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id: request.id,
        error: {
          code: -32602,
          message: err instanceof Error ? err.message : String(err)
        }
      };
    }
  }
}
