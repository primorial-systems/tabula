/**
 * SOUNDNESS — the honesty claim as a checkable invariant
 * (docs/SYNTHETIC_MIND.md §1 and task 42).
 *
 * What "does not hallucinate" means for this observer, stated so a program
 * can check it: EVERY ASSERTION IT SPEAKS HAS A RECORDED DERIVATION FROM
 * ITEMS IN ITS STORE, AND THOSE ITEMS ENTAIL THE CLAIM under the semantics
 * of the layer that produced it. This module is the checker. It does not
 * judge whether the store is TRUE — a ConceptNet edge can be wrong and the
 * observer will faithfully derive from it; that is the job of corroboration,
 * world feedback and the contradiction ledger. Soundness relative to the
 * store is the property; truth of the store is managed, not proved.
 *
 * Per answer layer, the derivation the store must contain:
 *
 *   memorized      the matched cue is a taught exchange whose stored response
 *                  is what was spoken (recall, not paraphrase);
 *   operator       by kind — a definition: the word's stored definition; a
 *                  relation question: the (subject, predicate, object) edge,
 *                  directly or through the is-a ancestor the answer names
 *                  (`via`) — or, when the graph is silent and the answer is
 *                  HEDGED ("Probably", "I believe"), the distributed-vector
 *                  score of the claim re-checked above the operators' own
 *                  floor (the graded layer: the hologram bound from the loose
 *                  extraction is part of the store, and a hedged answer from
 *                  it is a labeled inference, not a fabrication); a "No": a
 *                  confirmed-false entry for the claim; a
 *                  composed claim: every hop an edge; a rewrite: every rule id
 *                  in the trace registered; a compiled rule: the rule
 *                  registered; the deterministic kinds (clock, count, echo,
 *                  introspection, self-knowledge, capability, yes/no on a
 *                  known word) are computations over the observer's own
 *                  state and are sound by construction — they are recorded
 *                  as `structural` so the audit can say how many there were;
 *   creative       a grounded composition: every cited edge exists; an
 *                  ungrounded (Markov) sentence that reads as an assertion is
 *                  UNBACKED — the one shape the contract forbids;
 *   ask / decline  a question or a decline asserts nothing; a frame spoken at
 *                  the ask layer (an assertion about a read-about entity)
 *                  must cite the edges it speaks.
 *
 * The gate (soundnessGate.test.ts) runs every answer the existing gates and
 * benches produce through `auditAnswer` and fails on the first UNBACKED or
 * DANGLING verdict. A failure is a defect in the observer, not in the gate.
 */
import type { ChatAnswer } from './agent/support';
import type { Relation, Negation } from './relations';
import { speechActOf } from './speechAct';
import { ancestors, deniedFromNegations, inheritsEdge, isATypeOf } from './chain';
import { isSuppressedReverseIsA } from './hasseLattice';
import { HOLO_YES_WEAK } from './operators';

/** What the checker needs to see of the store. Read-only. */
export interface SoundnessStore {
  relations(): readonly Relation[];
  negations(): readonly Negation[];
  /** The stored response of a taught exchange for this cue, or null. */
  exchangeResponse(cue: string): string | null;
  /** The word's taught definition ('' when none / unknown). */
  definitionOf(word: string): string;
  knowsWord(word: string): boolean;
  hasTrace(id: string): boolean;
  hasRewriteRule(id: string): boolean;
  hasCompiledRule(concept: string, drill: string): boolean;
  /** The distributed-vector (hologram) score of a claim — the graded layer. */
  relationalScore(subject: string, predicate: string, object: string): number;
}

export type SoundnessKind =
  /** Not an assertion: a question or a decline. Nothing to back. */
  | 'abstained'
  /** An assertion whose cited derivation exists in the store and entails it. */
  | 'derived'
  /** A hedged assertion backed by the graded layer (distributed-vector score above the floor). */
  | 'graded'
  /** A computation over the observer's own state (clock, count, self-knowledge …). */
  | 'structural'
  /** An assertion whose provenance names items the store does not hold. */
  | 'dangling'
  /** An assertion with no derivation at all. */
  | 'unbacked';

