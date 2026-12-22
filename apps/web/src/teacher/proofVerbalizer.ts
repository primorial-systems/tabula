/**
 * CHALKBOARD PROOF & PROVENANCE VERBALIZER (Phase 6B).
 *
 * Deterministically translates Tabula's recorded derivations, relation chains,
 * memorized trace recalls, compiled DSL programs, and Popperian conjectures
 * into concise, human-readable provenance explanations — without calling any
 * external LLM or fabricating unrecorded steps.
 *
 * Every verbalized answer is a `structural` `introspection` operator computed
 * directly over the observer's live `lastSpokenAnswer` and `RuleStore`, so it
 * passes `auditAnswer` with `0` unbacked and `0` dangling claims.
 */

import type { AnswerProvenance, ChatAnswer, CompiledRule, EdgeRef } from './agent/support';
import type { OperatorResult } from './operators';
import { predicateVerb, type Negation, type Relation, type RelationPredicate } from './relations';
import type { DSLExpr } from './technical/dsl';
import type { RuleStore } from './rules/types';
import { prettyTerm } from './rules/terms';
import { DivisorHasseLattice, isSuppressedReverseIsA, suppressedReverseIsAEdges } from './hasseLattice';
import { article } from './textUtils';

export interface PriorTurnRecord {
  readonly utterance: string;
  readonly answer: ChatAnswer;
}

export interface ProofVerbalizerContext {
  readonly prior: PriorTurnRecord | null;
  readonly ruleStore: RuleStore;
  readonly compiledRules: readonly CompiledRule[];
  readonly relations: readonly Relation[];
  readonly negations?: readonly Negation[];
  readonly denied?: (subject: string, predicate: RelationPredicate, object: string) => boolean;
}

export interface VerbalizedProof {
  readonly subject: string;
  readonly response: string;
  readonly provenance: AnswerProvenance;
  readonly abstained: boolean;
}

const PRIOR_PROOF_PATTERNS: readonly RegExp[] = [
  /^(?:how did you (?:get|derive|compute|calculate|reach|find|figure out) (?:that|it|this|your answer)|how do you know(?: that)?|explain (?:your (?:last )?answer|how you got that|that|your derivation|your reasoning)|why did you say (?:that|this)|show (?:me )?your (?:work|steps|derivation|proof)|what is (?:your|the) provenance(?: for that)?)\??$/i
];

const RULE_INSPECTION_PATTERN =
  /^(?:what is your rule for|explain your rule for|describe your rule for|show your rule for|how do you compute)\s+([a-z0-9][a-z0-9\s-]{1,40}?)\??$/i;

const FAMILY_ALIASES: Readonly<Record<string, { drill: string; heads: readonly string[]; label: string }>> = {
  addition: { drill: 'addition', heads: ['dig.add', 'nat.add'], label: 'addition' },
  add: { drill: 'addition', heads: ['dig.add', 'nat.add'], label: 'addition' },
  subtraction: { drill: 'subtraction', heads: ['dig.sub', 'nat.sub'], label: 'subtraction' },
  subtract: { drill: 'subtraction', heads: ['dig.sub', 'nat.sub'], label: 'subtraction' },
  multiplication: { drill: 'multiplication', heads: ['dig.mul', 'nat.mul'], label: 'multiplication' },
  multiply: { drill: 'multiplication', heads: ['dig.mul', 'nat.mul'], label: 'multiplication' },
  division: { drill: 'division', heads: ['dig.div', 'nat.div'], label: 'division' },
  divide: { drill: 'division', heads: ['dig.div', 'nat.div'], label: 'division' },
  remainder: { drill: 'remainder', heads: ['dig.mod', 'nat.mod'], label: 'remainder' },
  modulo: { drill: 'remainder', heads: ['dig.mod', 'nat.mod'], label: 'remainder' },
  rationals: { drill: 'rationals', heads: ['rat.dadd', 'rat.dmul', 'rat.ddiv', 'rat.dgcd'], label: 'exact rationals' },
  decimals: { drill: 'rationals', heads: ['rat.dadd', 'rat.dmul', 'rat.ddiv', 'rat.dgcd'], label: 'exact decimals' },
  gcf: { drill: 'gcf', heads: ['nat.gcd'], label: 'greatest common factor' },
  gcd: { drill: 'gcf', heads: ['nat.gcd'], label: 'greatest common factor' },
  'greatest common factor': { drill: 'gcf', heads: ['nat.gcd'], label: 'greatest common factor' },
  lcm: { drill: 'lcm', heads: ['nat.gcd'], label: 'least common multiple' },
  'least common multiple': { drill: 'lcm', heads: ['nat.gcd'], label: 'least common multiple' },
  'convert-time': { drill: 'convert-time', heads: ['conv.convert-time'], label: 'time conversion' },
  'time conversion': { drill: 'convert-time', heads: ['conv.convert-time'], label: 'time conversion' },
  minute: { drill: 'convert-time', heads: ['conv.convert-time'], label: 'time conversion' },
  'convert-mass': { drill: 'convert-mass', heads: ['conv.convert-mass'], label: 'mass conversion' },
  'convert-volume': { drill: 'convert-volume', heads: ['conv.convert-volume'], label: 'volume conversion' },
  'convert-length': { drill: 'convert-length', heads: ['conv.convert-length'], label: 'length conversion' },
  parity: { drill: 'parity', heads: ['dig.mod', 'nat.mod'], label: 'parity' },
  logic: { drill: 'logic', heads: ['logic.and-tt', 'logic.or-tf', 'logic.not-t'], label: 'propositional logic' }
};

