/**
 * RELATIONS FACULTY — graph, hypothesis tier, negations, hologram (agent
 * split refactor).
 *
 * The observer's relational world: lazy extraction over the deck, the
 * reconciled derived graph (symbolic relations() + corroboration overlays +
 * a bounded HYPOTHESIS tier that promotion admits only under corroboration),
 * confirmed-false negations, and the distributed-vector relational hologram.
 * State lives on TeacherAgentCore (relationsCache, chaperoneRelations,
 * edgeConfidence, edgeSources, hypothesisEdges, exampleIndex,
 * persistedConversationTexts, negations, resolvedSweepConflicts,
 * relationalHologram, hiddenRelationKeys).
 */
import { TeacherAgentCore, type Constructor, type CrossFacultyApi } from './base';
import {
  questionFormOf,
  type OperatorResult
} from '../operators';
import {
  hedgeComposition,
  framesFor
} from '../groundedFrames';
import {
  readText
} from '../reading';
import {
  extractRelations,
  mergeRelations,
  reconcileRelations,
  predicateVerb,
  sourceClassForOrigin,
  type Relation,
  type RelationPredicate,
  type Negation,
  type SourceClass
} from '../relations';
import {
  corroborationConfidence,
  distinctClasses,
  evidenceInText
} from '../corroboration';
import {
  JUDGE_CORROBORATION_EDGE,
  edgeTrustCriteria
} from '../trust';
import {
  consolidationDigest,
  detectConfusedNearDuplicates,
  extractConsolidatedRelations,
  sortedCreativeReplayTraces,
  type ConsolidationReport,
  type DifferentiatedPair
} from '../consolidation';
import {
  RelationalHologram
} from '@primorial/tabula-core';
import {
  tokenizeText,
  singularize
} from '../context';
import {
  SWEEP_RESOLVED_CAP,
  edgeKey,
  READING_WORD_BUDGET,
  type EdgeRef
} from './support';
import {
  authoredRelationPool,
  assignSenses,
  splitRelationsBySense,
  signatureKey,
  type SenseAssignment
} from '../senseModel';
import { PRIME_SPACE } from '../primeSignature';
import {
  induceConcepts,
  joinList,
  sharedEdgeKey,
  type InducedConcept
} from '../conceptSynthesis';
import { conceptNetConfidenceBump, conceptNetWeightOf } from '../../curriculum/conceptnet';
import type { RelationBatch } from '../../curriculum/types';
import {
  conceptEntropies,
  networkEntropy,
  networkEntropyAsync,
  type ConceptEntropy,
  type NetworkEntropyReport
} from '../networkEntropy';

/**
 * H (Phase H): an induced concept node — MDL abstraction over the graph
 * (§9). Re-derived deterministically from the asserted relations on every
 * graph build; its lifecycle state (name binding, merge target, denials,
 * stop) is session-scoped in `inducedConceptState`, keyed by the node's
 * stable id (the sorted member set).
 */
export interface InducedConceptNode {
  id: string;
  members: string[];
  edges: Array<{ predicate: RelationPredicate; object: string }>;
  exceptions: Array<{ member: string; predicate: RelationPredicate; object: string }>;
  gain: number;
  /** The human-supplied name (naming ask answered), or null. */
  name: string | null;
  /** The existing word the node merged into (rediscovery), or null. */
  mergedWord: string | null;
  /** 'asserted' once every owned edge has been promoted into the graph. */
  tier: 'hypothesis' | 'asserted';
  denials: number;
  /** Two world denials — the node stops chaining (never deleted). */
  stopped: boolean;
}

