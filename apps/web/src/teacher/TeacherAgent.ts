import type { ObserverSession } from '../observer/engine';
import type { PersistenceStore } from '../persistence/store';
import { type DeckWord } from './deck';
import {
  FSRS_INITIAL_STABILITY,
  FSRS_INITIAL_DIFFICULTY,
  FSRS_CONSOLIDATED_STABILITY,
  FSRS_OVERDUE_BONUS,
  FSRS_DIFFICULTY_SCALE,
  reviewRetrievability,
  applyRetentionDecay,
  type RetentionParams
} from './fsrs';
import {
  CONVERSATION_RECALL_FLOOR,
  CREATIVE_UNLOCK_THRESHOLD,
  composeCreativeResponse,
  type ConversationPair,
  type CreativeComposition,
  type TransitionWeights
} from './conversation';
import {
  applyOperator,
  isClockOrDateQuestion,
  clockAnswer,
  questionFormOf,
  parseNegationStatement,
  type OperatorResult
} from './operators';
import { analogyGuess, deniedFromNegations, isATypeOf } from './chain';
import { entitiesIn, readSentence, resolveWord } from './reading';
import { predicateVerb, type Relation, type RelationPredicate } from './relations';
import { RULE_GRADE_DELTA } from './rules/types';
import { senseCandidatesAmbiguous } from './cde';
import { GUESS_LEAD, readSpeech, speakUngrounded } from './speechAct';
import { pathEvidence, pathHedgeWord, type PathEvidence } from './pathEvidence';
import type { SenseSplitConfig } from './senseModel';
import {
  nextCurriculumWord,
  rankCurriculum,
  rankLegacy,
  REVIEW_HISTORY_CAP,
  type CurriculumConfig,
  type CurriculumContext,
  type CurriculumItem
} from './curriculum';
import { groundingScore, stripHedges } from './grounding';
import { corroborationConfidence, distinctClasses, evidenceInText } from './corroboration';
import {
  GraderReliabilityModel,
  difficultyBandOf,
  gradeBandOf,
  ruleBandForGrounding,
  bandsAgree,
  GRADE_STRONG_THRESHOLD,
  WORLD_FEEDBACK_WEIGHT,
  type AnswerType,
  type DifficultyBand,
  type GradeBand,
  type GradeCriteria,
  type ReliabilitySnapshot
} from './reliability';
import {
  JUDGE_CORROBORATION_EDGE,
  JUDGE_CORROBORATION_RULE,
  edgeTrustCriteria,
  ruleTrustCriteria
} from './trust';
import { mulberry32 } from '@primorial/tabula-core';
import { OperatorLearner } from './operators/learning';
import { TokenCostModel } from './mdl';
import {
  evaluateCausalQuery,
  parseTaughtCausalBatch,
  type TaughtCausalBatch
} from './causalReasoning';
import {
  detectOrderCycleConflict,
  evaluateComparativeQuery,
  parseTaughtOrderBatch,
  type TaughtOrderBatch
} from './comparativeOrders';
import { ACTIVE_DECK } from './decks';
import { loadConversations } from './conversations';
import { resolveReferences, extractUnknownSubject, tokenizeText, isContentWord } from './context';
import { EpisodicMemory, EPISODIC_SPOKEN_RELEVANCE_FLOOR, isEpisodicRecallQuestion } from './episodic';
import {
  BOOTSTRAP_VERSION,
  BOOTSTRAP_MIN_SUPPORTED_VERSION,
  BOOTSTRAP_VOCABULARY_SCHEME,
  type BootstrapRecord
} from './bootstrap';
import { TeacherAgentCore, type Constructor, type CrossFacultyApi } from './agent/base';
import { GoalsMixin } from './agent/goals';
import { AutoLoopMixin } from './agent/autoloop';
import { CurriculumMixin } from './agent/curriculum';
import { OperatorsMixin } from './agent/operators';
import { RulesMixin } from './agent/rules';
import { RelationsMixin } from './agent/relations';
import { MotivationMixin } from './agent/motivation';
import { ConversationMixin } from './agent/conversation';
import { WordLoopMixin } from './agent/wordloop';
import { CreativeMixin } from './agent/creative';
import { PersistenceMixin } from './agent/persistence';
import type { SoundnessStore } from './soundness';
import { DivisorHasseLattice } from './hasseLattice';
import {
  computeKronSurgicalBlameWeights,
  kirchhoffClosureEntropy,
  type KirchhoffClosureSummary
} from './kirchhoffClosure';
import {
  detectPlaquetteHolonomyConflicts,
  type PlaquetteHolonomyConflict
} from './plaquetteHolonomy';
import {
  compactRelationsByHasseSubsumption,
  type HasseSubsumptionResult
} from './hasseSubsumption';
import {
  evaluateCounterfactualSelfRevision,
  type CounterfactualRevisionReport
} from './selfRevision';
import { article } from './textUtils';
import type { Rational } from './rules/rat';
import type { Conjecture } from './science/conjecture';
import { unitFor, type LearnedScales, type NamedQuantity } from './science/dimensions';
import { TAUGHT_MAGNITUDES, type BoundSource, type TaughtMagnitude } from './science/magnitudes';
import { evaluateProofVerbalizer, expandStoredOperatorEdges, isProofVerbalizerQuery } from './proofVerbalizer';
import {
  detectMissingPartCountInStory,
  parsePartCountQuestion,
  parseTaughtPartCountSentence,
  pluralizePartNoun,
  resolvePartCount,
  type TaughtPartCount
} from './rules/partCounts';
import {
  ingestExamplesAndSynthesize,
  parseConversationalRuleExamples
} from './rules/conversationalSynthesis';
import {
  buildProcedureStepTokens,
  evaluateProceduralQuery,
  parseTaughtProcedureSentence,
  type TaughtProcedure
} from './proceduralMemory';
import { parseContextualPolysemyQuery, resolveContextualPolysemy } from './contextualPolysemy';
import {
  evaluateSciencePrompt,
  liveLearnedScales,
  liveMagnitudeBounds,
  liveQuantitiesFromGraph,
  parseMeasuredInSentence,
  parseTaughtMagnitudeSentence,
  parseUnitScaleSentence
} from './science/livePorts';
import {
  // Module-scope vocabulary moved to agent/support.ts (public names are
  // re-exported below; the internal ones are imported for the class body).
  CREATIVE_REINFORCE_SCORE,
  creativeReinforceScore,
  VERIFY_UNLOCK_THRESHOLD,
  RETENTION_FRACTION,
  CREATIVE_WEAKEN_SCORE,
  REVIEW_STRENGTH_THRESHOLD,
  SOON_STRENGTH_THRESHOLD,
  RECALL_SETTLE_STEPS,
  PERSIST_DEBOUNCE_MS,
  PERSIST_MAX_DELAY_MS,
  isTouchedWordState,
  ANSWER_GRADES_CAP,
  SWEEP_RESOLVED_CAP,
  EMPTY_PROVENANCE,
  edgeKey,
  operatorEdges,
  creativeGradeDelta,
  CREATIVE_GRADE_DELTA,
  QUIZ_GRADE_DELTA,
  QUIZ_WEAKEN_FLOOR,
  CONTENT_RECALL_FLOOR,
  CONTENT_RECALL_MARGIN,
  meaningCueOf,
  normalizedContentTokens,
  CONVERSATION_HIGH_CONFIDENCE,
  conversationHighConfidenceScore,
  CONVERSATION_MIN_MARGIN,
  READING_WORD_BUDGET,
  authoritativeRecall,
  sleep,
  SETTLE_DT,
  settleUntilCoherencePeak,
  matchesCue,
  isStaleEncoding,
  type CompiledRule,
  type WordStatus,
  type WordState,
  type TeachResult,
  type QuizAnswer,
  type GradeVerdict,
  type GradeResult,
  type ConversationAnswer,
  type ConversationReport,
  type EdgeRef,
  type AnswerGradeEntry,
  type AnswerProvenance,
  type ChatAnswer,
  type ChatAnswerWithMemory,
  type CreativeReply,
  type AutoLoopPhase,
  type AutoLoopStep,
  type AutoLoopHandle,
  type AutoLoopOptions,
  type WordDueStatus,
  type WordReport,
  type RetentionReport
} from './agent/support';

export { retentionProbability, dueIntervalDays, FSRS_TARGET_RETENTION } from './retention';
export {
  FSRS_INITIAL_STABILITY,
  FSRS_INITIAL_DIFFICULTY,
  FSRS_CONSOLIDATED_STABILITY,
  reviewRetrievability,
  applyRetentionDecay,
  candidateDistributionEntropy,
  storeSurprise,
  surpriseInitialStability,
  type RetentionParams
} from './fsrs';
// The previously-public module-scope surface, frozen (see agent/support.ts).
export {
  CREATIVE_REINFORCE_SCORE,
  creativeReinforceScore,
  conversationHighConfidenceScore,
  VERIFY_UNLOCK_THRESHOLD,
  RETENTION_FRACTION,
  CREATIVE_WEAKEN_SCORE,
  creativeGradeDelta,
  REVIEW_STRENGTH_THRESHOLD,
  SOON_STRENGTH_THRESHOLD,
  RECALL_SETTLE_STEPS
} from './agent/support';
export type {
  CompiledRule,
  WordStatus,
  WordState,
  TeachResult,
  QuizAnswer,
  GradeVerdict,
  GradeResult,
  ConversationAnswer,
  ConversationReport,
  EdgeRef,
  AnswerGradeEntry,
  AnswerProvenance,
  ChatAnswer,
  ChatAnswerWithMemory,
  CreativeReply,
  AutoLoopPhase,
  AutoLoopStep,
  AutoLoopHandle,
  AutoLoopOptions,
  WordDueStatus,
  WordReport,
  RetentionReport
} from './agent/support';

/** Subjects a declarative negation can never be ABOUT: demonstratives,
 *  pronouns and expletives that idioms and reference resolution put in
 *  subject position ("this is not a test", "it is not a problem"). */
const NEGATION_NON_SUBJECTS: ReadonlySet<string> = new Set([
  'this', 'that', 'these', 'those', 'it', 'its', 'he', 'she', 'they', 'them', 'him', 'her',
  'there', 'here', 'what', 'which', 'who', 'i', 'you', 'we', 'me', 'us', 'one', 'something', 'nothing', 'anything', 'everything'
]);

// The mixin chain over TeacherAgentCore. WordLoop is innermost (right above
// the core), then Curriculum, Relations, Rules, Operators, Motivation,
// Conversation, Creative, Goals, AutoLoop, Persistence outermost.
const TeacherAgentComposed = PersistenceMixin(
  AutoLoopMixin(
    GoalsMixin(
      CreativeMixin(
        ConversationMixin(
          MotivationMixin(
            OperatorsMixin(
              RulesMixin(
                RelationsMixin(
                  CurriculumMixin(
                    WordLoopMixin(
                      TeacherAgentCore as unknown as Constructor<TeacherAgentCore & CrossFacultyApi>
                    )
                  )
                )
              )
            )
          )
        )
      )
    )
  )
);

export class TeacherAgent extends TeacherAgentComposed {

  /** D.2: the settle criterion (constructor option; 'fixed' = the control). */
  private readonly settleCriterion: 'fixed' | 'peak';

  /** C.3 (§4.3): hedge chained answers resting on ONE weak is-a path
   *  (constructor option; off = the control). */
  private readonly pathHedging: boolean;

  /** D.2 telemetry: the peak criterion's own record of whether it found a
   *  well-defined peak on real cues — the settle-criterion bench reads it to
   *  decide whether the constant stays. */
  readonly settleTelemetry = { peakSettles: 0, illDefinedPeaks: 0, ticksSpent: 0 };

  /** Task 45: the observer's immediately preceding chat turn, so user
   *  corrections ("no, ...", "that's wrong") and confirmations ("yes, that's
   *  right") grade the exact provenance that produced it. */
  private lastSpokenAnswer: { utterance: string; answer: ChatAnswer } | null = null;

  /** Task 46: a pending labeled guess awaiting user confirmation or denial. */
  private lastPendingGuess: { subject: string; predicate: RelationPredicate; object: string } | null = null;

  /** Phase 16C: a pending contradicting/multi-parent declarative awaiting bare "Yes" / "No" confirmation. */
  private pendingConflictConfirmation: {
    claims: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
    utterance: string;
  } | null = null;

  /** Phase 16A: fast-path memo once all curriculum magnitude rows are stored. */
  private allCurriculumMagnitudesTaught = false;

  /** Phase 16C: session ledger of conversational input-output examples for live rule synthesis. */
  private readonly conversationalRuleExamples = new Map<
    string,
    Array<{ args: readonly number[]; output: number; displayName: string; drillSlot: string | null }>
  >();

  /** Task 97: non-deleting ledger of Popperian conjectures proposed in this session. */
  private readonly conjectureLedger: Conjecture[] = [];

  /** Record or update a conjecture in the non-deleting ledger (refutations are terminal). */
  private recordConjecture(claim: Conjecture): void {
    const idx = this.conjectureLedger.findIndex((c) => c.id === claim.id);
    if (idx === -1) {
      this.conjectureLedger.push(claim);
      return;
    }
    const existing = this.conjectureLedger[idx];
    if (existing.status === 'refuted') return;
    this.conjectureLedger[idx] = claim;
  }

  /** Read-only view of proposed, supported, promoted, and refuted conjectures. */
  conjecturesView(): readonly Conjecture[] {
    return [...this.conjectureLedger];
  }

  /** Record a multi-regime experimental conjecture discovered during classroom practice. */
  ingestExperimentConjecture(claim: Conjecture): void {
    this.recordConjecture(claim);
  }

  /** SurfaceOS Tier-1 exact prime-divisor Hasse taxonomic lattice over active `is-a` edges. */
  taxonomicLattice(): DivisorHasseLattice {
    return new DivisorHasseLattice(this.relations(), deniedFromNegations(this.negations));
  }

  /** SurfaceOS Tier-1 Kirchhoff/Kron effective-resistance inferential closure entropy. */
  kirchhoffEntropy(concepts?: ReadonlySet<string>): KirchhoffClosureSummary {
    const words = [...this.states.values()].map((s) => ({ word: s.word.word, definition: s.word.definition }));
    return kirchhoffClosureEntropy({
      words,
      relations: this.relations(),
      negations: this.negationsList(),
      concepts
    });
  }

  /** Task 103 (Port 1): `LearnedScales` from active induced/compiled conversion rules & taught scales. */
  liveScienceScales(): LearnedScales {
    return liveLearnedScales(this.ruleStore, this.compiledRules, this.session.observer.getMemoryBank().all());
  }

  /** Task 103 (Port 2): `NamedQuantity[]` read directly from `measured-in` edges in `relations()`. */
  liveScienceQuantities(): NamedQuantity[] {
    return liveQuantitiesFromGraph(this.relations(), deniedFromNegations(this.negations));
  }

  /** Task 103 (Port 3): `BoundSource` read from taught magnitude traces and observed quantity sightings. */
  liveScienceMagnitudeBounds(): BoundSource {
    return liveMagnitudeBounds(this.session.observer.getMemoryBank().all(), this.liveScienceScales()).bounds;
  }