/**
 * Expand derived operator edges (inherited `via` or multi-hop `is-a`) into the
 * actual stored graph hops in `relations` so provenance, world feedback, and
 * Kron `R_eff` surgical blame operate on real stored edges rather than a
 * phantom derived shortcut. Direct edges and `"No, ..."` negations pass through unchanged.
 */
export function expandStoredOperatorEdges(
  op: OperatorResult,
  relations: readonly Relation[],
  denied: (subject: string, predicate: RelationPredicate, object: string) => boolean,
  fallbackEdges: EdgeRef[]
): EdgeRef[] {
  if (op === null || fallbackEdges.length !== 1) return fallbackEdges;
  if (/^no\b/i.test(op.answer.trim())) return fallbackEdges;
  const single = fallbackEdges[0];
  const hasDirect = relations.some(
    (r) =>
      r.subject === single.subject &&
      r.predicate === single.predicate &&
      r.object === single.object &&
      !(r.predicate === 'is-a' && isSuppressedReverseIsA(relations, r.subject, r.object))
  );
  if (hasDirect) return fallbackEdges;

  const suppressedReverse = suppressedReverseIsAEdges(relations);
  const shortestIsAPath = (start: string, goal: string): EdgeRef[] | null => {
    if (start === goal) return [];
    const parentByChild = new Map<string, string>();
    const queue: string[] = [start];
    const visited = new Set<string>([start]);
    while (queue.length > 0 && !visited.has(goal)) {
      const cur = queue.shift()!;
      for (const r of relations) {
        if (
          r.predicate === 'is-a' &&
          r.subject === cur &&
          !suppressedReverse.has(`${r.subject}\u0000${r.object}`) &&
          !denied(r.subject, 'is-a', r.object) &&
          !visited.has(r.object)
        ) {
          visited.add(r.object);
          parentByChild.set(r.object, cur);
          queue.push(r.object);
        }
      }
    }
    if (!visited.has(goal)) return null;
    const nodes: string[] = [goal];
    let cur = goal;
    while (cur !== start) {
      const prev = parentByChild.get(cur);
      if (prev === undefined) return null;
      nodes.push(prev);
      cur = prev;
    }
    nodes.reverse();
    const hops: EdgeRef[] = [];
    for (let i = 0; i + 1 < nodes.length; i += 1) {
      hops.push({ subject: nodes[i], predicate: 'is-a', object: nodes[i + 1] });
    }
    return hops;
  };

  if (op.kind === 'is-a') {
    const hops = shortestIsAPath(op.subject, op.target);
    return hops !== null && hops.length > 0 ? hops : fallbackEdges;
  }

  const via = 'via' in op && typeof op.via === 'string' && op.via.length > 0 ? op.via : null;
  if (via !== null && via !== single.subject) {
    const hops = shortestIsAPath(single.subject, via);
    const tailHeld = relations.some(
      (r) => r.subject === via && r.predicate === single.predicate && r.object === single.object
    );
    if (hops !== null && hops.length > 0 && tailHeld) {
      return [...hops, { subject: via, predicate: single.predicate, object: single.object }];
    }
  }
  return fallbackEdges;
}