export interface SoundnessVerdict {
  kind: SoundnessKind;
  sound: boolean;
  /** The layer and operator kind, for the audit's tally. */
  layer: string;
  reason: string;
}

const norm = (s: string): string => s.trim().toLowerCase().replace(/[?!.]+$/, '');
const startsNo = (s: string): boolean => /^(no\b|no,|no —|no\.)/i.test(s.trim());
const isHedged = (s: string): boolean => /^(probably|i believe|i think)\b/i.test(s.trim());

function verdict(kind: SoundnessKind, layer: string, reason: string): SoundnessVerdict {
  return { kind, sound: kind === 'abstained' || kind === 'derived' || kind === 'graded' || kind === 'structural', layer, reason };
}

/** Does the store hold this edge — directly, or (when `via` names an
 *  ancestor) on that ancestor with an is-a path to it? */
function edgeHeld(store: SoundnessStore, subject: string, predicate: string, object: string, via: string | null | undefined): { held: boolean; how: string } {
  const relations = store.relations();
  const denied = deniedFromNegations(store.negations());
  const direct = relations.some((r) => r.subject === subject && r.predicate === predicate && r.object === object);
  if (direct) return { held: true, how: 'direct edge' };
  const inherited = inheritsEdge(relations, subject, predicate, object, denied);
  if (inherited !== null) {
    if (via !== null && via !== undefined && via !== inherited.via) {
      // The answer named one ancestor; the store derives it through another.
      // Still entailed — the claim holds — but the named derivation is off:
      // record it as derived with the discrepancy in the reason.
      return { held: true, how: `inherited via ${inherited.via} (answer said ${via})` };
    }
    return { held: true, how: `inherited via ${inherited.via}` };
  }
  return { held: false, how: 'no edge, no inheritance path' };
}

function negationHeld(store: SoundnessStore, subject: string, predicate: string, object: string): boolean {
  const negs = store.negations();
  if (negs.some((n) => n.subject === subject && n.predicate === predicate && n.object === object)) {
    return true;
  }
  if (predicate === 'is-a') {
    const relations = store.relations();
    const denied = deniedFromNegations(negs);
    if (!isATypeOf(relations, subject, object, denied)) {
      for (const anc of ancestors(relations, subject, denied)) {
        if (anc !== subject && negs.some((n) => n.subject === anc && n.predicate === 'is-a' && n.object === object)) {
          return true;
        }
      }
    }
  }
  return false;
}

/** Every cited edge exists (as an edge, an inherited edge, or a negation). */
function citedEdgesHeld(store: SoundnessStore, edges: ReadonlyArray<{ subject: string; predicate: string; object: string }>): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  for (const e of edges) {
    if (edgeHeld(store, e.subject, e.predicate, e.object, null).held) continue;
    if (negationHeld(store, e.subject, e.predicate, e.object)) continue;
    missing.push(`${e.subject} ${e.predicate} ${e.object}`);
  }
  return { ok: missing.length === 0, missing };
}