  /** Read-only snapshot of stored memory traces for science/referee operators. */
  scienceMemoryTraces(): ReadonlyArray<{ id: string; content: string; metadata?: Record<string, unknown> }> {
    return this.session.observer.getMemoryBank().all();
  }

  /** Ingest one `TaughtMagnitude` curriculum/conversational sentence into memory with provenance. */
  teachMagnitude(row: TaughtMagnitude): string | null {
    const existing = this.session.observer
      .getMemoryBank()
      .all()
      .find(
        (t) =>
          t.metadata?.kind === 'taught-magnitude' &&
          t.metadata?.what === row.what &&
          t.metadata?.unit === row.unit &&
          t.metadata?.low === row.low &&
          t.metadata?.high === row.high
      );
    if (existing !== undefined) return existing.id;
    this.session.settleField();
    this.session.observeText(row.sentence);
    this.session.observer.tick(0.02);
    const trace = this.session.storeMemory(row.sentence, {
      metadata: {
        kind: 'taught-magnitude',
        what: row.what,
        unit: row.unit,
        low: row.low,
        high: row.high,
        note: row.note
      }
    });
    if (trace !== null) this.maybePersist();
    return trace?.id ?? null;
  }

  /** Teach all not-yet-ingested curriculum magnitude bounds (`TAUGHT_MAGNITUDES`). */
  teachScienceMagnitudes(rows: readonly TaughtMagnitude[] = TAUGHT_MAGNITUDES): number {
    const before = new Set(
      this.session.observer
        .getMemoryBank()
        .all()
        .filter((t) => t.metadata?.kind === 'taught-magnitude')
        .map((t) => t.id)
    );
    let added = 0;
    for (const row of rows) {
      const id = this.teachMagnitude(row);
      if (id !== null && !before.has(id)) {
        before.add(id);
        added += 1;
      }
    }
    return added;
  }

  /** Teach the next not-yet-ingested `TAUGHT_MAGNITUDES` row for the autonomous classroom loop. */
  teachNextCurriculumMagnitude(): TaughtMagnitude | null {
    if (this.allCurriculumMagnitudesTaught) return null;
    const existingWhats = new Set(
      this.session.observer
        .getMemoryBank()
        .all()
        .filter((t) => t.metadata?.kind === 'taught-magnitude' && typeof t.metadata?.what === 'string')
        .map((t) => String(t.metadata?.what))
    );
    const next = TAUGHT_MAGNITUDES.find((row) => !existingWhats.has(row.what));
    if (next === undefined) {
      this.allCurriculumMagnitudesTaught = true;
      return null;
    }
    return this.teachMagnitude(next) !== null ? next : null;
  }

  /** Store an explicit quantitative part cardinality ("An elephant has 4 legs.") with trace + graph provenance. */
  teachPartCount(row: TaughtPartCount): { traceId: string | null; edges: Array<{ subject: string; predicate: RelationPredicate; object: string }> } {
    for (const word of [row.subject, row.part]) {
      if (!this.knowsWord(word)) {
        this.growVocabulary([word]);
      }
      const st = this.states.get(word);
      if (st !== undefined && st.traceId === null) this.teach(word);
    }
    this.session.settleField();
    this.session.observeText(row.sentence);
    this.session.observer.tick(0.02);
    const trace = this.session.storeMemory(row.sentence, {
      metadata: {
        kind: 'taught-part-count',
        subject: row.subject,
        part: row.part,
        count: row.count
      }
    });
    const edges: Array<{ subject: string; predicate: RelationPredicate; object: string }> = [];
    if (row.count === 0) {
      this.storeNegation(row.subject, 'has-part', row.part, row.sentence, 'taught');
      edges.push({ subject: row.subject, predicate: 'has-part', object: row.part });
    } else {
      this.retractNegation(row.subject, 'has-part', row.part);
      const edge: Relation = {
        subject: row.subject,
        predicate: 'has-part',
        object: row.part,
        source: `conversation: ${row.sentence}`,
        origin: 'conversation',
        sourceClasses: ['conversation']
      };
      this.applyRelations([edge], { allowUnknownSubjects: true, multiValued: true });
      this.addEdgeSource(row.subject, 'has-part', row.part, 'conversation');
      edges.push({ subject: row.subject, predicate: 'has-part', object: row.part });
    }
    if (trace !== null) this.maybePersist();
    return { traceId: trace?.id ?? null, edges };
  }

  /** Store an ordered multi-step procedure ("To start the reactor: first ..., then ...") with non-commutative holonomy invariant. */
  teachProcedure(proc: TaughtProcedure): string | null {
    for (const word of tokenizeText(proc.goal)) {
      if (!isContentWord(word)) continue;
      if (!this.knowsWord(word)) this.growVocabulary([word]);
      const st = this.states.get(word);
      if (st !== undefined && st.traceId === null) this.teach(word);
    }
    const stepTokens = buildProcedureStepTokens(proc.steps, (w) => this.grownWords.get(w));
    const holonomy = this.getExtensionSuite().sequenceHolonomy.encodeSequence(stepTokens);
    this.session.settleField();
    this.session.observeText(proc.sentence);
    this.session.observer.tick(0.02);
    const trace = this.session.storeMemory(proc.sentence, {
      metadata: {
        kind: 'taught-procedure',
        goal: proc.goal,
        steps: [...proc.steps],
        invariantKey: holonomy.invariantKey,
        stateVector: [...holonomy.stateVector]
      }
    });
    if (trace !== null) this.maybePersist();
    return trace?.id ?? null;
  }

  /** Store a single- or multi-clause causal & prevention batch (`causes` + `prevents`) as a trace (`kind: 'taught-causal'`). */
  teachCausalBatch(batch: TaughtCausalBatch): {
    traceId: string | null;
    edges: Array<{ subject: string; predicate: RelationPredicate; object: string }>;
  } {
    for (const edge of batch.edges) {
      for (const word of tokenizeText(`${edge.source} ${edge.target}`)) {
        if (!isContentWord(word)) continue;
        if (!this.knowsWord(word)) this.growVocabulary([word]);
        const st = this.states.get(word);
        if (st !== undefined && st.traceId === null) this.teach(word);
      }
    }
    this.session.settleField();
    this.session.observeText(batch.sentence);
    this.session.observer.tick(0.02);
    const trace = this.session.storeMemory(batch.sentence, {
      metadata: {
        kind: 'taught-causal',
        edges: batch.edges.map((e) => ({ ...e }))
      }
    });
    const syncedEdges: Array<{ subject: string; predicate: RelationPredicate; object: string }> = [];
    const singleWordCauses: Relation[] = [];
    for (const e of batch.edges) {
      if (e.kind === 'causes' && !e.source.includes(' ') && !e.target.includes(' ')) {
        singleWordCauses.push({
          subject: e.source,
          predicate: 'causes',
          object: e.target,
          source: `conversation: ${e.sentence}`,
          origin: 'conversation',
          sourceClasses: ['conversation']
        });
        syncedEdges.push({ subject: e.source, predicate: 'causes', object: e.target });
      }
    }
    if (singleWordCauses.length > 0) {
      this.applyRelations(singleWordCauses, { allowUnknownSubjects: true, multiValued: true });
      for (const se of syncedEdges) {
        this.addEdgeSource(se.subject, se.predicate, se.object, 'conversation');
      }
    }
    if (trace !== null) this.maybePersist();
    return { traceId: trace?.id ?? null, edges: syncedEdges };
  }

  /** Store a verified acyclic comparative/spatial/temporal partial-order batch (`kind: 'taught-order'`). */
  teachOrderBatch(batch: TaughtOrderBatch): string | null {
    for (const edge of batch.edges) {
      for (const word of tokenizeText(`${edge.greater} ${edge.lesser}`)) {
        if (!isContentWord(word)) continue;
        if (!this.knowsWord(word)) this.growVocabulary([word]);
        const st = this.states.get(word);
        if (st !== undefined && st.traceId === null) this.teach(word);
      }
    }
    this.session.settleField();
    this.session.observeText(batch.sentence);
    this.session.observer.tick(0.02);
    const trace = this.session.storeMemory(batch.sentence, {
      metadata: {
        kind: 'taught-order',
        edges: batch.edges.map((e) => ({ ...e }))
      }
    });
    if (trace !== null) this.maybePersist();
    return trace?.id ?? null;
  }

  /** Record an observed quantity sighting in memory (`observedBounds` requires >= 3 sightings). */
  recordSeenQuantity(what: string, value: number, unitName: string, sentence?: string): string | null {
    const unit = unitFor(unitName);
    if (unit === null || !Number.isFinite(value)) return null;
    const content = sentence ?? `Observed ${what}: ${value} ${unit.name}.`;
    this.session.settleField();
    this.session.observeText(content);
    this.session.observer.tick(0.02);
    const trace = this.session.storeMemory(content, {
      metadata: {
        kind: 'seen-quantity',
        what: what.trim().toLowerCase(),
        value,
        unit: unit.name
      }
    });
    if (trace !== null) this.maybePersist();
    return trace?.id ?? null;
  }

  /** Store an explicitly taught unit-equivalence factor (`1 fromUnit = factor toUnit`). */
  teachUnitScale(fromUnit: string, toUnit: string, factor: Rational, sentence?: string): string | null {
    const from = unitFor(fromUnit);
    const to = unitFor(toUnit);
    if (from === null || to === null || factor.numerator <= 0 || factor.denominator <= 0) return null;
    const content = sentence ?? `1 ${from.name} is ${factor.numerator / factor.denominator} ${to.name}.`;
    this.session.settleField();
    this.session.observeText(content);
    this.session.observer.tick(0.02);
    const trace = this.session.storeMemory(content, {
      metadata: {
        kind: 'taught-unit-scale',
        fromUnit: from.name,
        toUnit: to.name,
        numerator: factor.numerator,
        denominator: factor.denominator
      }
    });
    if (trace !== null) this.maybePersist();
    return trace?.id ?? null;
  }

  /** Apply a conversational world-feedback verdict ('correct' | 'wrong') to
   *  the immediately preceding answer's provenance (TASKS #45–46). */
  private applyWorldFeedbackToPrior(verdict: 'correct' | 'wrong', evidenceText: string): boolean {
    const prior = this.lastSpokenAnswer;
    const pendingGuess = this.lastPendingGuess;
    this.lastPendingGuess = null;
    if (prior === null && pendingGuess === null) return false;

    if (pendingGuess !== null) {
      if (verdict === 'correct') {
        if (!this.knowsWord(pendingGuess.subject)) {
          this.growVocabulary([pendingGuess.subject]);
          this.teach(pendingGuess.subject);
        }
        const promoted: Relation = {
          subject: pendingGuess.subject,
          predicate: pendingGuess.predicate,
          object: pendingGuess.object,
          source: `world-feedback: ${evidenceText}`,
          origin: 'conversation',
          sourceClasses: ['conversation', 'world-feedback']
        };
        this.applyRelations([promoted], { allowUnknownSubjects: true, multiValued: true });
        this.addEdgeSource(pendingGuess.subject, pendingGuess.predicate, pendingGuess.object, 'world-feedback');
        this.promoteHypothesisIfCorroborated(pendingGuess.subject, pendingGuess.predicate, pendingGuess.object);
      } else {
        this.storeNegation(pendingGuess.subject, pendingGuess.predicate, pendingGuess.object, evidenceText, 'taught');
      }
    }

    if (prior === null) return true;
    this.recordAnswerGrade(prior.utterance, prior.answer.mode, verdict, prior.answer.provenance);
    const priorEdges = prior.answer.provenance.edges;
    if (verdict === 'correct') {
      for (const edge of priorEdges) {
        this.bumpEdge(edge.subject, edge.predicate, edge.object, +0.5);
        this.addEdgeSource(edge.subject, edge.predicate, edge.object, 'world-feedback');
        this.promoteHypothesisIfCorroborated(edge.subject, edge.predicate, edge.object);
      }
    } else if (priorEdges.length >= 2) {
      const blameWeights = computeKronSurgicalBlameWeights(
        priorEdges,
        this.relations(),
        deniedFromNegations(this.negations)
      );
      for (let i = 0; i < priorEdges.length; i += 1) {
        const edge = priorEdges[i];
        this.bumpEdge(edge.subject, edge.predicate, edge.object, -0.45 * blameWeights[i]);
      }
    } else {
      for (const edge of priorEdges) {
        this.bumpEdge(edge.subject, edge.predicate, edge.object, -0.45);
      }
    }
    for (const ruleId of prior.answer.provenance.ruleIds ?? []) {
      const rule = this.ruleStore.get(ruleId);
      if (rule === undefined) continue;
      if (verdict === 'correct') {
        this.ruleStore.addSourceClass(ruleId, 'world-feedback');
        this.reliabilityModel.trustKernel().record(
          JUDGE_CORROBORATION_RULE,
          ruleTrustCriteria(ruleId, rule.origin),
          true,
          1
        );
      } else if (rule.origin !== 'authored') {
        this.ruleStore.adjustStrength(ruleId, -RULE_GRADE_DELTA);
        this.ruleStore.recordDenial({ ruleId, evidence: 'graded-wrong', at: Date.now() });
        this.reliabilityModel.trustKernel().record(
          JUDGE_CORROBORATION_RULE,
          ruleTrustCriteria(ruleId, rule.origin),
          false,
          1
        );
      }
    }
    return true;
  }

  /**
   * D.2 (§5.2 row 1): the coherence-peak settle. Same preamble as the fixed
   * settle (settleField → observeText → one 0.02 tick), then tick SETTLE_DT
   * until d coherence/dt crosses zero (stop at the peak). The search is
   * bounded by SETTLE_PEAK_FUEL — a safety budget, never self-tuned — and a
   * fuel-exhausted search falls back on the fixed-depth behavior (fuel ≥ the
   * fixed depth, so the field is at least as settled as the control, and the
   * bench records the ill-defined peak).
   */
  override exciteAndSettle(utterance: string): void {
    if (this.settleCriterion !== 'peak') {
      super.exciteAndSettle(utterance);
      return;
    }
    this.session.settleField();
    this.session.observeText(utterance);
    this.session.observer.tick(0.02);
    this.settleTelemetry.peakSettles += 1;
    const outcome = settleUntilCoherencePeak((dt) => this.session.observer.tick(dt).metrics.coherence);
    this.settleTelemetry.ticksSpent += outcome.ticks;
    if (!outcome.peaked) {
      this.settleTelemetry.illDefinedPeaks += 1;
    }
  }

  /** Adjust behaviour that is read at the point of use. */
  setTuning(next: Partial<{ forgettingRate: number; reviewThreshold: number }>): void {
    if (typeof next.forgettingRate === 'number' && Number.isFinite(next.forgettingRate)) {
      this.tuning.forgettingRate = Math.max(0.01, next.forgettingRate);
    }
    if (typeof next.reviewThreshold === 'number' && Number.isFinite(next.reviewThreshold)) {
      this.tuning.reviewThreshold = Math.min(0.99, Math.max(0.01, next.reviewThreshold));
    }
  }