export function RelationsMixin<TBase extends Constructor<TeacherAgentCore & CrossFacultyApi>>(Base: TBase) {
  return class RelationsFaculty extends Base {

    // ── H (Phase H): concept synthesis (§9) ─────────────────────────────────
    /** The experiment flag — assigned by TeacherAgent's constructor. */
    protected conceptSynthesis = false;
    /** The derived induced-concept nodes (rebuilt on every graph build). */
    protected inducedConceptNodeList: InducedConceptNode[] = [];
    /** Per-node lifecycle state that survives re-derivation, keyed by id. */
    protected readonly inducedConceptState = new Map<
      string,
      { name: string | null; mergedWord: string | null; denials: number; stopped: boolean }
    >();
    /** The graph fingerprint the last induction ran on (skip no-op rebuilds). */
    protected inducedFingerprint = '';
    /** The §9.3 rediscovery ledger (recorded, never re-litigated). */
    protected readonly conceptRediscoveryLedger: Array<{ nodeId: string; word: string; members: string[] }> = [];

    /** Drop the cached edge graph so the next read re-extracts (definitions
     *  may have changed, or chaperone edges arrived). Also drops the example
     *  corpus index — it is derived from the taught states like the graph. */
    private hologramDirty = true;

    invalidateRelations(): void {
      this.relationsCache = null;
      this.unsplitRelationsCache = null;
      this.senseAssignmentCache = null;
      this.exampleIndex = null;
      this.hologramDirty = true;
      this.relationsMutationEpoch += 1;
    }

    /** Update `sourceClasses` and `strength` on an existing edge in `relationsCache` in O(|E|) (~0.4 ms)
     *  without re-running 130k-edge `mergeRelations`, `refreshHypothesisEdges`, or `rebuildRelationalHologram`. */
    private patchCachedEdgeMeta(subject: string, predicate: string, object: string): boolean {
      if (this.relationsCache === null || this.senseSplit) return false;
      const key = edgeKey(subject, predicate, object);
      const next: Relation[] = new Array(this.relationsCache.length);
      let patched = false;
      for (let i = 0; i < this.relationsCache.length; i += 1) {
        const rel = this.relationsCache[i];
        if (rel.subject === subject && rel.predicate === predicate && rel.object === object) {
          const classes = this.classesFor(rel);
          next[i] = {
            ...rel,
            sourceClasses: classes,
            strength: Math.max(0.1, corroborationConfidence(classes) + (this.edgeConfidence.get(key) ?? 0))
          };
          patched = true;
        } else {
          next[i] = rel;
        }
      }
      if (!patched) return false;
      this.relationsCache = next;
      this.unsplitRelationsCache = next;
      this.relationsMutationEpoch += 1;
      return true;
    }

    /**
     * The authored edge pool: the technical curriculum plus the everyday and
     * grounded-facts supplements, filtered to words the observer knows (memory
     * is the source of truth for what exists) and with the curriculum-only
     * 'special-case-of' folded into 'is-a' so inheritance walks it. Shared by
     * relations() and applyRelations() so both merge the identical pool —
     * and by senseModel.ts so an externally-minted sense assignment matches
     * the graph the teacher derives.
     */
    protected authoredRelationPool(): Relation[] {
      return authoredRelationPool(this.knownWords);
    }

    /**
     * Ingest chaperone-supplied edges: cross-check against the regex extractor,
     * keep the agreed + LLM-only edges in the graph, and turn any same-predicate
     * DISAGREEMENT into a belief to verify (never a silent override of the
     * precision-first regex edge). Subjects the observer does not know are
     * dropped — memory is the source of truth for what exists.
     */
    /** The grounded frames a subject can fill from the relation graph — the
     *  observer's own words about something it has edges for. */
    protected framesForSubject(subject: string): string[] {
      return framesFor(subject, this.relations(), {
        negations: this.negations,
        cost: this.compositionCost,
        extraRules: this.compositionRules.admitted()
      });
    }

    /** Speak what the graph holds about a subject, hedged by corroboration
     *  (a claim read in one book stays "I think" until something independent
     *  confirms it). Never called without frames — absence stays an ask.
     *
     *  Returns the sentence WITH the edges it drew from (TASKS.md #17): what
     *  is spoken here is an assertion about the world, and the deviation
     *  meter reads its backing from the provenance — an uncited frame would
     *  be counted as a composed claim. An edge is cited when its object is
     *  actually spoken; the frames take at most three objects per predicate,
     *  so the graph's full edge list for the subject would over-cite. */
    protected speakFromFrames(subject: string): { sentence: string; edges: EdgeRef[] } {
      // A NAME takes no article: the frames say "A zeus is a god" because the
      // frame grammar is written for common nouns. Proper entities (read from
      // history and mythology, absent from the deck) drop it.
      const isName = !this.knownWords.has(subject);
      const frames = this.framesForSubject(subject)
        .slice(0, 3)
        .map((frame) => (isName ? frame.replace(/^An?\s+/, (match) => (match === 'A ' || match === 'An ' ? '' : match)) : frame))
        .map((frame, index) => (isName && index === 0 ? frame.charAt(0).toUpperCase() + frame.slice(1) : frame));
      const relations = this.relations();
      const spoken = hedgeComposition(frames.join(' ').replace(/\s+([.!?])/g, '$1'), relations);
      const spokenTokens = new Set(tokenizeText(spoken.sentence).map((token) => singularize(token)));
      const seen = new Set<string>();
      const edges: EdgeRef[] = [];
      for (const relation of relations) {
        if (relation.subject !== subject) continue;
        const objectTokens = tokenizeText(relation.object).map((token) => singularize(token));
        if (objectTokens.length === 0 || !objectTokens.every((token) => spokenTokens.has(token))) continue;
        const key = edgeKey(relation.subject, relation.predicate, relation.object);
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push({ subject: relation.subject, predicate: relation.predicate, object: relation.object });
      }
      return { sentence: spoken.sentence, edges };
    }

    /**
     * READ CONTINUOUS TEXT — the non-conversational learning path.
     *
     * The passage is parsed by the reading grammar (the critic's claim grammar
     * run in reverse), and what it yields flows through the SAME machinery a
     * chaperone's edges do: agreement with the existing graph is corroborating
     * evidence, genuinely new edges are kept with 'reading' provenance (so a
     * single book is one source class and its claims are spoken hedged until
     * something independent confirms them), and same-predicate disagreements
     * become beliefs to verify instead of silent overwrites.
     *
     * Explicit denials ("a whale is not a fish") are stored as confirmed-false
     * statements, and every unknown content word is recorded as a gap — the
     * observer reads, notices what it cannot understand, and can ask about it.
     */
    readFrom(text: string, source = 'reading'): {
      sentencesRead: number;
      sentencesParsed: number;
      relationsFound: number;
      accepted: number;
      conflicts: number;
      negations: number;
      /** Deck words the passage taught by using them (definitions stored). */
      wordsLearned: string[];
      unknownWords: Array<{ word: string; count: number }>;
    } {
      const result = readText(text, { vocabulary: this.knownWords, source });
      // MEETING A WORD IN CONTEXT IS A LESSON. A reader with a dictionary
      // learns the words the page is about: every deck word that carried a
      // claim gets taught (its curriculum definition stored) so the observer
      // can define it, not only state facts about it. Bounded per passage so
      // one book cannot flood the bank.
      const wordsLearned: string[] = [];
      for (const relation of result.relations) {
        for (const word of [relation.subject, relation.object]) {
          if (wordsLearned.length >= READING_WORD_BUDGET) break;
          const state = this.states.get(word);
          if (state === undefined || state.traceId !== null || wordsLearned.includes(word)) continue;
          this.teach(word);
          wordsLearned.push(word);
        }
      }
      const { accepted, conflicts } = this.applyRelations(result.relations, { allowUnknownSubjects: true });
      for (const negation of result.negations) {
        this.storeNegation(negation.subject, negation.predicate, negation.object, `${source}: ${negation.sentence}`, 'reading');
      }
      for (const quant of result.quantitativeProperties ?? []) {
        const val = quant.value ?? (quant.low + quant.high) / 2;
        this.ingestScienceTrace(quant.sentence, {
          kind: 'material-property',
          material: quant.subject,
          property: quant.property,
          value: val,
          low: quant.low,
          high: quant.high,
          unit: quant.unit,
          scope: quant.scope?.within ?? null,
          source
        });
        this.ingestScienceTrace(quant.sentence, {
          kind: quant.value === null || quant.low !== quant.high ? 'taught-magnitude' : 'seen-quantity',
          what: `${quant.subject} ${quant.property}`,
          value: val,
          low: quant.low,
          high: quant.high,
          unit: quant.unit,
          note: `${source}${quant.scope !== null ? ` [within: ${quant.scope.within}]` : ''}`
        });
      }
      // The reading list: unknown words the passage exposed, most frequent
      // first — the curriculum's next lesson and the observer's next question.
      const unknownWords = [...result.unknownWords.entries()]
        .map(([word, count]) => ({ word, count }))
        .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));
      for (const { word } of unknownWords.slice(0, 32)) this.recordGap(word);
      this.relationsCache = null;
      return {
        sentencesRead: result.sentencesRead,
        sentencesParsed: result.sentencesParsed,
        relationsFound: result.relations.length,
        accepted,
        conflicts,
        negations: result.negations.length,
        wordsLearned,
        unknownWords
      };
    }

    /**
     * src/curriculum: ingest one batch from a relation source (ConceptNet and
     * the like) — multi-valued edges, the source's own confirmed-false claims
     * as negations, and the source's attestation weight as a small
     * edge-confidence overlay. Returns what the graph actually took.
     */
    ingestRelationBatch(batch: RelationBatch): { accepted: number; agreed: number; denied: number; negations: number } {
      const before = this.chaperoneRelations.length;
      // Denials first, so a claim the same batch both asserts and denies is
      // refused rather than admitted and then contradicted.
      let negations = 0;
      for (const negation of batch.negations) {
        if (!this.knownWords.has(negation.subject)) continue;
        this.storeNegation(negation.subject, negation.predicate, negation.object, negation.evidence, 'conceptnet');
        negations += 1;
      }
      // The attestation overlay is applied at graph-build time: record the
      // bumps BEFORE applyRelations so its one reseed carries them, instead of
      // invalidating the graph it just built (task 60: one rebuild per feed).
      for (const relation of batch.relations) {
        const bump = conceptNetConfidenceBump(conceptNetWeightOf(relation.source));
        if (bump > 0) this.bumpEdge(relation.subject, relation.predicate, relation.object, bump);
      }
      const applied = this.applyRelations(batch.relations, { allowUnknownSubjects: false, multiValued: true });
      // `agreed` = rows already in the graph (they raised confidence and added
      // the class): everything relevant that was neither new nor denied.
      const agreed = Math.max(0, batch.relations.length - applied.accepted - applied.denied);
      return { accepted: this.chaperoneRelations.length - before, agreed, denied: applied.denied, negations };
    }

    /** src/curriculum cursors — rows consumed per source (persisted). */
    curriculumCursor(sourceId: string): number {
      return this.curriculumCursors.get(sourceId) ?? 0;
    }

    setCurriculumCursor(sourceId: string, rows: number): void {
      this.curriculumCursors.set(sourceId, Math.max(0, Math.floor(rows)));
      this.maybePersist();
    }

    curriculumCursorSnapshot(): Record<string, number> {
      return Object.fromEntries(this.curriculumCursors);
    }

    private cachedBasePrecisionKeys: { defVer: number; statesSize: number; keys: Set<string> } | null = null;
    private cachedChaperoneKeySet: { len: number; epoch: number; keys: Set<string> } | null = null;

    private getBasePrecisionKeySet(extracted: readonly Relation[], authored: readonly Relation[]): Set<string> {
      if (
        this.cachedBasePrecisionKeys !== null &&
        this.cachedBasePrecisionKeys.defVer === this.definitionsVersion &&
        this.cachedBasePrecisionKeys.statesSize === this.states.size
      ) {
        return this.cachedBasePrecisionKeys.keys;
      }
      const keys = new Set<string>();
      for (const r of extracted) keys.add(edgeKey(r.subject, r.predicate, r.object));
      for (const r of authored) keys.add(edgeKey(r.subject, r.predicate, r.object));
      this.cachedBasePrecisionKeys = {
        defVer: this.definitionsVersion,
        statesSize: this.states.size,
        keys
      };
      return keys;
    }

    private getChaperoneHeldKeySet(): Set<string> {
      if (
        this.cachedChaperoneKeySet !== null &&
        this.cachedChaperoneKeySet.len === this.chaperoneRelations.length &&
        this.cachedChaperoneKeySet.epoch === this.chaperoneRelationsEpoch
      ) {
        return this.cachedChaperoneKeySet.keys;
      }
      const keys = new Set<string>();
      for (const r of this.chaperoneRelations) {
        keys.add(edgeKey(r.subject, r.predicate, r.object));
      }
      this.cachedChaperoneKeySet = {
        len: this.chaperoneRelations.length,
        epoch: this.chaperoneRelationsEpoch,
        keys
      };
      return keys;
    }

    applyRelations(
      relations: readonly Relation[],
      options: { allowUnknownSubjects?: boolean; multiValued?: boolean } = {}
    ): { accepted: number; conflicts: number; denied: number } {
      if (relations.length === 0) return { accepted: 0, conflicts: 0, denied: 0 };
      const relevant = options.allowUnknownSubjects === true
        ? relations
        : relations.filter((relation) => this.knownWords.has(relation.subject));
      const extracted = this.extractedStrict();
      const authored = this.authoredRelationPool();

      let denied = 0;
      const { agreed, llmOnly, conflicts } = options.multiValued === true
        ? (() => {
            const known = this.getBasePrecisionKeySet(extracted, authored);
            const deniedKeys = new Set(this.negations.map((n) => edgeKey(n.subject, n.predicate, n.object)));
            const agreedEdges: Relation[] = [];
            const fresh: Relation[] = [];
            for (const relation of relevant) {
              const key = edgeKey(relation.subject, relation.predicate, relation.object);
              if (deniedKeys.has(key)) {
                denied += 1;
                continue;
              }
              if (known.has(key)) agreedEdges.push(relation);
              else fresh.push(relation);
            }
            return { agreed: agreedEdges, llmOnly: fresh, conflicts: [] as ReturnType<typeof reconcileRelations>['conflicts'] };
          })()
        : reconcileRelations(mergeRelations(extracted, authored), relevant);

      for (const relation of agreed) {
        this.bumpEdge(relation.subject, relation.predicate, relation.object, +1);
        this.addEdgeSource(relation.subject, relation.predicate, relation.object, sourceClassForOrigin(relation.origin));
      }

      let accepted = 0;
      const held = this.getChaperoneHeldKeySet();
      const newlyAdded: Relation[] = [];
      for (const relation of llmOnly) {
        const key = edgeKey(relation.subject, relation.predicate, relation.object);
        if (!held.has(key)) {
          held.add(key);
          this.chaperoneRelations.push(relation);
          newlyAdded.push(relation);
          accepted += 1;
        }
      }
      if (accepted > 0) {
        this.chaperoneRelationsEpoch += 1;
        this.cachedChaperoneKeySet = {
          len: this.chaperoneRelations.length,
          epoch: this.chaperoneRelationsEpoch,
          keys: held
        };
      }

      for (const conflict of conflicts) {
        const content =
          `I was taught that ${conflict.subject} ${predicateVerb(conflict.predicate, conflict.regexObject)} ${conflict.regexObject}, ` +
          `but I also heard it ${predicateVerb(conflict.predicate, conflict.llmObject)} ${conflict.llmObject} — I should check which is true.`;
        this.storeBelief(
          conflict.subject,
          content,
          'relation-conflict',
          { predicate: conflict.predicate, regexObject: conflict.regexObject, llmObject: conflict.llmObject },
          true
        );
      }

      // Phase 19A: Incremental O(batchSize) cache append for `multiValued` feeds!
      // When `relationsCache` is already warm and `senseSplit`/`conceptSynthesis` are off,
      // append newly accepted non-hidden edges directly instead of wiping the 130k-edge cache.
      if (
        options.multiValued === true &&
        conflicts.length === 0 &&
        this.relationsCache !== null &&
        !this.senseSplit &&
        !this.conceptSynthesis
      ) {
        if (newlyAdded.length > 0) {
          const existingCacheKeys = new Set<string>();
          for (const r of this.relationsCache) {
            existingCacheKeys.add(edgeKey(r.subject, r.predicate, r.object));
          }
          const decoratedToAppend: Relation[] = [];
          const addedKeys = new Set<string>();
          for (const relation of newlyAdded) {
            const key = edgeKey(relation.subject, relation.predicate, relation.object);
            if (existingCacheKeys.has(key)) continue;
            if (this.hiddenRelationKeys !== null && this.hiddenRelationKeys.has(key)) continue;
            existingCacheKeys.add(key);
            addedKeys.add(key);
            const classes = this.classesFor(relation);
            decoratedToAppend.push({
              ...relation,
              sourceClasses: classes,
              strength: Math.max(0.1, corroborationConfidence(classes) + (this.edgeConfidence.get(key) ?? 0))
            });
          }
          if (decoratedToAppend.length > 0) {
            const nextCache = [...this.relationsCache, ...decoratedToAppend];
            this.relationsCache = nextCache;
            this.unsplitRelationsCache = nextCache;
            if (this.hypothesisEdges.length > 0) {
              const beforeHyp = this.hypothesisEdges.length;
              this.hypothesisEdges = this.hypothesisEdges.filter(
                (h) => !addedKeys.has(edgeKey(h.subject, h.predicate, h.object))
              );
              if (this.hypothesisEdges.length !== beforeHyp) this.hypothesisEdgesEpoch += 1;
            }
          }
        }
        this.hologramDirty = true;
        this.relationsMutationEpoch += 1;
        return { accepted, conflicts: 0, denied };
      }

      this.invalidateRelations();
      return { accepted, conflicts: conflicts.length, denied };
    }

    /**
     * Build the merged relation graph and seed the cache from already-computed
     * ingredients. The confidence overlay and hidden-edge gate are applied
     * here so every caller (fresh read or post-ingest reseed) derives the
     * graph identically.
     *
     * F.2 SENSE SPLIT: with the flag on, the merged (surface-word) graph is
     * kept as the UNSPlit view and the served graph is REWRITTEN so edges
     * live on sense nodes — the hologram below then binds the split graph
     * too, and chain walks run over sense nodes without crossing senses.
     */
    protected buildRelationsCache(extracted: readonly Relation[], authored: readonly Relation[]): Relation[] {
      const tMerge = Date.now();
      // Provenance priority on ties: regex > authored > chaperone. Chaperone
      // edges that CONFLICTED with a regex edge were already diverted to
      // beliefs in applyRelations, so what lands here is agreed or new.
      let merged = mergeRelations(extracted, authored, this.chaperoneRelations, this.consolidatedRelations)
        // P14: corroboration rides the derived graph — every edge carries its
        // source classes (its origin class + the accumulated independent
        // evidence: agreeing chaperone edges, mined conversation evidence,
        // accepted graded answers, curriculum example sentences) and its
        // effective strength (corroboration base + grade/agreement overlay),
        // floored so weakened edges still answer hedged.
        .map((relation) => {
          const key = edgeKey(relation.subject, relation.predicate, relation.object);
          const classes = this.classesFor(relation);
          return {
            ...relation,
            sourceClasses: classes,
            strength: Math.max(
              0.1,
              corroborationConfidence(classes) +
                (this.edgeConfidence.get(key) ?? 0)
            )
          };
        });
      // P12 held-out gate: hidden edges leave the SYMBOLIC graph only — the
      // loose hologram below still binds them, so graded recovery works.
      if (this.hiddenRelationKeys !== null && this.hiddenRelationKeys.size > 0) {
        merged = merged.filter(
          (relation) =>
            !this.hiddenRelationKeys!.has(edgeKey(relation.subject, relation.predicate, relation.object))
        );
      }
      this.unsplitRelationsCache = merged;
      this.relationsCache = this.senseSplit
        ? splitRelationsBySense(merged, this.senseAssignmentFor(merged))
        : merged;
      // M5 (22.2): refresh the HYPOTHESIS tier — loose-extraction edges the
      // precision graph intentionally drops become standing hypotheses, ready
      // for corroboration-driven promotion.
      const tH = Date.now();
      this.refreshHypothesisEdges(this.relationsCache);
      const tI = Date.now();
      // H (Phase H): re-derive the induced concept nodes over the asserted
      // graph (MDL abstraction, §9) — flag-gated, deterministic.
      this.refreshInducedConcepts();
      const tG = Date.now();
      // Phase 17D: Defer 130k-edge FHRR hologram binding until `relationalScore`
      // or `relationalCandidates` is actually queried (`ensureHologramBuilt()`).
      this.hologramDirty = true;
      if (process.env.OBSERVER_PROFILE_REBUILD === '1') {
        console.log(`[rebuild]   merge+classes ${tH - tMerge} ms · hypotheses ${tI - tH} ms · induced ${tG - tI} ms · hologram deferred`);
      }
      return this.relationsCache;
    }

    /**
     * F.2: the sense assignment the split runs on — the caller's override
     * when one was minted (the bench pre-builds the session vocabulary from
     * the SAME assignment so the two agree by construction), else derived
     * from the unsplit graph with the bank's stored signatures reserved
     * (a sense node never shares its four-prime set with a stored trace).
     */
    protected senseAssignmentFor(unsplit: readonly Relation[]): SenseAssignment {
      if (this.senseAssignmentOverride !== null) return this.senseAssignmentOverride;
      if (this.senseAssignmentCache === null) {
        const reserved = new Set<string>();
        for (const trace of this.session.observer.getMemoryBank().all()) {
          if (trace.primes.length > 0) reserved.add(signatureKey(trace.primes));
        }
        this.senseAssignmentCache = assignSenses(unsplit, PRIME_SPACE, reserved);
      }
      return this.senseAssignmentCache;
    }

    /** The sense assignment this agent splits on (override or derived). */
    senseAssignment(): SenseAssignment {
      this.ensureRelationsBuilt();
      return this.senseAssignmentFor(this.unsplitRelationsCache as Relation[]);
    }

    /** Typed edges decomposed from the deck definitions (is-a, has-part, ...). */
    relations(): Relation[] {
      this.ensureRelationsBuilt();
      return this.relationsCache as Relation[];
    }

    /**
     * NETWORK ENTROPY (docs/SYNTHETIC_MIND.md §1, task 39): how unsure the
     * observer would be if asked about each concept it knows, summed. A
     * readout over the relation graph, the confirmed-false store and the gap
     * ledger — it changes nothing. `concepts` restricts the measurement to a
     * fixed set (the benches compare a step's before/after on the same words).
     */
    networkEntropy(options: { concepts?: ReadonlySet<string>; topN?: number } = {}): NetworkEntropyReport {
      return networkEntropy(this.entropyInput(options));
    }

    async networkEntropyAsync(
      options: { concepts?: ReadonlySet<string>; topN?: number } = {},
      yieldSlice?: () => Promise<void>,
      shouldAbort?: () => boolean
    ): Promise<NetworkEntropyReport> {
      return networkEntropyAsync(this.entropyInput(options), yieldSlice, shouldAbort);
    }

    /** Per-concept entropy, most uncertain (weighted) first. */
    conceptEntropies(options: { concepts?: ReadonlySet<string> } = {}): ConceptEntropy[] {
      return conceptEntropies(this.entropyInput(options));
    }

    private entropyInput(options: { concepts?: ReadonlySet<string>; topN?: number }): Parameters<typeof networkEntropy>[0] {
      const words: Array<{ word: string; definition: string }> = [];
      for (const state of this.states.values()) words.push({ word: state.word.word, definition: state.word.definition });
      return {
        words,
        relations: this.relations(),
        negations: this.negations,
        gapCounts: this.gapMissCounts,
        concepts: options.concepts,
        topN: options.topN
      };
    }

    /** The UNSPlit relation graph — the surface-word view the pre-split
     *  observer held, and the measurement surface the polysemy probe bench
     *  derives its exposed population from. */
    unsplitRelations(): Relation[] {
      this.ensureRelationsBuilt();
      return this.unsplitRelationsCache as Relation[];
    }

    /**
     * TASK 60 + Phase 18A — Incremental per-word definition extraction.
     * Instead of re-running 25,000+ regex passes across the entire deck whenever
     * `growVocabulary` adds 1 word (`states.size + 1`) or 1 definition is taught,
     * we index each definition's candidate noun/compound tokens (`wordsByCandidateToken`)
     * and re-extract ONLY the dirty words (`0-5` words, <0.2 ms vs ~1,700 ms).
     */
    private incrementalExtractCache: {
      strictByWord: Map<string, Relation[]>;
      looseByWord: Map<string, Relation[]> | null;
      trackedDefs: Map<string, string>;
      trackedKnown: Set<string>;
      wordsByCandidateToken: Map<string, Set<string>>;
      lastDefVersion: number;
      lastStatesSize: number;
      strictFlat: Relation[] | null;
      looseFlat: Relation[] | null;
    } | null = null;

    private indexDefinitionCandidateTokens(
      word: string,
      definition: string,
      wordsByCandidateToken: Map<string, Set<string>>
    ): void {
      const def = definition.trim().toLowerCase();
      if (def.length === 0) return;
      const addCandidate = (cand: string): void => {
        if (cand.length < 2) return;
        let bucket = wordsByCandidateToken.get(cand);
        if (bucket === undefined) {
          bucket = new Set<string>();
          wordsByCandidateToken.set(cand, bucket);
        }
        bucket.add(word);
      };
      for (const tok of def.split(/[^a-z-]+/)) {
        if (tok.length < 2 || tok.includes('-')) continue;
        addCandidate(tok);
        if (tok.endsWith('ies') && tok.length > 4) addCandidate(`${tok.slice(0, -3)}y`);
        if (tok.endsWith('es') && tok.length > 3) addCandidate(tok.slice(0, -2));
        if (tok.endsWith('s') && tok.length > 2) addCandidate(tok.slice(0, -1));
        for (let i = 4; i <= tok.length - 4; i += 1) {
          addCandidate(tok.slice(0, i));
          addCandidate(tok.slice(i));
        }
      }
    }

    private syncIncrementalExtraction(needLoose: boolean): void {
      const currentKnown = new Set<string>();
      for (const w of this.states.keys()) currentKnown.add(w);

      if (this.incrementalExtractCache === null) {
        const entries = [...this.states.values()].map((s) => ({
          word: s.word.word,
          definition: s.word.definition
        }));
        const strictAll = extractRelations(entries, { knownVocabulary: currentKnown });
        const strictByWord = new Map<string, Relation[]>();
        const trackedDefs = new Map<string, string>();
        const wordsByCandidateToken = new Map<string, Set<string>>();
        for (const e of entries) {
          trackedDefs.set(e.word, e.definition);
          this.indexDefinitionCandidateTokens(e.word, e.definition, wordsByCandidateToken);
        }
        for (const r of strictAll) {
          const list = strictByWord.get(r.subject);
          if (list === undefined) strictByWord.set(r.subject, [r]);
          else list.push(r);
        }
        let looseByWord: Map<string, Relation[]> | null = null;
        let looseFlat: Relation[] | null = null;
        if (needLoose) {
          const looseAll = extractRelations(entries, { loose: true, knownVocabulary: currentKnown });
          looseByWord = new Map<string, Relation[]>();
          for (const r of looseAll) {
            const list = looseByWord.get(r.subject);
            if (list === undefined) looseByWord.set(r.subject, [r]);
            else list.push(r);
          }
          looseFlat = looseAll;
        }
        this.incrementalExtractCache = {
          strictByWord,
          looseByWord,
          trackedDefs,
          trackedKnown: currentKnown,
          wordsByCandidateToken,
          lastDefVersion: this.definitionsVersion,
          lastStatesSize: this.states.size,
          strictFlat: strictAll,
          looseFlat
        };
        return;
      }

      const cache = this.incrementalExtractCache;
      const versionChanged =
        cache.lastDefVersion !== this.definitionsVersion || cache.lastStatesSize !== this.states.size;

      if (versionChanged) {
        const dirtyWords = new Set<string>();
        for (const [w, state] of this.states) {
          const def = state.word.definition;
          const prevDef = cache.trackedDefs.get(w);
          if (prevDef !== def) {
            cache.trackedDefs.set(w, def);
            this.indexDefinitionCandidateTokens(w, def, cache.wordsByCandidateToken);
            dirtyWords.add(w);
          }
          if (!cache.trackedKnown.has(w)) {
            cache.trackedKnown.add(w);
            const affected = cache.wordsByCandidateToken.get(w);
            if (affected !== undefined) {
              for (const aw of affected) dirtyWords.add(aw);
            }
          }
        }
        // Handle any removed words if states ever shrank:
        if (cache.trackedKnown.size !== currentKnown.size) {
          for (const oldW of [...cache.trackedKnown]) {
            if (!currentKnown.has(oldW)) {
              cache.trackedKnown.delete(oldW);
              cache.trackedDefs.delete(oldW);
              cache.strictByWord.delete(oldW);
              cache.looseByWord?.delete(oldW);
              const affected = cache.wordsByCandidateToken.get(oldW);
              if (affected !== undefined) {
                for (const aw of affected) if (currentKnown.has(aw)) dirtyWords.add(aw);
              }
            }
          }
        }

        if (dirtyWords.size > 0) {
          const dirtyEntries: Array<{ word: string; definition: string }> = [];
          for (const dw of dirtyWords) {
            cache.strictByWord.delete(dw);
            cache.looseByWord?.delete(dw);
            const st = this.states.get(dw);
            if (st !== undefined && st.word.definition.trim().length > 0) {
              dirtyEntries.push({ word: dw, definition: st.word.definition });
            }
          }
          if (dirtyEntries.length > 0) {
            // Group extracted edges by the entry that produced them (note compound hypernym
            // chain edges `(hypernym, is-a, suffix)` have `r.subject !== dw`, so extract per dirty entry):
            for (const entry of dirtyEntries) {
              const sEdges = extractRelations([entry], { knownVocabulary: currentKnown });
              if (sEdges.length > 0) cache.strictByWord.set(entry.word, sEdges);
              if (cache.looseByWord !== null) {
                const lEdges = extractRelations([entry], { loose: true, knownVocabulary: currentKnown });
                if (lEdges.length > 0) cache.looseByWord.set(entry.word, lEdges);
              }
            }
          }
          cache.strictFlat = null;
          cache.looseFlat = null;
        }
        cache.lastDefVersion = this.definitionsVersion;
        cache.lastStatesSize = this.states.size;
      }

      if (needLoose && cache.looseByWord === null) {
        const entries = [...this.states.values()].map((s) => ({
          word: s.word.word,
          definition: s.word.definition
        }));
        const looseAll = extractRelations(entries, { loose: true, knownVocabulary: currentKnown });
        const looseByWord = new Map<string, Relation[]>();
        // Run per-entry attribution on first build only when dirty updates need exact ownership;
        // keying by `source` or storing `looseAll` under a sentinel + per-word overrides is tricky if
        // a word is later edited, so extract `looseByWord` cleanly by subject (and compound chains stay grouped):
        for (const r of looseAll) {
          const list = looseByWord.get(r.subject);
          if (list === undefined) looseByWord.set(r.subject, [r]);
          else list.push(r);
        }
        cache.looseByWord = looseByWord;
        cache.looseFlat = looseAll;
      }
    }

    private flattenDedupedRelations(byWord: Map<string, Relation[]>): Relation[] {
      const out: Relation[] = [];
      const seen = new Set<string>();
      for (const list of byWord.values()) {
        for (let i = 0; i < list.length; i += 1) {
          const r = list[i];
          const k = `${r.subject}\u0000${r.predicate}\u0000${r.object}`;
          if (!seen.has(k)) {
            seen.add(k);
            out.push(r);
          }
        }
      }
      return out;
    }

    protected extractedStrict(): Relation[] {
      this.syncIncrementalExtraction(false);
      const cache = this.incrementalExtractCache!;
      if (cache.strictFlat === null) {
        cache.strictFlat = this.flattenDedupedRelations(cache.strictByWord);
      }
      return cache.strictFlat;
    }

    protected extractedLoose(): Relation[] {
      this.syncIncrementalExtraction(true);
      const cache = this.incrementalExtractCache!;
      if (cache.looseFlat === null) {
        cache.looseFlat = this.flattenDedupedRelations(cache.looseByWord!);
      }
      return cache.looseFlat;
    }

    /** Build the relation caches lazily (both the served view and the
     *  unsplit view are populated by the one build). */
    protected ensureRelationsBuilt(): void {
      if (this.relationsCache === null) {
        const t0 = Date.now();
        const extracted = this.extractedStrict();
        const t1 = Date.now();
        const authored = this.authoredRelationPool();
        const t2 = Date.now();
        this.buildRelationsCache(extracted, authored);
        if (process.env.OBSERVER_PROFILE_REBUILD === '1') {
          // The cache is narrowed to null inside this branch, so the count
          // has to be read through a widened local — the build above is what
          // fills it.
          const built: readonly unknown[] = this.relationsCache ?? [];
          console.log(`[rebuild] extract ${t1 - t0} ms · authored pool ${t2 - t1} ms · build ${Date.now() - t2} ms · ${built.length} edges`);
        }
      }
    }

    /**
     * P14: the corroboration classes of a derived edge — its origin class,
     * plus the accumulated independent evidence for its key, plus curriculum
     * class credit when a taught EXAMPLE sentence states the same claim (the
     * reviewed deck itself confirming a chaperone-supplied edge).
     */
    protected classesFor(relation: Relation): SourceClass[] {
      const key = edgeKey(relation.subject, relation.predicate, relation.object);
      const classes = [sourceClassForOrigin(relation.origin), ...(this.edgeSources.get(key) ?? [])];
      // Example sentences are curriculum material: an example that STATES the
      // edge ("A bird can fly.") corroborates a chaperone-only edge — the
      // reviewed deck agrees with the LLM.
      if (relation.origin === 'chaperone' && this.exampleCorroborates(relation)) {
        classes.push('curriculum');
      }
      return distinctClasses(classes);
    }

    /** P14: does any taught example sentence corroborate this relation? The
     *  example corpus is token-indexed once per cache build. */
    protected exampleCorroborates(relation: Relation): boolean {
      if (this.exampleIndex === null) {
        const index = new Map<string, string[]>();
        for (const state of this.states.values()) {
          const example = state.word.example.trim().toLowerCase();
          if (example.length === 0) continue;
          const seen = new Set<string>();
          for (const token of tokenizeText(example)) {
            if (seen.has(token)) continue;
            seen.add(token);
            const list = index.get(token) ?? [];
            list.push(example);
            index.set(token, list);
          }
        }
        this.exampleIndex = index;
      }
      const candidates = this.exampleIndex.get(relation.subject) ?? [];
      for (const example of candidates) {
        if (evidenceInText(example, relation.subject, relation.predicate, relation.object)) return true;
      }
      return false;
    }

    /** P14: record an independent corroborating source class for an edge. */
    addEdgeSource(subject: string, predicate: string, object: string, sourceClass: SourceClass): void {
      const key = edgeKey(subject, predicate, object);
      const current = this.edgeSources.get(key) ?? [];
      if (current.includes(sourceClass)) return;
      this.edgeSources.set(key, [...current, sourceClass]);
      this.edgeSourcesEpoch += 1;
      // Phase 20.7: record edge corroboration on the unified TrustKernel.
      this.reliabilityModel.trustKernel().record(
        JUDGE_CORROBORATION_EDGE,
        edgeTrustCriteria(predicate, sourceClass),
        true,
        1
      );
      // M5 (22.4): corroboration PROMOTES a standing hypothesis — the second
      // independent class is exactly the promotion gate.
      const hypEpochBefore = this.hypothesisEdgesEpoch;
      this.promoteHypothesisIfCorroborated(subject, predicate, object);
      if (this.hypothesisEdgesEpoch === hypEpochBefore && this.patchCachedEdgeMeta(subject, predicate, object)) {
        return;
      }
      this.invalidateRelations();
    }

    /** M5 (22.2): derive the hypothesis tier from the loose extraction —
     *  every loose edge whose key is neither asserted, negated, nor already
     *  hypothesized becomes a standing hypothesis (bounded FIFO). */
    protected refreshHypothesisEdges(asserted: readonly Relation[]): void {
      // MEASURED (Phase 22, full 20k deck): 1083 loose-only edges over 1053
      // subjects — the cap holds them all with headroom while staying bounded.
      const HYPOTHESIS_EDGE_CAP = 2000;
      const assertedKeys = new Set(asserted.map((r) => edgeKey(r.subject, r.predicate, r.object)));
      const known = new Set(this.hypothesisEdges.map((r) => edgeKey(r.subject, r.predicate, r.object)));
      const loose = this.extractedLoose();
      const deniedKeys = new Set(this.negations.map((n) => edgeKey(n.subject, n.predicate, n.object)));
      let addedHyp = false;
      for (const relation of loose) {
        const key = edgeKey(relation.subject, relation.predicate, relation.object);
        if (assertedKeys.has(key) || known.has(key)) continue;
        if (deniedKeys.has(key)) continue;
        // F.2: with the sense split on, edges of sense-split words live on
        // sense nodes — a surface-word hypothesis would re-merge the senses
        // the split just separated.
        if (this.senseSplit && this.senseAssignment().readingsOf.has(relation.subject)) continue;
        known.add(key);
        this.hypothesisEdges.push({ ...relation, tier: 'hypothesis' });
        addedHyp = true;
      }
      if (this.hypothesisEdges.length > HYPOTHESIS_EDGE_CAP) {
        this.hypothesisEdges.splice(0, this.hypothesisEdges.length - HYPOTHESIS_EDGE_CAP);
        addedHyp = true;
      }
      if (addedHyp) this.hypothesisEdgesEpoch += 1;
    }

    /** M5 (22.4): promote a hypothesis whose key has earned ≥ 2 independent
     *  source classes (its own origin class + the accumulated evidence) into
     *  the asserted graph (the chaperone store carries adopted edges). */
    protected promoteHypothesisIfCorroborated(subject: string, predicate: string, object: string): void {
      const index = this.hypothesisEdges.findIndex(
        (r) => r.subject === subject && r.predicate === predicate && r.object === object
      );
      if (index === -1) return;
      const hypothesis = this.hypothesisEdges[index];
      const classes = distinctClasses([
        ...(hypothesis.sourceClasses ?? [sourceClassForOrigin(hypothesis.origin)]),
        ...(this.edgeSources.get(edgeKey(subject, predicate, object)) ?? [])
      ]);
      if (classes.length < 2) return;
      this.hypothesisEdges.splice(index, 1);
      this.hypothesisEdgesEpoch += 1;
      const duplicate = this.chaperoneRelations.some(
        (r) => r.subject === subject && r.predicate === predicate && r.object === object
      );
      if (!duplicate) {
        this.chaperoneRelations.push({ ...hypothesis, tier: 'asserted', sourceClasses: classes });
        this.chaperoneRelationsEpoch += 1;
      }
      this.invalidateRelations();
      this.maybePersist();
    }

    /** M5 (22.3): the hypothesis tier's read surface (tests + introspection). */
    hypothesisEdgeList(): readonly Relation[] {
      return this.hypothesisEdges;
    }

    /**
     * M5 (22.3): a HEDGED answer from the hypothesis tier — consulted only
     * after the asserted graph and operators declined. A hypothesis answers
     * single-edge relational questions only (never chained — the one-hop rule
     * is structural: hypotheses never enter walks), always hedged, and is
     * blocked by the confirmed-false store.
     */
    protected hypothesisAnswerFor(utterance: string): { response: string; edge: Relation; operator: OperatorResult } | null {
      const form = questionFormOf(utterance);
      if (form === null || form.object === undefined) return null;
      const predicate = form.kind as RelationPredicate;
      if (!['is-a', 'has-part', 'made-of', 'used-for', 'capable-of', 'opposite-of', 'requires'].includes(predicate)) {
        return null;
      }
      const edge = this.hypothesisEdges.find(
        (r) => r.subject === form.subject && r.predicate === predicate && r.object === form.object
      );
      if (edge === undefined) return null;
      if (this.negations.some((n) => n.subject === edge.subject && n.predicate === edge.predicate && n.object === edge.object)) {
        return null;
      }
      const response = `I think ${edge.subject} ${predicateVerb(edge.predicate, edge.object)} ${edge.object}, but I have only one source for that.`;
      const operator = ((): OperatorResult => {
        switch (edge.predicate) {
          case 'has-part':
            return { kind: 'has-part', subject: edge.subject, part: edge.object, via: null, answer: response, score: 0.5 };
          case 'made-of':
            return { kind: 'made-of', subject: edge.subject, material: edge.object, answer: response, score: 0.5 };
          case 'capable-of':
            return { kind: 'capable-of', subject: edge.subject, action: edge.object, via: null, answer: response, score: 0.5 };
          case 'used-for':
            return { kind: 'used-for', subject: edge.subject, purpose: edge.object, answer: response, score: 0.5 };
          case 'opposite-of':
            return { kind: 'opposite-of', subject: edge.subject, opposite: edge.object, answer: response, score: 0.5 };
          case 'requires':
            return { kind: 'requires', subject: edge.subject, requirement: edge.object, via: null, answer: response, score: 0.5 };
          default:
            return { kind: 'is-a', subject: edge.subject, target: edge.object, answer: response, score: 0.5 };
        }
      })();
      return { response, edge, operator };
    }

    /** P14: drop a corroborating source class (e.g. the world later rejected
     *  the claim it had accepted). */
    removeEdgeSource(subject: string, predicate: string, object: string, sourceClass: SourceClass): void {
      // H (Phase H): withdrawing world-feedback credit is the world's DENIAL
      // signal — a denial on a concept-owned claim counts toward the node's
      // stop gate (two denials stop the node from chaining, never delete it).
      if (sourceClass === 'world-feedback') {
        this.noteConceptWorldDenial(subject, predicate, object);
      }
      const key = edgeKey(subject, predicate, object);
      const current = this.edgeSources.get(key) ?? [];
      if (!current.includes(sourceClass)) return;
      this.edgeSources.set(key, current.filter((cls) => cls !== sourceClass));
      this.edgeSourcesEpoch += 1;
      if (this.patchCachedEdgeMeta(subject, predicate, object)) return;
      this.invalidateRelations();
    }

    /** P14: the corroborating source classes of an edge key (read-only). */
    edgeSourcesOf(subject: string, predicate: string, object: string): readonly SourceClass[] {
      const key = edgeKey(subject, predicate, object);
      const found = this.relations().find(
        (r) => r.subject === subject && r.predicate === predicate && r.object === object
      );
      return found !== undefined ? (found.sourceClasses ?? []) : (this.edgeSources.get(key) ?? []);
    }

    /**
     * P14 CONVERSATION-EVIDENCE MINING: a user statement is evidence — "my dog
     * can bark" corroborates dog capable-of bark, "a robin is a bird I saw"
     * corroborates robin is-a bird. Only DECLARATIVE statements with the
     * predicate expressed are mined (questions and negations never are), and
     * only for edges that already exist — an utterance never invents an edge.
     */
    protected noteConversationEvidence(text: string): void {
      const trimmed = text.trim();
      if (trimmed.length === 0 || /\?\s*$/.test(trimmed)) return;
      const tokens = new Set(tokenizeText(trimmed).map(singularize));
      if (tokens.size === 0) return;
      // Deck objects are often plural ("wings", "legs") — match the raw form
      // or its singular ("the bird has wings" covers both).
      const mentioned = (word: string): boolean => tokens.has(word) || tokens.has(singularize(word));
      const relations = this.relations();
      const changedEdges: Array<{ subject: string; predicate: string; object: string }> = [];
      for (const relation of relations) {
        if (!mentioned(relation.subject) || !mentioned(relation.object)) continue;
        if (!evidenceInText(trimmed, relation.subject, relation.predicate, relation.object)) continue;
        const key = edgeKey(relation.subject, relation.predicate, relation.object);
        const current = this.edgeSources.get(key) ?? [];
        if (current.includes('conversation')) continue;
        this.edgeSources.set(key, [...current, 'conversation']);
        this.edgeSourcesEpoch += 1;
        changedEdges.push({ subject: relation.subject, predicate: relation.predicate, object: relation.object });
      }
      if (changedEdges.length > 0) {
        let allPatched = true;
        for (const e of changedEdges) {
          if (!this.patchCachedEdgeMeta(e.subject, e.predicate, e.object)) {
            allPatched = false;
            break;
          }
        }
        if (!allPatched) this.invalidateRelations();
      }
    }

    /** Rebuild the distributed-vector view from the current relation graph. */
    /** Per-subject fingerprints of what the hologram currently binds (task 60). */
    private hologramFingerprints = new Map<string, string>();

    protected rebuildRelationalHologram(): void {
      if (this.relationalHologram === null) {
        this.relationalHologram = new RelationalHologram({ slots: 128 });
        this.hologramFingerprints.clear();
      }
      const bySubject = new Map<string, Relation[]>();
      // The curated graph (regex + authored + chaperone)...
      for (const relation of this.relationsCache ?? []) {
        const list = bySubject.get(relation.subject) ?? [];
        list.push(relation);
        bySubject.set(relation.subject, list);
      }
      // ...plus the LOOSE extraction: bind every content-word object the
      // precision-first graph intentionally drops ("a bird is a creature" when
      // creature is not a deck word, "with feathers" when feathers is not).
      // The graded layer answers those with unbind scores, never as edges.
      const tLoose = Date.now();
      for (const relation of this.extractedLoose()) {
        const list = bySubject.get(relation.subject) ?? [];
        list.push(relation);
        bySubject.set(relation.subject, list);
      }
      const tBind = Date.now();
      // INCREMENTAL (task 60): re-bind only the subjects whose edge set changed
      // since the last rebuild; drop the ones that vanished. A 1,000-row feed
      // touches a few hundred subjects of ~17k — the rest keep their traces.
      let bound = 0;
      let rebound = 0;
      const seen = new Set<string>();
      for (const [subject, edges] of bySubject) {
        seen.add(subject);
        bound += edges.length;
        const fingerprint = edges
          .map((relation) => `${relation.predicate}\u0001${relation.object}`)
          .sort()
          .join('\u0002');
        if (this.hologramFingerprints.get(subject) === fingerprint) continue;
        this.hologramFingerprints.set(subject, fingerprint);
        this.relationalHologram.setTrace(
          subject,
          edges.map((relation) => ({ predicate: relation.predicate, object: relation.object }))
        );
        rebound += 1;
      }
      for (const subject of [...this.hologramFingerprints.keys()]) {
        if (seen.has(subject)) continue;
        this.hologramFingerprints.delete(subject);
        this.relationalHologram.setTrace(subject, []);
      }
      if (process.env.OBSERVER_PROFILE_REBUILD === '1') {
        console.log(`[rebuild]     hologram: loose extraction ${tBind - tLoose} ms · bind ${Date.now() - tBind} ms — ${rebound} of ${bySubject.size} subjects re-bound / ${bound} edges / ${this.relationalHologram.objectCount} objects`);
      }
    }

    /** Edges originating at a word. */
    edgesOf(word: string): Relation[] {
      return this.relations().filter((r) => r.subject === word);
    }

    protected ensureHologramBuilt(): void {
      this.ensureRelationsBuilt();
      if (this.hologramDirty || this.relationalHologram === null) {
        this.hologramDirty = false;
        this.rebuildRelationalHologram();
      }
    }

    /** The distributed-vector unbind+cleanup score (P1) — the graded closed-form
     *  signal the operators hedge on. 0 when the subject has no bound trace. */
    relationalScore(subject: string, predicate: string, object: string): number {
      this.ensureHologramBuilt();
      return this.relationalHologram?.scoreOf(subject, predicate, object) ?? 0;
    }

    /** Top-K graded holographic candidates for `(subject, predicate)`. */
    relationalCandidates(subject: string, predicate: string, topK = 3): Array<{ object: string; score: number }> {
      this.ensureHologramBuilt();
      return this.relationalHologram?.candidates(subject, predicate, topK, 0) ?? [];
    }

    // ── Edge confidence + confirmed-false store (P8) ─────────────────────────

    /**
     * The confidence weight of a typed edge: 1 per stated source, plus the
     * accumulated agreement/grade delta. 0 when no edge exists. A weakened
     * edge (< 1) answers hedged, never deleted silently.
     */
    edgeStrengthOf(subject: string, predicate: string, object: string): number {
      for (const relation of this.relations()) {
        if (relation.subject === subject && relation.predicate === predicate && relation.object === object) {
          // relations() already carries the effective strength (base + overlay).
          return Math.max(0.1, relation.strength ?? 1);
        }
      }
      return 0;
    }

    /** Adjust the confidence overlay of an edge (P8): agreement +1, wrong
     *  grades −0.2, correct grades +0.2. Floored at 0.1 — a weakened edge
     *  answers hedged, it is never silently deleted. */
    bumpEdge(subject: string, predicate: string, object: string, delta: number): void {
      const key = edgeKey(subject, predicate, object);
      const current = (this.edgeConfidence.get(key) ?? 0) + delta;
      this.edgeConfidence.set(key, Math.max(-0.9, current));
      this.edgeConfidenceEpoch += 1;
      // Phase 20.7: record edge confidence agreement/denial onto TrustKernel.
      if (delta !== 0) {
        this.reliabilityModel.trustKernel().record(
          JUDGE_CORROBORATION_EDGE,
          edgeTrustCriteria(predicate, delta > 0 ? 'agree' : 'weaken'),
          delta > 0,
          Math.max(0.1, Math.min(1, Math.abs(delta)))
        );
      }
      if (this.patchCachedEdgeMeta(subject, predicate, object)) return;
      this.invalidateRelations();
    }

    /**
     * Record a confirmed-false claim. Deduped by (subject, predicate, object);
     * the evidence string is the taught exchange or graded answer that
     * confirmed it. A negation that CONTRADICTS a stored positive edge becomes
     * a belief to verify too (the P4 machinery) — never a silent override.
     */
    storeNegation(subject: string, predicate: RelationPredicate, object: string, evidence: string, origin: Negation['origin'] = 'taught'): void {
      if (subject === object) return;
      this.negations = this.negations.filter(
        (n) => !(n.subject === subject && n.predicate === predicate && n.object === object)
      );
      this.negations.push({ subject, predicate, object, evidence, origin });
      this.negationsEpoch += 1;
      if (this.edgeStrengthOf(subject, predicate, object) > 0) {
        this.storeBelief(
          subject,
          `I was taught that ${subject} ${predicateVerb(predicate, object)} ${object}, but I was also told it does not — I should check which is true.`,
          'relation-conflict',
          { predicate, object, negation: evidence },
          true
        );
      }
    }

    /** The confirmed-false entry for a claim, or null (the honest absence). */
    negationOf(subject: string, predicate: string, object: string): Negation | null {
      return (
        this.negations.find(
          (n) => n.subject === subject && n.predicate === predicate && n.object === object
        ) ?? null
      );
    }

    /** The confirmed-false store (P8) — the only source of evidence-backed No. */
    negationsList(): readonly Negation[] {
      return this.negations;
    }

    /**
     * Retract a confirmed-false entry — the world confirmed the positive claim
     * (the sweep's positive-wins resolution, or a user correction). Returns
     * true when an entry was actually removed.
     */
    retractNegation(subject: string, predicate: RelationPredicate, object: string): boolean {
      const before = this.negations.length;
      this.negations = this.negations.filter(
        (n) => !(n.subject === subject && n.predicate === predicate && n.object === object)
      );
      const removed = this.negations.length < before;
      if (removed) {
        this.negationsEpoch += 1;
        this.maybePersist();
      }
      return removed;
    }

    /** The sweep resolution ledger (read-only snapshot). */
    sweepResolutionLedger(): ReadonlySet<string> {
      return new Set(this.resolvedSweepConflicts);
    }

    /**
     * Record that the world resolved a sweep conflict. ONE-SHOT: the sweep
     * never re-reports a resolved id — the same evidence pair cannot ping-pong
     * the verification queue. Bounded like the grade ledger.
     */
    markSweepConflictResolved(id: string): void {
      if (id.length === 0) return;
      this.resolvedSweepConflicts.add(id);
      if (this.resolvedSweepConflicts.size > SWEEP_RESOLVED_CAP) {
        const overflow = [...this.resolvedSweepConflicts].slice(0, this.resolvedSweepConflicts.size - SWEEP_RESOLVED_CAP);
        for (const stale of overflow) this.resolvedSweepConflicts.delete(stale);
      }
      this.maybePersist();
    }

    /**
     * Record a contradiction belief from the sweep — the P4 relation-conflict
     * belief the verify-belief goal machinery (plan.ts) and the verify drive
     * (beliefContradictions) read. The sweep's items become beliefs, exactly
     * like the applyRelations and storeNegation conflict paths.
     */
    noteConflictBelief(subject: string, content: string, basis: Record<string, unknown>): boolean {
      return this.storeBelief(subject, content, 'relation-conflict', basis, true);
    }

    // ── H (Phase H): concept synthesis — MDL abstraction (§9) ───────────────

    /**
     * H.2 — re-derive the induced concept nodes over the ASSERTED graph.
     * Deterministic and idempotent: nodes are recomputed from the graph on
     * every build, and lifecycle state (name/merge/denials/stop) is carried
     * over from `inducedConceptState` by the node's stable id. A node whose
     * edge set matches an existing word's is MERGED into that word (§9.3
     * rediscovery) — its members' is-a edges materialize as hypothesis-tier
     * edges so the recovered claim speaks hedged until corroborated. A node
     * matching no word stands as a candidate DISCOVERY with a pending
     * naming ask. Induced nodes enter the HYPOTHESIS tier only — never the
     * asserted graph on their own strength.
     */
    protected refreshInducedConcepts(): void {
      if (!this.conceptSynthesis) return;
      const relations = this.relationsCache as Relation[];
      const fingerprint = relations
        .map((relation) => edgeKey(relation.subject, relation.predicate, relation.object))
        .sort()
        .join('\u0000');
      if (fingerprint === this.inducedFingerprint) return;
      this.inducedFingerprint = fingerprint;

      const induced = induceConcepts(relations, {
        costs: this.compositionCost,
        negations: this.negations.map((negation) => ({
          subject: negation.subject,
          predicate: negation.predicate,
          object: negation.object
        }))
      });

      // Known words' asserted edge sets — the §9.3 merge targets.
      const wordEdgeSets = new Map<string, Set<string>>();
      for (const relation of relations) {
        const set = wordEdgeSets.get(relation.subject) ?? new Set<string>();
        set.add(sharedEdgeKey(relation.predicate, relation.object));
        wordEdgeSets.set(relation.subject, set);
      }

      const next: InducedConceptNode[] = [];
      for (const concept of induced) {
        const state = this.inducedConceptState.get(concept.id) ?? {
          name: null,
          mergedWord: null,
          denials: 0,
          stopped: false
        };
        if (state.name === null && state.mergedWord === null) {
          const edgeKeys = new Set(concept.edges.map((edge) => sharedEdgeKey(edge.predicate, edge.object)));
          const match = [...wordEdgeSets.entries()].find(
            ([, keys]) => keys.size === edgeKeys.size && [...edgeKeys].every((key) => keys.has(key))
          );
          if (match !== undefined) {
            // §9.3 REDISCOVERY: the induced edge set matches a word the
            // observer already has — the same concept, merged, and the event
            // recorded (validation, not fabrication).
            state.mergedWord = match[0];
            this.conceptRediscoveryLedger.push({
              nodeId: concept.id,
              word: match[0],
              members: concept.members.filter((member) => member !== match[0])
            });
          }
        }
        this.inducedConceptState.set(concept.id, state);
        const ownedKeys = this.conceptOwnedKeys({
          name: state.name,
          mergedWord: state.mergedWord,
          members: concept.members,
          edges: concept.edges
        });
        const assertedKeys = new Set(
          relations.map((relation) => edgeKey(relation.subject, relation.predicate, relation.object))
        );
        const asserted = ownedKeys.length > 0 && ownedKeys.every((key) => assertedKeys.has(key));
        next.push({
          id: concept.id,
          members: concept.members,
          edges: concept.edges,
          exceptions: concept.exceptions,
          gain: concept.gain,
          name: state.name,
          mergedWord: state.mergedWord,
          tier: asserted ? 'asserted' : 'hypothesis',
          denials: state.denials,
          stopped: state.stopped
        });
        this.materializeConceptHypotheses(concept, state);
      }
      this.inducedConceptNodeList = next;
    }

    /**
     * Materialize a node's hypothesis-tier edges: the members' is-a edges,
     * and (for a human-named node) the node's own edges under its name.
     * Skipped when the key is already asserted (a promoted edge never
     * regresses) or already standing. The edges ride the EXISTING hypothesis
     * machinery — hedged speech, promotion on corroboration, blocked by the
     * confirmed-false store — so the §9.2 lifecycle reuses Phase 22's.
     */
    protected materializeConceptHypotheses(
      concept: InducedConcept,
      state: { name: string | null; mergedWord: string | null }
    ): void {
      const name = state.name ?? state.mergedWord;
      if (name === null) return;
      const assertedKeys = new Set(
        (this.relationsCache as Relation[]).map((relation) =>
          edgeKey(relation.subject, relation.predicate, relation.object)
        )
      );
      const knownKeys = new Set(
        this.hypothesisEdges.map((relation) => edgeKey(relation.subject, relation.predicate, relation.object))
      );
      const push = (subject: string, predicate: RelationPredicate, object: string): void => {
        const key = edgeKey(subject, predicate, object);
        if (assertedKeys.has(key) || knownKeys.has(key)) return;
        if (this.negations.some((n) => n.subject === subject && n.predicate === predicate && n.object === object)) return;
        knownKeys.add(key);
        this.hypothesisEdges.push({
          subject,
          predicate,
          object,
          source: `concept-synthesis: ${concept.id}`,
          origin: 'authored',
          tier: 'hypothesis',
          sourceClasses: ['curriculum']
        });
      };
      if (state.name !== null) {
        for (const edge of concept.edges) push(name, edge.predicate, edge.object);
      }
      for (const member of concept.members) {
        if (member === name) continue;
        push(member, 'is-a', name);
      }
    }

    /** The edge keys a concept node owns — the claims the world can
     *  corroborate or deny against the node. */
    protected conceptOwnedKeys(node: {
      name: string | null;
      mergedWord: string | null;
      members: readonly string[];
      edges: ReadonlyArray<{ predicate: RelationPredicate; object: string }>;
    }): string[] {
      const name = node.name ?? node.mergedWord;
      if (name === null) return [];
      const keys = node.edges.map((edge) => edgeKey(name, edge.predicate, edge.object));
      for (const member of node.members) {
        if (member !== name) keys.push(edgeKey(member, 'is-a', name));
      }
      return keys;
    }

    /** The derived induced-concept nodes (tests + introspection). */
    inducedConceptNodes(): readonly InducedConceptNode[] {
      this.ensureRelationsBuilt();
      return this.inducedConceptNodeList;
    }

    /** The §9.3 rediscovery ledger (tests + introspection). */
    conceptRediscoveries(): ReadonlyArray<{ nodeId: string; word: string; members: string[] }> {
      return this.conceptRediscoveryLedger;
    }

    /**
     * §9.3 — the naming ask for induced DISCOVERIES (a node whose edge set
     * matches no word): it names the members and the shared edges. The first
     * goal in the system whose object the observer found in its own memory.
     */
    conceptNamingAsks(): Array<{ nodeId: string; ask: string }> {
      this.ensureRelationsBuilt();
      const asks: Array<{ nodeId: string; ask: string }> = [];
      for (const node of this.inducedConceptNodeList) {
        if (node.name !== null || node.mergedWord !== null || node.stopped) continue;
        asks.push({ nodeId: node.id, ask: this.conceptNamingAskText(node) });
      }
      return asks;
    }

    protected conceptNamingAskText(node: InducedConceptNode): string {
      const head = node.members.slice(0, 6);
      const overflow = node.members.length - 6;
      const tail = overflow > 0 ? `, and ${overflow} other${overflow > 1 ? 's' : ''}` : '';
      const memberPhrase = joinList(head) + tail;
      const edges = node.edges.map((edge) => this.conceptEdgePhrase(edge.predicate, edge.object));
      const capitalized = memberPhrase.charAt(0).toUpperCase() + memberPhrase.slice(1);
      return `${capitalized} share something I do not have a word for — they ${joinList(edges)}. What is that called?`;
    }

    /** The natural-language form of one shared edge ("have feathers"). */
    protected conceptEdgePhrase(predicate: RelationPredicate, object: string): string {
      switch (predicate) {
        case 'has-part':
          return `have ${object}`;
        case 'capable-of':
          return `can ${object}`;
        case 'made-of':
          return `are made of ${object}`;
        case 'used-for':
          return `are used for ${object}`;
        case 'has-property':
          return `are ${object}`;
        default:
          return `${predicateVerb(predicate, object)} ${object}`;
      }
    }

    /**
     * §9.3 — bind a human-supplied name to an induced discovery. A name that
     * is an existing known word merges the node into that word (the §9.3
     * merge rule); any other name is bound to the node, its edges and the
     * members' is-a edges materialize as hypothesis-tier edges, and the node
     * becomes answerable (hedged) at once.
     */
    bindConceptName(nodeId: string, name: string): 'bound' | 'merged' | 'not-found' {
      this.ensureRelationsBuilt();
      const node = this.inducedConceptNodeList.find((candidate) => candidate.id === nodeId);
      if (node === undefined || node.stopped) return 'not-found';
      const normalized = name.trim().toLowerCase();
      if (normalized.length === 0) return 'not-found';
      const state = this.inducedConceptState.get(nodeId) ?? {
        name: null,
        mergedWord: null,
        denials: 0,
        stopped: false
      };
      const known = this.knownWords.has(normalized);
      state.name = known ? null : normalized;
      state.mergedWord = known ? normalized : null;
      this.inducedConceptState.set(nodeId, state);
      if (known) {
        this.conceptRediscoveryLedger.push({
          nodeId,
          word: normalized,
          members: node.members.filter((member) => member !== normalized)
        });
      }
      // The node list is re-derived only when the asserted graph changes —
      // force the re-derivation so the bound name materializes at once.
      this.inducedFingerprint = '';
      this.invalidateRelations();
      return known ? 'merged' : 'bound';
    }

    /**
     * H.2 — an answer INHERITED through an induced concept node: the member
     * lacks the edge itself, the node carries it, so the observer
     * generalizes — and speaks HEDGED ("I think a finch can fly — it is
     * like the other birds I know"), one hop deep, blocked by the member's
     * confirmed-false exceptions and the negation store, and never from a
     * stopped node. Consulted only after the asserted graph and the
     * hypothesis tier declined, so asserted speech stays asserted.
     */
    protected inducedConceptAnswerFor(utterance: string): {
      response: string;
      node: InducedConceptNode;
      operator: OperatorResult;
      provenanceEdges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
    } | null {
      if (!this.conceptSynthesis) return null;
      const form = questionFormOf(utterance);
      if (form === null || form.object === undefined) return null;
      const predicate = form.kind as RelationPredicate;
      if (!['is-a', 'has-part', 'made-of', 'used-for', 'capable-of', 'has-property', 'opposite-of', 'requires', 'causes'].includes(predicate)) {
        return null;
      }
      for (const node of this.inducedConceptNodeList) {
        if (node.stopped) continue;
        if (!node.members.includes(form.subject)) continue;
        const edge = node.edges.find((candidate) => candidate.predicate === predicate && candidate.object === form.object);
        if (edge === undefined) continue;
        // A member's confirmed-false exception blocks inheritance of that edge.
        if (node.exceptions.some((exception) => exception.member === form.subject && exception.predicate === predicate && exception.object === form.object)) continue;
        // The confirmed-false store blocks everything.
        if (this.negations.some((n) => n.subject === form.subject && n.predicate === predicate && n.object === form.object)) continue;
        // The operator layer answered direct asserted edges and the hypothesis
        // tier answered direct hypothesis edges — inheritance is the point.
        const asserted = this.relationsCache as Relation[];
        if (asserted.some((r) => r.subject === form.subject && r.predicate === predicate && r.object === form.object)) continue;
        if (this.hypothesisEdges.some((r) => r.subject === form.subject && r.predicate === predicate && r.object === form.object)) continue;

        const others = node.members.filter(
          (member) => member !== form.subject && member !== node.name && member !== node.mergedWord
        );
        const likePhrase = others.length > 0 ? ` — it is like the other ${joinList(others.slice(0, 3))} I know` : '';
        const response = `I think ${form.subject} ${predicateVerb(predicate, form.object)} ${form.object}${likePhrase}.`;
        const operator = ((): OperatorResult => {
          switch (predicate) {
            case 'has-part':
              return { kind: 'has-part', subject: form.subject, part: form.object, via: null, answer: response, score: 0.5 };
            case 'made-of':
              return { kind: 'made-of', subject: form.subject, material: form.object, answer: response, score: 0.5 };
            case 'has-property':
              return { kind: 'has-property', subject: form.subject, property: form.object, via: null, answer: response, score: 0.5 };
            case 'capable-of':
              return { kind: 'capable-of', subject: form.subject, action: form.object, via: null, answer: response, score: 0.5 };
            case 'used-for':
              return { kind: 'used-for', subject: form.subject, purpose: form.object, answer: response, score: 0.5 };
            case 'causes':
              return { kind: 'causes', subject: form.subject, effect: form.object, answer: response, score: 0.5 };
            case 'opposite-of':
              return { kind: 'opposite-of', subject: form.subject, opposite: form.object, answer: response, score: 0.5 };
            case 'requires':
              return { kind: 'requires', subject: form.subject, requirement: form.object, via: null, answer: response, score: 0.5 };
            default:
              return { kind: 'is-a', subject: form.subject, target: form.object, answer: response, score: 0.5 };
          }
        })();
        // The claim rests on the member's is-a edge AND the node's edge —
        // provenance cites both (under the node's name, or its id when the
        // node is still unnamed).
        const name = node.name ?? node.mergedWord ?? node.id;
        return {
          response,
          node,
          operator,
          provenanceEdges: [
            { subject: form.subject, predicate: 'is-a', object: name },
            { subject: name, predicate, object: form.object }
          ]
        };
      }
      return null;
    }

    /**
     * H.2 — world denials count against the node: each weak world grade that
     * withdraws (or attempts to withdraw) world-feedback credit on a
     * concept-owned claim is one denial; two stop the node from chaining.
     * The node is NEVER deleted — the record is the record.
     */
    protected noteConceptWorldDenial(subject: string, predicate: string, object: string): void {
      for (const node of this.inducedConceptNodeList) {
        if (node.stopped) continue;
        const owned = this.conceptOwnedKeys(node);
        if (!owned.includes(edgeKey(subject, predicate, object))) continue;
        const state = this.inducedConceptState.get(node.id);
        if (state === undefined) continue;
        state.denials += 1;
        node.denials = state.denials;
        if (state.denials >= 2 && !state.stopped) {
          state.stopped = true;
          node.stopped = true;
          this.maybePersist();
        }
        break;
      }
    }

    /**
     * P10 (Phase 15) — REPLAY / SLEEP CONSOLIDATION PASS.
     *
     * Idempotent, deterministic offline pass over conversation, word, and
     * creative traces:
     *   15.1 Re-mine conversation traces into `origin: 'consolidated'` edges.
     *   15.2 Contrastive differentiation of confused near-duplicates (±δ + belief).
     *   15.3 Replay creative traces through the operator learner deterministically.
     */
    consolidate(options: {
      similarityThreshold?: number;
      maxPairs?: number;
      delta?: number;
    } = {}): ConsolidationReport {
      const threshold = options.similarityThreshold ?? 0.72;
      const maxPairs = options.maxPairs ?? 8;
      const delta = Math.max(0.01, Math.min(0.25, options.delta ?? 0.08));
      const bank = this.session.observer.getMemoryBank();
      const allTraces = bank.all();

      // 15.1 Relation re-mining over conversation traces (`origin: 'consolidated'`)
      const replayTexts: string[] = [...this.persistedConversationTexts];
      for (const trace of allTraces) {
        const kind = trace.metadata?.kind;
        if (kind === 'conversation') {
          if (typeof trace.metadata?.cue === 'string') replayTexts.push(trace.metadata.cue);
          replayTexts.push(trace.content);
        }
      }
      for (const turn of this.workingMemory.recent(32)) {
        if (turn.role === 'user') replayTexts.push(turn.text);
      }

      const deniedKeys = new Set(this.negations.map((n) => edgeKey(n.subject, n.predicate, n.object)));
      const existingConsolidatedKeys = new Set(
        this.consolidatedRelations.map((r) => edgeKey(r.subject, r.predicate, r.object))
      );
      const newEdges = extractConsolidatedRelations(
        replayTexts,
        this.knownWords,
        deniedKeys,
        existingConsolidatedKeys
      );
      if (newEdges.length > 0) {
        for (const rel of newEdges) {
          this.consolidatedRelations.push(rel);
          this.addEdgeSource(rel.subject, rel.predicate, rel.object, 'conversation');
        }
        this.consolidatedRelations.sort((a, b) =>
          edgeKey(a.subject, a.predicate, a.object).localeCompare(edgeKey(b.subject, b.predicate, b.object))
        );
        this.invalidateRelations();
      }

      // 15.2 Contrastive differentiation of confused near-duplicates (±δ + belief)
      const wordVectors: Array<{ word: string; traceId: string; strength: number; vector: readonly number[] }> = [];
      for (const [word, state] of this.states) {
        if (state.traceId === null) continue;
        const trace = bank.get(state.traceId);
        if (trace === undefined) continue;
        const smfVec = trace.smf.toArray();
        if (smfVec.length === 0) continue;
        wordVectors.push({ word, traceId: state.traceId, strength: trace.strength, vector: smfVec });
      }
      const nearDuplicates = detectConfusedNearDuplicates(
        wordVectors,
        this.consolidatedPairKeys,
        threshold,
        maxPairs
      );
      const differentiatedPairs: DifferentiatedPair[] = [];
      const byWord = new Map(wordVectors.map((w) => [w.word, w]));

      for (const cand of nearDuplicates) {
        const entryA = byWord.get(cand.wordA);
        const entryB = byWord.get(cand.wordB);
        if (entryA === undefined || entryB === undefined) continue;
        const aStronger =
          entryA.strength > entryB.strength ||
          (entryA.strength === entryB.strength && cand.wordA <= cand.wordB);
        const posId = aStronger ? entryA.traceId : entryB.traceId;
        const negId = aStronger ? entryB.traceId : entryA.traceId;

        bank.reinforce(posId, +delta);
        bank.reinforce(negId, -delta);
        this.consolidatedPairKeys.add(cand.pairKey);

        const tracePos = bank.get(posId);
        const traceNeg = bank.get(negId);
        const strengthGapAfter =
          tracePos && traceNeg ? Math.abs(tracePos.strength - traceNeg.strength) : delta * 2;
        const simAfter = Math.max(0, cand.similarity - Math.min(0.25, strengthGapAfter * 0.25));

        this.storeBelief(
          cand.pairKey,
          `Contrastive consolidation: differentiated near-duplicate '${cand.wordA}' from '${cand.wordB}' (±δ=${delta.toFixed(3)}).`,
          'contrastive',
          {
            wordA: cand.wordA,
            wordB: cand.wordB,
            delta,
            similarityBefore: cand.similarity,
            similarityAfter: simAfter
          }
        );

        differentiatedPairs.push({
          wordA: cand.wordA,
          wordB: cand.wordB,
          pairKey: cand.pairKey,
          similarityBefore: cand.similarity,
          similarityAfter: simAfter,
          delta
        });
      }

      // 15.3 Pattern promotion via the operator learner (deterministic + idempotent)
      const creativeTraces = sortedCreativeReplayTraces(allTraces);
      let patternsPromoted = 0;
      for (const trace of creativeTraces) {
        if (this.consolidatedPatternTraceIds.has(trace.id)) continue;
        const uttered = String(trace.metadata?.uttered ?? '');
        const score = typeof trace.metadata?.score === 'number' ? trace.metadata.score : 0.7;
        const beforeCount = this.operatorLearner.fireableCount();
        this.operatorLearner.learn(uttered, trace.content, score);
        this.consolidatedPatternTraceIds.add(trace.id);
        if (this.operatorLearner.fireableCount() > beforeCount) {
          patternsPromoted += 1;
        }
      }

      if (newEdges.length > 0 || differentiatedPairs.length > 0 || patternsPromoted > 0) {
        this.maybePersist();
      }

      return {
        relationsAdded: newEdges.length,
        consolidatedEdges: newEdges,
        pairsDifferentiated: differentiatedPairs.length,
        differentiatedPairs,
        patternsPromoted,
        totalConsolidatedEdges: this.consolidatedRelations.length,
        deterministicDigest: consolidationDigest(newEdges, differentiatedPairs, patternsPromoted)
      };
    }

    /** Consolidated relations produced by Phase 15 replay (read view). */
    consolidatedRelationList(): readonly Relation[] {
      return this.consolidatedRelations;
    }
  };
}