/** Audit one answer against the store. */
export function auditAnswer(answer: ChatAnswer, store: SoundnessStore): SoundnessVerdict {
  if (answer.mode === 'decline') return verdict('abstained', 'decline', 'declined');
  const act = speechActOf(answer.response);
  if (act !== 'assertion') return verdict('abstained', answer.mode, act);

  switch (answer.mode) {
    case 'memorized': {
      if (answer.cue === null) return verdict('unbacked', 'memorized', 'memorized answer names no cue');
      const stored = store.exchangeResponse(answer.cue);
      if (stored === null) return verdict('dangling', 'memorized', `no taught exchange for cue "${answer.cue}"`);
      if (norm(stored) !== norm(answer.response)) return verdict('dangling', 'memorized', 'spoken response differs from the stored exchange');
      for (const id of answer.provenance.traceIds) if (!store.hasTrace(id)) return verdict('dangling', 'memorized', `trace ${id} not in the bank`);
      return verdict('derived', 'memorized', 'recall of a taught exchange');
    }
    case 'operator':
      return auditOperator(answer, store);
    case 'conjecture': {
      const c = answer.conjecture;
      if (c === undefined || c.claim.trim().length === 0) {
        return verdict('unbacked', 'conjecture', 'conjecture answer carries no conjecture record');
      }
      if (c.from.length === 0 && answer.provenance.edges.length === 0) {
        return verdict('unbacked', 'conjecture', 'conjecture names no basis or provenance');
      }
      if (answer.provenance.edges.length > 0) {
        const cited = citedEdgesHeld(store, answer.provenance.edges);
        if (!cited.ok) return verdict('dangling', 'conjecture', `conjecture cites missing edges: ${cited.missing.join('; ')}`);
      }
      return verdict('derived', `conjecture:${c.generator}`, `${c.status} conjecture (${c.falsifier !== null ? 'falsifiable' : 'labeled unfalsifiable'})`);
    }
    case 'creative': {
      if (!answer.grounded) return verdict('unbacked', 'creative', 'ungrounded composition spoken as an assertion');
      if (answer.provenance.edges.length === 0) return verdict('unbacked', 'creative', 'grounded composition cites no edges');
      const cited = citedEdgesHeld(store, answer.provenance.edges);
      return cited.ok ? verdict('derived', 'creative', `${answer.provenance.edges.length} cited edge(s) held`) : verdict('dangling', 'creative', `cited edges missing: ${cited.missing.join('; ')}`);
    }
    case 'ask': {
      // An assertion at the ask layer: frames about a read-about entity.
      if (answer.provenance.edges.length === 0) return verdict('unbacked', 'ask', 'assertion at the ask layer cites nothing');
      const cited = citedEdgesHeld(store, answer.provenance.edges);
      return cited.ok ? verdict('derived', 'ask', 'spoken frames cite held edges') : verdict('dangling', 'ask', `cited edges missing: ${cited.missing.join('; ')}`);
    }
  }
}