  /**
   * F.2 SENSE SPLIT (§7.2): the disambiguating ask for a bare surface word
   * that carries several taught senses. The sense-ambiguity reading
   * (cde.ts `senseCandidatesAmbiguous`) looks at the OVERLAP term of the
   * recalled word traces: when the runner-up sense holds at least half the
   * winner's overlap, two senses are genuinely present and the observer
   * asks which, naming both readings ("Do you mean bank as in a financial
   * institution, or as in sloping land beside a body of water?"); one
   * dominant sense falls through to the normal answer path. The reading is
   * arm-independent — it does not move when the recall blend's weights do
   * (the regime classifier it replaced did; docs/NULL_ARMS.md). Null when
   * the split is off, the utterance has no relational subject, or the
   * subject is not sense-split.
   */
  protected senseDisambiguationAsk(utterance: string): string | null {
    if (!this.senseSplit) return null;
    const form = questionFormOf(utterance);
    if (form === null || form.subject === undefined) return null;
    const readings = this.senseAssignment().readingsOf.get(form.subject);
    if (readings === undefined || readings.length < 2) return null;
    // The §2 instrument reads the MOMENT, not a settled field: excite the
    // bare surface word (the union of its senses' primes) and settle to
    // agreement first — exactly the recallMemories discipline — so the
    // candidate scores are the converged moment's.
    this.exciteAndSettle(form.subject);
    if (!senseCandidatesAmbiguous(this.session.recall(form.subject, 5))) return null;
    const named = readings.map((reading) => reading.reading).join(', or as in ');
    return `Do you mean ${form.subject} as in ${named}?`;
  }

  /**
   * C.3 (§4.3) BRANCHING ENTROPY ALONG CHAIN WALKS — the hedge a chained
   * operator answer earns from its PATH evidence, not its single surfaced
   * edge. The operator layer asserts "Yes" for any path the walk finds
   * (its P8 hedge reads only the DIRECT edge, so a chained claim through a
   * weakened hop can still be spoken flatly). This re-reads the claim's
   * is-a routes: a claim resting on ONE path whose product is below the
   * threshold — or whose single path carries a weakened edge — is rewritten
   * with the corroboration hedge words ("Probably, … — it rests on one
   * source."); multi-path claims keep the operator's assertion. Null when
   * the flag is off (the control), the claim is not path-backed (graded
   * fallback, negation, or direct edge), or the paths do not hedge.
   */
  private hedgeChainedPathAnswer(operator: NonNullable<OperatorResult>): { answer: string } | null {
    if (!this.pathHedging) return null;
    const denied = deniedFromNegations(this.negations);
    const relations = this.relations();
    let evidence: PathEvidence | null = null;
    switch (operator.kind) {
      case 'is-a':
        // The graded holographic fallback already speaks its own hedge.
        if (operator.score !== undefined) return null;
        evidence = pathEvidence(relations, operator.subject, operator.target, denied);
        break;
      case 'has-part':
      case 'capable-of':
      case 'has-property':
      case 'requires':
        // Only the INHERITED (chained) branch is path evidence; a direct
        // edge is the operator layer's own single-edge P8 concern.
        if (operator.via === null || operator.score !== undefined) return null;
        evidence = pathEvidence(relations, operator.subject, operator.via, denied);
        break;
      default:
        return null;
    }
    const word = pathHedgeWord(evidence);
    if (word === '') return null;
    // The claim sentence is the operator's own phrasing minus its
    // assertion prefix — the hedge is presentation, not content.
    const claim = operator.answer
      .replace(/^(?:Yes|Probably), /, '')
      .replace(/^(?:Yes|Probably) — /, '')
      .replace(/\.$/, '');
    if (claim === operator.answer) return null; // not an asserted form — never rewrite a "No".
    const hedged =
      word === 'Probably'
        ? `Probably, ${claim} — it rests on one source.`
        : `I think ${claim} — it rests on one source.`;
    return { answer: hedged };
  }

  constructor(
    session: ObserverSession,
    deck: readonly DeckWord[],
    persistence: PersistenceStore | null = null,
    /**
     * Persist the full record only every Nth teach/grade/respond — batch
     * training otherwise pays O(n) serialization per word (O(n²) overall,
     * which visibly crawls from the halfway point). The UI defaults to 1
     * (persist on every action); the batch CLI uses a coarser cadence and
     * calls persistAll() explicitly at the end.
     */
    persistEvery = 1,
    /**
     * Convergence steps after a perturbation: the field relaxes into the
     * MOMENT (the agreement state) before recall matches against it —
     * thinking is coherence making, and recall reads the converged moment.
     */
    settleSteps = RECALL_SETTLE_STEPS,
    /**
     * Determinism seed for the composition PRNG (P5). When provided, every
     * creative draw (seed pick, next-word roll, frame pick) is reproducible
     * — the same state produces the same sentence. Absent: Math.random.
     */
    compositionSeed?: number,
    /**
     * P12 HELD-OUT GATE: edge keys (subject\u0000predicate\u0000object) hidden
     * from the SYMBOLIC graph only. The loose hologram still binds them, so
     * chain questions recover through the graded layer — the held-out
     * relational-reasoning measurement.
     */
    hiddenRelationKeys?: ReadonlySet<string>,
    /**
     * P-curriculum: difficulty-targeted lesson priority. Enabled by default;
     * `{ enabled: false }` restores the pre-curriculum scheduler (earliest
     * dueAt, deck-order new words) — the honest benchmark control.
     */
    curriculumConfig?: CurriculumConfig,
    /**
     * The session-gap threshold for the episodic memory (default 30 min).
     * Exposed so tests can cross session boundaries deterministically;
     * the app never needs it.
     */
    episodicSessionGapMs?: number,
    /**
     * R4: rewrite-rule induction mode for the drill loop. When true, a
     * memorized drill routes to the rewrite engine's rule synthesis (the
     * A/B arm) instead of DSL compilation. Default false — the shipped
     * behavior is bit-identical.
     */
    rewriteInduction = false,
    /**
     * F.2 SENSE SPLIT (§7.2): with `true`, every word whose relation graph
     * carries is-a parents in unrelated closures gets one sense node per
     * distinct reading (bank#1, bank#2) — definitions, edges, and traces
     * live on the sense, chain walks cannot cross senses, and a bare
     * surface word whose sense recall is not clearly ONE candidate asks
     * which sense instead of answering from the merged graph. DEFAULT OFF:
     * every existing behavior stays bit-identical. An object form may carry
     * `{ assignment }` — a pre-minted assignment the caller has already
     * baked into the session vocabulary (`senseVocabulary`), so the two
     * agree by construction.
     */
    senseSplit: boolean | SenseSplitConfig = false,
    /**
     * D.2 (§5.2 row 1): the settle CRITERION. 'fixed' (default — the
     * control) settles RECALL_SETTLE_STEPS ticks; 'peak' ticks until the
     * coherence peaks (d coherence/dt crosses zero), bounded by the
     * SETTLE_PEAK_FUEL budget with the fixed depth as the fallback. The
     * default is the control until the settle-criterion bench shows the
     * peak is well-defined on real cues (0 fuzz FP, exact recall held).
     * LAST parameter on purpose: every positional call site stays valid.
     */
    settleCriterion: 'fixed' | 'peak' = 'fixed',
    /**
     * C.3 (§4.3): hedge chained answers whose claim rests on ONE weak is-a
     * path — a single route whose product is below the path threshold or
     * whose single edge was weakened speaks hedged ("Probably, … — it rests
     * on one source."), while multi-path claims stay asserted. DEFAULT OFF:
     * every existing behavior stays bit-identical. LAST parameter on
     * purpose: every positional call site stays valid.
     */
    pathHedging = false,
    /**
     * H (Phase H, §9): CONCEPT SYNTHESIS — MDL abstraction. With the flag
     * on, the relations faculty re-derives induced concept nodes over the
     * asserted graph (greedy largest-gain-first biclique-cover search, §9.1)
     * and they enter the HYPOTHESIS tier: answers inherited through a node
     * speak hedged ("I think a finch can fly — it is like the other birds I
     * know"), corroboration promotes, two world denials stop the node from
     * chaining (never deleted), an edge-set match with an existing word is
     * a §9.3 rediscovery-merge, and a node matching no word raises the
     * naming ask. DEFAULT OFF: every existing behavior stays bit-identical.
     * LAST parameter on purpose: every positional call site stays valid.
     */
    conceptSynthesis = false
  ) {
    super();
    this.session = session;
    this.persistence = persistence;
    this.persistEvery = Math.max(1, Math.floor(persistEvery));
    this.settleSteps = Math.max(0, Math.floor(settleSteps));
    this.settleCriterion = settleCriterion === 'peak' ? 'peak' : 'fixed';
    this.pathHedging = pathHedging;
    this.conceptSynthesis = conceptSynthesis;
    this.hiddenRelationKeys = hiddenRelationKeys ?? null;
    this.curriculumConfig = curriculumConfig ?? {};
    this.rewriteInduction = rewriteInduction;
    this.senseSplit = senseSplit === true || (typeof senseSplit === 'object' && senseSplit !== null);
    this.senseAssignmentOverride =
      typeof senseSplit === 'object' && senseSplit !== null && senseSplit.assignment !== undefined
        ? senseSplit.assignment
        : null;
    this.episodic = new EpisodicMemory(episodicSessionGapMs);
    this.compositionRng = compositionSeed !== undefined ? mulberry32(compositionSeed) : Math.random;
    // The operator learner's MDL prior is the FULL frequency deck — token
    // costs are a fixed linguistic prior, not a property of the slice being
    // taught (an expensive rare-word answer can earn its operator in one
    // demonstration; cheap common-word answers need more evidence). Its
    // honesty guard (P6) also consults the relation graph so relation-hole
    // templates ("{slot} is a {p:is-a}") stay grounded by construction.
    this.operatorLearner = new OperatorLearner(
      new TokenCostModel(ACTIVE_DECK.map((entry) => entry.word)),
      () => this.relations(),
      () => deniedFromNegations(this.negations)
    );
    this.knownWords = new Set(deck.map((entry) => entry.word));
    for (const entry of deck) {
      this.states.set(entry.word, {
        word: entry,
        traceId: null,
        taughtAt: null,
        lastAskedAt: null,
        lastGrade: null,
        successes: 0,
        failures: 0,
        strengthHistory: [],
        stability: FSRS_INITIAL_STABILITY,
        difficulty: FSRS_INITIAL_DIFFICULTY,
        dueAt: null,
        lastIntervalDays: null,
        reviewHistory: []
      });
    }
    // P14: mine PAST conversations as corroborating evidence. User statements
    // from persisted transcripts corroborate the deck's relations before the
    // session even starts ("my dog can bark" yesterday is still evidence for
    // dog capable-of bark today). Best-effort: no transcripts -> live turns
    // still mine as they arrive.
    try {
      for (const conversation of loadConversations()) {
        for (const message of conversation.messages) {
          if (message.role !== 'user') continue;
          if (this.persistedConversationTexts.length >= 300) break;
          this.persistedConversationTexts.push(message.text);
        }
      }
    } catch {
      // Transcripts unavailable — live-turn mining still applies.
    }
    if (this.persistedConversationTexts.length > 0) {
      this.noteConversationEvidence(this.persistedConversationTexts.join(' '));
    }
  }

  /**
   * §3.4 (network traces): remember the council's settled agreement in THIS
   * member's memory — a second-order trace, the network observing its own
   * agreement. Content = settled answer + cited edges + contributing member
   * names; metadata kind 'network-agreement' under the exact cue, so the
   * next identical cue recalls the agreement instead of re-resonating.
   * Same storage discipline as every other trace: excite with the cue,
   * then store.
   */
  storeNetworkAgreement(cue: string, content: string, details: Record<string, unknown> = {}): string | null {
    const key = cue.trim().toLowerCase();
    if (key.length === 0 || content.trim().length === 0) return null;
    this.session.settleField();
    this.session.observeText(cue);
    this.session.observer.tick(0.02);
    const trace = this.session.storeMemory(content.trim(), {
      metadata: { kind: 'network-agreement', cue: key, ...details }
    });
    if (trace !== null) this.maybePersist();
    return trace?.id ?? null;
  }

  /**
   * §3.4: recall this member's stored network agreement on the exact
   * utterance (modulo terminal punctuation). Returns the trace content,
   * recall score, and metadata when the stored cue IS the utterance —
   * identity-gated like every other exact-cue recall.
   */
  recallNetworkAgreement(utterance: string): {
    content: string;
    score: number;
    metadata: Readonly<Record<string, unknown>>;
  } | null {
    const cue = utterance.trim().toLowerCase();
    if (cue.length === 0) return null;
    this.exciteAndSettle(utterance);
    const results = this.session.recall(cue, 10);
    for (const result of results) {
      const meta = result.trace.metadata;
      if (meta === undefined || meta.kind !== 'network-agreement' || typeof meta.cue !== 'string') continue;
      const storedCue = meta.cue.trim().toLowerCase().replace(/[?!.]+$/, '');
      if (storedCue === cue.replace(/[?!.]+$/, '')) {
        return { content: result.trace.content, score: result.score, metadata: meta };
      }
    }
    return null;
  }

  /**
   * THE STORE AS THE SOUNDNESS CHECKER SEES IT (teacher/soundness.ts, task
   * 42): read-only views of the relation graph, the confirmed-false store,
   * taught exchanges, definitions and rules — enough to verify that every
   * assertion the observer speaks derives from something it holds.
   */
  soundnessStore(): SoundnessStore {
    return {
      relations: () => this.relations(),
      negations: () => this.negationsList(),
      exchangeResponse: (cue) => {
        const key = cue.trim().toLowerCase();
        for (const traceId of this.conversationTraceIds) {
          const trace = this.traceOf(traceId);
          if (trace?.metadata?.cue === key) return trace.content;
        }
        return null;
      },
      definitionOf: (word) => this.states.get(word.trim().toLowerCase())?.word.definition ?? '',
      knowsWord: (word) => this.knowsWord(word),
      hasTrace: (id) => this.traceOf(id) !== undefined,
      hasRewriteRule: (id) => this.rewriteRuleStore().get(id) !== undefined,
      hasCompiledRule: (concept, drill) => this.compiledRulesView().some((rule) => rule.concept === concept && rule.drill === drill),
      relationalScore: (subject, predicate, object) => this.relationalScore(subject, predicate, object)
    };
  }