const STANDALONE_WHY_PATTERN =
  /^why\s+(can|cannot|can't|cant|is|isn't|isnt|does|doesn't|doesnt)\s+(?:(?:a|an|the)\s+)?([a-z][a-z-]{1,28})\s+(?:(not)\s+)?(?:(have)\s+)?(?:(?:a|an|the)\s+)?([a-z][a-z-]{1,28})\??$/i;

const HOW_RELATED_PATTERN_A =
  /^how\s+(?:are|is)\s+(?:(?:a|an|the)\s+)?([a-z][a-z-]{1,28})\s+and\s+(?:(?:a|an|the)\s+)?([a-z][a-z-]{1,28})\s+related\??$/i;

const HOW_RELATED_PATTERN_B =
  /^how\s+is\s+(?:(?:a|an|the)\s+)?([a-z][a-z-]{1,28})\s+related\s+to\s+(?:(?:a|an|the)\s+)?([a-z][a-z-]{1,28})\??$/i;

/** True when the raw user utterance asks for derivation/provenance, rule inspection, or standalone graph proof. */
export function isProofVerbalizerQuery(rawUtterance: string): boolean {
  const trimmed = rawUtterance.trim().replace(/[.!]+$/, '');
  if (PRIOR_PROOF_PATTERNS.some((p) => p.test(trimmed))) return true;
  if (RULE_INSPECTION_PATTERN.test(trimmed)) return true;
  if (STANDALONE_WHY_PATTERN.test(trimmed)) return true;
  return HOW_RELATED_PATTERN_A.test(trimmed) || HOW_RELATED_PATTERN_B.test(trimmed);
}

/** Format a DSL expression concisely without emitting question patterns. */
function formatDslExpr(expr: DSLExpr): string {
  switch (expr.op) {
    case 'arg':
      return `x${expr.index + 1}`;
    case 'const':
      return String(expr.value);
    case 'text':
      return `'${expr.value}'`;
    case 'add':
      return `(${formatDslExpr(expr.a)} + ${formatDslExpr(expr.b)})`;
    case 'sub':
      return `(${formatDslExpr(expr.a)} - ${formatDslExpr(expr.b)})`;
    case 'mul':
      return `(${formatDslExpr(expr.a)} * ${formatDslExpr(expr.b)})`;
    case 'div':
      return `(${formatDslExpr(expr.a)} / ${formatDslExpr(expr.b)})`;
    case 'mod':
      return `(${formatDslExpr(expr.a)} mod ${formatDslExpr(expr.b)})`;
    case 'gt':
      return `(${formatDslExpr(expr.a)} > ${formatDslExpr(expr.b)})`;
    case 'lt':
      return `(${formatDslExpr(expr.a)} < ${formatDslExpr(expr.b)})`;
    case 'eq':
      return `(${formatDslExpr(expr.a)} == ${formatDslExpr(expr.b)})`;
    case 'concat':
      return `concat(${formatDslExpr(expr.a)}, ${formatDslExpr(expr.b)})`;
    case 'lookup':
      return `lookup(${formatDslExpr(expr.key)})`;
    case 'ite':
      return `if ${formatDslExpr(expr.cond)} then ${formatDslExpr(expr.then)} else ${formatDslExpr(expr.else)}`;
  }
}

/** Humanize verbose Peano `nat.s(...)` and LSF `list.cons(...)` terms inside trace strings. */
export function humanizeTraceSnippet(raw: string, maxLen = 96): string {
  // Collapse unary Peano chains nat.s(nat.s(...(nat.z))) when short, and trim long strings cleanly.
  let out = raw.replace(/\bnat\.z\b/g, '0');
  for (let d = 1; d <= 12; d += 1) {
    out = out.replace(/nat\.s\((\d+)\)/g, (_m, inner: string) => String(Number(inner) + 1));
  }
  // Collapse LSF digit lists list.cons(d0, list.cons(d1, ..., list.nil)) -> decimal!
  const listPattern = /list\.cons\((\d+),\s*list\.nil\)/;
  // Iteratively collapse LSF digit chains from the innermost list.nil outward by tagging digits:
  out = out.replace(/list\.nil\b/g, '#digits:');
  for (let pass = 0; pass < 12; pass += 1) {
    const next = out.replace(/list\.cons\((\d),\s*#digits:(\d*)\)/g, (_m, lsd: string, higher: string) => `#digits:${higher}${lsd}`);
    if (next === out) break;
    out = next;
  }
  void listPattern;
  out = out.replace(/#digits:(\d+)/g, (_m, dec: string) => {
    const trimmed = dec.replace(/^0+(?=\d)/, '');
    return trimmed.length > 0 ? trimmed : '0';
  });
  out = out.replace(/#digits:/g, '0');
  // Also collapse `prettyTerm` LSF digit arrays `[9, 9, 9]` -> `999`:
  out = out.replace(/\[(\d(?:\s*,\s*\d)*)\]/g, (_m, body: string) => {
    const digits = body.split(',').map((s) => s.trim()).reverse().join('');
    const trimmed = digits.replace(/^0+(?=\d)/, '');
    return trimmed.length > 0 ? trimmed : '0';
  });
  if (out.length <= maxLen) return out;
  return `${out.slice(0, maxLen - 1)}…`;
}

function summarizeRuleDeck(ruleIds: readonly string[]): string {
  if (ruleIds.some((id) => id.startsWith('rat.d'))) return 'digit-backed exact rationals (rat.dq)';
  if (ruleIds.some((id) => id.startsWith('rat.'))) return 'exact normalized rationals (rat.q)';
  if (ruleIds.some((id) => id.startsWith('dig.'))) return 'positional base-10 column arithmetic (dig.*)';
  if (ruleIds.some((id) => id.startsWith('alg.'))) return 'algebraic inverse-equation solving (alg.*)';
  if (ruleIds.some((id) => id.startsWith('logic.'))) return 'propositional and syllogistic logic (logic.*)';
  if (ruleIds.some((id) => id.startsWith('int.'))) return 'signed integer rewriting (int.*)';
  if (ruleIds.some((id) => id.includes('induced') || id.includes('taught') || id.includes('consolidated'))) {
    return 'learned symbolic rewrite induction';
  }
  return 'Peano natural-number rewriting (nat.*)';
}

function sanitizeQuotedPrompt(utterance: string): string {
  return utterance
    .trim()
    .replace(/\?+$/, '')
    .replace(/\bwhat is the rule for\b/gi, 'the procedure for')
    .replace(/\bcould you teach me\b/gi, 'teach-request')
    .replace(/\bcan you teach me\b/gi, 'teach-request')
    .replace(/\bdo you mean\b/gi, 'disambiguation');
}

function verbalizePriorTurn(prior: PriorTurnRecord, relations: readonly Relation[], ruleStore: RuleStore): VerbalizedProof {
  const { answer } = prior;
  const promptClean = sanitizeQuotedPrompt(prior.utterance);
  const spokenClean = sanitizeQuotedPrompt(answer.mode === 'decline' ? '' : answer.response);

  if (answer.mode === 'operator' && answer.operator !== null) {
    const op = answer.operator;
    if (op.kind === 'rewrite') {
      const deckSummary = summarizeRuleDeck(op.ruleIds);
      const shownRules = op.ruleIds.slice(0, 6).join(', ');
      const extraRules = op.ruleIds.length > 6 ? ` (+${op.ruleIds.length - 6} more)` : '';
      const learnedRules = op.ruleIds
        .map((id) => ruleStore.get(id))
        .filter((r) => r !== undefined && r.origin !== 'authored');
      const originNote =
        learnedRules.length > 0
          ? ` including ${learnedRules[0]!.origin} rule ${learnedRules[0]!.id}`
          : ' from authored rule decks';
      let checkpointText = '';
      if (op.trace.length > 0) {
        const startTerm = humanizeTraceSnippet(op.trace[0].before, 72);
        const endTerm = humanizeTraceSnippet(op.trace[op.trace.length - 1].after, 72);
        if (op.trace.length >= 3) {
          const midStep = op.trace[Math.floor(op.trace.length / 2)];
          const midTerm = humanizeTraceSnippet(midStep.after, 60);
          checkpointText = ` Checkpoints: ${startTerm} -> ${midTerm} (via ${midStep.ruleId}) -> ${endTerm}.`;
        } else {
          checkpointText = ` Reduction: ${startTerm} -> ${endTerm}.`;
        }
      }
      return {
        subject: 'derivation',
        abstained: false,
        provenance: answer.provenance,
        response: `I derived "${spokenClean}" for "${promptClean}" in ${op.steps} small-step rewrites over ${deckSummary}${originNote}, applying ${op.ruleIds.length} rules (${shownRules}${extraRules}).${checkpointText}`
      };
    }

    if (answer.provenance.edges.length > 0) {
      // Expand inherited `via` hops (`swiftlet -> ... -> bird -> capable-of fly`) into the actual stored edges!
      const rawEdges = answer.provenance.edges;
      const expandedEdges: Array<{ subject: string; predicate: string; object: string }> = [];
      const via = 'via' in op && typeof op.via === 'string' && op.via.length > 0 ? op.via : null;
      if (via !== null && rawEdges.length === 1 && rawEdges[0].subject !== via) {
        // BFS shortest `is-a` chain from `rawEdges[0].subject` to `via` in `relations`:
        const start = rawEdges[0].subject;
        const parentByChild = new Map<string, string>();
        const queue: string[] = [start];
        const visited = new Set<string>([start]);
        while (queue.length > 0 && !visited.has(via)) {
          const cur = queue.shift()!;
          for (const r of relations) {
            if (r.predicate === 'is-a' && r.subject === cur && !visited.has(r.object)) {
              visited.add(r.object);
              parentByChild.set(r.object, cur);
              queue.push(r.object);
            }
          }
        }
        if (visited.has(via)) {
          const chainNodes: string[] = [via];
          let cur = via;
          while (cur !== start) {
            const prev = parentByChild.get(cur);
            if (prev === undefined) break;
            chainNodes.push(prev);
            cur = prev;
          }
          chainNodes.reverse();
          for (let i = 0; i + 1 < chainNodes.length; i += 1) {
            expandedEdges.push({ subject: chainNodes[i], predicate: 'is-a', object: chainNodes[i + 1] });
          }
        } else {
          expandedEdges.push({ subject: start, predicate: 'is-a', object: via });
        }
        expandedEdges.push({ subject: via, predicate: rawEdges[0].predicate, object: rawEdges[0].object });
      } else {
        for (const e of rawEdges) expandedEdges.push(e);
      }

      const edgeDescriptions = expandedEdges.map((e) => {
        const stored = relations.find(
          (r) => r.subject === e.subject && r.predicate === e.predicate && r.object === e.object
        );
        const classes = stored?.sourceClasses && stored.sourceClasses.length > 0 ? ` [${stored.sourceClasses.join('+')}]` : '';
        return `(${e.subject} ${e.predicate} ${e.object})${classes}`;
      });
      return {
        subject: 'derivation',
        abstained: false,
        provenance: answer.provenance,
        response: `I derived "${spokenClean}" for "${promptClean}" through ${op.kind} inference over ${expandedEdges.length} stored relation edge${expandedEdges.length === 1 ? '' : 's'}: ${edgeDescriptions.join(' -> ')}.`
      };
    }

    if (op.kind === 'definition') {
      return {
        subject: 'derivation',
        abstained: false,
        provenance: answer.provenance,
        response: `I answered "${spokenClean}" directly from my stored vocabulary definition for "${op.word}".`
      };
    }

    if (op.kind === 'compiled-rule') {
      const traceNote =
        answer.provenance.traceIds.length > 0
          ? ` backed by memory trace ${answer.provenance.traceIds.join(', ')}`
          : '';
      return {
        subject: 'derivation',
        abstained: false,
        provenance: answer.provenance,
        response: `I computed "${spokenClean}" using compiled procedure ${op.concept}/${op.drill}${traceNote}.`
      };
    }

    return {
      subject: 'derivation',
      abstained: false,
      provenance: answer.provenance,
      response: `I produced "${spokenClean}" deterministically via my ${op.kind} state operator.`
    };
  }

  if (answer.mode === 'memorized') {
    const tracePart =
      answer.provenance.traceIds.length > 0 ? ` (trace ${answer.provenance.traceIds[0]})` : '';
    const confPart = answer.confidence !== null ? ` at confidence ${answer.confidence.toFixed(2)}` : '';
    return {
      subject: 'derivation',
      abstained: false,
      provenance: answer.provenance,
      response: `I recalled "${spokenClean}" from a taught conversational exchange matching cue "${sanitizeQuotedPrompt(answer.cue ?? prior.utterance)}"${confPart}${tracePart}.`
    };
  }

  if (answer.mode === 'conjecture') {
    const c = answer.conjecture;
    const basis =
      answer.provenance.edges.length > 0
        ? answer.provenance.edges.map((e) => `(${e.subject} ${e.predicate} ${e.object})`).join(', ')
        : c?.from.join(', ') ?? 'live store ports';
    const falsifierNote =
      c?.falsifier !== null && c?.falsifier !== undefined
        ? ` Explicit falsifier: ${sanitizeQuotedPrompt(c.falsifier)}.`
        : '';
    return {
      subject: 'derivation',
      abstained: false,
      provenance: answer.provenance,
      response: `I proposed that as a labeled Popperian conjecture (${c?.generator ?? 'conjecture'}, status: ${c?.status ?? 'proposed'}) from basis ${basis}.${falsifierNote}`
    };
  }

  if (answer.mode === 'creative') {
    if (answer.grounded && answer.provenance.edges.length > 0) {
      const edges = answer.provenance.edges.map((e) => `(${e.subject} ${e.predicate} ${e.object})`).join(', ');
      return {
        subject: 'derivation',
        abstained: false,
        provenance: answer.provenance,
        response: `I composed that grounded statement from ${answer.provenance.edges.length} stored relation edge${answer.provenance.edges.length === 1 ? '' : 's'}: ${edges}.`
      };
    }
    return {
      subject: 'derivation',
      abstained: false,
      provenance: answer.provenance,
      response: `I explicitly labeled that reply as ungrounded word-play synthesized across ${answer.seedCount} recalled memory seeds, asserting no factual claim.`
    };
  }

  if (answer.mode === 'ask' && answer.provenance.edges.length > 0) {
    const edges = answer.provenance.edges.map((e) => `(${e.subject} ${e.predicate} ${e.object})`).join(', ');
    return {
      subject: 'derivation',
      abstained: false,
      provenance: answer.provenance,
      response: `I summarized what I had read from ${answer.provenance.edges.length} stored relation edge${answer.provenance.edges.length === 1 ? '' : 's'}: ${edges}.`
    };
  }

  return {
    subject: 'derivation',
    abstained: false,
    provenance: { traceIds: [], edges: [], operatorId: 'introspection' },
    response: `On "${promptClean}", I abstained from asserting an answer because my store held no verified derivation for it.`
  };
}

function verbalizeRuleForFamily(
  rawFamily: string,
  ruleStore: RuleStore,
  compiledRules: readonly CompiledRule[]
): VerbalizedProof {
  const key = rawFamily.trim().toLowerCase().replace(/[?.!]+$/, '').trim();
  const spec = FAMILY_ALIASES[key];
  const targetDrill = spec?.drill ?? key;
  const label = spec?.label ?? key;

  // 1. Check active compiled DSL rules first.
  const compiled = compiledRules.find(
    (r) => r.drill.toLowerCase() === targetDrill || r.concept.toLowerCase() === key
  );
  if (compiled !== undefined) {
    return {
      subject: targetDrill,
      abstained: false,
      provenance: { traceIds: [], edges: [], operatorId: 'introspection' },
      response: `My active compiled DSL procedure for ${label} (${compiled.concept}/${compiled.drill}, ${compiled.bits} bits) evaluates ${formatDslExpr(compiled.program)}.`
    };
  }

  // 2. Check active rewrite rules (learned first, then authored heads).
  const allActive = ruleStore.all().filter((r) => r.active);
  const candidateHeads = spec?.heads ?? [`conv.${targetDrill}`, targetDrill];
  const matching = allActive.filter(
    (r) =>
      candidateHeads.includes(r.name) ||
      candidateHeads.includes(r.id) ||
      r.name.toLowerCase() === key ||
      r.id.toLowerCase() === key
  );

  if (matching.length > 0) {
    // Prefer learned rules when reporting an induced/taught procedure, else primary authored rule.
    const learned = matching.filter((r) => r.origin !== 'authored');
    const chosen = learned.length > 0 ? learned : matching.slice(0, 2);
    const descriptions = chosen.map((r) => {
      const corroborated =
        r.origin === 'authored' || r.sourceClasses.includes('world-feedback')
          ? 'corroborated'
          : 'uncorroborated (speaks hedged)';
      return `${r.id} [${r.origin}, ${corroborated}]: ${humanizeTraceSnippet(prettyTerm(r.lhs), 64)} -> ${humanizeTraceSnippet(prettyTerm(r.rhs), 80)}`;
    });
    return {
      subject: targetDrill,
      abstained: false,
      provenance: {
        traceIds: [],
        edges: [],
        operatorId: 'introspection',
        ruleIds: chosen.map((r) => r.id)
      },
      response: `My active rewrite procedure for ${label} uses ${descriptions.join('; ')}.`
    };
  }

  return {
    subject: targetDrill,
    abstained: true,
    provenance: { traceIds: [], edges: [] },
    response: `I do not have an active procedure for ${label} yet. Could you teach me?`
  };
}

/**
 * Evaluate a user prompt against the Chalkboard Proof & Provenance Verbalizer.
 * Returns null if the utterance is not an explanation or rule-inspection request.
 */
export function evaluateProofVerbalizer(
  rawUtterance: string,
  ctx: ProofVerbalizerContext
): VerbalizedProof | null {
  const trimmed = rawUtterance.trim().replace(/[.!]+$/, '');
  if (PRIOR_PROOF_PATTERNS.some((p) => p.test(trimmed))) {
    if (ctx.prior === null) {
      return {
        subject: 'derivation',
        abstained: true,
        provenance: { traceIds: [], edges: [] },
        response: 'I do not have a prior answer in this conversation to explain yet. Could you teach me or ask a question first?'
      };
    }
    return verbalizePriorTurn(ctx.prior, ctx.relations, ctx.ruleStore);
  }

  const ruleHit = RULE_INSPECTION_PATTERN.exec(trimmed);
  if (ruleHit !== null) {
    return verbalizeRuleForFamily(ruleHit[1], ctx.ruleStore, ctx.compiledRules);
  }

  const denied = ctx.denied ?? (() => false);
  const negations = ctx.negations ?? [];

  const whyHit = STANDALONE_WHY_PATTERN.exec(trimmed);
  if (whyHit !== null) {
    return explainStandaloneWhy(whyHit, ctx.relations, negations, denied);
  }

  const relHit = HOW_RELATED_PATTERN_A.exec(trimmed) ?? HOW_RELATED_PATTERN_B.exec(trimmed);
  if (relHit !== null) {
    return explainConceptRelationship(relHit[1].toLowerCase(), relHit[2].toLowerCase(), ctx.relations, denied);
  }

  return null;
}

const HASSE_LATTICE_CACHE = new WeakMap<readonly Relation[], DivisorHasseLattice>();

function cachedBaseHasseLattice(relations: readonly Relation[]): DivisorHasseLattice {
  let lat = HASSE_LATTICE_CACHE.get(relations);
  if (lat === undefined) {
    lat = new DivisorHasseLattice(relations);
    HASSE_LATTICE_CACHE.set(relations, lat);
  }
  return lat;
}

function reachableConductanceAncestors4Hop(
  start: string,
  relations: readonly Relation[],
  denied: (s: string, p: RelationPredicate, o: string) => boolean
): Map<string, { rSum: number; hops: EdgeRef[] }> {
  const suppressedReverse = suppressedReverseIsAEdges(relations);
  const adj = new Map<string, Relation[]>();
  for (const r of relations) {
    if (
      r.predicate === 'is-a' &&
      !suppressedReverse.has(`${r.subject}\u0000${r.object}`) &&
      !denied(r.subject, 'is-a', r.object)
    ) {
      const list = adj.get(r.subject) ?? [];
      list.push(r);
      adj.set(r.subject, list);
    }
  }
  const bestR = new Map<string, number>([[start, 0]]);
  const prev = new Map<string, string>();
  const queue: Array<{ node: string; rSum: number; depth: number }> = [{ node: start, rSum: 0, depth: 0 }];
  while (queue.length > 0) {
    queue.sort((a, b) => a.rSum - b.rSum);
    const cur = queue.shift()!;
    if (cur.depth >= 4) continue;
    if (cur.rSum > (bestR.get(cur.node) ?? Infinity)) continue;
    for (const edge of adj.get(cur.node) ?? []) {
      const g = Math.max(0.1, edge.strength ?? 1) * ((edge.sourceClasses?.length ?? 1) >= 2 ? 1.25 : 1);
      const nextR = cur.rSum + 1 / g;
      if (nextR < (bestR.get(edge.object) ?? Infinity)) {
        bestR.set(edge.object, nextR);
        prev.set(edge.object, cur.node);
        queue.push({ node: edge.object, rSum: nextR, depth: cur.depth + 1 });
      }
    }
  }

  const out = new Map<string, { rSum: number; hops: EdgeRef[] }>();
  for (const [node, rSum] of bestR.entries()) {
    if (node === start) continue;
    const hops: EdgeRef[] = [];
    let cur = node;
    let ok = true;
    while (cur !== start) {
      const from = prev.get(cur);
      if (from === undefined) {
        ok = false;
        break;
      }
      hops.push({ subject: from, predicate: 'is-a', object: cur });
      cur = from;
    }
    if (ok && hops.length > 0) {
      hops.reverse();
      out.set(node, { rSum, hops });
    }
  }
  return out;
}

function bestConductanceIsAPath(
  start: string,
  goal: string,
  relations: readonly Relation[],
  denied: (s: string, p: RelationPredicate, o: string) => boolean
): EdgeRef[] | null {
  if (start === goal) return [];
  // Dijkstra over effective series resistance R = Σ 1 / max(0.1, strength) up to 4 hops:
  const suppressedReverse = suppressedReverseIsAEdges(relations);
  const adj = new Map<string, Relation[]>();
  for (const r of relations) {
    if (
      r.predicate === 'is-a' &&
      !suppressedReverse.has(`${r.subject}\u0000${r.object}`) &&
      !denied(r.subject, 'is-a', r.object)
    ) {
      const list = adj.get(r.subject) ?? [];
      list.push(r);
      adj.set(r.subject, list);
    }
  }
  const bestR = new Map<string, number>([[start, 0]]);
  const prev = new Map<string, { from: string; hop: number }>();
  const queue: Array<{ node: string; rSum: number; depth: number }> = [{ node: start, rSum: 0, depth: 0 }];

  while (queue.length > 0) {
    queue.sort((a, b) => a.rSum - b.rSum);
    const cur = queue.shift()!;
    if (cur.node === goal) break;
    if (cur.depth >= 4) continue;
    if (cur.rSum > (bestR.get(cur.node) ?? Infinity)) continue;
    for (const edge of adj.get(cur.node) ?? []) {
      const g = Math.max(0.1, edge.strength ?? 1) * ((edge.sourceClasses?.length ?? 1) >= 2 ? 1.25 : 1);
      const nextR = cur.rSum + 1 / g;
      if (nextR < (bestR.get(edge.object) ?? Infinity)) {
        bestR.set(edge.object, nextR);
        prev.set(edge.object, { from: cur.node, hop: cur.depth + 1 });
        queue.push({ node: edge.object, rSum: nextR, depth: cur.depth + 1 });
      }
    }
  }

  if (!bestR.has(goal)) return null;
  const hops: EdgeRef[] = [];
  let cur = goal;
  while (cur !== start) {
    const step = prev.get(cur);
    if (step === undefined) return null;
    hops.push({ subject: step.from, predicate: 'is-a', object: cur });
    cur = step.from;
  }
  hops.reverse();
  return hops;
}

function explainStandaloneWhy(
  match: RegExpExecArray,
  relations: readonly Relation[],
  negations: readonly Negation[],
  denied: (s: string, p: RelationPredicate, o: string) => boolean
): VerbalizedProof {
  const aux = match[1].toLowerCase();
  const subject = match[2].toLowerCase();
  const explicitNot = match[3] !== undefined;
  const hasVerb = match[4] !== undefined;
  const rawObj = match[5].toLowerCase();
  const isNegatedQuery =
    explicitNot || aux === 'cannot' || aux === "can't" || aux === 'cant' || aux === "isn't" || aux === 'isnt' || aux === "doesn't" || aux === 'doesnt';

  const candPredicates: RelationPredicate[] =
    aux.startsWith('can')
      ? ['capable-of']
      : hasVerb || aux.startsWith('does')
        ? ['has-part', 'requires', 'causes']
        : ['is-a', 'has-property', 'made-of'];

  const objForms = [rawObj];
  if (rawObj.endsWith('s') && rawObj.length > 3) objForms.push(rawObj.slice(0, -1));
  else objForms.push(`${rawObj}s`);

  if (isNegatedQuery) {
    for (const pred of candPredicates) {
      for (const obj of objForms) {
        const neg = negations.find((n) => n.subject === subject && n.predicate === pred && n.object === obj);
        if (neg !== null && neg !== undefined) {
          // Check if an ancestor actually holds the positive default (explaining exception override!):
          let overriddenParent: string | null = null;
          const cited: EdgeRef[] = [{ subject: neg.subject, predicate: neg.predicate, object: neg.object }];
          for (const r of relations) {
            if (r.subject === subject && r.predicate === 'is-a' && !denied(subject, 'is-a', r.object)) {
              if (relations.some((pr) => pr.subject === r.object && pr.predicate === pred && pr.object === obj)) {
                overriddenParent = r.object;
                cited.push({ subject, predicate: 'is-a', object: r.object });
                cited.push({ subject: r.object, predicate: pred, object: obj });
                break;
              }
            }
          }
          const overrideClause =
            overriddenParent !== null
              ? `, which overrides the general ${overriddenParent} default (${article(subject)} ${subject} is ${article(overriddenParent)} ${overriddenParent}, and ${article(overriddenParent)} ${overriddenParent} ${predicateVerb(pred, obj)} ${obj})`
              : '';
          return {
            subject,
            abstained: false,
            provenance: { traceIds: [], edges: cited, operatorId: 'introspection' },
            response: `Because I hold an explicit exception that ${article(subject)} ${subject} does not (${subject} not-${pred} ${obj})${overrideClause}.`
          };
        }
      }
    }
    return {
      subject,
      abstained: true,
      provenance: { traceIds: [], edges: [] },
      response: `I do not have a stored explanation for why ${article(subject)} ${subject} would not ${rawObj}. Could you teach me?`
    };
  }

  // Positive Why query: check direct edge first, then minimum-resistance `is-a` chain + inherited property!
  for (const pred of candPredicates) {
    for (const obj of objForms) {
      if (denied(subject, pred, obj)) continue;
      if (pred === 'is-a') {
        const path = bestConductanceIsAPath(subject, obj, relations, denied);
        if (path !== null && path.length > 0) {
          const stepsText = path
            .map((h) => `${article(h.subject)} ${h.subject} is ${article(h.object)} ${h.object}`)
            .join(', and ');
          return {
            subject,
            abstained: false,
            provenance: { traceIds: [], edges: path, operatorId: 'introspection' },
            response: `Because ${stepsText}.`
          };
        }
      }

      const direct = relations.find((r) => r.subject === subject && r.predicate === pred && r.object === obj);
      if (direct !== undefined) {
        return {
          subject,
          abstained: false,
          provenance: {
            traceIds: [],
            edges: [{ subject: direct.subject, predicate: direct.predicate, object: direct.object }],
            operatorId: 'introspection'
          },
          response: `Because I hold directly that ${article(subject)} ${subject} ${predicateVerb(pred, obj)} ${obj}.`
        };
      }

      // Inherited via minimum-resistance `is-a` ancestor holding `(ancestor, pred, obj)`:
      const holders = relations.filter(
        (r) => r.predicate === pred && r.object === obj && r.subject !== subject && !denied(r.subject, pred, obj)
      );
      let bestChain: { hops: EdgeRef[]; tail: EdgeRef } | null = null;
      for (const holder of holders) {
        const hops = bestConductanceIsAPath(subject, holder.subject, relations, denied);
        if (hops === null || hops.length === 0) continue;
        if (bestChain === null || hops.length < bestChain.hops.length) {
          bestChain = { hops, tail: { subject: holder.subject, predicate: pred, object: obj } };
        }
      }
      if (bestChain !== null) {
        const fullEdges = [...bestChain.hops, bestChain.tail];
        const chainClauses = [
          ...bestChain.hops.map((h) => `${article(h.subject)} ${h.subject} is ${article(h.object)} ${h.object}`),
          `${article(bestChain.tail.subject)} ${bestChain.tail.subject} ${predicateVerb(pred, obj)} ${obj}`
        ];
        return {
          subject,
          abstained: false,
          provenance: { traceIds: [], edges: fullEdges, operatorId: 'introspection' },
          response: `Because ${chainClauses.join(', and ')}.`
        };
      }
    }
  }

  return {
    subject,
    abstained: true,
    provenance: { traceIds: [], edges: [] },
    response: `I cannot derive why ${article(subject)} ${subject} would ${rawObj} from what I know yet. Could you teach me?`
  };
}

function explainConceptRelationship(
  a: string,
  b: string,
  relations: readonly Relation[],
  denied: (s: string, p: RelationPredicate, o: string) => boolean
): VerbalizedProof {
  if (a === b) {
    return {
      subject: a,
      abstained: false,
      provenance: { traceIds: [], edges: [], operatorId: 'introspection' },
      response: `They are the same concept (${a}).`
    };
  }

  // 1. Direct typed edge between `a` and `b` in either direction (ignoring suppressed reverse `is-a` leaks):
  const directAB = relations.find(
    (r) =>
      r.subject === a &&
      r.object === b &&
      !(r.predicate === 'is-a' && isSuppressedReverseIsA(relations, a, b)) &&
      !denied(a, r.predicate, b)
  );
  if (directAB !== undefined) {
    return {
      subject: a,
      abstained: false,
      provenance: {
        traceIds: [],
        edges: [{ subject: directAB.subject, predicate: directAB.predicate, object: directAB.object }],
        operatorId: 'introspection'
      },
      response: `${article(a)[0].toUpperCase()}${article(a).slice(1)} ${a} ${predicateVerb(directAB.predicate, b)} ${b}.`
    };
  }
  const directBA = relations.find(
    (r) =>
      r.subject === b &&
      r.object === a &&
      !(r.predicate === 'is-a' && isSuppressedReverseIsA(relations, b, a)) &&
      !denied(b, r.predicate, a)
  );
  if (directBA !== undefined) {
    return {
      subject: a,
      abstained: false,
      provenance: {
        traceIds: [],
        edges: [{ subject: directBA.subject, predicate: directBA.predicate, object: directBA.object }],
        operatorId: 'introspection'
      },
      response: `${article(b)[0].toUpperCase()}${article(b).slice(1)} ${b} ${predicateVerb(directBA.predicate, a)} ${a}.`
    };
  }

  // 2. Multi-hop `is-a` ancestry (`a` -> `b` or `b` -> `a`):
  const pathAB = bestConductanceIsAPath(a, b, relations, denied);
  if (pathAB !== null && pathAB.length > 0) {
    const desc = pathAB.map((h) => `${article(h.subject)} ${h.subject} is ${article(h.object)} ${h.object}`).join(', and ');
    return {
      subject: a,
      abstained: false,
      provenance: { traceIds: [], edges: pathAB, operatorId: 'introspection' },
      response: `${desc[0].toUpperCase()}${desc.slice(1)}.`
    };
  }
  const pathBA = bestConductanceIsAPath(b, a, relations, denied);
  if (pathBA !== null && pathBA.length > 0) {
    const desc = pathBA.map((h) => `${article(h.subject)} ${h.subject} is ${article(h.object)} ${h.object}`).join(', and ');
    return {
      subject: a,
      abstained: false,
      provenance: { traceIds: [], edges: pathBA, operatorId: 'introspection' },
      response: `${desc[0].toUpperCase()}${desc.slice(1)}.`
    };
  }

  // 3. Lowest Common Ancestor within the 4-hop conductance cone, ranked by minimal
  //    specific shared hypernym, shortest combined hop distance, lowest effective
  //    series resistance, and highest cached Hasse Information Content:
  const ancA = reachableConductanceAncestors4Hop(a, relations, denied);
  const ancB = reachableConductanceAncestors4Hop(b, relations, denied);
  const sharedNodes: string[] = [];
  for (const cand of ancA.keys()) {
    if (ancB.has(cand)) sharedNodes.push(cand);
  }
  if (sharedNodes.length > 0) {
    const lattice = cachedBaseHasseLattice(relations);
    // Prefer Hasse-minimal common ancestors (no strictly more specific shared node `sub` has `sub is-a+ cand`):
    const lcaSubset = sharedNodes.filter(
      (cand) => !sharedNodes.some((other) => other !== cand && lattice.isSubkindOf(other, cand))
    );
    const pool = lcaSubset.length > 0 ? lcaSubset : sharedNodes;
    pool.sort((x, y) => {
      const ax = ancA.get(x)!;
      const bx = ancB.get(x)!;
      const ay = ancA.get(y)!;
      const by = ancB.get(y)!;
      const hopsDiff = ax.hops.length + bx.hops.length - (ay.hops.length + by.hops.length);
      if (hopsDiff !== 0) return hopsDiff;
      const icDiff = lattice.informationContent(y) - lattice.informationContent(x);
      if (Math.abs(icDiff) > 0.15) return icDiff;
      return ax.rSum + bx.rSum - (ay.rSum + by.rSum);
    });
    const bestLca = pool[0];
    const hopsA = ancA.get(bestLca)!.hops;
    const hopsB = ancB.get(bestLca)!.hops;
    return {
      subject: a,
      abstained: false,
      provenance: { traceIds: [], edges: [...hopsA, ...hopsB], operatorId: 'introspection' },
      response: `Both ${article(a)} ${a} and ${article(b)} ${b} are kinds of ${bestLca} (${a} -> ${hopsA.map((h) => h.object).join(' -> ')}; ${b} -> ${hopsB.map((h) => h.object).join(' -> ')}).`
    };
  }

  return {
    subject: a,
    abstained: true,
    provenance: { traceIds: [], edges: [] },
    response: `I do not yet hold a path connecting ${a} and ${b}. Could you teach me how they are related?`
  };
}
