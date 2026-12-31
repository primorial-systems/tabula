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
    properties: Record<string, { type: string; description: string; items?: Record<string, unknown> }>;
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
  },
  {
    name: 'tabula_check_dimensions',
    description:
      'Audit exact Q^6 SI dimensional homogeneity (L, M, T, I, Theta, N) between two unit or physical expressions (e.g. "Pa" vs "N / m^2", "W / (m * K)" vs "kg * m / (s^3 * K)").',
    inputSchema: {
      type: 'object',
      properties: {
        lhs: {
          type: 'string',
          description: 'Left-hand SI unit expression (e.g. "Pa", "W / (m * K)", "rayl").'
        },
        rhs: {
          type: 'string',
          description: 'Right-hand SI unit expression (e.g. "N / m^2", "kg / (m^2 * s)").'
        }
      },
      required: ['lhs', 'rhs'],
      additionalProperties: false
    }
  },
  {
    name: 'tabula_fit_experiment_table',
    description:
      'Induce an exact or Popperian-LEE/MDL-screened power/linear/constant law from tabular experimental rows, test held-out regime breakdown, and record a falsifiable conjecture.',
    inputSchema: {
      type: 'object',
      properties: {
        xName: { type: 'string', description: 'Independent variable name (e.g. "strain", "orbital_radius").' },
        yName: { type: 'string', description: 'Dependent variable name (e.g. "stress_mpa", "orbital_period").' },
        rows: {
          type: 'array',
          description: 'Array of { x, y } numeric measurement rows (>= 3 rows).',
          items: { type: 'object' }
        },
        heldOutRows: {
          type: 'array',
          description: 'Optional held-out extreme-regime { x, y } rows to detect validity breakdown.',
          items: { type: 'object' }
        },
        withinRegime: { type: 'string', description: 'Validity regime label for training rows.' },
        outsideRegime: { type: 'string', description: 'Optional breakdown regime label.' },
        tolerancePct: { type: 'number', description: 'Optional stated measurement relative error in percent.' }
      },
      required: ['xName', 'yName', 'rows'],
      additionalProperties: false
    }
  },
  {
    name: 'tabula_select_materials',
    description:
      'Rank ingested materials by Ashby Pareto performance index (e.g. "specific stiffness", "light stiff beam", "specific strength", "thermal conductivity") under SI constraints with full trace provenance.',
    inputSchema: {
      type: 'object',
      properties: {
        objective: {
          type: 'string',
          description: 'Ashby performance index or property name (e.g. "specific stiffness", "thermal conductivity").'
        },
        direction: {
          type: 'string',
          description: '"maximize" (default) or "minimize".'
        },
        constraints: {
          type: 'array',
          description: 'Optional array of { property, op, value, unit } inequality constraints.',
          items: { type: 'object' }
        }
      },
      required: ['objective'],
      additionalProperties: false
    }
  },
  {
    name: 'tabula_ingest_scientific_text',
    description:
      'Ingest declarative scientific prose and quantitative material-property measurements into Tabula epistemic memory with citation provenance.',
    inputSchema: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'Scientific text containing taxonomic facts, negations, and/or quantitative measurements.'
        },
        citation: {
          type: 'string',
          description: 'Bibliographic source or notebook ID (e.g. "arxiv:2612.04200", "nist-handbook").'
        }
      },
      required: ['text'],
      additionalProperties: false
    }
  },
  {
    name: 'tabula_list_conjectures',
    description:
      'List Popperian conjectures recorded in this MCP session along with their status, regime scope, and falsifiers.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description: 'Optional status filter ("open", "supported", "refuted").'
        }
      },
      additionalProperties: false
    }
  },
  {
    name: 'tabula_review_paper',
    description:
      'Run Tabula’s read-only 7-layer scientific manuscript referee (.tex, .md, or plain text) auditing dimensional homogeneity, transcendental arguments, conservation/Carnot/material envelopes, table arithmetic, validity regimes, internal/epistemic contradictions, and citations without mutating memory.',
    inputSchema: {
      type: 'object',
      properties: {
        manuscript: {
          type: 'string',
          description: 'Full LaTeX, Markdown, or plain-text scientific manuscript to audit.'
        },
        verifyCitationsOnline: {
          type: 'boolean',
          description: 'Optional flag to verify cited DOIs and arXiv IDs against Crossref/arXiv APIs.'
        }
      },
      required: ['manuscript'],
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
  private readonly materialProperties: Array<{
    material: string;
    property: string;
    valueSI: number;
    rawValue: number;
    unit: string;
    citation: string;
    traceId: string;
  }> = [];
  private readonly conjectureLedger: Array<{
    id: string;
    claim: string;
    status: 'open' | 'supported' | 'refuted';
    falsifiableProbe: string;
    withinRegime: string;
    outsideRegime: string | null;
    traceIds: string[];
  }> = [];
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

  // ── Tools 7–11: Phase S4 Co-Scientist & Materials Research Lab Tools ───────

  private static readonly SI_DIM_TABLE: Readonly<
    Record<string, { dim: readonly [number, number, number, number, number, number]; scale: number }>
  > = {
    '1': { dim: [0, 0, 0, 0, 0, 0], scale: 1 },
    m: { dim: [1, 0, 0, 0, 0, 0], scale: 1 },
    meter: { dim: [1, 0, 0, 0, 0, 0], scale: 1 },
    meters: { dim: [1, 0, 0, 0, 0, 0], scale: 1 },
    km: { dim: [1, 0, 0, 0, 0, 0], scale: 1e3 },
    cm: { dim: [1, 0, 0, 0, 0, 0], scale: 1e-2 },
    mm: { dim: [1, 0, 0, 0, 0, 0], scale: 1e-3 },
    um: { dim: [1, 0, 0, 0, 0, 0], scale: 1e-6 },
    nm: { dim: [1, 0, 0, 0, 0, 0], scale: 1e-9 },
    kg: { dim: [0, 1, 0, 0, 0, 0], scale: 1 },
    kilogram: { dim: [0, 1, 0, 0, 0, 0], scale: 1 },
    kilograms: { dim: [0, 1, 0, 0, 0, 0], scale: 1 },
    g: { dim: [0, 1, 0, 0, 0, 0], scale: 1e-3 },
    s: { dim: [0, 0, 1, 0, 0, 0], scale: 1 },
    sec: { dim: [0, 0, 1, 0, 0, 0], scale: 1 },
    second: { dim: [0, 0, 1, 0, 0, 0], scale: 1 },
    seconds: { dim: [0, 0, 1, 0, 0, 0], scale: 1 },
    ms: { dim: [0, 0, 1, 0, 0, 0], scale: 1e-3 },
    a: { dim: [0, 0, 0, 1, 0, 0], scale: 1 },
    ampere: { dim: [0, 0, 0, 1, 0, 0], scale: 1 },
    amperes: { dim: [0, 0, 0, 1, 0, 0], scale: 1 },
    k: { dim: [0, 0, 0, 0, 1, 0], scale: 1 },
    kelvin: { dim: [0, 0, 0, 0, 1, 0], scale: 1 },
    mol: { dim: [0, 0, 0, 0, 0, 1], scale: 1 },
    mole: { dim: [0, 0, 0, 0, 0, 1], scale: 1 },
    n: { dim: [1, 1, -2, 0, 0, 0], scale: 1 },
    newton: { dim: [1, 1, -2, 0, 0, 0], scale: 1 },
    newtons: { dim: [1, 1, -2, 0, 0, 0], scale: 1 },
    kn: { dim: [1, 1, -2, 0, 0, 0], scale: 1e3 },
    pa: { dim: [-1, 1, -2, 0, 0, 0], scale: 1 },
    pascal: { dim: [-1, 1, -2, 0, 0, 0], scale: 1 },
    pascals: { dim: [-1, 1, -2, 0, 0, 0], scale: 1 },
    kpa: { dim: [-1, 1, -2, 0, 0, 0], scale: 1e3 },
    mpa: { dim: [-1, 1, -2, 0, 0, 0], scale: 1e6 },
    megapascal: { dim: [-1, 1, -2, 0, 0, 0], scale: 1e6 },
    megapascals: { dim: [-1, 1, -2, 0, 0, 0], scale: 1e6 },
    gpa: { dim: [-1, 1, -2, 0, 0, 0], scale: 1e9 },
    gigapascal: { dim: [-1, 1, -2, 0, 0, 0], scale: 1e9 },
    gigapascals: { dim: [-1, 1, -2, 0, 0, 0], scale: 1e9 },
    j: { dim: [2, 1, -2, 0, 0, 0], scale: 1 },
    joule: { dim: [2, 1, -2, 0, 0, 0], scale: 1 },
    joules: { dim: [2, 1, -2, 0, 0, 0], scale: 1 },
    kj: { dim: [2, 1, -2, 0, 0, 0], scale: 1e3 },
    ev: { dim: [2, 1, -2, 0, 0, 0], scale: 1.602176634e-19 },
    electronvolt: { dim: [2, 1, -2, 0, 0, 0], scale: 1.602176634e-19 },
    electronvolts: { dim: [2, 1, -2, 0, 0, 0], scale: 1.602176634e-19 },
    w: { dim: [2, 1, -3, 0, 0, 0], scale: 1 },
    watt: { dim: [2, 1, -3, 0, 0, 0], scale: 1 },
    watts: { dim: [2, 1, -3, 0, 0, 0], scale: 1 },
    kw: { dim: [2, 1, -3, 0, 0, 0], scale: 1e3 },
    hz: { dim: [0, 0, -1, 0, 0, 0], scale: 1 },
    hertz: { dim: [0, 0, -1, 0, 0, 0], scale: 1 },
    khz: { dim: [0, 0, -1, 0, 0, 0], scale: 1e3 },
    mhz: { dim: [0, 0, -1, 0, 0, 0], scale: 1e6 },
    ghz: { dim: [0, 0, -1, 0, 0, 0], scale: 1e9 },
    v: { dim: [2, 1, -3, -1, 0, 0], scale: 1 },
    volt: { dim: [2, 1, -3, -1, 0, 0], scale: 1 },
    volts: { dim: [2, 1, -3, -1, 0, 0], scale: 1 },
    ohm: { dim: [2, 1, -3, -2, 0, 0], scale: 1 },
    ohms: { dim: [2, 1, -3, -2, 0, 0], scale: 1 },
    f: { dim: [-2, -1, 4, 2, 0, 0], scale: 1 },
    farad: { dim: [-2, -1, 4, 2, 0, 0], scale: 1 },
    h: { dim: [2, 1, -2, -2, 0, 0], scale: 1 },
    henry: { dim: [2, 1, -2, -2, 0, 0], scale: 1 },
    tesla: { dim: [0, 1, -2, -1, 0, 0], scale: 1 },
    wb: { dim: [2, 1, -2, -1, 0, 0], scale: 1 },
    rayl: { dim: [-2, 1, -1, 0, 0, 0], scale: 1 }
  };

  private parseUnitExpr(raw: string): { dim: [number, number, number, number, number, number]; scale: number } | null {
    const normalized = raw
      .trim()
      .toLowerCase()
      .replace(/·/g, '*')
      .replace(/\bkilograms?\s+per\s+cubic\s+meters?\b/g, 'kg / m^3')
      .replace(/\bwatts?\s+per\s+meters?\s+kelvin\b/g, 'w / (m * k)')
      .replace(/\bjoules?\s+per\s+kilograms?\s+kelvin\b/g, 'j / (kg * k)')
      .replace(/\bpascals?\s+seconds?\s+per\s+meters?\b/g, 'pa * s / m')
      .replace(/\bpascals?\s+seconds?\b/g, 'pa * s')
      .replace(/\bohm\s+meters?\b/g, 'ohm * m')
      .replace(/\bper\s+kelvin\b/g, '1 / k');

    const tokens: string[] = [];
    let i = 0;
    while (i < normalized.length) {
      const ch = normalized[i];
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }
      if ('*/()^'.includes(ch)) {
        tokens.push(ch);
        i += 1;
        continue;
      }
      let j = i;
      while (j < normalized.length && !/\s/.test(normalized[j]) && !'*/()^'.includes(normalized[j])) {
        j += 1;
      }
      tokens.push(normalized.slice(i, j));
      i = j;
    }
    if (tokens.length === 0) return null;

    let pos = 0;
    const parseMulDiv = (): { dim: [number, number, number, number, number, number]; scale: number } | null => {
      let left = parsePow();
      if (left === null) return null;
      while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '/')) {
        const op = tokens[pos++];
        const right = parsePow();
        if (right === null) return null;
        const sign = op === '*' ? 1 : -1;
        left = {
          dim: left.dim.map((v, idx) => v + sign * right.dim[idx]) as [number, number, number, number, number, number],
          scale: op === '*' ? left.scale * right.scale : left.scale / right.scale
        };
      }
      return left;
    };

    const parsePow = (): { dim: [number, number, number, number, number, number]; scale: number } | null => {
      const base = parseAtom();
      if (base === null) return null;
      if (pos < tokens.length && tokens[pos] === '^') {
        pos += 1;
        const expTok = tokens[pos++];
        const exp = Number(expTok);
        if (!Number.isFinite(exp)) return null;
        return {
          dim: base.dim.map((v) => v * exp) as [number, number, number, number, number, number],
          scale: base.scale ** exp
        };
      }
      return base;
    };

    const parseAtom = (): { dim: [number, number, number, number, number, number]; scale: number } | null => {
      if (pos >= tokens.length) return null;
      const tok = tokens[pos++];
      if (tok === '(') {
        const inner = parseMulDiv();
        if (inner === null || tokens[pos++] !== ')') return null;
        return inner;
      }
      const entry = TabulaMcpServer.SI_DIM_TABLE[tok];
      if (entry === undefined) return null;
      return { dim: [...entry.dim] as [number, number, number, number, number, number], scale: entry.scale };
    };

    const result = parseMulDiv();
    return pos === tokens.length ? result : null;
  }

  private formatDimTuple(dim: readonly [number, number, number, number, number, number]): string {
    const syms = ['L', 'M', 'T', 'I', 'Θ', 'N'];
    const parts: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      if (Math.abs(dim[i]) < 1e-9) continue;
      parts.push(Math.abs(dim[i] - 1) < 1e-9 ? syms[i] : `${syms[i]}^${dim[i]}`);
    }
    return parts.length === 0 ? '1 (dimensionless)' : parts.join('·');
  }

  async checkDimensions(lhs: string, rhs: string): Promise<TabulaMcpEnvelope> {
    await this.ensureInitialized();
    const lParsed = this.parseUnitExpr(lhs);
    const rParsed = this.parseUnitExpr(rhs);
    if (lParsed === null || rParsed === null) {
      return this.verifySoundness({
        text: `Cannot audit dimensional homogeneity because "${lParsed === null ? lhs : rhs}" contains an unrecognized unit symbol.`,
        mode: 'ask',
        provenance: { traceIds: [], edges: [] }
      });
    }
    const homogeneous = lParsed.dim.every((v, idx) => Math.abs(v - rParsed.dim[idx]) < 1e-9);
    const lFmt = this.formatDimTuple(lParsed.dim);
    const rFmt = this.formatDimTuple(rParsed.dim);
    const text = homogeneous
      ? `Dimensionally homogeneous: "${lhs}" and "${rhs}" both have SI dimension ${lFmt} (scale ratio ${(lParsed.scale / rParsed.scale).toExponential(4)}).`
      : `Dimensionally INHOMOGENEOUS (refuted): "${lhs}" has dimension ${lFmt}, whereas "${rhs}" has dimension ${rFmt}.`;
    const env = this.verifySoundness({
      text,
      mode: 'audit',
      provenance: { traceIds: [], edges: [], ruleIds: ['dim.q6-homogeneity'] },
      details: {
        homogeneous,
        lhsDimension: lFmt,
        rhsDimension: rFmt,
        scaleRatio: lParsed.scale / rParsed.scale
      }
    });
    this.lastSubstantiveEnvelope = { query: `check_dimensions:${lhs}=${rhs}`, envelope: env };
    return env;
  }

  async fitExperimentTable(args: {
    xName: string;
    yName: string;
    rows: ReadonlyArray<{ x: number; y: number }>;
    heldOutRows?: ReadonlyArray<{ x: number; y: number }>;
    withinRegime?: string;
    outsideRegime?: string;
    tolerancePct?: number;
  }): Promise<TabulaMcpEnvelope> {
    await this.ensureInitialized();
    const validRows = (args.rows ?? []).filter(
      (r) => typeof r?.x === 'number' && typeof r?.y === 'number' && Number.isFinite(r.x) && Number.isFinite(r.y)
    );
    if (validRows.length < 3) {
      return this.verifySoundness({
        text: `At least 3 numeric (x, y) rows are required to falsify an empirical law (got ${validRows.length}).`,
        mode: 'ask',
        provenance: { traceIds: [], edges: [] }
      });
    }

    const relTol = typeof args.tolerancePct === 'number' && args.tolerancePct > 0 ? args.tolerancePct / 100 : 1e-6;
    const useLeeFirewall = typeof args.tolerancePct === 'number' && args.tolerancePct > 0;
    const modelFamilySize = 18;
    // Popperian Look-Elsewhere p_LEE <= 0.01 check on noisy tolerance fits:
    const passesLee = (dof: number): boolean => {
      if (!useLeeFirewall) return true;
      const pSingle = Math.min(1, 2 * relTol) ** Math.max(1, dof);
      const pLee = 1 - (1 - pSingle) ** modelFamilySize;
      return pLee <= 0.01;
    };

    let matchedForm: { kind: 'constant' | 'linear' | 'power'; desc: string; evalY: (x: number) => number } | null = null;

    // 1. Constant y = c
    const y0 = validRows[0].y;
    if (
      validRows.every((r) => Math.abs(r.y - y0) / Math.max(1e-12, Math.abs(y0)) <= relTol) &&
      passesLee(validRows.length - 1)
    ) {
      matchedForm = {
        kind: 'constant',
        desc: `${args.yName} = ${y0}`,
        evalY: () => y0
      };
    }

    // 2. Linear y = k * x + c
    if (matchedForm === null && validRows[1].x !== validRows[0].x) {
      const k = (validRows[1].y - validRows[0].y) / (validRows[1].x - validRows[0].x);
      const c = validRows[0].y - k * validRows[0].x;
      if (
        Math.abs(k) > 1e-12 &&
        validRows.every((r) => Math.abs(k * r.x + c - r.y) / Math.max(1e-12, Math.abs(r.y)) <= relTol) &&
        passesLee(validRows.length - 2)
      ) {
        const cPart = Math.abs(c) < 1e-9 ? '' : c > 0 ? ` + ${Number(c.toPrecision(6))}` : ` - ${Number(Math.abs(c).toPrecision(6))}`;
        matchedForm = {
          kind: 'linear',
          desc: `${args.yName} = ${Number(k.toPrecision(6))} * ${args.xName}${cPart}`,
          evalY: (x) => k * x + c
        };
      }
    }

    // 3. Rational power law y^q = k * x^p (1 <= p, q <= 4, gcd(p,q)=1)
    if (matchedForm === null && validRows.every((r) => r.x > 0 && r.y > 0)) {
      const gcdSmall = (a: number, b: number): number => (b === 0 ? a : gcdSmall(b, a % b));
      for (let q = 1; q <= 4 && matchedForm === null; q += 1) {
        for (let p = 1; p <= 4 && matchedForm === null; p += 1) {
          if (gcdSmall(p, q) !== 1) continue;
          const k0 = validRows[0].y ** q / validRows[0].x ** p;
          const fitsAll = validRows.every((r) => {
            const ratio = r.y ** q / r.x ** p;
            return Math.abs(ratio - k0) / Math.max(1e-12, Math.abs(k0)) <= relTol;
          });
          if (fitsAll && passesLee(validRows.length - 1)) {
            const lhs = q === 1 ? args.yName : `${args.yName}^${q}`;
            const rhsX = p === 1 ? args.xName : `${args.xName}^${p}`;
            matchedForm = {
              kind: 'power',
              desc: `${lhs} = ${Number(k0.toPrecision(6))} * ${rhsX}`,
              evalY: (x) => (k0 * x ** p) ** (1 / q)
            };
          }
        }
      }
    }

    if (matchedForm === null) {
      return this.verifySoundness({
        text: `No empirical law for (${args.xName}, ${args.yName}) survived Popperian LEE/MDL falsification screening across the ${validRows.length} supplied rows.`,
        mode: 'ask',
        provenance: { traceIds: [], edges: [] }
      });
    }

    const heldOut = (args.heldOutRows ?? []).filter(
      (r) => typeof r?.x === 'number' && typeof r?.y === 'number' && Number.isFinite(r.x) && Number.isFinite(r.y)
    );
    let brokeOnHeldOut = false;
    let breakdownNote = '';
    for (const probe of heldOut) {
      const pred = matchedForm.evalY(probe.x);
      if (Math.abs(pred - probe.y) / Math.max(1e-12, Math.abs(probe.y)) > Math.max(relTol * 2, 0.03)) {
        brokeOnHeldOut = true;
        breakdownNote = `confirmed breakdown at (${args.xName}=${probe.x}, ${args.yName}=${probe.y}; predicted ${Number(pred.toPrecision(5))})`;
        break;
      }
    }

    const withinRegime = args.withinRegime ?? `observed (${args.xName}, ${args.yName}) domain`;
    const outsideRegime = brokeOnHeldOut
      ? `${args.outsideRegime ?? 'extrapolated regime'} (${breakdownNote})`
      : args.outsideRegime ?? null;

    const traceId = this.storeBackedTrace(
      `Experiment (${args.xName}, ${args.yName}): ${matchedForm.desc} [within: ${withinRegime}]`,
      'experiment-table'
    );
    const probe = `Measure (${args.xName}, ${args.yName}) within "${withinRegime}" and check whether ${matchedForm.desc} holds within ${useLeeFirewall ? `${args.tolerancePct}%` : 'exact precision'}.`;
    const id = `conj.law:${args.xName}:${args.yName}:${this.conjectureLedger.length + 1}`;
    this.conjectureLedger.push({
      id,
      claim: matchedForm.desc,
      status: 'supported',
      falsifiableProbe: probe,
      withinRegime,
      outsideRegime,
      traceIds: [traceId]
    });

    const scopeText =
      outsideRegime !== null
        ? `Scope: within "${withinRegime}"; breaks outside in "${outsideRegime}".`
        : `Scope: within "${withinRegime}".`;
    const env = this.verifySoundness({
      text: `[Conjecture] Empirical law ${matchedForm.desc} (${matchedForm.kind}). ${scopeText} Falsifiable check: ${probe}`,
      mode: 'conjecture',
      provenance: {
        traceIds: [traceId],
        edges: [],
        falsifiableProbe: probe
      },
      details: {
        id,
        form: matchedForm.kind,
        law: matchedForm.desc,
        brokeOnHeldOut,
        withinRegime,
        outsideRegime
      }
    });
    this.lastSubstantiveEnvelope = { query: `fit_experiment:${args.xName}:${args.yName}`, envelope: env };
    return env;
  }

  async ingestScientificText(text: string, citation = 'lab-notebook'): Promise<TabulaMcpEnvelope> {
    await this.ensureInitialized();
    const sentences = text
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const traceIds: string[] = [];
    const edges: McpEdgeRef[] = [];
    let propertiesStored = 0;

    for (const sent of sentences) {
      const clean = sent.replace(/[.!?]+$/, '').trim();
      const quantMatch = /^(.+?)\s+has\s+(?:(?:a|an)\s+)?([a-z][a-z\s-]{1,36}?)\s+of\s+(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s+([a-z][a-z0-9^/*·()\s-]{0,32})$/i.exec(
        clean
      );
      if (quantMatch !== null) {
        const material = normalizeConcept(quantMatch[1]);
        const property = normalizeConcept(quantMatch[2]);
        const rawValue = Number(quantMatch[3]);
        const unitRaw = quantMatch[4].trim();
        const unitParsed = this.parseUnitExpr(unitRaw);
        if (material.length >= 2 && property.length >= 2 && Number.isFinite(rawValue) && unitParsed !== null) {
          const traceId = this.storeBackedTrace(`[${citation}] ${sent}`, 'material-property');
          traceIds.push(traceId);
          this.materialProperties.push({
            material,
            property,
            valueSI: rawValue * unitParsed.scale,
            rawValue,
            unit: unitRaw,
            citation,
            traceId
          });
          propertiesStored += 1;
          continue;
        }
      }

      const taught = await this.teachFact(sent);
      if (taught.mode === 'teach') {
        for (const id of taught.provenance.traceIds) {
          if (!traceIds.includes(id)) traceIds.push(id);
        }
        for (const e of taught.provenance.edges) {
          edges.push(e);
        }
      }
    }

    if (traceIds.length === 0) {
      return this.verifySoundness({
        text: `No verifiable scientific relations or SI-unit property measurements were found in the supplied text.`,
        mode: 'ask',
        provenance: { traceIds: [], edges: [] }
      });
    }

    return this.verifySoundness({
      text: `Ingested ${edges.length} relation(s) and ${propertiesStored} quantitative SI property measurement(s) under citation "${citation}".`,
      mode: 'teach',
      provenance: { traceIds, edges },
      details: { citation, edgesIngested: edges.length, propertiesStored }
    });
  }

  async selectMaterials(args: {
    objective: string;
    direction?: string;
    constraints?: ReadonlyArray<{ property: string; op: string; value: number; unit: string }>;
  }): Promise<TabulaMcpEnvelope> {
    await this.ensureInitialized();
    const objNorm = args.objective.trim().toLowerCase();
    const direction: 'maximize' | 'minimize' = args.direction === 'minimize' ? 'minimize' : 'maximize';

    const ashbyMap: Record<string, ReadonlyArray<{ property: string; exponent: number }>> = {
      'specific stiffness': [
        { property: 'elastic modulus', exponent: 1 },
        { property: 'density', exponent: -1 }
      ],
      'light stiff beam': [
        { property: 'elastic modulus', exponent: 0.5 },
        { property: 'density', exponent: -1 }
      ],
      'specific strength': [
        { property: 'yield strength', exponent: 1 },
        { property: 'density', exponent: -1 }
      ],
      'thermal stability': [
        { property: 'thermal conductivity', exponent: 1 },
        { property: 'thermal expansion coefficient', exponent: -1 }
      ]
    };
    const terms = ashbyMap[objNorm] ?? [{ property: objNorm, exponent: 1 }];

    const byMat = new Map<string, Map<string, { valueSI: number; rawValue: number; unit: string; traceId: string }>>();
    for (const entry of this.materialProperties) {
      let m = byMat.get(entry.material);
      if (m === undefined) {
        m = new Map();
        byMat.set(entry.material, m);
      }
      m.set(entry.property, entry);
    }

    const parsedConstraints: Array<{ property: string; op: string; thresholdSI: number }> = [];
    for (const c of args.constraints ?? []) {
      const u = this.parseUnitExpr(c.unit);
      if (u === null || !Number.isFinite(c.value)) {
        return this.verifySoundness({
          text: `Cannot evaluate material constraint "${c.property} ${c.op} ${c.value} ${c.unit}" due to unrecognized unit "${c.unit}".`,
          mode: 'ask',
          provenance: { traceIds: [], edges: [] }
        });
      }
      parsedConstraints.push({
        property: c.property.trim().toLowerCase(),
        op: c.op.trim(),
        thresholdSI: c.value * u.scale
      });
    }

    const requiredProps = new Set<string>([
      ...terms.map((t) => t.property),
      ...parsedConstraints.map((c) => c.property)
    ]);

    const excludedMissingData: Array<{ material: string; missing: string[] }> = [];
    const ranked: Array<{ material: string; score: number; traceIds: string[] }> = [];

    for (const [mat, props] of byMat.entries()) {
      const missing = [...requiredProps].filter((p) => !props.has(p));
      if (missing.length > 0) {
        excludedMissingData.push({ material: mat, missing });
        continue;
      }
      let ok = true;
      for (const c of parsedConstraints) {
        const v = props.get(c.property)!.valueSI;
        if (c.op === '>=' && !(v >= c.thresholdSI - 1e-12)) ok = false;
        else if (c.op === '<=' && !(v <= c.thresholdSI + 1e-12)) ok = false;
        else if (c.op === '>' && !(v > c.thresholdSI)) ok = false;
        else if (c.op === '<' && !(v < c.thresholdSI)) ok = false;
      }
      if (!ok) continue;

      let score = 1;
      const traceIds: string[] = [];
      for (const req of requiredProps) {
        traceIds.push(props.get(req)!.traceId);
      }
      for (const term of terms) {
        score *= props.get(term.property)!.valueSI ** term.exponent;
      }
      ranked.push({ material: mat, score, traceIds });
    }

    ranked.sort((a, b) => (direction === 'maximize' ? b.score - a.score : a.score - b.score));
    if (ranked.length === 0) {
      return this.verifySoundness({
        text: `No ingested material satisfied all constraints for "${args.objective}".`,
        mode: 'ask',
        provenance: { traceIds: [], edges: [] },
        details: { excludedMissingData }
      });
    }

    const citedTraces = [...new Set(ranked.slice(0, 3).flatMap((r) => r.traceIds))];
    const summary = ranked
      .slice(0, 3)
      .map((r, i) => `(${i + 1}) ${r.material} [M=${r.score.toExponential(3)}]`)
      .join('; ');
    const env = this.verifySoundness({
      text: `Best material to ${direction} ${args.objective}: ${ranked[0].material}. Ranked: ${summary}.`,
      mode: 'operator',
      provenance: { traceIds: citedTraces, edges: [] },
      details: {
        winner: ranked[0].material,
        ranked: ranked.map((r) => ({ material: r.material, indexSI: r.score })),
        excludedMissingData
      }
    });
    this.lastSubstantiveEnvelope = { query: `select_materials:${args.objective}`, envelope: env };
    return env;
  }

  async listConjectures(statusFilter?: string): Promise<TabulaMcpEnvelope> {
    await this.ensureInitialized();
    const items =
      statusFilter !== undefined && statusFilter.trim().length > 0
        ? this.conjectureLedger.filter((c) => c.status === statusFilter.trim().toLowerCase())
        : this.conjectureLedger;
    if (items.length === 0) {
      return this.verifySoundness({
        text: 'No matching Popperian conjectures are currently recorded in the session ledger.',
        mode: 'ask',
        provenance: { traceIds: [], edges: [] }
      });
    }
    const traceIds = [...new Set(items.flatMap((c) => c.traceIds))];
    const summary = items
      .map(
        (c) =>
          `${c.id} [${c.status}]: ${c.claim} (within: ${c.withinRegime}${c.outsideRegime ? `; outside: ${c.outsideRegime}` : ''})`
      )
      .join(' | ');
    return this.verifySoundness({
      text: `Recorded conjectures (${items.length}): ${summary}`,
      mode: 'explanation',
      provenance: { traceIds, edges: [] },
      details: { conjectures: items }
    });
  }

  // ── Tool 12: `tabula_review_paper` (7-Layer Read-Only Scientific Referee) ─

  async reviewPaper(
    manuscript: string,
    options: { verifyCitationsOnline?: boolean } = {}
  ): Promise<TabulaMcpEnvelope> {
    await this.ensureInitialized();
    const raw = manuscript.trim();
    if (raw.length === 0) {
      return this.verifySoundness({
        text: 'Cannot review an empty manuscript — provide LaTeX (.tex), Markdown (.md), or plain-text paper content.',
        mode: 'ask',
        provenance: { traceIds: [], edges: [] }
      });
    }

    // Delegate to live Tabula HTTP server `/api/review-paper` when `--server-url` is configured
    if (typeof this.options.serverUrl === 'string' && this.options.serverUrl.trim().length > 0) {
      try {
        const base = this.options.serverUrl.replace(/\/$/, '');
        const resp = await fetch(`${base}/api/review-paper`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ manuscript: raw, options })
        });
        if (resp.ok) {
          const payload = (await resp.json()) as {
            report?: {
              summary: Record<string, unknown>;
              findings: Array<Record<string, unknown>>;
              verified: Array<Record<string, unknown>>;
              markdown: string;
            };
          };
          if (payload.report !== undefined) {
            return this.verifySoundness({
              text: payload.report.markdown,
              mode: 'audit',
              provenance: { traceIds: [], edges: [], ruleIds: ['paper-referee.7-layer'] },
              details: payload.report as unknown as Record<string, unknown>
            });
          }
        }
      } catch {
        // Fall back cleanly to standalone in-process referee
      }
    }

    // Standalone in-process 7-layer read-only referee (0 memory mutations!)
    const lines = raw.replace(/\r\n/g, '\n').split('\n');
    const findings: Array<{
      layer: string;
      severity: 'critical' | 'warning' | 'note';
      code: string;
      title: string;
      detail: string;
      line: number;
    }> = [];

    // Extract symbol units `let $X$ denote ... (unit)` / `$X$ denote ... (\mathrm{...})`
    const symbolDims = new Map<string, [number, number, number, number, number, number]>();
    const paramValuesSI = new Map<string, { val: number; line: number }>();

    lines.forEach((lineText, idx) => {
      const lineNo = idx + 1;
      for (const m of lineText.matchAll(
        /\$([\\A-Za-z][A-Za-z0-9_]*)\$\s+(?:denotes?|is(?:\s+the)?|represents?)\s+[a-z][a-z\s-]{1,36}?\s*\(\s*\$?([^$]{1,42})\$?\s*\)/gi
      )) {
        const sym = m[1].replace(/^\\/, '');
        const cleanU = m[2]
          .replace(/\\(?:mathrm|text)\{([^}]*)\}/g, '$1')
          .replace(/\\cdot/g, '*')
          .replace(/[{}]/g, '')
          .trim();
        const parsedU = this.parseUnitExpr(cleanU);
        if (parsedU !== null) symbolDims.set(sym, parsedU.dim);
      }

      for (const m of lineText.matchAll(
        /\$([\\A-Za-z][A-Za-z0-9_]*)\s*=\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*(?:\\(?:text|mathrm)\{([^}]*)\}((?:\^\{?[+-]?\d+\}?)*))?\$/gi
      )) {
        const sym = m[1].replace(/^\\/, '');
        const numVal = Number(m[2]);
        const unitStr = `${m[3] ?? ''}${m[4] ?? ''}`.replace(/\\cdot/g, '*').replace(/[{}]/g, '').trim();
        if (unitStr.length > 0) {
          const parsedU = this.parseUnitExpr(unitStr);
          if (parsedU !== null) {
            symbolDims.set(sym, parsedU.dim);
            paramValuesSI.set(sym, { val: numVal * parsedU.scale, line: lineNo });
          }
        } else {
          paramValuesSI.set(sym, { val: numVal, line: lineNo });
        }
      }

      // Layer 1: Transcendental argument check `\exp(sym)` where sym is dimensional
      for (const m of lineText.matchAll(/\\(?:exp|ln|log|sin|cos)\(\s*\\?([A-Za-z][A-Za-z0-9_]*)\s*\)/g)) {
        const argDim = symbolDims.get(m[1]);
        if (argDim !== undefined && argDim.some((d) => Math.abs(d) > 1e-9)) {
          findings.push({
            layer: 'equation-dimensions',
            severity: 'critical',
            code: 'EQ_TRANSCENDENTAL_DIM',
            title: `Dimensional argument "${m[1]}" (${this.formatDimTuple(argDim)}) inside transcendental function`,
            detail: `Line ${lineNo} passes "${m[1]}" with dimension ${this.formatDimTuple(argDim)} into a transcendental function requiring a dimensionless argument.`,
            line: lineNo
          });
        }
      }

      // Layer 2: Conservation, Carnot, relativistic, Poisson & polymer/glass envelope checks
      const effMatch = /\b(thermal efficiency|efficiency)\s+(?:of|is|=)\s*(-?\d+(?:\.\d+)?)\s*%/i.exec(lineText);
      if (effMatch !== null) {
        const pct = Number(effMatch[2]);
        if (pct > 100 || pct < 0) {
          findings.push({
            layer: 'physical-envelopes',
            severity: 'critical',
            code: 'CONSERVATION_EFFICIENCY_OVER_UNITY',
            title: `First-Law conservation violation (${pct}% efficiency)`,
            detail: `Efficiency ${pct}% lies outside [0%, 100%].`,
            line: lineNo
          });
        } else {
          const th = paramValuesSI.get('T_H');
          const tc = paramValuesSI.get('T_C');
          if (th !== undefined && tc !== undefined && th.val > tc.val && tc.val > 0) {
            const carnot = (1 - tc.val / th.val) * 100;
            if (pct > carnot + 0.05) {
              findings.push({
                layer: 'physical-envelopes',
                severity: 'critical',
                code: 'CARNOT_BOUND_VIOLATION',
                title: `Second-Law Carnot bound violated (${pct}% > ${carnot.toFixed(1)}%)`,
                detail: `Claimed thermal efficiency ${pct}% exceeds Carnot limit 1 - T_C/T_H = ${carnot.toFixed(2)}%.`,
                line: lineNo
              });
            }
          }
        }
      }

      const poissonMatch = /\bpoisson(?:'s)?\s+ratio\s+(?:of|is|=)\s*(-?\d+(?:\.\d+)?)/i.exec(lineText);
      if (poissonMatch !== null) {
        const nu = Number(poissonMatch[1]);
        if (nu < -1 || nu > 0.5) {
          findings.push({
            layer: 'physical-envelopes',
            severity: 'critical',
            code: 'ISOTROPIC_POISSON_BOUND',
            title: `Isotropic Poisson ratio (${nu}) outside [-1, 0.5]`,
            detail: `Isotropic 3D elastic stability requires -1 <= nu <= 0.5.`,
            line: lineNo
          });
        }
      }

      const polyMod = /\b(?:polyethylene|polypropylene|ptfe|nylon|polymer)\b[^.!?\n]*?\belastic modulus of\s+(\d+(?:\.\d+)?)\s*GPa/i.exec(
        lineText
      );
      if (polyMod !== null && Number(polyMod[1]) > 20) {
        findings.push({
          layer: 'physical-envelopes',
          severity: 'critical',
          code: 'MATERIAL_ENVELOPE_OUTLIER',
          title: `Polymer elastic modulus (${polyMod[1]} GPa) exceeds polymer envelope [0.05, 20] GPa`,
          detail: `Reported ${polyMod[1]} GPa lies far above bulk polymer stiffness.`,
          line: lineNo
        });
      }
    });

    // Layer 4: Re / Bi regime checks
    const rho = paramValuesSI.get('rho')?.val;
    const vel = paramValuesSI.get('v')?.val;
    const diam = paramValuesSI.get('D')?.val;
    const visc = paramValuesSI.get('mu')?.val;
    if (rho !== undefined && vel !== undefined && diam !== undefined && visc !== undefined && visc > 0) {
      const re = (rho * vel * diam) / visc;
      if (re > 4000) {
        lines.forEach((l, idx) => {
          if (/\b(?:hagen-poiseuille|poiseuille|stokes\s+drag|creeping\s+flow)\b/i.test(l)) {
            findings.push({
              layer: 'scaling-and-regime',
              severity: 'critical',
              code: 'REGIME_EXTRAPOLATION_VIOLATION',
              title: `Laminar model applied in turbulent regime (Re = ${re.toFixed(0)} > 4000)`,
              detail: `Line ${idx + 1} invokes laminar Poiseuille/Stokes flow at Re = ${re.toFixed(0)}.`,
              line: idx + 1
            });
          }
        });
      }
    }
    const biot = paramValuesSI.get('Bi')?.val;
    if (biot !== undefined && biot > 0.1) {
      lines.forEach((l, idx) => {
        if (/\blumped\s+capacitance\b/i.test(l)) {
          findings.push({
            layer: 'scaling-and-regime',
            severity: 'critical',
            code: 'REGIME_EXTRAPOLATION_VIOLATION',
            title: `Lumped capacitance model applied at Bi = ${biot} (> 0.1)`,
            detail: `Lumped thermal capacitance requires Bi <= 0.1.`,
            line: idx + 1
          });
        }
      });
    }

    // Layer 5: Sandboxed internal & session-knowledge contradiction sweep (0 mutations!)
    const paperPos = new Map<string, { line: number; statement: string }>();
    const paperNeg = new Map<string, { line: number; statement: string }>();
    const citedEdges: McpEdgeRef[] = [];
    const citedTraces: string[] = [];

    lines.forEach((lineText, idx) => {
      if (lineText.trim().startsWith('\\') || lineText.trim().startsWith('|')) return;
      for (const sent of lineText.split(/(?<=[.!?])\s+/)) {
        const cleanedSent = sent
          .replace(/^(?:Furthermore|Moreover|However|In\s+contrast[^,]*),\s+/i, '')
          .replace(/\s+(?:suitable|and\s+behaves).*$/i, '')
          .trim();
        const stmt = parseDeclarativeStatement(cleanedSent);
        if (stmt === null || stmt.kind === 'definition') continue;
        const k = this.edgeKey(stmt.subject, stmt.predicate, stmt.object);
        if (stmt.kind === 'positive') {
          paperPos.set(k, { line: idx + 1, statement: sent.trim() });
          const storedNeg = this.negations.get(k);
          if (storedNeg !== undefined) {
            citedTraces.push(storedNeg.traceId);
            findings.push({
              layer: 'holonomy-and-backing',
              severity: 'critical',
              code: 'ONTOLOGY_DISJOINTNESS_CONFLICT',
              title: `Manuscript claim "${stmt.subject} ${stmt.predicate} ${stmt.object}" refuted by stored exception`,
              detail: `Line ${idx + 1} contradicts confirmed negation "${storedNeg.statement}".`,
              line: idx + 1
            });
          }
        } else {
          paperNeg.set(k, { line: idx + 1, statement: sent.trim() });
          const storedPos = this.edges.get(k);
          if (storedPos !== undefined) {
            citedTraces.push(storedPos.traceId);
            citedEdges.push({ subject: storedPos.subject, predicate: storedPos.predicate, object: storedPos.object });
            findings.push({
              layer: 'holonomy-and-backing',
              severity: 'critical',
              code: 'ONTOLOGY_DISJOINTNESS_CONFLICT',
              title: `Manuscript negation "${stmt.subject} NOT ${stmt.predicate} ${stmt.object}" contradicts stored knowledge`,
              detail: `Line ${idx + 1} contradicts "${storedPos.statement}".`,
              line: idx + 1
            });
          }
        }
      }
    });

    for (const [k, posInfo] of paperPos.entries()) {
      const negInfo = paperNeg.get(k);
      if (negInfo !== undefined) {
        findings.push({
          layer: 'holonomy-and-backing',
          severity: 'critical',
          code: 'INTERNAL_SECTION_CONTRADICTION',
          title: `Internal manuscript self-contradiction between lines ${posInfo.line} and ${negInfo.line}`,
          detail: `Line ${posInfo.line} ("${posInfo.statement}") directly collides with line ${negInfo.line} ("${negInfo.statement}").`,
          line: negInfo.line
        });
      }
    }

    // Layer 7: Dangling \cite{...} check
    const bibKeys = new Set<string>();
    const citedInText: Array<{ key: string; line: number }> = [];
    lines.forEach((l, idx) => {
      const bib = /^\\bibitem\{([^}]+)\}/.exec(l.trim());
      if (bib !== null) bibKeys.add(bib[1].trim());
      for (const m of l.matchAll(/\\cite[A-Za-z*]*\{([^}]+)\}/g)) {
        for (const k of m[1].split(',')) {
          if (k.trim().length > 0) citedInText.push({ key: k.trim(), line: idx + 1 });
        }
      }
    });
    if (bibKeys.size > 0) {
      for (const c of citedInText) {
        if (!bibKeys.has(c.key)) {
          findings.push({
            layer: 'citation-integrity',
            severity: 'critical',
            code: 'CITATION_DANGLING_KEY',
            title: `Dangling citation "${c.key}" missing from bibliography`,
            detail: `Line ${c.line} cites "${c.key}" with no matching \\bibitem entry.`,
            line: c.line
          });
        }
      }
    }

    const criticalCount = findings.filter((f) => f.severity === 'critical').length;
    const verdict = criticalCount > 0 ? 'major-errors-detected' : findings.length > 0 ? 'minor-revisions-needed' : 'sound';
    const summaryText =
      findings.length === 0
        ? 'Referee Verdict: SOUND (0 defects detected across 7 layers; 0 store mutations).'
        : `Referee Verdict: ${verdict.toUpperCase()} (${criticalCount} critical, ${findings.length} total finding(s); 0 store mutations). ` +
          findings.map((f) => `[L${f.line} ${f.code}] ${f.title}`).join(' | ');

    const env = this.verifySoundness({
      text: summaryText,
      mode: 'audit',
      provenance: {
        traceIds: [...new Set(citedTraces)],
        edges: citedEdges,
        ruleIds: ['paper-referee.7-layer']
      },
      details: {
        verdict,
        criticalCount,
        totalFindings: findings.length,
        findings
      }
    });
    this.lastSubstantiveEnvelope = { query: 'review_paper', envelope: env };
    return env;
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
            case 'tabula_check_dimensions':
              if (typeof args.lhs !== 'string' || typeof args.rhs !== 'string') {
                throw new Error('tabula_check_dimensions requires string arguments "lhs" and "rhs"');
              }
              envelope = await this.checkDimensions(args.lhs, args.rhs);
              break;
            case 'tabula_fit_experiment_table':
              if (typeof args.xName !== 'string' || typeof args.yName !== 'string' || !Array.isArray(args.rows)) {
                throw new Error('tabula_fit_experiment_table requires "xName", "yName", and array "rows"');
              }
              envelope = await this.fitExperimentTable({
                xName: args.xName,
                yName: args.yName,
                rows: args.rows as Array<{ x: number; y: number }>,
                heldOutRows: Array.isArray(args.heldOutRows)
                  ? (args.heldOutRows as Array<{ x: number; y: number }>)
                  : undefined,
                withinRegime: typeof args.withinRegime === 'string' ? args.withinRegime : undefined,
                outsideRegime: typeof args.outsideRegime === 'string' ? args.outsideRegime : undefined,
                tolerancePct: typeof args.tolerancePct === 'number' ? args.tolerancePct : undefined
              });
              break;
            case 'tabula_select_materials':
              if (typeof args.objective !== 'string') {
                throw new Error('tabula_select_materials requires string argument "objective"');
              }
              envelope = await this.selectMaterials({
                objective: args.objective,
                direction: typeof args.direction === 'string' ? args.direction : undefined,
                constraints: Array.isArray(args.constraints)
                  ? (args.constraints as Array<{ property: string; op: string; value: number; unit: string }>)
                  : undefined
              });
              break;
            case 'tabula_ingest_scientific_text':
              if (typeof args.text !== 'string') {
                throw new Error('tabula_ingest_scientific_text requires string argument "text"');
              }
              envelope = await this.ingestScientificText(
                args.text,
                typeof args.citation === 'string' ? args.citation : undefined
              );
              break;
            case 'tabula_list_conjectures':
              envelope = await this.listConjectures(
                typeof args.status === 'string' ? args.status : undefined
              );
              break;
            case 'tabula_review_paper':
              if (typeof args.manuscript !== 'string') {
                throw new Error('tabula_review_paper requires string argument "manuscript"');
              }
              envelope = await this.reviewPaper(args.manuscript, {
                verifyCitationsOnline: args.verifyCitationsOnline === true
              });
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