  /**
   * The observer's single conversational entry point:
   *   1. memorized exchange (from its conversation memory),
   *   2. deterministic OPERATOR answer (novel questions computed from
   *      memory — what is X, do you know X, how many words, say X),
   *   3. CREATIVE composition (once recall competency unlocks it),
   *   4. ASK — the observer asks about what it does not know (the utterance
   *      is recorded as a gap so the answer, once received, can be
   *      memorized like any other knowledge),
   *   5. honest decline (empty/degenerate input only).
   * References ("it", "that") resolve against the recent working-memory
   * window first; the observer never guesses a referent.
   */
  chatAnswer(utterance: string, callOptions?: { silentPractice?: boolean }): ChatAnswerWithMemory {
    const silentPractice = callOptions?.silentPractice === true;
    // Resolve references against the window BEFORE noting the current turn —
    // otherwise the utterance would be its own referent source ("is it always
    // like that?" -> "alway"). Known words are preferred referents. Clock and
    // date questions use a DUMMY "it" ("what time is it") — never resolved.
    const known = this.knownWords;
    const profileStart = Date.now();
    let profileLast = profileStart;
    const laps: string[] = [];
    const lap = (label: string): void => {
      if (process.env.OBSERVER_PROFILE_CHAT !== '1') return;
      const now = Date.now();
      laps.push(`${label} ${now - profileLast} ms`);
      profileLast = now;
    };
    const isProofMetaQuery = !silentPractice && isProofVerbalizerQuery(utterance);
    const isEpisodicMetaQuery = !silentPractice && isEpisodicRecallQuestion(utterance);
    const resolved =
      silentPractice || isClockOrDateQuestion(utterance) || isProofMetaQuery || isEpisodicMetaQuery
        ? utterance.trim()
        : resolveReferences(utterance, this.workingMemory.all(), (word) => known.has(word));
    if (!silentPractice) {
      this.workingMemory.note('user', utterance);
      this.noteConversationEvidence(resolved);
    }
    // Phase 7C: evaluate conversational episodic recall BEFORE `observeTurn`
    // so asking "have we talked about unicorns before?" never imprints
    // "unicorn" as a prior discussion topic!
    const preEvaluatedEpisodicRecall = isEpisodicMetaQuery
      ? this.episodic.answerEpisodicRecallQuestion(utterance)
      : null;
    // EPISODIC MEMORY: this turn is observed (user facts, topic recurrence,
    // session boundaries) and the facts clearly relevant to it are retrieved
    // — tagged as remembered, gated by topic overlap. The 8-turn working
    // window above is untouched: this is the selective long-term channel.
    const episodicTurn = silentPractice
      ? { sessionStarted: false, stored: [] }
      : this.episodic.observeTurn('user', utterance, Date.now(), {
          isMetaQuery: isEpisodicMetaQuery
        });
    const remembered = silentPractice
      ? []
      : this.episodic.recall(utterance, {
          sessionStarted: episodicTurn.sessionStarted
        });
    const noteObserverReply = (text: string): void => {
      if (!silentPractice) this.workingMemory.note('observer', text);
    };
    const finish = <T extends ChatAnswer>(answer: T, options?: { preservePrior?: boolean }): ChatAnswerWithMemory => {
      if (process.env.OBSERVER_PROFILE_CHAT === '1') {
        lap(`finish(${answer.mode})`);
        console.log(`[chat] "${utterance.slice(0, 40)}" ${Date.now() - profileStart} ms · ${laps.join(' · ')}`);
      }
      // TASKS.md #17: the deviation meter reads the ANSWER — what it said and
      // what backs it — never the branch that returned it.
      const speech = readSpeech(answer);
      if (!silentPractice) {
        this.noteSpeech(speech);
        if (answer.mode !== 'decline' && options?.preservePrior !== true) {
          this.lastSpokenAnswer = { utterance: resolved, answer };
        }
      }
      return {
        ...answer,
        remembered: remembered.length > 0 ? remembered : undefined,
        stored: episodicTurn.stored.length > 0 ? episodicTurn.stored : undefined,
        speech
      };
    };
    // Encounter tracking: deck words the observer HEARS but has no
    // definition for become curiosity fuel.
    if (!silentPractice) {
      let bumpedExposure = false;
      for (const token of tokenizeText(utterance)) {
        const state = this.states.get(token);
        if (state !== undefined && state.word.definition.trim().length === 0) {
          this.encounterCounts.set(token, (this.encounterCounts.get(token) ?? 0) + 1);
          bumpedExposure = true;
        }
        if (isContentWord(token)) {
          this.exposureCounts.set(token, (this.exposureCounts.get(token) ?? 0) + 1);
          bumpedExposure = true;
        }
      }
      if (bumpedExposure) this.exposureEpoch += 1;
    }
    if (resolved.trim().length === 0) {
      this.noteAnswerMode('decline');
      return finish({ mode: 'decline', provenance: EMPTY_PROVENANCE });
    }

    lap('prelude: evidence+episodic');
    // 0. Clock/date are DETERMINISTIC TRUTH — they must beat any memorized
    //    content (a taught "I do not know the time yet." is stale once the
    //    observer can tell time).
    if (isClockOrDateQuestion(resolved)) {
      const clock = clockAnswer(resolved);
      if (clock !== null) {
        this.workingMemory.note('observer', clock.answer);
        this.noteAnswerMode('operator');
        return finish({ mode: 'operator', response: clock.answer, operator: clock, provenance: EMPTY_PROVENANCE });
      }
    }

    // 0.4 PENDING CONFLICT / LABELED-GUESS CONFIRMATION (Phase 16C):
    //     Resolve open epistemic confirmation prompts ("I already have that a
    //     mercury is a poison — is a mercury really a metal?" or "I'd guess ...
    //     — is that right?") on bare "Yes." / "No." BEFORE memorized ESL
    //     dialogue pairs ("Yes." -> "That is a bank...") can hijack the turn!
    const rawFeedback = utterance.trim().toLowerCase().replace(/[.!]+$/, '').trim();
    const isBareYes =
      /^(?:yes|yep|yeah|affirmative|sure|indeed|yes[,\s]+(?:it\s+is|really|please|do|that'?s\s+(?:right|correct)))$/.test(rawFeedback);
    const isBareNo =
      /^(?:no|nope|nah|no[,\s]+(?:it\s+isn'?t|it\s+is\s+not|keep\s+what\s+you\s+had|that'?s\s+(?:wrong|incorrect)))$/.test(rawFeedback);

    if (!silentPractice && this.pendingConflictConfirmation !== null) {
      const pending = this.pendingConflictConfirmation;
      this.pendingConflictConfirmation = null;
      if (isBareYes) {
        const classes = ['conversation', 'world-feedback'] as const;
        const toIngest: Relation[] = [];
        for (const claim of pending.claims) {
          this.retractNegation(claim.subject, claim.predicate, claim.object);
          if (!this.knowsWord(claim.subject)) {
            this.growVocabulary([claim.subject]);
            this.teach(claim.subject);
          } else {
            const st = this.states.get(claim.subject);
            if (st !== undefined && st.traceId === null) this.teach(claim.subject);
          }
          toIngest.push({
            subject: claim.subject,
            predicate: claim.predicate,
            object: claim.object,
            source: `conversation-confirmed: ${pending.utterance}`,
            origin: 'conversation',
            sourceClasses: [...classes]
          });
        }
        this.applyRelations(toIngest, { allowUnknownSubjects: true, multiValued: true });
        for (const claim of pending.claims) {
          for (const cls of classes) this.addEdgeSource(claim.subject, claim.predicate, claim.object, cls);
          this.promoteHypothesisIfCorroborated(claim.subject, claim.predicate, claim.object);
        }
        const summary = pending.claims
          .map((c) => `${article(c.subject)} ${c.subject} ${predicateVerb(c.predicate, c.object)} ${c.object}`)
          .join(', and ');
        const response = `Understood — ${summary}.`;
        noteObserverReply(response);
        this.noteAnswerMode('operator');
        return finish({
          mode: 'operator',
          response,
          operator: { kind: 'compiled-rule', concept: pending.claims[0].subject, drill: 'declarative', answer: response },
          provenance: { traceIds: [], edges: pending.claims, operatorId: 'declarative' }
        });
      }
      if (isBareNo) {
        const response = 'Understood — I will keep what I already had.';
        noteObserverReply(response);
        this.noteAnswerMode('operator');
        return finish({
          mode: 'operator',
          response,
          operator: { kind: 'compiled-rule', concept: 'feedback', drill: 'feedback', answer: response },
          provenance: EMPTY_PROVENANCE
        });
      }
    }

    if (!silentPractice && this.lastPendingGuess !== null && (isBareYes || isBareNo)) {
      this.applyWorldFeedbackToPrior(isBareYes ? 'correct' : 'wrong', utterance.trim());
      const response = isBareYes
        ? 'Thank you — I have confirmed and stored that.'
        : 'Understood — I have noted that is not the case.';
      noteObserverReply(response);
      this.noteAnswerMode('operator');
      return finish({
        mode: 'operator',
        response,
        operator: { kind: 'compiled-rule', concept: 'feedback', drill: 'feedback', answer: response },
        provenance: EMPTY_PROVENANCE
      });
    }

    // 0.5 WORLD-FEEDBACK CONFIRMATIONS & BARE REJECTIONS (TASKS #45–46):
    //     explicit confirmation ("yes, that's right", "correct") or bare
    //     rejection ("that's wrong", "no, that is wrong") grades the prior
    //     turn's provenance, promotes corroborated hypotheses / pending
    //     guesses, or weakens the producing edge/rule.
    if (
      !silentPractice &&
      this.lastSpokenAnswer !== null &&
      /^(?:yes[,\s]+that'?s\s+(?:right|correct)|that'?s\s+(?:right|correct)|that\s+is\s+(?:right|correct)|yes[,\s]+exactly|correct)$/.test(rawFeedback)
    ) {
      this.applyWorldFeedbackToPrior('correct', utterance.trim());
      const response = 'Thank you — I have confirmed that.';
      this.workingMemory.note('observer', response);
      this.noteAnswerMode('operator');
      return finish({
        mode: 'operator',
        response,
        operator: { kind: 'compiled-rule', concept: 'feedback', drill: 'feedback', answer: response },
        provenance: EMPTY_PROVENANCE
      });
    }
    if (
      this.lastSpokenAnswer !== null &&
      /^(?:no[,\s]+that'?s\s+(?:wrong|incorrect)|that'?s\s+(?:wrong|incorrect)|that\s+is\s+(?:wrong|incorrect)|incorrect|wrong)$/.test(rawFeedback)
    ) {
      this.applyWorldFeedbackToPrior('wrong', utterance.trim());
      const response = 'Understood — I have noted that was wrong and weakened what produced it.';
      this.workingMemory.note('observer', response);
      this.noteAnswerMode('operator');
      return finish({
        mode: 'operator',
        response,
        operator: { kind: 'compiled-rule', concept: 'feedback', drill: 'feedback', answer: response },
        provenance: EMPTY_PROVENANCE
      });
    }

    // 1. Memorized exchange first — the observer's strongest, most practiced
    //    knowledge. Two invariants make it authoritative:
    //    a) moment-grounded recall (settle-to-agreement): partial overlaps
    //       fail to form a coherent attractor and score far below exact
    //       matches (fuzz bench: separation 0.35, 0% false positives in a
    //       realistic bank);
    //    b) IDENTITY: a memorized answer requires the question to be the
    //       taught exchange itself — the recall must carry the cue that was
    //       taught. Without this, degenerate tiny banks (a single trace)
    //       would still collapse onto any similar question.
    // A TAUGHT PHRASE BEATS A PRONOUN REWRITE. Anaphora resolution rewrites
    // "it/they/that" against the working-memory topic, which silently
    // corrupts fixed conversational cues ("how is it going" -> "how is
    // <topic> going") and makes the exchange unrecognizable. Measured: 93
    // of 728 taught cues were refused for exactly this reason even though
    // their raw form recalled with score AND margin to spare. So: try the
    // resolved form first (it is what reference-bearing questions need),
    // and fall back to the RAW utterance when the resolved lookup is not
    // authoritative but the raw one is.
    let memorized = this.respond(resolved);
    /** The utterance form the adopted recall was matched against. */
    let memorizedQuery = resolved;
    const resolvedAuthoritative =
      memorized.response !== null &&
      memorized.confidence !== null &&
      memorized.cue !== null &&
      authoritativeRecall(memorized.confidence, memorized.margin ?? 0, resolved, memorized.cue);
    if (!resolvedAuthoritative && resolved !== utterance) {
      const raw = this.respond(utterance);
      if (
        raw.response !== null &&
        raw.confidence !== null &&
        raw.cue !== null &&
        authoritativeRecall(raw.confidence, raw.margin ?? 0, utterance, raw.cue)
      ) {
        memorized = raw;
        memorizedQuery = utterance;
      }
    }
    const gatePassed =
      memorized.response !== null &&
      memorized.confidence !== null &&
      memorized.cue !== null &&
      authoritativeRecall(memorized.confidence, memorized.margin ?? 0, memorizedQuery, memorized.cue);
    if (!gatePassed) {
      // EXACT-IDENTITY FALLBACK (measured at the 20k-word record): the raw
      // respond() gate is a separation test, and near-twin cues plus the
      // word dictionary's own traces can leave the true exchange just
      // outside its band. When the question IS a taught cue exactly (modulo
      // terminal punctuation), the exchange itself is the answer — recall it
      // by identity at the exact-cue floor. Pure read: the field is already
      // excited by respond() above, so no extra excitation pass.
      const exact = this.recallExactExchange(resolved);
      const exactRaw = exact.response === null && resolved !== utterance ? this.recallExactExchange(utterance) : null;
      const chosen = exact.response !== null ? exact : exactRaw;
      if (chosen !== null && chosen.response !== null && chosen.confidence !== null && chosen.cue !== null) {
        this.workingMemory.note('observer', chosen.response);
        this.noteAnswerMode('memorized');
        return finish({
          mode: 'memorized',
          response: chosen.response,
          confidence: chosen.confidence,
          cue: chosen.cue,
          provenance: {
            traceIds: chosen.traceId !== null ? [chosen.traceId] : [],
            edges: []
          }
        });
      }
    }
    const questionKey = resolved.trim().toLowerCase();
    const cueKey = (memorized.cue ?? '').toLowerCase();
    const cueMatches = matchesCue(questionKey, cueKey);
    if (
      memorized.response !== null &&
      memorized.confidence !== null &&
      memorized.cue !== null &&
      authoritativeRecall(memorized.confidence, memorized.margin ?? 0, memorizedQuery, memorized.cue)
    ) {
      this.workingMemory.note('observer', memorized.response);
      this.noteAnswerMode('memorized');
      return finish({
        mode: 'memorized',
        response: memorized.response,
        confidence: memorized.confidence,
        cue: memorized.cue,
        provenance: {
          traceIds: memorized.traceId !== null ? [memorized.traceId] : [],
          edges: []
        }
      });
    }

    // 1.25 CONVERSATIONAL EPISODIC CRT RECALL (Phase 7C): answers
    //      "have we talked about <X> before?" and "how many turns ago did we
    //      discuss <X>?" from structured episodic facts + the 6-prime CRT ring.
    if (preEvaluatedEpisodicRecall !== null) {
      this.workingMemory.note('observer', preEvaluatedEpisodicRecall.answer);
      this.noteAnswerMode('operator');
      return finish(
        {
          mode: 'operator',
          response: preEvaluatedEpisodicRecall.answer,
          operator: {
            kind: 'introspection',
            subject: preEvaluatedEpisodicRecall.topic,
            answer: preEvaluatedEpisodicRecall.answer
          },
          provenance: {
            traceIds: [],
            edges: [],
            operatorId: 'episodic-crt'
          }
        },
        { preservePrior: true }
      );
    }

    // 1.2 CHALKBOARD PROOF & PROVENANCE VERBALIZER (Phase 6B): deterministic
    //     verbalization of the immediately preceding derivation / relation
    //     provenance / conjecture falsifier, or inspection of active rules.
    //     Preserves `lastSpokenAnswer` so follow-up world feedback still
    //     credits the substantive claim rather than the explanation turn.
    if (isProofMetaQuery) {
      const verbalized = evaluateProofVerbalizer(utterance, {
        prior: this.lastSpokenAnswer,
        ruleStore: this.ruleStore,
        compiledRules: this.compiledRules,
        relations: this.relations(),
        negations: this.negationsList(),
        denied: deniedFromNegations(this.negations)
      });
      if (verbalized !== null) {
        this.workingMemory.note('observer', verbalized.response);
        if (verbalized.abstained) {
          this.noteAnswerMode('ask');
          return finish(
            {
              mode: 'ask',
              response: verbalized.response,
              provenance: EMPTY_PROVENANCE
            },
            { preservePrior: true }
          );
        }
        this.noteAnswerMode('operator');
        return finish(
          {
            mode: 'operator',
            response: verbalized.response,
            operator: {
              kind: 'introspection',
              subject: verbalized.subject,
              answer: verbalized.response
            },
            provenance: verbalized.provenance
          },
          { preservePrior: true }
        );
      }
    }

    // 1.5 NEGATION STATEMENTS (P8): "golf is not a bird" TEACHES a
    //     confirmed-false claim — explicit falsehood is evidence, and the
    //     exchange is memorized like any teaching. Only an explicit
    //     declarative negative reaches this step; questions fall through.
    //     GUARD (ANALYSIS.md §6 #12): the subject must be a word the observer
    //     KNOWS and the object a content word. Without it, idioms and
    //     pronoun-rewritten turns became taught falsehoods — "this is not a
    //     test" stored (this, is-a, test); "it is not a problem" after a turn
    //     about birds stored (bird, is-a, problem) via reference resolution.
    //     A negation about an unknown subject is not evidence about the
    //     world the observer holds; it falls through to the layers below
    //     (which ask about the unknown word, as they should). A taught
    //     falsehood outranks extraction (§3.5), so it must name its subject
    //     EXPLICITLY: the raw utterance has to parse to the same statement —
    //     a pronoun the reference resolver rewrote is not a teaching.
    const negationCandidate = parseNegationStatement(resolved);
    const rawNegation = negationCandidate !== null ? parseNegationStatement(utterance.trim()) : null;
    const negSubject =
      negationCandidate !== null
        ? resolveWord(negationCandidate.subject, known) ??
          (negationCandidate.subject.split(/\s+/).every((token) => known.has(token))
            ? negationCandidate.subject
            : null)
        : null;
    const negObject =
      negationCandidate !== null
        ? resolveWord(negationCandidate.object, known) ??
          (negationCandidate.object.length > 0 && isContentWord(negationCandidate.object)
            ? negationCandidate.object
            : null)
        : null;
    const negationStatement =
      negationCandidate !== null &&
      rawNegation !== null &&
      rawNegation.subject === negationCandidate.subject &&
      negSubject !== null &&
      !NEGATION_NON_SUBJECTS.has(negSubject) &&
      negObject !== null
        ? { ...negationCandidate, subject: negSubject, object: negObject }
        : null;
    if (negationStatement !== null) {
      const { subject, predicate, object, wasCorrection } = negationStatement;
      if (wasCorrection) {
        this.applyWorldFeedbackToPrior('wrong', utterance.trim());
      }
      this.storeNegation(subject, predicate, object, resolved, 'taught');
      const response =
        predicate === 'has-part'
          ? `Understood — ${article(subject)} ${subject} does not have ${article(object)} ${object}.`
          : predicate === 'made-of'
            ? `Understood — ${subject} is not made of ${object}.`
            : predicate === 'capable-of'
              ? `Understood — ${article(subject)} ${subject} cannot ${object}.`
              : `Understood — ${subject} is not ${article(object)} ${object}.`;
      this.teachResponse({ cue: resolved, response });
      this.workingMemory.note('observer', response);
      this.noteAnswerMode('operator');
      return finish({
        mode: 'operator',
        response,
        operator: { kind: 'compiled-rule', concept: subject, drill: 'negation', answer: response },
        provenance: { traceIds: [], edges: [{ subject, predicate, object }], operatorId: 'negation' }
      });
    }

    // 1.52 DIRECT QUANTITATIVE PART-COUNT QUERIES & LIVE EXAMPLE-TO-RULE SYNTHESIS (Phase 16B/C):
    const partCountQuery = parsePartCountQuestion(resolved);
    if (partCountQuery !== null) {
      const found = resolvePartCount(
        partCountQuery.subject,
        partCountQuery.part,
        this.session.observer.getMemoryBank().all(),
        this.relations(),
        this.negations,
        deniedFromNegations(this.negations)
      );
      if (found !== null) {
        const pluralOrSing = pluralizePartNoun(found.part, found.count);
        const viaNote = found.via !== null ? ` (via ${found.via})` : '';
        const response = `I think ${article(found.subject)} ${found.subject} has ${found.count} ${pluralOrSing}${viaNote}.`;
        noteObserverReply(response);
        this.noteAnswerMode('operator');
        return finish({
          mode: 'operator',
          response,
          operator: { kind: 'compiled-rule', concept: found.subject, drill: 'taught-part-count', answer: response },
          provenance: {
            traceIds: found.traceId !== null ? [found.traceId] : [],
            edges: found.edges,
            operatorId: 'taught-part-count'
          }
        });
      }
      const pluralPart = pluralizePartNoun(partCountQuery.part, 2);
      const askResp = `I do not know how many ${pluralPart} ${article(partCountQuery.subject)} ${partCountQuery.subject} has yet. Could you teach me?`;
      if (!silentPractice) this.recordGap(utterance);
      noteObserverReply(askResp);
      this.noteAnswerMode('ask');
      return finish({ mode: 'ask', response: askResp, provenance: EMPTY_PROVENANCE });
    }

    // 1.53 ORDERED MULTI-STEP PROCEDURAL QUERIES & HOLONOMY PRECEDENCE VERIFICATION (Phase 17B):
    if (!silentPractice) {
      const bankTraces = this.session.observer.getMemoryBank().all();
      const holonomyPort = this.getExtensionSuite().sequenceHolonomy;
      const vocabLookup = (w: string) => this.grownWords.get(w);
      const procAnswer =
        evaluateProceduralQuery(resolved, bankTraces, holonomyPort, vocabLookup) ??
        (resolved !== utterance ? evaluateProceduralQuery(utterance, bankTraces, holonomyPort, vocabLookup) : null);
      if (procAnswer !== null) {
        noteObserverReply(procAnswer.response);
        if (procAnswer.abstained) {
          this.noteAnswerMode('ask');
          return finish({ mode: 'ask', response: procAnswer.response, provenance: EMPTY_PROVENANCE });
        }
        this.noteAnswerMode('operator');
        return finish({
          mode: 'operator',
          response: procAnswer.response,
          operator: {
            kind: 'compiled-rule',
            concept: procAnswer.concept,
            drill: 'taught-procedure',
            answer: procAnswer.response
          },
          provenance: {
            traceIds: [...procAnswer.traceIds],
            edges: [],
            operatorId: 'taught-procedure'
          }
        });
      }

      // 1.54 PEARLIAN `do`-CALCULUS CAUSAL & COUNTERFACTUAL INTERVENTION QUERIES (Phase 18B):
      // Pass a lazy `() => this.relations()` thunk so non-causal queries (math, memory, greetings)
      // never pay a relation-cache rebuild on cycles where CurriculumFeeder invalidated the cache.
      const lazyRels = () => this.relations();
      const causalAnswer =
        evaluateCausalQuery(resolved, bankTraces, lazyRels, this.negations) ??
        (resolved !== utterance ? evaluateCausalQuery(utterance, bankTraces, lazyRels, this.negations) : null);
      if (causalAnswer !== null) {
        noteObserverReply(causalAnswer.response);
        if (causalAnswer.abstained) {
          this.noteAnswerMode('ask');
          return finish({ mode: 'ask', response: causalAnswer.response, provenance: EMPTY_PROVENANCE });
        }
        this.noteAnswerMode('operator');
        return finish({
          mode: 'operator',
          response: causalAnswer.response,
          operator: {
            kind: 'compiled-rule',
            concept: causalAnswer.concept,
            drill: 'taught-causal',
            answer: causalAnswer.response
          },
          provenance: {
            traceIds: [...causalAnswer.traceIds],
            edges: [...causalAnswer.citedGraphEdges],
            operatorId: 'taught-causal'
          }
        });
      }

      // 1.55 STRICT POSET COMPARATIVE, SPATIAL & TEMPORAL QUERIES (Phase 19B):
      const compAnswer =
        evaluateComparativeQuery(resolved, bankTraces) ??
        (resolved !== utterance ? evaluateComparativeQuery(utterance, bankTraces) : null);
      if (compAnswer !== null) {
        noteObserverReply(compAnswer.response);
        if (compAnswer.abstained) {
          this.noteAnswerMode('ask');
          return finish({ mode: 'ask', response: compAnswer.response, provenance: EMPTY_PROVENANCE });
        }
        this.noteAnswerMode('operator');
        if (compAnswer.inlineHypothetical === true) {
          return finish({
            mode: 'operator',
            response: compAnswer.response,
            operator: {
              kind: 'learned',
              patternId: 'inline-poset-deduction',
              slot: compAnswer.concept,
              answer: compAnswer.response
            },
            provenance: { traceIds: [], edges: [], operatorId: 'inline-poset-deduction' }
          });
        }
        return finish({
          mode: 'operator',
          response: compAnswer.response,
          operator: {
            kind: 'compiled-rule',
            concept: compAnswer.concept,
            drill: 'taught-order',
            answer: compAnswer.response
          },
          provenance: {
            traceIds: [...compAnswer.traceIds],
            edges: [],
            operatorId: 'taught-order'
          }
        });
      }
    }

    if (!silentPractice && !/\?\s*$/.test(utterance.trim())) {
      const fnExamples = parseConversationalRuleExamples(utterance);
      if (fnExamples.length > 0) {
        const synth = ingestExamplesAndSynthesize(this.ruleStore, this.conversationalRuleExamples, fnExamples);
        if (synth !== null) {
          if (synth.adopted) {
            this.registerLearnedRules(synth.rules);
            if (synth.drillSlot !== null) this.forgetPendingRuleQuestion(synth.drillSlot);
            noteObserverReply(synth.response);
            this.noteAnswerMode('operator');
            return finish({
              mode: 'operator',
              response: synth.response,
              operator: { kind: 'compiled-rule', concept: synth.displayName, drill: 'induced-rule', answer: synth.response },
              provenance: {
                traceIds: [],
                edges: [],
                operatorId: 'induced-rule',
                ruleIds: synth.rules.map((r) => r.id)
              }
            });
          }
          noteObserverReply(synth.response);
          this.noteAnswerMode('ask');
          return finish({ mode: 'ask', response: synth.response, provenance: EMPTY_PROVENANCE });
        }
      }
    }

    // 1.58 SCIENCE & PART-COUNT DECLARATIVES (TASK #103 & Phase 16B): "<quantity> is measured in <unit>",
    //      magnitude-range curriculum statements, explicit unit-equivalence teachings,
    //      and quantitative part cardinalities ("An elephant has 4 legs.") enter the
    //      observer's own graph / memory bank with provenance.
    if (
      !silentPractice &&
      !/\?\s*$/.test(utterance.trim()) &&
      questionFormOf(resolved) === null &&
      meaningCueOf(resolved) === null &&
      this.applyCompiledRule(resolved) === null &&
      this.applyRewriteRules(resolved) === null
    ) {
      const measuredIn = parseMeasuredInSentence(utterance);
      if (measuredIn !== null && !NEGATION_NON_SUBJECTS.has(measuredIn.subject)) {
        for (const word of [measuredIn.subject, measuredIn.unitName]) {
          if (!this.knowsWord(word)) {
            this.growVocabulary([word]);
          }
          const st = this.states.get(word);
          if (st !== undefined && st.traceId === null) this.teach(word);
        }
        const edge: Relation = {
          subject: measuredIn.subject,
          predicate: 'measured-in',
          object: measuredIn.unitName,
          source: `conversation: ${utterance.trim()}`,
          origin: 'conversation',
          sourceClasses: ['conversation']
        };
        this.applyRelations([edge], { allowUnknownSubjects: true, multiValued: true });
        this.addEdgeSource(measuredIn.subject, 'measured-in', measuredIn.unitName, 'conversation');
        const response = `I think I understand — ${measuredIn.subject} is measured in ${measuredIn.unitName}.`;
        this.workingMemory.note('observer', response);
        this.noteAnswerMode('operator');
        return finish({
          mode: 'operator',
          response,
          operator: { kind: 'compiled-rule', concept: measuredIn.subject, drill: 'declarative', answer: response },
          provenance: {
            traceIds: [],
            edges: [{ subject: measuredIn.subject, predicate: 'measured-in', object: measuredIn.unitName }],
            operatorId: 'declarative'
          }
        });
      }

      const taughtMag = parseTaughtMagnitudeSentence(utterance);
      if (taughtMag !== null) {
        const traceId = this.teachMagnitude(taughtMag);
        if (traceId !== null) {
          const response = `I think I understand — ${taughtMag.what} ranges from ${taughtMag.low} to ${taughtMag.high} ${taughtMag.unit}${taughtMag.high === 1 ? '' : 's'}.`;
          this.workingMemory.note('observer', response);
          this.noteAnswerMode('operator');
          return finish({
            mode: 'operator',
            response,
            operator: { kind: 'compiled-rule', concept: taughtMag.what, drill: 'taught-magnitude', answer: response },
            provenance: { traceIds: [traceId], edges: [], operatorId: 'taught-magnitude' }
          });
        }
      }

      const unitScale = parseUnitScaleSentence(utterance);
      if (unitScale !== null) {
        const traceId = this.teachUnitScale(unitScale.fromUnit, unitScale.toUnit, unitScale.factor, utterance.trim());
        if (traceId !== null) {
          const numeric = unitScale.factor.numerator / unitScale.factor.denominator;
          const response = `I think I understand — 1 ${unitScale.fromUnit} is ${numeric} ${unitScale.toUnit}${numeric === 1 ? '' : 's'}.`;
          noteObserverReply(response);
          this.noteAnswerMode('operator');
          return finish({
            mode: 'operator',
            response,
            operator: { kind: 'compiled-rule', concept: unitScale.fromUnit, drill: 'unit-scale', answer: response },
            provenance: { traceIds: [traceId], edges: [], operatorId: 'unit-scale' }
          });
        }
      }

      const partCount = parseTaughtPartCountSentence(utterance);
      if (partCount !== null && !NEGATION_NON_SUBJECTS.has(partCount.subject)) {
        const stored = this.teachPartCount(partCount);
        if (stored.traceId !== null) {
          const pluralOrSing = pluralizePartNoun(partCount.part, partCount.count);
          const response = `I think I understand — ${article(partCount.subject)} ${partCount.subject} has ${partCount.count} ${pluralOrSing}.`;
          noteObserverReply(response);
          this.noteAnswerMode('operator');
          return finish({
            mode: 'operator',
            response,
            operator: { kind: 'compiled-rule', concept: partCount.subject, drill: 'taught-part-count', answer: response },
            provenance: { traceIds: [stored.traceId], edges: stored.edges, operatorId: 'taught-part-count' }
          });
        }
      }

      const taughtProc = parseTaughtProcedureSentence(utterance);
      if (taughtProc !== null) {
        const traceId = this.teachProcedure(taughtProc);
        if (traceId !== null) {
          const formattedSteps = taughtProc.steps.map((s, i) => `(${i + 1}) ${s}`).join(' -> ');
          const response = `I think I understand the ${taughtProc.steps.length}-step procedure to ${taughtProc.goal}: ${formattedSteps}.`;
          noteObserverReply(response);
          this.noteAnswerMode('operator');
          return finish({
            mode: 'operator',
            response,
            operator: { kind: 'compiled-rule', concept: taughtProc.goal, drill: 'taught-procedure', answer: response },
            provenance: { traceIds: [traceId], edges: [], operatorId: 'taught-procedure' }
          });
        }
      }

      const causalBatch = parseTaughtCausalBatch(utterance);
      if (
        causalBatch !== null &&
        (causalBatch.edges.length >= 2 ||
          causalBatch.edges.some((e) => e.kind === 'prevents' || e.source.includes(' ') || e.target.includes(' ')))
      ) {
        const stored = this.teachCausalBatch(causalBatch);
        if (stored.traceId !== null) {
          const summary = causalBatch.edges
            .map((e) => (e.kind === 'prevents' ? `${e.source} prevents ${e.target}` : `${e.source} -> ${e.target}`))
            .join('; ');
          const response = `I think I understand the causal model (${causalBatch.edges.length} link${causalBatch.edges.length === 1 ? '' : 's'}): ${summary}.`;
          noteObserverReply(response);
          this.noteAnswerMode('operator');
          return finish({
            mode: 'operator',
            response,
            operator: { kind: 'compiled-rule', concept: causalBatch.edges[0].source, drill: 'taught-causal', answer: response },
            provenance: { traceIds: [stored.traceId], edges: stored.edges, operatorId: 'taught-causal' }
          });
        }
      }

      const orderBatch = parseTaughtOrderBatch(utterance);
      if (orderBatch !== null) {
        const cycleConflict = detectOrderCycleConflict(orderBatch, this.session.observer.getMemoryBank().all());
        if (cycleConflict !== null) {
          noteObserverReply(cycleConflict.conflictMessage);
          this.noteAnswerMode('ask');
          return finish({
            mode: 'ask',
            response: cycleConflict.conflictMessage,
            provenance: EMPTY_PROVENANCE
          });
        }
        const traceId = this.teachOrderBatch(orderBatch);
        if (traceId !== null) {
          const summary = orderBatch.edges
            .map((e) => `${e.greater} > ${e.lesser} (${e.axisId})`)
            .join('; ');
          const response = `I think I understand the comparative order (${orderBatch.edges.length} relation${orderBatch.edges.length === 1 ? '' : 's'}): ${summary}.`;
          noteObserverReply(response);
          this.noteAnswerMode('operator');
          return finish({
            mode: 'operator',
            response,
            operator: { kind: 'compiled-rule', concept: orderBatch.edges[0].greater, drill: 'taught-order', answer: response },
            provenance: { traceIds: [traceId], edges: [], operatorId: 'taught-order' }
          });
        }
      }
    }

    // 1.6 CONVERSATIONAL DECLARATIVES (TASKS #44–45 & #48 / Shape 5):
    //     a positive declarative typed directly at the observer ("a zebu is a
    //     cow", "actually, a whale is a mammal") goes through the precision
    //     claim reader (`readSentence` with `allowUnknownSubject`), checks for
    //     contradictions against existing `is-a` kinds or stored negations
    //     (asking to verify rather than silently overwriting), grows
    //     vocabulary for a novel single-word subject whose object is known,
    //     and acknowledges what was stored with its corroboration hedge.
    if (
      !/\?\s*$/.test(utterance.trim()) &&
      !/\d/.test(resolved) &&
      questionFormOf(resolved) === null &&
      meaningCueOf(resolved) === null &&
      this.applyCompiledRule(resolved) === null &&
      this.applyRewriteRules(resolved) === null
    ) {
      const correctionLead = /^(?:(?:no|nope|actually|wrong|incorrect|that'?s\s+wrong|that\s+is\s+wrong)[,:\s—-]+)+/i;
      const rawStripped = utterance.trim().replace(correctionLead, '').trim();
      const resolvedStripped = resolved.trim().replace(correctionLead, '').trim();
      const wasCorrection = rawStripped.length < utterance.trim().length;
      const turnEntities = entitiesIn(utterance);
      const parsedClaims = readSentence(resolvedStripped, known, null, turnEntities, { allowUnknownSubject: true }).filter(
        (claim) => !claim.negated && known.has(claim.object) && !NEGATION_NON_SUBJECTS.has(claim.subject)
      );
      const rawClaims =
        parsedClaims.length > 0
          ? readSentence(rawStripped, known, null, turnEntities, { allowUnknownSubject: true }).filter((claim) => !claim.negated)
          : [];
      const subjectExplicit =
        parsedClaims.length > 0 &&
        rawClaims.length > 0 &&
        rawClaims[0].subject === parsedClaims[0].subject;

      if (subjectExplicit) {
        const currentRelations = this.relations();
        const deniedSet = deniedFromNegations(this.negations);

        // Contradiction check BEFORE storing (Shape 5): never silently
        // swallow a contradicting kind or a previously denied claim unless
        // the speaker explicitly phrased it as a correction ("actually, ...").
        if (!wasCorrection) {
          for (const claim of parsedClaims) {
            if (this.negationOf(claim.subject, claim.predicate, claim.object) !== null) {
              this.pendingConflictConfirmation = {
                claims: parsedClaims.map((c) => ({ subject: c.subject, predicate: c.predicate, object: c.object })),
                utterance: utterance.trim()
              };
              const conflictAsk = `I was told earlier that ${claim.subject} does not — is ${article(claim.subject)} ${claim.subject} really ${claim.object}?`;
              this.storeBelief(
                claim.subject,
                `I have conflicting claims about whether ${claim.subject} ${predicateVerb(claim.predicate, claim.object)} ${claim.object}.`,
                'relation-conflict',
                { predicate: claim.predicate, object: claim.object },
                true
              );
              noteObserverReply(conflictAsk);
              this.noteAnswerMode('ask');
              return finish({ mode: 'ask', response: conflictAsk, provenance: EMPTY_PROVENANCE });
            }
            if (claim.predicate === 'is-a') {
              const existingParents = currentRelations
                .filter((r) => r.subject === claim.subject && r.predicate === 'is-a' && !deniedSet(r.subject, 'is-a', r.object))
                .map((r) => r.object);
              const conflictingParent = existingParents.find(
                (parent) =>
                  parent !== claim.object &&
                  !isATypeOf(currentRelations, parent, claim.object, deniedSet) &&
                  !isATypeOf(currentRelations, claim.object, parent, deniedSet)
              );
              if (conflictingParent !== undefined) {
                this.pendingConflictConfirmation = {
                  claims: parsedClaims.map((c) => ({ subject: c.subject, predicate: c.predicate, object: c.object })),
                  utterance: utterance.trim()
                };
                this.storeBelief(
                  claim.subject,
                  `I was told ${claim.subject} is ${article(conflictingParent)} ${conflictingParent}, and now ${article(claim.object)} ${claim.object} — I should verify which is true.`,
                  'relation-conflict',
                  { predicate: 'is-a', regexObject: conflictingParent, llmObject: claim.object },
                  true
                );
                const conflictAsk = `I already have that ${article(claim.subject)} ${claim.subject} is ${article(conflictingParent)} ${conflictingParent} — is ${article(claim.subject)} ${claim.subject} really ${article(claim.object)} ${claim.object}?`;
                noteObserverReply(conflictAsk);
                this.noteAnswerMode('ask');
                return finish({ mode: 'ask', response: conflictAsk, provenance: EMPTY_PROVENANCE });
              }
            }
          }
        }

        if (wasCorrection) {
          this.applyWorldFeedbackToPrior('wrong', utterance.trim());
        }

        const classes = wasCorrection ? (['conversation', 'world-feedback'] as const) : (['conversation'] as const);
        const toIngest: Relation[] = [];
        for (const claim of parsedClaims) {
          if (wasCorrection) {
            this.retractNegation(claim.subject, claim.predicate, claim.object);
          }
          if (!this.knowsWord(claim.subject)) {
            this.growVocabulary([claim.subject]);
            this.teach(claim.subject);
          } else {
            const st = this.states.get(claim.subject);
            if (st !== undefined && st.traceId === null) this.teach(claim.subject);
          }
          toIngest.push({
            subject: claim.subject,
            predicate: claim.predicate,
            object: claim.object,
            source: `conversation: ${utterance.trim()}`,
            origin: 'conversation',
            sourceClasses: [...classes]
          });
        }
        this.applyRelations(toIngest, { allowUnknownSubjects: true, multiValued: true });
        for (const claim of parsedClaims) {
          for (const cls of classes) {
            this.addEdgeSource(claim.subject, claim.predicate, claim.object, cls);
          }
          this.promoteHypothesisIfCorroborated(claim.subject, claim.predicate, claim.object);
        }

        const refreshed = this.relations();
        const cited = parsedClaims.map((c) => ({ subject: c.subject, predicate: c.predicate, object: c.object }));
        const allCorroborated = cited.every((c) => {
          const match = refreshed.find((r) => r.subject === c.subject && r.predicate === c.predicate && r.object === c.object);
          return match !== undefined && distinctClasses(match.sourceClasses ?? []).length >= 2;
        });
        const summary = parsedClaims
          .map((c) => `${article(c.subject)} ${c.subject} ${predicateVerb(c.predicate, c.object)} ${c.object}`)
          .join(', and ');
        const response = allCorroborated ? `Understood — ${summary}.` : `I think I understand — ${summary}.`;
        this.workingMemory.note('observer', response);
        this.noteAnswerMode('operator');
        return finish({
          mode: 'operator',
          response,
          operator: { kind: 'compiled-rule', concept: parsedClaims[0].subject, drill: 'declarative', answer: response },
          provenance: { traceIds: [], edges: cited, operatorId: 'declarative' }
        });
      }
    }

    // 1.65 SINGLE-WORD UN-ARTICLED CAUSAL TEACHING FALLBACK ("Rain causes flooding."):
    if (!silentPractice && !/\?\s*$/.test(utterance.trim())) {
      const singleCausal = parseTaughtCausalBatch(utterance);
      if (singleCausal !== null) {
        const stored = this.teachCausalBatch(singleCausal);
        if (stored.traceId !== null) {
          const e0 = singleCausal.edges[0];
          const summary = e0.kind === 'prevents' ? `${e0.source} prevents ${e0.target}` : `${e0.source} causes ${e0.target}`;
          const response = `I think I understand — ${summary}.`;
          noteObserverReply(response);
          this.noteAnswerMode('operator');
          return finish({
            mode: 'operator',
            response,
            operator: { kind: 'compiled-rule', concept: e0.source, drill: 'taught-causal', answer: response },
            provenance: { traceIds: [stored.traceId], edges: stored.edges, operatorId: 'taught-causal' }
          });
        }
      }
    }

    // 1.74 CONTEXTUAL POLYSEMY DISAMBIGUATION (Phase 17C): when the user provides
    //      an explicit context frame ("In finance, what is a bank?", "Near a river,
    //      what is a bank?"), `CandidateDisambiguatorPort` splits competing senses
    //      by context support while keeping bare context-free queries untouched.
    //      Check `parseContextualPolysemyQuery` first so non-context queries never
    //      force a `this.relations()` rebuild on cycles where the cache was dirtied.
    if (!silentPractice && parseContextualPolysemyQuery(resolved) !== null) {
      const activeRels = this.relations();
      const unsplitRels = this.senseSplit ? this.unsplitRelations() : activeRels;
      const polysemy = resolveContextualPolysemy(resolved, {
        unsplitRelations: unsplitRels,
        activeRelations: activeRels,
        senseSplit: this.senseSplit,
        senseAssignment: this.senseSplit ? this.senseAssignment() : null,
        denied: deniedFromNegations(this.negations),
        disambiguator: this.getExtensionSuite().disambiguator,
        definitionOf: (w) => this.states.get(w)?.word.definition ?? ''
      });
      if (polysemy !== null) {
        noteObserverReply(polysemy.response);
        if (polysemy.kind === 'ask') {
          this.noteAnswerMode('ask');
          return finish({ mode: 'ask', response: polysemy.response, provenance: EMPTY_PROVENANCE });
        }
        const opResult: NonNullable<OperatorResult> = {
          kind: 'is-a',
          subject: polysemy.subject,
          target: polysemy.target,
          answer: polysemy.response
        };
        this.noteAnswerMode('operator');
        return finish({
          mode: 'operator',
          response: polysemy.response,
          operator: opResult,
          provenance: {
            traceIds: [],
            edges: polysemy.edges,
            operatorId: 'contextual-polysemy'
          }
        });
      }
    }

    // 1.75 SENSE SPLIT (§7.2): a bare surface word with several taught
    //     senses is ambiguous. The §2 instrument reads the recall over the
    //     sense candidates; unless one candidate clearly dominates, the
    //     observer asks which sense — naming both readings — instead of
    //     answering from the merged graph.
    const senseAsk = this.senseDisambiguationAsk(resolved);
    if (senseAsk !== null) {
      this.workingMemory.note('observer', senseAsk);
      this.noteAnswerMode('ask');
      return finish({ mode: 'ask', response: senseAsk, provenance: EMPTY_PROVENANCE });
    }

    lap('memorized+negation+sense');
    // 2. Operators: answer novel questions from memory deterministically.
    const operator = applyOperator(resolved, {
      isTaught: (word) => {
        const state = this.states.get(word);
        return state !== undefined && state.traceId !== null;
      },
      definitionOf: (word) => this.states.get(word)?.word.definition ?? '',
      wordCount: () => {
        let count = 0;
        for (const state of this.states.values()) {
          if (state.traceId !== null) count += 1;
        }
        return count;
      },
      phraseCount: () => this.conversationTraceIds.size,
      // Exposure counts words heard in PRIOR turns — the question itself
      // must not count as "having heard about" the word it asks about.
      exposureOf: (word) => Math.max(0, this.exposureOf(word) - (tokenizeText(resolved).includes(word) ? 1 : 0)),
      recallStrengthOf: (word) => this.recallStrengthOf(word),
      consolidatedWords: (limit) => this.consolidatedWords(limit),
      gapList: () => this.gapList(),
      relations: () => this.relations(),
      // P8: per-edge confidence (hedged answers when grades weakened it) and
      // the confirmed-false store (evidence-backed "No", never absence).
      edgeStrength: (subject, predicate, object) => this.edgeStrengthOf(subject, predicate, object),
      negationOf: (subject, predicate, object) => this.negationOf(subject, predicate, object),
      compositionCost: this.compositionCost,
      extraCompositionRules: this.compositionRules.admitted(),
      // The graded distributed-vector fallback (P1): used only when the
      // symbolic graph above is silent — never overrides a grounded edge.
      relationalScore: (subject, predicate, object) =>
        this.relationalScore(subject, predicate, object),
      relationalRecall: (subject, predicate, topK) =>
        this.relationalCandidates(subject, predicate, topK ?? 3),
      beliefAbout: (word) => this.beliefAboutForOperator(word),
      activeGoals: () => this.activeGoalView().map((g) => ({ target: g.target, reason: g.reason })),
      goalHistory: () => this.goalHistorySnapshot()
    });
    if (operator !== null) {
      // C.3 (§4.3): a chained claim resting on ONE weak is-a path is spoken
      // hedged; multi-path claims keep the operator's assertion (the rewrite
      // is presentation only — provenance stays the cited edges).
      const hedgedPath = this.hedgeChainedPathAnswer(operator);
      const response = hedgedPath?.answer ?? operator.answer;
      this.workingMemory.note('observer', response);
      this.noteAnswerMode('operator');
      return finish({
        mode: 'operator',
        response,
        operator,
        provenance: {
          traceIds: [],
          edges: expandStoredOperatorEdges(
            operator,
            this.relations(),
            deniedFromNegations(this.negations),
            operatorEdges(operator)
          ),
          operatorId: operator.kind
        }
      });
    }

    // 2.5 LEARNED OPERATORS: patterns the observer discovered from its own
    //     strong answers ("do you like X" -> "Yes, I like X."). Grows the
    //     operator set — this is how new language patterns are acquired.
    const learned = this.operatorLearner.apply(resolved);
    if (learned !== null) {
      this.workingMemory.note('observer', learned.answer);
      this.noteAnswerMode('operator');
      return finish({
        mode: 'operator',
        response: learned.answer,
        operator: learned,
        provenance: { traceIds: [], edges: [], operatorId: learned.patternId }
      });
    }

    // 2.55 M5 (22.3) HYPOTHESIS TIER: the asserted graph and the operators
    //      declined — a standing hypothesis may answer, HEDGED only, one
    //      edge deep, blocked by the confirmed-false store. Its provenance
    //      cites the edge, so a later strong world grade promotes it.
    const hypothesis = this.hypothesisAnswerFor(resolved);
    if (hypothesis !== null) {
      this.workingMemory.note('observer', hypothesis.response);
      this.noteAnswerMode('operator');
      return finish({
        mode: 'operator',
        response: hypothesis.response,
        operator: hypothesis.operator,
        provenance: {
          traceIds: [],
          edges: [{ subject: hypothesis.edge.subject, predicate: hypothesis.edge.predicate, object: hypothesis.edge.object }],
          operatorId: 'hypothesis'
        }
      });
    }

    // 2.56 H (Phase H) CONCEPT SYNTHESIS (§9.2): a claim INHERITED through
    //      an induced concept node — the member lacks the edge, the node
    //      carries it, and the observer generalizes HEDGED ("I think a
    //      finch can fly — it is like the other birds I know"), one hop
    //      deep, blocked by exceptions and the confirmed-false store. Its
    //      provenance cites the chain's two edges, so a strong world grade
    //      corroborates (promotes) them and a weak one counts as a denial —
    //      two denials stop the node (never delete it).
    const induced = this.inducedConceptAnswerFor(resolved);
    if (induced !== null) {
      this.workingMemory.note('observer', induced.response);
      this.noteAnswerMode('operator');
      return finish({
        mode: 'operator',
        response: induced.response,
        operator: induced.operator,
        provenance: {
          traceIds: [],
          edges: induced.provenanceEdges,
          operatorId: 'concept-synthesis'
        }
      });
    }

    // 2.57 ANALOGY & LABELED GUESS MODE (TASKS #46–47): when the symbolic
    //      graph, FHRR hologram, hypothesis tier and concept synthesis are all
    //      silent on a relational question, check whether a strongly analogous
    //      concept (shared is-a parent + Jaccard >= 0.4 over features, no
    //      denial) holds the property. Never asserted flatly — always spoken
    //      as a labeled guess asking for confirmation ("I'd guess ... — is
    //      that right?"), counted under `meter: 'guessed'`, and promoted or
    //      negated by the user's confirmation/correction on the next turn.
    const guessForm = questionFormOf(resolved);
    if (guessForm !== null && guessForm.subject !== undefined) {
      const guessPredicateMap: Partial<Record<string, RelationPredicate>> = {
        'has-part': 'has-part',
        'made-of': 'made-of',
        'has-property': 'has-property',
        'capable-of': 'capable-of',
        'used-for': 'used-for',
        'located-in': 'located-in',
        where: 'located-in',
        requires: 'requires',
        causes: 'causes'
      };
      const gPred = guessPredicateMap[guessForm.kind];
      const gSubj = resolveWord(guessForm.subject, known) ?? (known.has(guessForm.subject) ? guessForm.subject : null);
      const gObj =
        guessForm.object !== undefined
          ? resolveWord(guessForm.object, known) ?? (known.has(guessForm.object) ? guessForm.object : guessForm.object)
          : null;
      if (gPred !== undefined && gSubj !== null) {
        const guess = analogyGuess(this.relations(), gSubj, gPred, gObj, deniedFromNegations(this.negations));
        if (guess !== null) {
          this.lastPendingGuess = { subject: guess.subject, predicate: guess.predicate, object: guess.object };
          const response = `${GUESS_LEAD}${article(guess.subject)} ${guess.subject} ${predicateVerb(guess.predicate, guess.object)} ${guess.object}, like ${article(guess.analogue)} ${guess.analogue} (both are ${article(guess.sharedParent)} ${guess.sharedParent}) — is that right?`;
          this.workingMemory.note('observer', response);
          this.noteAnswerMode('ask');
          return finish({
            mode: 'ask',
            response,
            provenance: { traceIds: [], edges: guess.supportingEdges, operatorId: 'analogy-guess' }
          });
        }
      }
    }

    // 2.6 COMPILED RULES: executable programs induced from drills (P2). A
    //     memorized drill becomes a rule that computes fresh prompts of its
    //     family — deterministic computation beats stored instances, exactly
    //     as the clock beats a taught "I do not know the time yet."
    const compiled = this.applyCompiledRule(resolved);
    if (compiled !== null) {
      this.workingMemory.note('observer', compiled.answer);
      this.noteAnswerMode('operator');
      return finish({
        mode: 'operator',
        response: compiled.answer,
        operator: compiled,
        provenance: { traceIds: [], edges: [], operatorId: compiled.ruleId }
      });
    }

    // 2.7 REWRITE RULES (R3a): the observer derives answers by rewriting
    //     symbols with its rule decks — the same capacity mathematics,
    //     logic, and chained inference share. Legacy compiled rules shadow
    //     the engine on shipped records (byte-identical control); this
    //     layer is the computing path for families the DSL never compiled.
    //     A prompt that PARSES into the engine's domain but cannot derive
    //     (no rule for the family yet — gcf before induction) is a grounded
    //     computation question: it must route to ASK, never to the creative
    //     layer — composing over a computation request is a fabrication
    //     channel (the R7 finding: the creative path answered gcf prompts
    //     from memory on a fresh record).
    const rewriteProbe = this.applyRewriteRules(resolved);
    if (rewriteProbe !== null && rewriteProbe.kind === 'rewrite') {
      this.workingMemory.note('observer', rewriteProbe.answer);
      this.noteAnswerMode('operator');
      return finish({
        mode: 'operator',
        response: rewriteProbe.answer,
        operator: rewriteProbe,
        provenance: {
          traceIds: [],
          edges: [],
          operatorId: 'rewrite',
          ruleIds: rewriteProbe.ruleIds,
          derivationSteps: rewriteProbe.steps
        }
      });
    }
    /** A computation prompt the engine parsed but cannot yet derive —
     *  treated as a grounded question: ASK, never creative. */
    const underivableComputation = rewriteProbe !== null;

    const meaningCue = meaningCueOf(resolved);
    if (meaningCue !== null) {
      const semantic = this.identifyMeaning(meaningCue);
      if (semantic !== null) {
        const response = `The word is ${semantic.word}.`;
        const result: NonNullable<OperatorResult> = {
          kind: 'semantic-recall',
          word: semantic.word,
          answer: response,
          score: semantic.recall.score
        };
        this.workingMemory.note('observer', response);
        this.noteAnswerMode('operator');
        return finish({
          mode: 'operator',
          response,
          operator: result,
          provenance: {
            traceIds: [semantic.recall.trace.id],
            edges: [],
            operatorId: 'semantic-recall'
          }
        });
      }
    }

    // 2.8 POPPERIAN CONJECTURE, MULTI-HOP UNIT CONVERSION & SCIENCE REFUTATION (TASKS #97, #103 & Phase 17E):
    //     Note: `unit-conversion` runs even when `underivableComputation` was flagged by an unlearned
    //     1-hop `conv.convert-*` rewrite head, because the user may have taught `"1 minute is 60 seconds"`
    //     via `taught-unit-scale` traces!
    {
      const science = evaluateSciencePrompt(resolved, {
        relations: this.relations(),
        negations: this.negationsList(),
        denied: deniedFromNegations(this.negations),
        scales: this.liveScienceScales(),
        traces: this.session.observer.getMemoryBank().all(),
        ruleStore: this.ruleStore,
        compiledRules: this.compiledRules
      });
      if (
        science !== null &&
        (!underivableComputation ||
          science.kind === 'unit-conversion' ||
          science.kind === 'constitutive-solve' ||
          science.kind === 'materials-selection' ||
          science.kind === 'ask')
      ) {
        if (science.kind === 'conjecture') {
          this.recordConjecture(science.conjecture);
          this.workingMemory.note('observer', science.response);
          this.noteAnswerMode('conjecture');
          return finish({
            mode: 'conjecture',
            response: science.response,
            conjecture: science.conjecture,
            provenance: {
              traceIds: [],
              edges: science.edges,
              operatorId: science.operatorId
            }
          });
        }
        if (science.kind === 'materials-selection') {
          noteObserverReply(science.response);
          this.noteAnswerMode('operator');
          return finish({
            mode: 'operator',
            response: science.response,
            operator: {
              kind: 'compiled-rule',
              concept: science.objectiveLabel,
              drill: 'science-materials',
              answer: science.response
            },
            provenance: {
              traceIds: science.traceIds,
              edges: science.edges,
              operatorId: 'ashby.select'
            }
          });
        }
        if (science.kind === 'constitutive-solve') {
          noteObserverReply(science.response);
          this.noteAnswerMode('operator');
          return finish({
            mode: 'operator',
            response: science.response,
            operator: {
              kind: 'compiled-rule',
              concept: science.lawId,
              drill: 'science-constitutive',
              answer: science.response
            },
            provenance: {
              traceIds: science.traceIds,
              edges: science.edges,
              operatorId: `constitutive:${science.lawId}`
            }
          });
        }
        if (science.kind === 'magnitude') {
          this.workingMemory.note('observer', science.response);
          this.noteAnswerMode('operator');
          return finish({
            mode: 'operator',
            response: science.response,
            operator: { kind: 'compiled-rule', concept: 'magnitude', drill: 'science-magnitude', answer: science.response },
            provenance: {
              traceIds: science.traceIds,
              edges: [],
              operatorId: 'check.magnitude'
            }
          });
        }
        if (science.kind === 'unit-conversion') {
          const conceptTag =
            science.fromUnit === science.toUnit
              ? `same-unit:${science.fromUnit}`
              : science.compiledDrills[0]?.concept ?? science.fromUnit;
          noteObserverReply(science.response);
          this.noteAnswerMode('operator');
          return finish({
            mode: 'operator',
            response: science.response,
            operator: {
              kind: 'compiled-rule',
              concept: conceptTag,
              drill: 'science-convert',
              answer: science.response
            },
            provenance: {
              traceIds: science.traceIds,
              edges: [],
              operatorId: 'check.convert',
              ruleIds: science.ruleIds.length > 0 ? science.ruleIds : undefined
            }
          });
        }
        this.recordGap(utterance);
        this.workingMemory.note('observer', science.response);
        this.noteAnswerMode('ask');
        return finish({
          mode: 'ask',
          response: science.response,
          provenance: EMPTY_PROVENANCE
        });
      }
    }

    lap('operators+tiers');
    // 3. Creative composition once unlocked — recent turns join the seed
    //    pool so the observer can continue the topic it was just on. The
    //    CURIOSITY drive can veto composition: when the observer is
    //    strongly driven to fill unknowns AND this exact utterance is an
    //    unanswered gap, it ASKS instead of composing — seeking learning is
    //    the archetypal priority.
    // Pure counter — no field excitation: asking is driven by pressure, not
    // by re-perturbing the moment (which would disturb the composition below).
    const curiosityDrivenAsk =
      this.gapUtterances.has(resolved.trim().toLowerCase()) && Math.min(1, this.curiosityPressure() / 4) >= 0.5;
    const unknownInUtterance = extractUnknownSubject(resolved, known);
    // THE EVASION RULE (extended): creative may compose freely about KNOWN
    // material — that is where the user EXPECTS deviation — but it must never
    // answer a recognized factual form ("what is X", "is X a Y", "does X
    // have Y", ...). A factual form that reached this point is UNANSWERED —
    // no memory, operator, or relation path supports it — so composing over
    // it would be confident nonsense. Those route to ASK.
    const questionForm = questionFormOf(resolved);
    // A COMPUTATION REQUEST IS A GROUNDED QUESTION, whether or not any
    // parser could read it. A word problem states quantities and asks how
    // many or how much; the only honest replies are the derivation and the
    // ask. Composing word-play at it — even inside the ungrounded frame
    // ("these are only words I put together: 'Melissa scored 120 points…'")
    // — answers a question of arithmetic with a sentence about words, and
    // it echoes the problem's own digits back, which any grader reading for
    // a number will take for an answer. Found by the word-problems bench
    // once the dialogue corpus was ingested and the creative layer unlocked
    // (docs/TASKS.md #79).
    const asksToCompute =
      (/\bhow (?:many|much|far|long|old|heavy|tall)\b/i.test(resolved) && /\d/.test(resolved)) ||
      /\b(?:solve(?:\s+for)?|calculate|compute|evaluate)\b/i.test(resolved) ||
      /[0-9xX]\s*=\s*-?[0-9xX]/.test(resolved);
    const closedThirdPersonPolarOrLogic =
      /^(?:can|does|did|is|are|was|were|has|have)\s+(?!you\b|we\b|i\b|it\s+going\b|there\s+anything\b)/i.test(resolved.trim()) ||
      /^if\s+.+\?\s*$/i.test(resolved.trim());
    const groundedQuestion =
      questionForm !== null ||
      meaningCue !== null ||
      underivableComputation ||
      asksToCompute ||
      closedThirdPersonPolarOrLogic;
    // Creative also needs something KNOWN to seed from — a known content
    // word, or a recall whose CUE is the utterance itself (phatic phrases
    // like "how are you" carry no content words yet are taught exchanges
    // recalled below the memorized threshold). Pure unknowns ("zzz xyz
    // qqq") have neither and route to ASK — degenerate recalls without cue
    // identity never qualify.
    const hasKnownContent =
      (memorized.response !== null && cueMatches) ||
      tokenizeText(resolved).some((token) => isContentWord(token) && known.has(token));
    // TASKS.md #16 — THE DRIVES ARBITRATE HERE, and only here. When composing
    // is honestly possible (unlocked, not a factual form, seeded by known
    // material) the reply could be a composition OR a question about the
    // same material; the drive state chooses between them by Boltzmann
    // sampling at the drive temperature (curiosity favors 'ask', novelty
    // favors 'compose'; the learned weights carry past outcomes). The
    // curiosity veto above remains a deterministic floor. Nothing above this
    // point is arbitrated: facts are asserted or declined by evidence alone.
    const composeEligible = this.conversationReport().creativeUnlocked && !curiosityDrivenAsk && !groundedQuestion && hasKnownContent;
    const arbitration = composeEligible ? this.arbitrateReply(resolved, ['compose', 'ask']) : null;
    if (composeEligible && arbitration !== null && arbitration.chosen === 'compose') {
      const contextSeeds = this.workingMemory.recent(4).map((turn) => turn.text);
      const reply = this.creativeReply(resolved, contextSeeds);
      if (reply.sentence.trim().length > 0) {
        // Task 42: an ungrounded composition is never spoken as a claim — it
        // is quoted inside a decline that names it as word-play.
        const spoken = reply.grounded ? reply.sentence : speakUngrounded(reply.sentence);
        this.workingMemory.note('observer', spoken);
        // CURIOSITY FEED: a creative answer to an utterance containing words
        // the observer has never heard still records the gap — fluency must
        // not starve the curiosity drive (a fluent observer that never asks
        // is a fluent observer that never learns).
        if (unknownInUtterance !== null) this.recordGap(utterance);
        this.noteAnswerMode('creative');
        // Phase 7b: remember this authored answer (with its seed traces) so
        // a future re-ask can credit the world's failure verdict.
        this.noteAuthoredAnswer(utterance, reply.seedTraceIds);
        // PHASE 8 GROUNDING: the deviation meter's per-composition verdict —
        // how much of this answer comes from the observer's own seeds vs.
        // stitched. Scored from the recalled seed contents themselves, with
        // the P14 hedge markers stripped: "I think" is presentation, not
        // stitched content.
        const seedContents = this.session.observer.getMemoryBank().all()
          .filter((trace) => reply.seedTraceIds.includes(trace.id))
          .map((trace) => trace.content);
        this.noteGrounding(groundingScore(stripHedges(reply.sentence), seedContents).grounding);
        return finish({
          mode: 'creative',
          response: spoken,
          confidence: reply.confidence,
          seedTraceIds: reply.seedTraceIds,
          seedCount: reply.seedCount,
          grounded: reply.grounded,
          hedged: reply.hedged,
          templateIds: reply.templateIds,
          provenance: { traceIds: reply.seedTraceIds, edges: reply.edges, templateIds: reply.templateIds },
          arbitration
        });
      }
    }

    lap('rules+compose');
    // 4. ASK: the observer does not know — it asks. The utterance is
    //    recorded as a gap; when the answer arrives (LLM or human) it is
    //    memorized normally and decay decides its fate.
    // WORLD RE-ASK (credited ONLY here, after routing): if the observer had
    // already answered this utterance before but still cannot answer it
    // now, the prior answer failed in the world — weaken its paths and let
    // the re-ask feed the gap. An utterance that now answers correctly
    // (memorized/operator/creative above) never pays the penalty.
    if (!silentPractice && this.previousAnswerFor(resolved) !== undefined) {
      this.creditReAsk(resolved);
    }
    const gapKey = resolved.trim().toLowerCase();
    const gapKnownBefore = this.gapUtterances.has(gapKey);
    if (!silentPractice) {
      this.recordGap(utterance);
      if (gapKnownBefore) {
        this.noteBehaviorOutcome('ask', false);
      }
    }
    const unknown = unknownInUtterance;
    const missingStoryPartCount = detectMissingPartCountInStory(
      resolved,
      (entity, part) => {
        const rels = this.relations();
        const den = deniedFromNegations(this.negations);
        const parts = rels
          .filter((r) => r.subject === entity && r.predicate === 'has-part' && !den(r.subject, 'has-part', r.object))
          .map((r) => r.object);
        return parts.includes(part) || parts.includes(`${part}s`);
      },
      (entity, part) => {
        const res = resolvePartCount(
          entity,
          part,
          this.session.observer.getMemoryBank().all(),
          this.relations(),
          this.negations,
          deniedFromNegations(this.negations)
        );
        return res === null ? null : res.count;
      }
    );
    // EPISODIC REFERENCE: when the turn mentions a word the human has
    // DEMONSTRATED failure on (a measured vocabulary fact, retrieved above
    // the spoken-relevance floor), the observer names that memory in its
    // question — "last time you struggled with X" is a stored fact, not a
    // guess. Anything below the floor is never spoken as a memory.
    const spokenStruggle = remembered.find(
      (entry) =>
        entry.fact.kind === 'vocabulary' &&
        entry.fact.lastVerdict === 'wrong' &&
        entry.relevance >= EPISODIC_SPOKEN_RELEVANCE_FLOOR
    );
    let question: string;
    // The edges an ask-layer utterance draws from: empty for a real question,
    // the frames' edges when the observer speaks what it read (below). The
    // deviation meter reads them — a read-about frame is a cited assertion,
    // not an abstention (TASKS.md #17).
    let spokenEdges: AnswerProvenance['edges'] = [];
    if (missingStoryPartCount !== null) {
      question = missingStoryPartCount.ask;
    } else if (spokenStruggle !== undefined) {
      const subject = spokenStruggle.fact.topics[0];
      question = `I remember you found "${subject}" hard last time — could you teach me about it?`;
    } else if (meaningCue !== null) {
      question = `I do not know which word matches "${meaningCue}". Could you teach me?`;
    } else if (unknown !== null && this.framesForSubject(unknown).length > 0) {
      // READ, NOT DEFINED. History, mythology and literature are about named
      // entities no dictionary deck contains: the observer has no definition
      // of "Zeus" to recite, but it does hold what it read about him. Saying
      // that is honest — the frames are built from stored edges and hedged
      // by corroboration, exactly like any other grounded answer.
      const spoken = this.speakFromFrames(unknown);
      question = spoken.sentence;
      spokenEdges = spoken.edges;
    } else if (unknown !== null) {
      question = `I do not know what "${unknown}" means. Could you teach me?`;
    } else if (questionForm !== null && questionForm.object !== undefined) {
      // Honest unknown for an unsupported relational question — no relation
      // path exists, and absence of evidence is never answered as absence.
      const objectArticle = article(questionForm.object);
      const claim = questionForm.kind === 'is-a'
        ? `whether ${questionForm.subject} is ${objectArticle} ${questionForm.object}`
        : questionForm.kind === 'made-of'
          ? `whether ${questionForm.subject} is made of ${questionForm.object}`
          : `whether ${questionForm.subject} has ${questionForm.object}`;
      question = `I do not know ${claim}. Could you teach me?`;
    } else {
      question = 'I do not know that yet. Could you teach me?';
    }
    noteObserverReply(question);
    this.noteAnswerMode('ask');
    return finish({
      mode: 'ask',
      response: question,
      provenance: spokenEdges.length > 0 ? { traceIds: [], edges: spokenEdges } : EMPTY_PROVENANCE,
      // A drive-chosen ask (the arbitration picked 'ask' over an eligible
      // composition) carries its record; an ask that had no alternative does not.
      ...(arbitration !== null && arbitration.chosen === 'ask' ? { arbitration } : {})
    });
  }

  // ── Phase 8: Plaquette Holonomy, Hasse-LCA MDL Compaction & Self-Revision ──

  /** Detect signed `-1` 3..6-cycle plaquette holonomy contradictions on the live graph. */
  detectPlaquetteConflicts(): PlaquetteHolonomyConflict[] {
    return detectPlaquetteHolonomyConflicts(this.relations(), this.negationsList());
  }

  /**
   * Run exception-safe Hasse-LCA MDL subsumption compaction over dynamic edges,
   * hoisting universally shared inheritable properties onto their lowest common
   * ancestor and pruning redundant child edges.
   */
  runHasseSubsumptionCompaction(options?: { minChildrenToHoist?: number }): HasseSubsumptionResult {
    const result = compactRelationsByHasseSubsumption(this.relations(), this.negationsList(), options);
    if (result.redundantEdgesPruned === 0 && result.hoistedRules.length === 0) {
      return result;
    }

    const surviving = new Set(
      result.compactedRelations.map((r) => `${r.subject}\u0000${r.predicate}\u0000${r.object}`)
    );
    // Prune compacted dynamic child edges from `chaperoneRelations`.
    for (let i = this.chaperoneRelations.length - 1; i >= 0; i -= 1) {
      const r = this.chaperoneRelations[i];
      if (!surviving.has(`${r.subject}\u0000${r.predicate}\u0000${r.object}`)) {
        this.chaperoneRelations.splice(i, 1);
      }
    }
    // Insert hoisted ancestor edges + record pooled corroborating sourceClasses.
    for (const rule of result.hoistedRules) {
      const hoisted = result.compactedRelations.find(
        (r) => r.subject === rule.ancestor && r.predicate === rule.predicate && r.object === rule.object
      );
      if (hoisted === undefined) continue;
      for (const cls of hoisted.sourceClasses ?? []) {
        this.addEdgeSource(hoisted.subject, hoisted.predicate, hoisted.object, cls);
      }
      const exists = this.chaperoneRelations.some(
        (r) => r.subject === hoisted.subject && r.predicate === hoisted.predicate && r.object === hoisted.object
      );
      if (!exists) {
        this.chaperoneRelations.push({ ...hoisted, tier: 'asserted' });
      }
    }
    this.chaperoneRelationsEpoch += 1;
    this.invalidateRelations();
    this.maybePersist();
    return result;
  }

  /**
   * Run second-order counterfactual belief revision: quarantine single-source
   * non-foundational edges whose removal simultaneously resolves `>= 2` active
   * conflicts AND strictly lowers consistent-subgraph Kirchhoff closure entropy,
   * demoting them to `hypothesisEdges` and recording verification beliefs.
   */
  runCounterfactualSelfRevision(options?: {
    minConflictsResolved?: number;
    maxQuarantines?: number;
  }): CounterfactualRevisionReport {
    const report = evaluateCounterfactualSelfRevision(this.relations(), this.negationsList(), options);
    if (report.quarantined.length === 0) return report;

    for (const item of report.quarantined) {
      const { subject, predicate, object } = item.edge;
      for (let i = this.chaperoneRelations.length - 1; i >= 0; i -= 1) {
        const r = this.chaperoneRelations[i];
        if (r.subject === subject && r.predicate === predicate && r.object === object) {
          this.chaperoneRelations.splice(i, 1);
        }
      }
      const alreadyHyp = this.hypothesisEdges.some(
        (h) => h.subject === subject && h.predicate === predicate && h.object === object
      );
      if (!alreadyHyp) {
        this.hypothesisEdges.push({ ...item.edge, tier: 'hypothesis' });
      }
      this.storeBelief(
        subject,
        `Quarantined uncorroborated claim "${subject} ${predicateVerb(predicate, object)} ${object}" pending verification (${item.conflictsResolved} conflicts resolved): ${item.verificationQuestion}`,
        'relation-conflict',
        {
          predicate,
          quarantinedObject: object,
          conflictsResolved: item.conflictsResolved,
          deltaConsistentKirchhoffBits: item.deltaConsistentKirchhoffBits,
          verificationQuestion: item.verificationQuestion
        },
        true
      );
    }
    this.chaperoneRelationsEpoch += 1;
    this.hypothesisEdgesEpoch += 1;
    this.invalidateRelations();
    this.maybePersist();
    return report;
  }

  /** Phase 20.7: unified Wilson-LB trust summary for edge and rule corroboration. */
  corroborationTrustReport(predicate = 'is-a', ruleId = ''): {
    edgeTrustLB: number;
    edgeReliability: number;
    ruleTrustLB: number;
    ruleReliability: number;
  } {
    const kernel = this.reliabilityModel.trustKernel();
    const edgeCrit = edgeTrustCriteria(predicate, 'conversation');
    const ruleCrit = ruleTrustCriteria(ruleId, 'induced');
    return {
      edgeTrustLB: kernel.trustLB(JUDGE_CORROBORATION_EDGE, edgeCrit, 0),
      edgeReliability: kernel.reliability(JUDGE_CORROBORATION_EDGE, edgeCrit, 0),
      ruleTrustLB: kernel.trustLB(JUDGE_CORROBORATION_RULE, ruleCrit, 0),
      ruleReliability: kernel.reliability(JUDGE_CORROBORATION_RULE, ruleCrit, 0)
    };
  }

  /** Attach an optional extension suite (`TabulaExtensionSuite`) at runtime without modifying core line anchors. */
  setExtensionSuite(suite: import('@primorial/tabula-core').TabulaExtensionSuite): void {
    TEACHER_EXTENSION_REGISTRY.set(this, suite);
  }

  /** Retrieve the active extension suite (falls back lazily to Open-Core defaults). */
  getExtensionSuite(): import('@primorial/tabula-core').TabulaExtensionSuite {
    let suite = TEACHER_EXTENSION_REGISTRY.get(this);
    if (suite === undefined) {
      // Dynamic lookup from already-imported core helpers:
      suite = DEFAULT_TEACHER_EXTENSION_SUITE();
      TEACHER_EXTENSION_REGISTRY.set(this, suite);
    }
    return suite;
  }

  /** Auto-discover and attach optional `@primorial/tabula-enterprise` extensions if installed. */
  async attachOptionalEnterpriseExtensions(options: {
    packageName?: string;
    fallbackModulePath?: string;
  } = {}): Promise<import('@primorial/tabula-core').TabulaExtensionSuite> {
    const suite = await loadOptionalExtensionSuite(options);
    this.setExtensionSuite(suite);
    return suite;
  }
}

import { createDefaultOpenCoreExtensions, loadOptionalExtensionSuite, type TabulaExtensionSuite } from '@primorial/tabula-core';
const TEACHER_EXTENSION_REGISTRY = new WeakMap<TeacherAgent, TabulaExtensionSuite>();
const DEFAULT_TEACHER_EXTENSION_SUITE = (): TabulaExtensionSuite => createDefaultOpenCoreExtensions();