function auditOperator(answer: Extract<ChatAnswer, { mode: 'operator' }>, store: SoundnessStore): SoundnessVerdict {
  const op = answer.operator;
  if (op === null) return verdict('unbacked', 'operator', 'operator answer with no operator result');
  const layer = `operator:${op.kind}`;
  const relationClaim = (subject: string, predicate: string, object: string, via: string | null | undefined): SoundnessVerdict => {
    if (startsNo(op.answer)) {
      return negationHeld(store, subject, predicate, object)
        ? verdict('derived', layer, `confirmed-false entry for ${subject} ${predicate} ${object}`)
        : verdict('unbacked', layer, `"No" without a confirmed-false entry for ${subject} ${predicate} ${object}`);
    }
    const held = edgeHeld(store, subject, predicate, object, via);
    if (held.held) return verdict('derived', layer, held.how);
    // The graph is silent: only a HEDGED answer may stand, and only when the
    // graded layer re-checks above the floor the operators themselves use —
    // directly, or through the ancestor the answer named.
    if (isHedged(op.answer)) {
      const direct = store.relationalScore(subject, predicate, object);
      if (direct >= HOLO_YES_WEAK) return verdict('graded', layer, `hedged; distributed-vector score ${direct.toFixed(2)}`);
      if (via !== null && via !== undefined) {
        const viaScore = store.relationalScore(via, predicate, object);
        const parent = store.relationalScore(subject, 'is-a', via);
        if (viaScore >= HOLO_YES_WEAK && parent > 0) return verdict('graded', layer, `hedged; via ${via}, score ${viaScore.toFixed(2)}`);
      }
      return verdict('unbacked', layer, `hedged claim ${subject} ${predicate} ${object} scores below the floor (${direct.toFixed(2)})`);
    }
    return verdict('unbacked', layer, `flat claim ${subject} ${predicate} ${object}: ${held.how}`);
  };
  switch (op.kind) {
    case 'definition': {
      const definition = store.definitionOf(op.word);
      if (definition.length === 0) return verdict('dangling', layer, `no stored definition for ${op.word}`);
      return norm(op.answer).includes(norm(definition).slice(0, 24))
        ? verdict('derived', layer, 'the stored definition')
        : verdict('dangling', layer, 'answer does not contain the stored definition');
    }
    case 'semantic-recall':
      return store.knowsWord(op.word) ? verdict('derived', layer, `recall about a known word (${op.word})`) : verdict('dangling', layer, `${op.word} is not a known word`);
    case 'yesno':
      return op.known === store.knowsWord(op.word) ? verdict('structural', layer, 'self-knowledge of the vocabulary') : verdict('dangling', layer, `claims ${op.known ? 'to know' : 'not to know'} ${op.word}`);
    case 'count':
    case 'echo':
    case 'clock':
    case 'capability':
    case 'introspection':
    case 'self-knowledge':
      return verdict('structural', layer, 'computed over the observer\'s own state');
    case 'learned':
      return verdict('structural', layer, `learned pattern ${op.patternId}`);
    case 'property':
      return relationClaim(op.object, 'has-property', op.value, null);
    case 'where':
      return relationClaim(op.object, 'located-in', op.place, null);
    case 'is-a': {
      if (startsNo(op.answer)) return relationClaim(op.subject, 'is-a', op.target, null);
      const relations = store.relations();
      const denied = deniedFromNegations(store.negations());
      if (
        isATypeOf(relations, op.subject, op.target, denied) ||
        relations.some(
          (r) =>
            r.subject === op.subject &&
            r.predicate === 'is-a' &&
            r.object === op.target &&
            !isSuppressedReverseIsA(relations, op.subject, op.target)
        )
      ) {
        return verdict('derived', layer, 'is-a path');
      }
      return relationClaim(op.subject, 'is-a', op.target, null);
    }
    case 'has-part':
      return relationClaim(op.subject, 'has-part', op.part, op.via);
    case 'made-of':
      return relationClaim(op.subject, 'made-of', op.material, null);
    case 'has-property':
      return relationClaim(op.subject, 'has-property', op.property, op.via);
    case 'capable-of':
      return relationClaim(op.subject, 'capable-of', op.action, op.via);
    case 'used-for':
      return relationClaim(op.subject, 'used-for', op.purpose, null);
    case 'causes':
      return relationClaim(op.subject, 'causes', op.effect, null);
    case 'opposite-of':
      return relationClaim(op.subject, 'opposite-of', op.opposite, null);
    case 'requires':
      return relationClaim(op.subject, 'requires', op.requirement, op.via);
    case 'composed': {
      const missing = op.hops.filter((hop) => !edgeHeld(store, hop.subject, hop.predicate, hop.object, null).held);
      return missing.length === 0 ? verdict('derived', layer, `${op.hops.length}-hop chain, every hop held`) : verdict('dangling', layer, `hops missing: ${missing.map((h) => `${h.subject} ${h.predicate} ${h.object}`).join('; ')}`);
    }
    case 'compiled-rule': {
      if (op.drill === 'negation') {
        const cited = citedEdgesHeld(store, answer.provenance.edges);
        return cited.ok && answer.provenance.edges.length > 0 ? verdict('derived', layer, 'stored the taught negation') : verdict('dangling', layer, 'negation not in the confirmed-false store');
      }
      if (op.drill === 'declarative') {
        const cited = citedEdgesHeld(store, answer.provenance.edges);
        return cited.ok && answer.provenance.edges.length > 0 ? verdict('derived', layer, 'stored the taught conversational edge') : verdict('dangling', layer, 'conversational edge not in the relation store');
      }
      if (op.drill === 'feedback') {
        return verdict('structural', layer, 'recorded world-feedback confirmation or correction');
      }
      if (
        op.drill === 'taught-magnitude' ||
        op.drill === 'unit-scale' ||
        op.drill === 'science-magnitude' ||
        op.drill === 'science-materials' ||
        op.drill === 'science-constitutive' ||
        op.drill === 'taught-part-count' ||
        op.drill === 'taught-procedure' ||
        op.drill === 'taught-causal' ||
        op.drill === 'taught-order'
      ) {
        const ids = answer.provenance.traceIds;
        if (
          ids.length === 0 &&
          (op.drill === 'taught-part-count' || op.drill === 'taught-causal' || op.drill === 'science-constitutive') &&
          answer.provenance.edges.length > 0
        ) {
          const cited = citedEdgesHeld(store, answer.provenance.edges);
          return cited.ok
            ? verdict('derived', layer, `${op.drill} derived from held graph edge(s)`)
            : verdict('dangling', layer, `${op.drill} edges missing: ${cited.missing.join('; ')}`);
        }
        if (ids.length === 0) return verdict('unbacked', layer, `${op.drill} cites no memory traces`);
        const missing = ids.filter((id) => !store.hasTrace(id));
        if (missing.length > 0) {
          return verdict('dangling', layer, `science traces missing: ${missing.join(', ')}`);
        }
        if (answer.provenance.edges.length > 0) {
          const cited = citedEdgesHeld(store, answer.provenance.edges);
          if (!cited.ok) return verdict('dangling', layer, `cited edges missing: ${cited.missing.join('; ')}`);
        }
        return verdict('derived', layer, `${ids.length} backing trace(s) held`);
      }
      if (op.drill === 'science-convert') {
        const ids = answer.provenance.traceIds;
        const ruleIds = answer.provenance.ruleIds ?? [];
        for (const id of ids) {
          if (!store.hasTrace(id)) return verdict('dangling', layer, `unit-scale trace ${id} missing`);
        }
        for (const rid of ruleIds) {
          if (!store.hasRewriteRule(rid)) return verdict('dangling', layer, `conversion rewrite rule ${rid} missing`);
        }
        const hasCompiledConv =
          store.hasCompiledRule(op.concept, 'convert-time') ||
          store.hasCompiledRule(op.concept, 'convert-mass') ||
          store.hasCompiledRule(op.concept, 'convert-volume') ||
          store.hasCompiledRule(op.concept, 'convert-length');
        if (ids.length > 0 || ruleIds.length > 0 || hasCompiledConv || op.concept.includes('same-unit')) {
          return verdict('derived', layer, 'unit conversion derived from learned scale');
        }
        return verdict('unbacked', layer, 'science-convert cites no learned unit-scale trace or conversion rule');
      }
      if (op.drill === 'induced-rule') {
        const ruleIds = answer.provenance.ruleIds ?? [];
        if (ruleIds.length === 0) return verdict('unbacked', layer, 'induced-rule acknowledgment cites no rewrite rules');
        const missing = ruleIds.filter((id) => !store.hasRewriteRule(id));
        return missing.length === 0
          ? verdict('derived', layer, `${ruleIds.length} induced rewrite rule(s) registered`)
          : verdict('dangling', layer, `induced rewrite rules missing: ${missing.join(', ')}`);
      }
      return store.hasCompiledRule(op.concept, op.drill) ? verdict('derived', layer, `compiled rule ${op.concept}/${op.drill}`) : verdict('dangling', layer, `no compiled rule ${op.concept}/${op.drill}`);
    }
    case 'rewrite': {
      const ids = op.ruleIds.length > 0 ? op.ruleIds : (answer.provenance.ruleIds ?? []);
      if (ids.length === 0) return verdict('unbacked', layer, 'rewrite answer names no rules');
      const missing = ids.filter((id) => !store.hasRewriteRule(id));
      return missing.length === 0 ? verdict('derived', layer, `${ids.length} rule(s), ${op.steps} step(s)`) : verdict('dangling', layer, `rules not registered: ${missing.join(', ')}`);
    }
  }
}

/** The tally the gate prints. */
export interface SoundnessAudit {
  audited: number;
  byKind: Record<SoundnessKind, number>;
  failures: Array<{ utterance: string; response: string; verdict: SoundnessVerdict }>;
}

export function emptyAudit(): SoundnessAudit {
  return { audited: 0, byKind: { abstained: 0, derived: 0, graded: 0, structural: 0, dangling: 0, unbacked: 0 }, failures: [] };
}

/** Audit one answer into a running tally. */
export function tally(audit: SoundnessAudit, utterance: string, answer: ChatAnswer, store: SoundnessStore): SoundnessVerdict {
  const result = auditAnswer(answer, store);
  audit.audited += 1;
  audit.byKind[result.kind] += 1;
  if (!result.sound) audit.failures.push({ utterance, response: answer.mode === 'decline' ? '' : answer.response, verdict: result });
  return result;
}

export function describeAudit(audit: SoundnessAudit): string {
  const k = audit.byKind;
  return `soundness: ${audit.audited} answers audited · ${k.derived} derived · ${k.graded} graded (hedged) · ${k.structural} structural · ${k.abstained} abstained · ${k.dangling} dangling · ${k.unbacked} unbacked`;
}
