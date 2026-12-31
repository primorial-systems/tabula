/**
 * PERSISTENCE FACULTY - persist/restore/bootstrap import-export (agent split
 * refactor).
 *
 * The write path (chained, debounced, coalesced full-record saves + explicit
 * flush/persistAll), the restore path (word states + traces rebuilt into the
 * live state), and the bootstrap record import/export (the shipped deploy).
 * State (persistence, persistEvery, persistCounter, persistChain,
 * persistTimer, dirtySince, bootstrapImportedMeta) lives on TeacherAgentCore.
 */
import { TeacherAgentCore, type Constructor, type CrossFacultyApi } from './base';
import type { SerializedTrace, TraceLike } from '@primorial/tabula-core';
import {
  FSRS_INITIAL_STABILITY,
  FSRS_INITIAL_DIFFICULTY
} from '../fsrs';
import {
  bumpAgedWeights
} from '../agedWeights';
import {
  type GoalType
} from '../plan';
import {
  type ReliabilitySnapshot
} from '../reliability';
import {
  type BehaviorOption,
  type BehaviorWeights
} from '../drives';
import {
  EpisodicMemory
} from '../episodic';
import {
  BOOTSTRAP_VERSION,
  BOOTSTRAP_MIN_SUPPORTED_VERSION,
  BOOTSTRAP_VOCABULARY_SCHEME,
  type BootstrapRecord
} from '../bootstrap';
import {
  creativeReinforceScore,
  PERSIST_DEBOUNCE_MS,
  PERSIST_MAX_DELAY_MS,
  isTouchedWordState,
  ANSWER_GRADES_CAP,
  CREATIVE_GRADE_DELTA,
  isStaleEncoding,
  type WordState
} from './support';
import {
  asRecord,
  parseAnswerGrades,
  parseAuthoredAnswers,
  parseCompiledRules,
  parseCountMap,
  parseEdgeSources,
  parseFiniteMap,
  parseGraderTrust,
  parseHypothesisEdges,
  parseNegations,
  parseRelations,
  parseReviewHistory,
  parseRewriteDenials,
  parseRewriteRules,
  parseStringSet
} from './persistenceCodecs';

/** Persisted grown words → growVocabulary entries (malformed rows dropped). */
function grownWordEntries(value: unknown): Array<{ word: string; primes: number[] }> {
  if (!Array.isArray(value)) return [];
  const out: Array<{ word: string; primes: number[] }> = [];
  for (const entry of value as Array<{ word?: unknown; primes?: unknown }>) {
    if (typeof entry?.word !== 'string' || !Array.isArray(entry.primes)) continue;
    const primes = entry.primes.filter((p): p is number => typeof p === 'number' && Number.isInteger(p) && p > 1);
    if (primes.length > 0) out.push({ word: entry.word, primes });
  }
  return out;
}

interface PersistedTraceStamp {
  lastAccessAt: number;
  accessCount: number;
  strength: number;
  consolidated: boolean;
  smfEntropy: number;
  utilityExtra: number;
}

interface PersistedWordStamp {
  definition: string;
  example: string;
  traceId: string | null;
  taughtAt: number | null;
  lastAskedAt: number | null;
  lastGrade: 'correct' | 'wrong' | null;
  successes: number;
  failures: number;
  stability: number;
  difficulty: number;
  dueAt: number | null;
  lastIntervalDays: number | null;
  shLen: number;
  shLastAt: number;
  shLastStr: number;
  rhLen: number;
  rhLast: string;
}

const LEARNING_STATE_KEY_ORDER: readonly string[] = [
  'vocabularyScheme',
  'compositionWeights',
  'compositionWeightMeta',
  'behaviorOutcomeAt',
  'calibration',
  'behaviorWeights',
  'behaviorOutcomes',
  'goalHistory',
  'exposureCounts',
  'encounterCounts',
  'drillFailures',
  'goalStalls',
  'graderTrust',
  'curriculumCursors',
  'grownWords',
  'producedCues',
  'cueConfidence',
  'relations',
  'hypothesisEdges',
  'compiledRules',
  'answerGrades',
  'edgeConfidence',
  'edgeSources',
  'negations',
  'resolvedSweepConflicts',
  'rewriteRules',
  'rewriteDenials',
  'ruleResolutions',
  'rewriteRuleStats',
  'authoredAnswers',
  'bootstrapImportedMeta',
  'graderReliability'
];

function stampTrace(
  trace: Pick<TraceLike, 'lastAccessAt' | 'accessCount' | 'strength' | 'consolidated' | 'smfEntropy'>,
  utilityExtra: number
): PersistedTraceStamp {
  return {
    lastAccessAt: trace.lastAccessAt,
    accessCount: trace.accessCount,
    strength: trace.strength,
    consolidated: trace.consolidated,
    smfEntropy: trace.smfEntropy,
    utilityExtra
  };
}

function sameTraceStamp(a: PersistedTraceStamp | undefined, b: PersistedTraceStamp): boolean {
  if (a === undefined) return false;
  return (
    a.lastAccessAt === b.lastAccessAt &&
    a.accessCount === b.accessCount &&
    a.strength === b.strength &&
    a.consolidated === b.consolidated &&
    a.smfEntropy === b.smfEntropy &&
    a.utilityExtra === b.utilityExtra
  );
}

function stampWord(state: WordState): PersistedWordStamp {
  const shLen = state.strengthHistory.length;
  const shLast = shLen > 0 ? state.strengthHistory[shLen - 1] : undefined;
  const rhLen = state.reviewHistory.length;
  const rhLast = rhLen > 0 ? state.reviewHistory[rhLen - 1] : '';
  return {
    definition: state.word.definition,
    example: state.word.example,
    traceId: state.traceId,
    taughtAt: state.taughtAt,
    lastAskedAt: state.lastAskedAt,
    lastGrade: state.lastGrade,
    successes: state.successes,
    failures: state.failures,
    stability: state.stability,
    difficulty: state.difficulty,
    dueAt: state.dueAt,
    lastIntervalDays: state.lastIntervalDays,
    shLen,
    shLastAt: shLast?.at ?? -1,
    shLastStr: shLast?.strength ?? -1,
    rhLen,
    rhLast
  };
}

function sameWordStamp(a: PersistedWordStamp | undefined, b: PersistedWordStamp): boolean {
  if (a === undefined) return false;
  return (
    a.definition === b.definition &&
    a.example === b.example &&
    a.traceId === b.traceId &&
    a.taughtAt === b.taughtAt &&
    a.lastAskedAt === b.lastAskedAt &&
    a.lastGrade === b.lastGrade &&
    a.successes === b.successes &&
    a.failures === b.failures &&
    a.stability === b.stability &&
    a.difficulty === b.difficulty &&
    a.dueAt === b.dueAt &&
    a.lastIntervalDays === b.lastIntervalDays &&
    a.shLen === b.shLen &&
    a.shLastAt === b.shLastAt &&
    a.shLastStr === b.shLastStr &&
    a.rhLen === b.rhLen &&
    a.rhLast === b.rhLast
  );
}

export function PersistenceMixin<TBase extends Constructor<TeacherAgentCore & CrossFacultyApi>>(Base: TBase) {
  return class PersistenceFaculty extends Base {
    private persistedTraceStamps: Map<string, PersistedTraceStamp> | null = null;
    private persistedWordStamps: Map<string, PersistedWordStamp> | null = null;
    private persistedRelationsSync: {
      relEpoch: number;
      relLen: number;
      hypEpoch: number;
      hypLen: number;
      confEpoch: number;
      confSize: number;
      srcEpoch: number;
      srcSize: number;
      negEpoch: number;
      negLen: number;
      grownEpoch: number;
      grownSize: number;
      compEpoch: number;
      compSize: number;
      metaSize: number;
      cuesEpoch: number;
      cuesSize: number;
      cueConfSize: number;
      expEpoch: number;
      expSize: number;
      encSize: number;
    } | null = null;

    /**
     * Restore the observer's learning record from persistence: memory traces
     * go back into its memory bank (same ids, strengths and counters), word
     * states rebind to them.
     *
     * Encoding-epoch migration: traces from before the focused-encoding era
     * carry FLAT amplitude profiles (the old lesson-text excitation spread
     * across the whole basis) and near-identity SMFs — restoring them would
     * poison recall. The detector inspects the DATA, not a marker (a marker
     * can be re-badged by a later persist; flat data cannot hide). Stale
     * words are reset to 'new' so the teacher re-teaches them.
     */
    async restoreFromPersistence(): Promise<{ restored: number; stale: number }> {
      if (this.persistence === null) return { restored: 0, stale: 0 };
      const [traces, states, learningState] = await Promise.all([
        this.persistence.loadTraces(),
        this.persistence.loadWordStates(),
        this.persistence.loadLearningState()
      ]);

      const bank = this.session.observer.getMemoryBank();
      const staleTraceIds = new Set<string>();
      let restored = 0;
      // The vocabulary-scheme check guards against a MISMATCHED encoding basis.
      // A MISSING learningState (pre-v4 IndexedDB, or a saveLearningState that
      // failed while saveTraces succeeded — they run as concurrent siblings) is
      // NOT evidence of a mismatch: those traces were written by this app under
      // this scheme, and declaring them all stale silently wipes the record on
      // the next persist (H6). When the scheme is unknown, the per-trace
      // isStaleEncoding check is the only guard — it already separates the
      // pre-focused era by encoding shape.
      const schemeKnown =
        learningState !== null &&
        learningState !== undefined &&
        learningState.vocabularyScheme !== undefined;
      const persistenceCompatible =
        traces.length === 0 ||
        !schemeKnown ||
        learningState.vocabularyScheme === BOOTSTRAP_VOCABULARY_SCHEME;

      for (const data of traces) {
        if (!persistenceCompatible || isStaleEncoding(data)) {
          staleTraceIds.add(data.id);
          continue;
        }
        const trace = bank.restoreTrace(data);
        if (trace !== null) {
          restored += 1;
          if (trace.metadata?.kind === 'conversation' && typeof trace.metadata.cue === 'string') {
            this.conversationTraceIds.add(trace.id);
            this.taughtConversationCues.add(trace.metadata.cue);
          }
          if (trace.metadata?.kind === 'creative') {
            this.creativeMemoryIds.add(trace.id);
          }
          if (trace.metadata?.kind === 'gap' && typeof trace.metadata.uttered === 'string') {
            this.gapUtterances.add(trace.metadata.uttered);
            this.gapMissCounts.set(trace.metadata.uttered, 1);
            this.gapTraceIds.add(trace.id);
          }
          if (trace.metadata?.kind === 'belief') {
            // Rebuild the dedup set so beliefs never re-fire after restore.
            const beliefKind = String(trace.metadata.beliefKind ?? '');
            const about = String(trace.metadata.about ?? '');
            if (about.length > 0) this.beliefsStored.add(`${beliefKind}:${about}`);
          }
          if (trace.metadata?.kind === 'goal') {
            this.storeGoalIfNewInStatic(trace);
          }
        }
      }

      this.rebuildLearnedOperators();
      this.rebuildCompositionWeightsFromMemory();

      // VOCABULARY GROWTH: re-add the grown words with their exact signatures
      // BEFORE the word states are matched, so a grown word's state binds
      // (including multi-word STEM terms persisted from science curricula).
      if (learningState !== null && learningState !== undefined && Array.isArray(learningState.grownWords)) {
        this.growVocabulary(grownWordEntries(learningState.grownWords), { allowMultiWord: true });
      }

      if (states !== null) {
        const now = Date.now();
        for (const state of states) {
          const current = this.states.get(state.word.word);
          if (!current) continue;
          // Words bound to stale (pre-encoding) traces are re-learned from
          // scratch; their historical grade counts reset with them.
          if (state.traceId !== null && staleTraceIds.has(state.traceId)) {
            this.resetWordState(current);
            continue;
          }
          this.bindWordState(current, state, now);
        }
      }

      // EPISODIC MEMORY: the salient-facts journal survives restarts. A store
      // failure degrades to a fresh memory (the chat degrades to session-only
      // context, reported honestly — the same contract as the other layers).
      try {
        const episodicSnapshot = await this.persistence.loadEpisodicMemory();
        if (episodicSnapshot !== null) this.episodic.deserialize(episodicSnapshot);
      } catch (error) {
        console.warn('episodic-memory restore failed — starting fresh', error);
      }

      // THE FULL LEARNING STATE: the deliberative layers must survive a
      // reload — composition weights (its tiny language model, so fluency
      // survives and the handover does not reset to scaffolded), drive
      // weights, goal history, the fade state, and the exposure counters.
      // ONE adoption path (persistenceCodecs) shared with importBootstrap.
      try {
        if (persistenceCompatible && learningState !== null && learningState !== undefined) {
          this.adoptLearningState(learningState);
        }
      } catch (error) {
        console.warn('learning-state restore failed — starting fresh for the deliberative layers', error);
      }

      // Phase 4A: Seed incremental baseline stamps from what was actually on
      // disk BEFORE `applyRetention(Date.now())` runs, so only traces/words
      // mutated by retention decay (or stale entries needing deletion) are
      // written on the post-boot save.
      if (
        typeof this.persistence.upsertTraces === 'function' &&
        typeof this.persistence.upsertWordStates === 'function'
      ) {
        const tStamps = new Map<string, PersistedTraceStamp>();
        for (const data of traces) {
          const live = bank.get(data.id);
          if (live !== undefined && !staleTraceIds.has(data.id)) {
            tStamps.set(data.id, stampTrace(live, bank.utilityExtraOf?.(data.id) ?? data.utilityExtra ?? 0));
          } else {
            // Stale / unrestored row still exists on disk — sentinel triggers deletion on next flush.
            tStamps.set(data.id, {
              lastAccessAt: -1,
              accessCount: -1,
              strength: -1,
              consolidated: false,
              smfEntropy: -1,
              utilityExtra: -1
            });
          }
        }
        const wStamps = new Map<string, PersistedWordStamp>();
        if (states !== null) {
          for (const diskState of states) {
            const wordKey = diskState.word?.word;
            if (typeof wordKey !== 'string') continue;
            const current = this.states.get(wordKey);
            if (current !== undefined && isTouchedWordState(current)) {
              const diskStamp = stampWord(diskState);
              const liveStamp = stampWord(current);
              if (sameWordStamp(diskStamp, liveStamp)) {
                wStamps.set(wordKey, liveStamp);
              }
            } else {
              wStamps.set(wordKey, {
                definition: '',
                example: '',
                traceId: '__stale__',
                taughtAt: -1,
                lastAskedAt: -1,
                lastGrade: null,
                successes: -1,
                failures: -1,
                stability: -1,
                difficulty: -1,
                dueAt: -1,
                lastIntervalDays: -1,
                shLen: -1,
                shLastAt: -1,
                shLastStr: -1,
                rhLen: -1,
                rhLast: ''
              });
            }
          }
        }
        this.persistedTraceStamps = tStamps;
        this.persistedWordStamps = wStamps;
        this.persistedRelationsSync =
          learningState !== null && learningState !== undefined && typeof this.persistence.upsertLearningState === 'function'
            ? {
                relEpoch: this.chaperoneRelationsEpoch,
                relLen: this.chaperoneRelations.length,
                hypEpoch: this.hypothesisEdgesEpoch,
                hypLen: this.hypothesisEdges.length,
                confEpoch: this.edgeConfidenceEpoch,
                confSize: this.edgeConfidence.size,
                srcEpoch: this.edgeSourcesEpoch,
                srcSize: this.edgeSources.size,
                negEpoch: this.negationsEpoch,
                negLen: this.negations.length,
                grownEpoch: this.grownWordsEpoch,
                grownSize: this.grownWords.size,
                compEpoch: this.compositionWeightsEpoch,
                compSize: this.compositionWeights.size,
                metaSize: this.compositionWeightMeta.size,
                cuesEpoch: this.producedCuesEpoch,
                cuesSize: this.producedConversationCues.size,
                cueConfSize: this.cueConfidence.size,
                expEpoch: this.exposureEpoch,
                expSize: this.exposureCounts.size,
                encSize: this.encounterCounts.size
              }
            : null;
      } else {
        this.persistedTraceStamps = null;
        this.persistedWordStamps = null;
        this.persistedRelationsSync = null;
      }

      // P9 wall-clock forgetting: strength is the MODEL's retention prediction
      // at the elapsed interval (the per-word FSRS curve). Runs AFTER the word
      // states bind, so each trace decays on ITS stability — time passed while
      // the observer was away decays exactly what the model predicts.
      //
      // ORDERING (ANALYSIS.md §6 #2): this must also run AFTER the learning
      // state binds. `applyRetention` decays the composition n-gram weights
      // and the drive weights under the same law; when it ran before the
      // persisted weights/meta loaded, it decayed the empty defaults and the
      // load then overwrote the result — the weights never decayed at all.
      this.applyRetention(Date.now());
      return { restored, stale: staleTraceIds.size };
    }

    /**
     * Bind a restored word state onto a live one. The FSRS fields default to
     * the fresh-word curve on old records, and a missing `dueAt` resets to
     * `now` so a legacy word reviews promptly. Shared by the store restore
     * and the bootstrap import — the same wire value lands in the same
     * structure whichever layout carried it.
     */
    protected bindWordState(current: WordState, state: Omit<WordState, 'word'>, now: number): void {
      current.traceId = state.traceId;
      current.taughtAt = state.taughtAt;
      current.lastAskedAt = state.lastAskedAt;
      current.lastGrade = state.lastGrade;
      current.successes = state.successes;
      current.failures = state.failures;
      current.strengthHistory = Array.isArray(state.strengthHistory) ? state.strengthHistory : [];
      current.stability = typeof state.stability === 'number' && state.stability > 0 ? state.stability : FSRS_INITIAL_STABILITY;
      current.difficulty = typeof state.difficulty === 'number' ? state.difficulty : FSRS_INITIAL_DIFFICULTY;
      current.dueAt = typeof state.dueAt === 'number' ? state.dueAt : now;
      current.lastIntervalDays = typeof state.lastIntervalDays === 'number' ? state.lastIntervalDays : null;
      current.reviewHistory = parseReviewHistory(state.reviewHistory);
    }

    /** Forget a word back to fresh — the stale-encoding reset path. */
    protected resetWordState(current: WordState): void {
      current.traceId = null;
      current.taughtAt = null;
      current.lastAskedAt = null;
      current.lastGrade = null;
      current.successes = 0;
      current.failures = 0;
      current.reviewHistory = [];
    }

    /**
     * Adopt every persisted learning-state field onto the live teacher.
     *
     * ONE adoption path for BOTH wire layouts: the store's nested
     * `learningState` object and the bootstrap record (whose caller merges
     * its record-hoisted fields into the same shape before calling). Every
     * field is parsed by persistenceCodecs, so a malformed row drops in one
     * place instead of being handled (or not) in four.
     */
    protected adoptLearningState(raw: unknown): void {
      const ls = asRecord(raw);
      if (ls === null) return;

      // The tiny language model.
      const weights = asRecord(ls.compositionWeights);
      if (weights !== null) {
        this.compositionWeights.clear();
        for (const [key, value] of Object.entries(weights)) {
          if (typeof value === 'number' && Number.isFinite(value)) this.compositionWeights.set(key, value);
        }
        this.compositionWeightsEpoch += 1;
      }
      // L3 (19.2/19.3): the decay clocks (absent on legacy records).
      const weightMeta = asRecord(ls.compositionWeightMeta);
      if (weightMeta !== null) {
        this.compositionWeightMeta.clear();
        for (const [key, value] of parseFiniteMap(weightMeta)) this.compositionWeightMeta.set(key, value);
        this.compositionWeightsEpoch += 1;
      }
      for (const [key, value] of parseFiniteMap(ls.behaviorOutcomeAt)) {
        this.behaviorOutcomeAt.set(key as BehaviorOption, value);
      }
      // Phase 24.3 (additive): calibration evidence.
      if (asRecord(ls.calibration) !== null) this.calibration.restore(ls.calibration);
      const behaviorWeights = asRecord(ls.behaviorWeights);
      if (behaviorWeights !== null) this.behaviorWeights = { ...(behaviorWeights as BehaviorWeights) };
      const behaviorOutcomes = asRecord(ls.behaviorOutcomes);
      if (behaviorOutcomes !== null) {
        for (const option of Object.keys(this.behaviorOutcomes) as BehaviorOption[]) {
          const row = asRecord(behaviorOutcomes[option]);
          if (row !== null && typeof row.wins === 'number' && typeof row.losses === 'number') {
            this.behaviorOutcomes[option] = { wins: row.wins, losses: row.losses };
          }
        }
      }
      const goalHistory = asRecord(ls.goalHistory);
      if (goalHistory !== null) {
        for (const [type, value] of Object.entries(goalHistory)) {
          const key = type as GoalType;
          const row = asRecord(value);
          if (key in this.goalHistory && row !== null && typeof row.completed === 'number' && typeof row.abandoned === 'number') {
            this.goalHistory[key] = { completed: row.completed, abandoned: row.abandoned };
          }
        }
      }
      // L2 (20.4) MIGRATION: legacy earned λ seeds equivalent kernel evidence,
      // so teacher-dependence does not reset to scaffolded on upgrade.
      if (asRecord(ls.fadeState) !== null) this.seedLegacyFadeState(ls.fadeState as { lambda?: Record<string, number> });
      const exposure = asRecord(ls.exposureCounts);
      if (exposure !== null) {
        this.exposureCounts.clear();
        for (const [word, value] of parseFiniteMap(exposure)) this.exposureCounts.set(word, value);
        this.exposureEpoch += 1;
      }
      const encounters = asRecord(ls.encounterCounts);
      if (encounters !== null) {
        this.encounterCounts.clear();
        for (const [word, value] of parseFiniteMap(encounters)) this.encounterCounts.set(word, value);
        this.exposureEpoch += 1;
      }
      // P-curriculum: weak drills, stalled goals, ingestion cursors.
      const drillFailures = asRecord(ls.drillFailures);
      if (drillFailures !== null) {
        this.drillFailures.clear();
        for (const [concept, value] of parseCountMap(drillFailures)) this.drillFailures.set(concept, value);
      }
      const goalStalls = asRecord(ls.goalStalls);
      if (goalStalls !== null) {
        this.goalStalls.clear();
        for (const [target, value] of parseCountMap(goalStalls)) this.goalStalls.set(target, value);
      }
      const cursors = asRecord(ls.curriculumCursors);
      if (cursors !== null) {
        this.curriculumCursors.clear();
        for (const [id, rows] of parseCountMap(cursors, 0)) this.curriculumCursors.set(id, rows);
      }
      // The grader check's verdicts: a judge measured unable to judge stays
      // gated until re-measured.
      const graderTrust = asRecord(ls.graderTrust);
      if (graderTrust !== null) {
        this.graderTrust.clear();
        for (const [name, entry] of parseGraderTrust(graderTrust)) this.graderTrust.set(name, entry);
      }
      // Ingested edges + the standing hypothesis tier (M5).
      if (Array.isArray(ls.relations)) {
        this.chaperoneRelations = parseRelations(ls.relations);
        this.chaperoneRelationsEpoch += 1;
        this.invalidateRelations();
      }
      if (Array.isArray(ls.hypothesisEdges)) {
        this.hypothesisEdges = parseHypothesisEdges(ls.hypothesisEdges);
        this.hypothesisEdgesEpoch += 1;
      }
      if (Array.isArray(ls.compiledRules)) {
        this.compiledRules = parseCompiledRules(ls.compiledRules);
      }
      // R5: learned rewrite rules, denials, the one-shot stop ledger, stats.
      for (const rule of parseRewriteRules(ls.rewriteRules)) {
        try {
          this.ruleStore.register(rule);
        } catch {
          // An unregisterable rule is not a rule — dropped.
        }
      }
      for (const denial of parseRewriteDenials(ls.rewriteDenials)) {
        this.ruleStore.recordDenial(denial);
      }
      if (Array.isArray(ls.ruleResolutions)) {
        this.ruleResolutions.clear();
        for (const id of parseStringSet(ls.ruleResolutions)) this.ruleResolutions.add(id);
      }
      const ruleStats = asRecord(ls.rewriteRuleStats);
      if (ruleStats !== null) {
        for (const [id, value] of Object.entries(ruleStats)) {
          const rule = this.ruleStore.get(id);
          const row = asRecord(value);
          if (rule === undefined || row === null) continue;
          if (typeof row.uses === 'number') rule.useCount = row.uses;
          if (typeof row.lastUsedAt === 'number') rule.lastUsedAt = row.lastUsedAt;
        }
      }
      if (Array.isArray(ls.answerGrades)) {
        this.answerGrades = parseAnswerGrades(ls.answerGrades, ANSWER_GRADES_CAP);
      }
      // P7: the world-feedback credit map.
      if (Array.isArray(ls.authoredAnswers)) {
        this.authoredAnswers.clear();
        for (const [utterance, entry] of parseAuthoredAnswers(ls.authoredAnswers)) {
          this.authoredAnswers.set(utterance, entry);
        }
      }
      // P8: the confidence overlay and the confirmed-false store.
      const edgeConfidence = asRecord(ls.edgeConfidence);
      if (edgeConfidence !== null) {
        this.edgeConfidence.clear();
        for (const [key, value] of parseFiniteMap(edgeConfidence)) this.edgeConfidence.set(key, value);
        this.edgeConfidenceEpoch += 1;
      }
      const edgeSources = asRecord(ls.edgeSources);
      if (edgeSources !== null) {
        this.edgeSources.clear();
        for (const [key, value] of parseEdgeSources(edgeSources)) this.edgeSources.set(key, value);
        this.edgeSourcesEpoch += 1;
      }
      if (Array.isArray(ls.negations)) {
        this.negations = parseNegations(ls.negations);
        this.negationsEpoch += 1;
      }
      if (Array.isArray(ls.resolvedSweepConflicts)) {
        this.resolvedSweepConflicts = parseStringSet(ls.resolvedSweepConflicts);
      }
      const importedMeta = asRecord(ls.bootstrapImportedMeta);
      if (importedMeta !== null && typeof importedMeta.generatedAt === 'string' && typeof importedMeta.words === 'number') {
        this.bootstrapImportedMeta = { generatedAt: importedMeta.generatedAt, words: importedMeta.words };
      }
      if (asRecord(ls.graderReliability) !== null) {
        this.reliabilityModel.restore(ls.graderReliability as ReliabilitySnapshot);
      }
      this.restoreProducedCues(ls.producedCues, ls.cueConfidence as Record<string, number> | undefined);
    }

    /**
     * Re-adopt the cues the observer has actually spoken. Only cues still
     * backed by a taught trace are kept, so a pruned or stale exchange can
     * never push the numerator past the denominator.
     *
     * Call AFTER the trace loop has rebuilt `taughtConversationCues`.
     */
    protected restoreProducedCues(cues: unknown, confidence?: Record<string, number>): void {
      if (Array.isArray(cues)) {
        for (const cue of cues) {
          if (typeof cue !== 'string' || !this.taughtConversationCues.has(cue)) continue;
          this.producedConversationCues.add(cue);
          const score = confidence?.[cue];
          if (typeof score === 'number') this.cueConfidence.set(cue, score);
        }
        this.producedCuesEpoch += 1;
        return;
      }
      // A record written before this field existed. An empty array means
      // "genuinely none produced" and is honoured above; only a MISSING field
      // falls through to recovery.
      this.recoverProducedCuesFromTraces();
    }

    /**
     * Recover the produced set from recorded evidence: accessCount starts at
     * zero and only a recall increments it, so a conversation trace with at
     * least one access was demonstrably produced. Traces never recalled stay
     * out — the count is measured, never inferred.
     */
    protected recoverProducedCuesFromTraces(): void {
      for (const trace of this.session.observer.getMemoryBank().all()) {
        if (trace.metadata?.kind !== 'conversation' || (trace.accessCount ?? 0) < 1) continue;
        const cue = trace.metadata.cue;
        if (typeof cue === 'string' && this.taughtConversationCues.has(cue)) {
          this.producedConversationCues.add(cue);
        }
      }
    }

    /** Rebuild the composition transition weights from the observer's own
     *  strong creative traces — the tiny language model, reconstructed from
     *  memory (the handover's fluency signal must survive a reload). */
    protected rebuildCompositionWeightsFromMemory(): void {
      const bank = this.session.observer.getMemoryBank();
      for (const trace of bank.all()) {
        if (trace.metadata?.kind !== 'creative') continue;
        const score = typeof trace.metadata.score === 'number' ? trace.metadata.score : 0.7;
        if (score < creativeReinforceScore()) continue;
        bumpAgedWeights(this.compositionWeights, this.compositionWeightMeta, [trace.content], CREATIVE_GRADE_DELTA);
        this.compositionWeightsEpoch += 1;
      }
    }

    private hasUnflushedMutation = false;

    /**
     * Throttled persistence hook: only every `persistEvery`-th action schedules
     * a background timer, while `hasUnflushedMutation` ensures an explicit
     * `flush()` never drops trailing mutations below the throttle modulus.
     */
    maybePersist(): void {
      this.hasUnflushedMutation = true;
      this.persistCounter += 1;
      if (this.persistCounter % this.persistEvery === 0) {
        this.schedulePersist();
      }
    }

    /**
     * Coalesce a burst of mutations into one write. One autonomous cycle fires
     * a dozen mutations; without this each would re-serialize the whole record
     * and the writes would queue up faster than they drain.
     */
    protected schedulePersist(): void {
      if (this.persistence === null) return;
      this.hasUnflushedMutation = true;
      const now = Date.now();
      if (this.dirtySince === null) this.dirtySince = now;
      // A continuous stream of mutations must still reach storage: past the
      // ceiling the pending write goes out instead of being deferred again.
      if (now - this.dirtySince >= PERSIST_MAX_DELAY_MS) {
        this.runScheduledPersist();
        return;
      }
      if (this.persistTimer !== null) clearTimeout(this.persistTimer);
      this.persistTimer = setTimeout(() => this.runScheduledPersist(), PERSIST_DEBOUNCE_MS);
    }

    protected runScheduledPersist(): void {
      if (this.persistTimer !== null) {
        clearTimeout(this.persistTimer);
        this.persistTimer = null;
      }
      this.dirtySince = null;
      this.hasUnflushedMutation = false;
      void this.persistAll();
    }

    /**
     * Write any coalesced mutation immediately and wait for every queued write
     * to land. Call this before the page goes away — a debounced save that
     * never ran is a lost lesson.
     */
    async flush(): Promise<void> {
      if (this.persistence === null) return;
      const pending = this.persistTimer !== null || this.dirtySince !== null || this.hasUnflushedMutation;
      if (this.persistTimer !== null) {
        clearTimeout(this.persistTimer);
        this.persistTimer = null;
      }
      this.dirtySince = null;
      this.hasUnflushedMutation = false;
      if (pending) {
        await this.persistAll();
        return;
      }
      await this.persistChain;
    }

    /**
     * Persist the complete learning record (word states + serialized traces).
     * Failures are logged, never thrown: a broken store must not break school.
     * Each save also appends a strength sample to the word's retention history.
     */
    async persistAll(): Promise<void> {
      if (this.persistence === null) return;
      this.hasUnflushedMutation = false;
      const run = this.persistChain.then(() => this.writeRecord());
      // The chain must survive a failed write, or every later save is skipped.
      this.persistChain = run.catch(() => {});
      return run;
    }

    protected async writeRecord(): Promise<void> {
      if (this.persistence === null) return;
      try {
        const bank = this.session.observer.getMemoryBank();
        const now = Date.now();
        const liveTraceOrder: TraceLike[] = [];
        const liveTraceIds = new Set<string>();
        const pushLiveTrace = (trace: TraceLike | undefined): void => {
          if (trace === undefined || liveTraceIds.has(trace.id)) return;
          liveTraceIds.add(trace.id);
          liveTraceOrder.push(trace);
        };

        for (const state of this.states.values()) {
          if (state.traceId === null) continue;
          const liveTrace = bank.get(state.traceId);
          if (liveTrace !== undefined) {
            pushLiveTrace(liveTrace);
            const hist = state.strengthHistory;
            const last = hist.length > 0 ? hist[hist.length - 1] : undefined;
            if (last === undefined || Math.abs(last.strength - liveTrace.strength) > 1e-9) {
              hist.push({ at: now, strength: liveTrace.strength });
              while (hist.length > 100) hist.shift();
            }
          }
        }
        // Conversation exchanges, memorized creative answers, gaps, BELIEFS
        // and GOALS are traces too — the observer's full learning record must
        // survive restart, including its self-knowledge and its plans.
        for (const trace of bank.all()) {
          const kind = trace.metadata?.kind;
          if (
            (kind === 'conversation' && !this.conversationTraceIds.has(trace.id)) ||
            (kind === 'creative' && !this.creativeMemoryIds.has(trace.id)) ||
            (kind === 'gap' && !this.gapTraceIds.has(trace.id)) ||
            kind === 'belief' ||
            kind === 'goal' ||
            kind === 'taught-magnitude' ||
            kind === 'taught-unit-scale' ||
            kind === 'material-property' ||
            kind === 'seen-quantity' ||
            kind === 'taught-part-count' ||
            kind === 'taught-procedure' ||
            kind === 'taught-causal' ||
            kind === 'taught-order'
          ) {
            pushLiveTrace(trace);
          }
        }
        for (const traceId of this.conversationTraceIds) pushLiveTrace(bank.get(traceId));
        for (const traceId of this.creativeMemoryIds) pushLiveTrace(bank.get(traceId));
        for (const traceId of this.gapTraceIds) pushLiveTrace(bank.get(traceId));

        const canIncremental =
          typeof this.persistence.upsertTraces === 'function' &&
          typeof this.persistence.upsertWordStates === 'function' &&
          this.persistedTraceStamps !== null &&
          this.persistedWordStamps !== null;

        const relSyncNow = {
          relEpoch: this.chaperoneRelationsEpoch,
          relLen: this.chaperoneRelations.length,
          hypEpoch: this.hypothesisEdgesEpoch,
          hypLen: this.hypothesisEdges.length,
          confEpoch: this.edgeConfidenceEpoch,
          confSize: this.edgeConfidence.size,
          srcEpoch: this.edgeSourcesEpoch,
          srcSize: this.edgeSources.size,
          negEpoch: this.negationsEpoch,
          negLen: this.negations.length,
          grownEpoch: this.grownWordsEpoch,
          grownSize: this.grownWords.size,
          compEpoch: this.compositionWeightsEpoch,
          compSize: this.compositionWeights.size,
          metaSize: this.compositionWeightMeta.size,
          cuesEpoch: this.producedCuesEpoch,
          cuesSize: this.producedConversationCues.size,
          cueConfSize: this.cueConfidence.size,
          expEpoch: this.exposureEpoch,
          expSize: this.exposureCounts.size,
          encSize: this.encounterCounts.size
        };

        const canUpsertLearningFields =
          canIncremental &&
          typeof this.persistence.upsertLearningState === 'function' &&
          this.persistedRelationsSync !== null;

        // Lightweight deliberative learning state fields (all 200k-entry maps
        // — relations, grownWords, compositionWeights/Meta, exposure/encounter
        // counts, producedCues/cueConfidence — are delta-gated by epoch!).
        const coreLearningFields: Record<string, unknown> = {
          vocabularyScheme: BOOTSTRAP_VOCABULARY_SCHEME,
          behaviorOutcomeAt: Object.fromEntries(this.behaviorOutcomeAt),
          calibration: this.calibration.snapshot(),
          behaviorWeights: this.behaviorWeights,
          behaviorOutcomes: this.behaviorOutcomes,
          goalHistory: this.goalHistory,
          drillFailures: Object.fromEntries(this.drillFailures),
          goalStalls: Object.fromEntries(this.goalStalls),
          graderTrust: Object.fromEntries(this.graderTrust),
          curriculumCursors: Object.fromEntries(this.curriculumCursors),
          compiledRules: this.compiledRules,
          answerGrades: this.answerGrades,
          resolvedSweepConflicts: [...this.resolvedSweepConflicts],
          rewriteRules: this.ruleStore
            .all()
            .filter((rule) => rule.origin !== 'authored')
            .map((rule) => ({ ...rule })),
          rewriteDenials: this.ruleStore.allDenials(),
          ruleResolutions: [...this.ruleResolutions],
          rewriteRuleStats: Object.fromEntries(
            this.ruleStore
              .all()
              .filter((rule) => rule.useCount > 0 || rule.lastUsedAt !== undefined)
              .map((rule) => [
                rule.id,
                { uses: rule.useCount, lastUsedAt: rule.lastUsedAt ?? rule.createdAt }
              ])
          ),
          authoredAnswers: [...this.authoredAnswers.entries()].map(([utterance, entry]) => ({
            utterance,
            traceIds: entry.traceIds,
            at: entry.at,
            score: typeof entry.score === 'number' ? entry.score : undefined,
            provider: typeof entry.provider === 'string' ? entry.provider : undefined,
            template: typeof entry.template === 'string' ? entry.template : undefined
          })),
          bootstrapImportedMeta: this.bootstrapImportedMeta,
          graderReliability: this.reliabilityModel.snapshot()
        };

        const buildFullLearningState = (): Record<string, unknown> => {
          const full: Record<string, unknown> = {};
          for (const key of LEARNING_STATE_KEY_ORDER) {
            if (key === 'grownWords') full[key] = this.grownWordList();
            else if (key === 'relations') full[key] = this.chaperoneRelations;
            else if (key === 'hypothesisEdges') full[key] = this.hypothesisEdges;
            else if (key === 'edgeConfidence') full[key] = Object.fromEntries(this.edgeConfidence);
            else if (key === 'edgeSources') full[key] = Object.fromEntries(this.edgeSources);
            else if (key === 'negations') full[key] = this.negations;
            else if (key === 'compositionWeights') full[key] = Object.fromEntries(this.compositionWeights);
            else if (key === 'compositionWeightMeta') full[key] = Object.fromEntries(this.compositionWeightMeta);
            else if (key === 'exposureCounts') full[key] = Object.fromEntries(this.exposureCounts);
            else if (key === 'encounterCounts') full[key] = Object.fromEntries(this.encounterCounts);
            else if (key === 'producedCues') full[key] = [...this.producedConversationCues];
            else if (key === 'cueConfidence') full[key] = Object.fromEntries(this.cueConfidence);
            else full[key] = coreLearningFields[key];
          }
          return full;
        };

        if (!canIncremental) {
          const traces: SerializedTrace[] = [];
          const nextTraceStamps = new Map<string, PersistedTraceStamp>();
          for (const liveTrace of liveTraceOrder) {
            const data = bank.serializeTrace(liveTrace.id);
            if (data !== null) {
              traces.push(data);
              nextTraceStamps.set(liveTrace.id, stampTrace(liveTrace, data.utilityExtra ?? 0));
            }
          }
          const touchedWords = [...this.states.values()].filter(isTouchedWordState);
          const nextWordStamps = new Map<string, PersistedWordStamp>();
          for (const ws of touchedWords) nextWordStamps.set(ws.word.word, stampWord(ws));

          const fullLearningState = buildFullLearningState();
          await Promise.all([
            this.persistence.saveWordStates(touchedWords),
            this.persistence.saveTraces(traces),
            this.persistence.saveLearningState(fullLearningState),
            this.persistence.saveEpisodicMemory(this.episodic.serialize())
          ]);

          if (
            typeof this.persistence.upsertTraces === 'function' &&
            typeof this.persistence.upsertWordStates === 'function'
          ) {
            this.persistedTraceStamps = nextTraceStamps;
            this.persistedWordStamps = nextWordStamps;
            this.persistedRelationsSync = relSyncNow;
          }
          return;
        }

        // Incremental dirty-set path (Track 4A & Phase 17D 10ms cooperative slicing)
        const yieldSlice = (): Promise<void> =>
          new Promise<void>((resolve) =>
            typeof setImmediate === 'function' ? setImmediate(resolve) : setTimeout(resolve, 0)
          );
        let sliceStartedAt = Date.now();

        const prevTraceStamps = this.persistedTraceStamps!;
        const nextTraceStamps = new Map<string, PersistedTraceStamp>();
        const dirtyTraces: SerializedTrace[] = [];
        for (const liveTrace of liveTraceOrder) {
          const extra = bank.utilityExtraOf?.(liveTrace.id) ?? 0;
          const stamp = stampTrace(liveTrace, extra);
          nextTraceStamps.set(liveTrace.id, stamp);
          if (!sameTraceStamp(prevTraceStamps.get(liveTrace.id), stamp)) {
            const data = bank.serializeTrace(liveTrace.id);
            if (data !== null) dirtyTraces.push(data);
          }
          if (Date.now() - sliceStartedAt >= 10) {
            await yieldSlice();
            sliceStartedAt = Date.now();
          }
        }
        const deletedTraceIds: string[] = [];
        for (const oldId of prevTraceStamps.keys()) {
          if (!nextTraceStamps.has(oldId)) deletedTraceIds.push(oldId);
        }

        const prevWordStamps = this.persistedWordStamps!;
        const nextWordStamps = new Map<string, PersistedWordStamp>();
        const dirtyWords: WordState[] = [];
        for (const state of this.states.values()) {
          if (!isTouchedWordState(state)) continue;
          const stamp = stampWord(state);
          nextWordStamps.set(state.word.word, stamp);
          if (!sameWordStamp(prevWordStamps.get(state.word.word), stamp)) {
            dirtyWords.push(state);
          }
          if (Date.now() - sliceStartedAt >= 10) {
            await yieldSlice();
            sliceStartedAt = Date.now();
          }
        }
        const deletedWords: string[] = [];
        for (const oldWord of prevWordStamps.keys()) {
          if (!nextWordStamps.has(oldWord)) deletedWords.push(oldWord);
        }

        // Yield once to the event loop before encoding/writing dirty SQLite rows
        // so queued HTTP requests (`/api/chat`, `/api/state`) run without stall.
        await yieldSlice();

        let learningWrite: Promise<void>;
        if (canUpsertLearningFields) {
          const prevSync = this.persistedRelationsSync!;
          const deltaLearningFields: Record<string, unknown> = { ...coreLearningFields };
          if (prevSync.grownEpoch !== relSyncNow.grownEpoch || prevSync.grownSize !== relSyncNow.grownSize) {
            deltaLearningFields.grownWords = this.grownWordList();
          }
          if (prevSync.relEpoch !== relSyncNow.relEpoch || prevSync.relLen !== relSyncNow.relLen) {
            deltaLearningFields.relations = this.chaperoneRelations;
          }
          if (prevSync.hypEpoch !== relSyncNow.hypEpoch || prevSync.hypLen !== relSyncNow.hypLen) {
            deltaLearningFields.hypothesisEdges = this.hypothesisEdges;
          }
          if (prevSync.confEpoch !== relSyncNow.confEpoch || prevSync.confSize !== relSyncNow.confSize) {
            deltaLearningFields.edgeConfidence = Object.fromEntries(this.edgeConfidence);
          }
          if (prevSync.srcEpoch !== relSyncNow.srcEpoch || prevSync.srcSize !== relSyncNow.srcSize) {
            deltaLearningFields.edgeSources = Object.fromEntries(this.edgeSources);
          }
          if (prevSync.negEpoch !== relSyncNow.negEpoch || prevSync.negLen !== relSyncNow.negLen) {
            deltaLearningFields.negations = this.negations;
          }
          if (
            prevSync.compEpoch !== relSyncNow.compEpoch ||
            prevSync.compSize !== relSyncNow.compSize ||
            prevSync.metaSize !== relSyncNow.metaSize
          ) {
            deltaLearningFields.compositionWeights = Object.fromEntries(this.compositionWeights);
            deltaLearningFields.compositionWeightMeta = Object.fromEntries(this.compositionWeightMeta);
          }
          if (
            prevSync.cuesEpoch !== relSyncNow.cuesEpoch ||
            prevSync.cuesSize !== relSyncNow.cuesSize ||
            prevSync.cueConfSize !== relSyncNow.cueConfSize
          ) {
            deltaLearningFields.producedCues = [...this.producedConversationCues];
            deltaLearningFields.cueConfidence = Object.fromEntries(this.cueConfidence);
          }
          if (
            prevSync.expEpoch !== relSyncNow.expEpoch ||
            prevSync.expSize !== relSyncNow.expSize ||
            prevSync.encSize !== relSyncNow.encSize
          ) {
            deltaLearningFields.exposureCounts = Object.fromEntries(this.exposureCounts);
            deltaLearningFields.encounterCounts = Object.fromEntries(this.encounterCounts);
          }
          learningWrite = this.persistence.upsertLearningState!(deltaLearningFields, LEARNING_STATE_KEY_ORDER);
        } else {
          learningWrite = this.persistence.saveLearningState(buildFullLearningState());
        }

        await Promise.all([
          this.persistence.upsertWordStates!(dirtyWords, deletedWords),
          this.persistence.upsertTraces!(dirtyTraces, deletedTraceIds),
          learningWrite,
          this.persistence.saveEpisodicMemory(this.episodic.serialize())
        ]);

        this.persistedTraceStamps = nextTraceStamps;
        this.persistedWordStamps = nextWordStamps;
        this.persistedRelationsSync = relSyncNow;
      } catch (error) {
        console.warn('persistence save failed', error);
      }
    }

    /**
     * Import a headlessly-trained bootstrap record into this session: restore
     * every trace into the memory bank, bind the word states, load the
     * conversation exchanges, and apply the definitions. Identical semantics
     * to a fresh-session persistence restore — so the app can reach an
     * "initially trained" state in one step instead of hours of UI teaching.
     */
    importBootstrap(record: BootstrapRecord): { restored: number; conversations: number; definitions: number; droppedWords: number; stale: number } {
      if (
        record.version < BOOTSTRAP_MIN_SUPPORTED_VERSION ||
        record.version > BOOTSTRAP_VERSION ||
        record.vocabularyScheme !== BOOTSTRAP_VOCABULARY_SCHEME
      ) {
        throw new Error('bootstrap vocabulary encoding is incompatible; regenerate it with npm run train');
      }
      const bank = this.session.observer.getMemoryBank();
      let restored = 0;
      let conversations = 0;
      let stale = 0;
      let droppedWords = 0;

      for (const data of record.traces) {
        if (isStaleEncoding(data)) {
          // Pre-encoding-era trace — rejected silently for years; count it so
          // the caller can report why the record restored fewer than exported.
          stale += 1;
          continue;
        }
        // Deduplicated records omit the per-trace basis copy — reconstruct it
        // from the record header. Legacy records carry primes per trace.
        const primes = data.primes.length === 0 && record.primeBasis !== undefined ? record.primeBasis : data.primes;
        const trace = bank.restoreTrace(
          record.encoding === 'q16' ? { ...data, primes, amplitudes: data.amplitudes.map((a) => a / 65535) } : { ...data, primes }
        );
        if (trace !== null) {
          restored += 1;
          if (trace.metadata?.kind === 'belief') {
            const beliefKind = String(trace.metadata.beliefKind ?? '');
            const about = String(trace.metadata.about ?? '');
            if (about.length > 0) this.beliefsStored.add(`${beliefKind}:${about}`);
          }
          if (trace.metadata?.kind === 'conversation' && typeof trace.metadata.cue === 'string') {
            this.conversationTraceIds.add(trace.id);
            this.taughtConversationCues.add(trace.metadata.cue);
            conversations += 1;
          }
          if (trace.metadata?.kind === 'creative') {
            this.creativeMemoryIds.add(trace.id);
            if (typeof trace.metadata.uttered === 'string') {
              this.creativeUtteredKeys.add(trace.metadata.uttered);
            }
          }
          if (trace.metadata?.kind === 'gap' && typeof trace.metadata.uttered === 'string') {
            this.gapUtterances.add(trace.metadata.uttered);
            this.gapMissCounts.set(trace.metadata.uttered, 1);
            this.gapTraceIds.add(trace.id);
          }
        }
      }

      // VOCABULARY GROWTH: grown words come back with their exact signatures
      // before the word states are matched (including multi-word STEM terms).
      if (record.learningState !== undefined && Array.isArray(record.learningState.grownWords)) {
        this.growVocabulary(grownWordEntries(record.learningState.grownWords), { allowMultiWord: true });
      }

      for (const state of record.wordStates) {
        const current = this.states.get(state.word);
        // A word this deck does not teach, or a state bound to a trace that
        // failed to restore, can never be bound here — count the drop so the
        // import summary reports it instead of losing it silently.
        if (!current || state.traceId === null || bank.get(state.traceId) === undefined) {
          droppedWords += 1;
          continue;
        }
        this.bindWordState(current, state, Date.now());
      }

      const definitions = this.applyDefinitions(record.definitions);
      // ONE ADOPTION PATH: the record's hoisted fields and its nested
      // learningState are merged into the store's layout, so import and
      // reload cannot drift field by field (import used to silently skip
      // hypothesisEdges and rewriteRuleStats). Record-hoisted values win
      // when present; nested values are the fallback.
      const nested = asRecord(record.learningState) ?? {};
      this.adoptLearningState({
        ...nested,
        relations: record.relations ?? nested.relations,
        compiledRules: record.compiledRules ?? nested.compiledRules,
        answerGrades: record.answerGrades ?? nested.answerGrades,
        edgeConfidence: record.edgeConfidence ?? nested.edgeConfidence,
        edgeSources: record.edgeSources ?? nested.edgeSources,
        negations: record.negations ?? nested.negations,
        resolvedSweepConflicts: record.resolvedSweepConflicts ?? nested.resolvedSweepConflicts,
        rewriteRules: record.rewriteRules ?? nested.rewriteRules,
        rewriteDenials: record.rewriteDenials ?? nested.rewriteDenials,
        ruleResolutions: record.ruleResolutions ?? nested.ruleResolutions,
        authoredAnswers: record.authoredAnswers ?? nested.authoredAnswers,
        behaviorWeights: record.driveWeights ?? nested.behaviorWeights,
        goalHistory: record.goalHistory ?? nested.goalHistory
      });
      this.persistedTraceStamps = null;
      this.persistedWordStamps = null;
      this.persistedRelationsSync = null;
      this.rebuildLearnedOperators();
      return { restored, conversations, definitions, droppedWords, stale };
    }

    /**
     * Assemble the current session into an exportable bootstrap record — the
     * same shape the batch trainer writes, so a session can be moved between
     * machines (or into a fresh browser) with one import.
     */
    exportBootstrap(deck = 'en-20000'): BootstrapRecord {
      const bank = this.session.observer.getMemoryBank();
      const traces: BootstrapRecord['traces'] = [];
      const wordStates: BootstrapRecord['wordStates'] = [];
      const now = new Date().toISOString();

      // The field's prime basis — every trace carried the identical 256-prime
      // array; store it once and drop the per-trace copy.
      const firstTrace = bank.all()[0];
      const primeBasis: number[] = firstTrace !== undefined ? [...firstTrace.primes] : [];
      const dedupPrimes = (primes: readonly number[]): number[] =>
        primeBasis.length > 0 && primes.length === primeBasis.length && primes.every((p, i) => p === primeBasis[i]) ? [] : [...primes];

      // Record-level compact encoding: amplitudes are quantized to uint16
      // fixed-point (the moment's per-prime distribution is stored to 1/65535
      // resolution — nothing below noise), and review histories are capped at
      // the last 20 events (enough for any trend the report reads).
      const quantize = (amplitudes: readonly number[]): number[] =>
        amplitudes.map((value) => Math.max(0, Math.min(65535, Math.round(value * 65535))));

      const seenTraceIds = new Set<string>();
      for (const state of this.states.values()) {
        if (state.traceId === null) continue;
        const trace = bank.serializeTrace(state.traceId);
        if (trace !== null) {
          seenTraceIds.add(trace.id);
          traces.push({ ...trace, primes: dedupPrimes(trace.primes), amplitudes: quantize(trace.amplitudes) });
        }
        wordStates.push({
          word: state.word.word,
          traceId: state.traceId,
          taughtAt: state.taughtAt,
          lastAskedAt: state.lastAskedAt,
          lastGrade: state.lastGrade,
          successes: state.successes,
          failures: state.failures,
          strengthHistory: state.strengthHistory.slice(-20),
          stability: state.stability,
          difficulty: state.difficulty,
          dueAt: state.dueAt,
          lastIntervalDays: state.lastIntervalDays,
          reviewHistory: state.reviewHistory.slice(-20)
        });
      }
      for (const trace of bank.all()) {
        if (trace.metadata?.kind !== 'conversation' && trace.metadata?.kind !== 'creative' && trace.metadata?.kind !== 'gap' && trace.metadata?.kind !== 'belief' && trace.metadata?.kind !== 'goal') continue;
        if (seenTraceIds.has(trace.id)) continue;
        const data = bank.serializeTrace(trace.id);
        if (data !== null) {
          seenTraceIds.add(data.id);
          traces.push({ ...data, primes: dedupPrimes(data.primes), amplitudes: quantize(data.amplitudes) });
        }
      }

      const definitions: BootstrapRecord['definitions'] = [];
      for (const state of this.states.values()) {
        if (state.word.definition.trim().length === 0 || state.word.example.trim().length === 0) continue;
        definitions.push({ word: state.word.word, definition: state.word.definition, example: state.word.example });
      }

      const weights: Record<string, number> = {};
      for (const option of Object.keys(this.behaviorWeights) as BehaviorOption[]) {
        const value = this.behaviorWeights[option];
        if (value !== undefined) weights[option] = value;
      }
      const goalHistory: Record<string, { completed: number; abandoned: number }> = {};
      for (const [type, record] of Object.entries(this.goalHistory)) {
        if (record.completed > 0 || record.abandoned > 0) goalHistory[type] = { ...record };
      }
      // The FULL higher-order state, so a headlessly-trained record handed to
      // the web restores the entire teacher (its tiny language model, its
      // outcome history, its handover λ, its exposure).
      const learningState: BootstrapRecord['learningState'] = {
        compositionWeights: Object.fromEntries(this.compositionWeights),
        // L3 (19.2/19.3): the decay clocks ride the record (additive fields).
        compositionWeightMeta: Object.fromEntries(this.compositionWeightMeta),
        behaviorOutcomeAt: Object.fromEntries(this.behaviorOutcomeAt),
        behaviorOutcomes: Object.fromEntries(
          Object.entries(this.behaviorOutcomes).map(([option, record]) => [option, { ...record }])
        ) as Record<string, { wins: number; losses: number }>,
        // L2 (20.4): fadeState is GONE — λ derives from the trust kernel; its
        // evidence rides graderReliability below.
        exposureCounts: Object.fromEntries(this.exposureCounts),
        encounterCounts: Object.fromEntries(this.encounterCounts),
        drillFailures: Object.fromEntries(this.drillFailures),
        // TASKS.md #18 (additive): stalled goals per target.
        goalStalls: Object.fromEntries(this.goalStalls),
        graderTrust: Object.fromEntries(this.graderTrust),
        curriculumCursors: Object.fromEntries(this.curriculumCursors),
        grownWords: this.grownWordList(),
        producedCues: [...this.producedConversationCues],
        cueConfidence: Object.fromEntries(this.cueConfidence),
        bootstrapImportedMeta: this.bootstrapImportedMeta ?? undefined,
        graderReliability: this.reliabilityModel.snapshot()
      };

      return {
        version: BOOTSTRAP_VERSION,
        vocabularyScheme: BOOTSTRAP_VOCABULARY_SCHEME,
        deck,
        generatedAt: now,
        encoding: 'q16' as const,
        primeBasis: primeBasis.length > 0 ? primeBasis : undefined,
        source: {
          words: wordStates.map((state) => state.word),
          conversation: this.conversationTraceIds.size > 0,
          definitionsFilled: definitions.length > 0
        },
        traces,
        wordStates,
        definitions,
        relations: this.chaperoneRelations.length > 0 ? this.chaperoneRelations : undefined,
        compiledRules: this.compiledRules.length > 0 ? this.compiledRules : undefined,
        answerGrades: this.answerGrades.length > 0 ? this.answerGrades : undefined,
        edgeConfidence:
          this.edgeConfidence.size > 0 ? Object.fromEntries(this.edgeConfidence) : undefined,
        edgeSources: this.edgeSources.size > 0 ? Object.fromEntries(this.edgeSources) : undefined,
        negations: this.negations.length > 0 ? this.negations : undefined,
        resolvedSweepConflicts:
          this.resolvedSweepConflicts.size > 0 ? [...this.resolvedSweepConflicts] : undefined,
        rewriteRules:
          this.ruleStore.all().filter((rule) => rule.origin !== 'authored').length > 0
            ? this.ruleStore
                .all()
                .filter((rule) => rule.origin !== 'authored')
                .map((rule) => ({ ...rule }))
            : undefined,
        rewriteDenials: this.ruleStore.allDenials().length > 0 ? this.ruleStore.allDenials() : undefined,
        ruleResolutions: this.ruleResolutions.size > 0 ? [...this.ruleResolutions] : undefined,
        authoredAnswers:
          this.authoredAnswers.size > 0
            ? [...this.authoredAnswers.entries()].map(([utterance, entry]) => ({
                utterance,
                traceIds: entry.traceIds,
                at: entry.at,
                score: typeof entry.score === 'number' ? entry.score : undefined,
                provider: typeof entry.provider === 'string' ? entry.provider : undefined,
                template: typeof entry.template === 'string' ? entry.template : undefined
              }))
            : undefined,
        driveWeights: Object.keys(weights).length > 0 ? weights : undefined,
        goalHistory: Object.keys(goalHistory).length > 0 ? goalHistory : undefined,
        learningState
      };
    }

    /**
     * Async event-loop-yielding variant of `exportBootstrap` for server-side
     * portable `model.json` snapshots at 50k+ traces (Phase 4A).
     */
    async exportBootstrapAsync(deck = 'en-20000', yieldEvery = 500): Promise<BootstrapRecord> {
      const bank = this.session.observer.getMemoryBank();
      const traces: BootstrapRecord['traces'] = [];
      const wordStates: BootstrapRecord['wordStates'] = [];
      const now = new Date().toISOString();

      const firstTrace = bank.all()[0];
      const primeBasis: number[] = firstTrace !== undefined ? [...firstTrace.primes] : [];
      const dedupPrimes = (primes: readonly number[]): number[] =>
        primeBasis.length > 0 && primes.length === primeBasis.length && primes.every((p, i) => p === primeBasis[i]) ? [] : [...primes];
      const quantize = (amplitudes: readonly number[]): number[] =>
        amplitudes.map((value) => Math.max(0, Math.min(65535, Math.round(value * 65535))));

      const seenTraceIds = new Set<string>();
      let processed = 0;
      for (const state of this.states.values()) {
        if (state.traceId === null) continue;
        const trace = bank.serializeTrace(state.traceId);
        if (trace !== null) {
          seenTraceIds.add(trace.id);
          traces.push({ ...trace, primes: dedupPrimes(trace.primes), amplitudes: quantize(trace.amplitudes) });
        }
        wordStates.push({
          word: state.word.word,
          traceId: state.traceId,
          taughtAt: state.taughtAt,
          lastAskedAt: state.lastAskedAt,
          lastGrade: state.lastGrade,
          successes: state.successes,
          failures: state.failures,
          strengthHistory: state.strengthHistory.slice(-20),
          stability: state.stability,
          difficulty: state.difficulty,
          dueAt: state.dueAt,
          lastIntervalDays: state.lastIntervalDays,
          reviewHistory: state.reviewHistory.slice(-20)
        });
        processed += 1;
        if (processed % yieldEvery === 0) {
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
      }
      for (const trace of bank.all()) {
        if (
          trace.metadata?.kind !== 'conversation' &&
          trace.metadata?.kind !== 'creative' &&
          trace.metadata?.kind !== 'gap' &&
          trace.metadata?.kind !== 'belief' &&
          trace.metadata?.kind !== 'goal'
        ) {
          continue;
        }
        if (seenTraceIds.has(trace.id)) continue;
        const data = bank.serializeTrace(trace.id);
        if (data !== null) {
          seenTraceIds.add(data.id);
          traces.push({ ...data, primes: dedupPrimes(data.primes), amplitudes: quantize(data.amplitudes) });
        }
        processed += 1;
        if (processed % yieldEvery === 0) {
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
      }

      const definitions: BootstrapRecord['definitions'] = [];
      for (const state of this.states.values()) {
        if (state.word.definition.trim().length === 0 || state.word.example.trim().length === 0) continue;
        definitions.push({ word: state.word.word, definition: state.word.definition, example: state.word.example });
      }

      const weights: Record<string, number> = {};
      for (const option of Object.keys(this.behaviorWeights) as BehaviorOption[]) {
        const value = this.behaviorWeights[option];
        if (value !== undefined) weights[option] = value;
      }
      const goalHistory: Record<string, { completed: number; abandoned: number }> = {};
      for (const [type, record] of Object.entries(this.goalHistory)) {
        if (record.completed > 0 || record.abandoned > 0) goalHistory[type] = { ...record };
      }
      const learningState: BootstrapRecord['learningState'] = {
        compositionWeights: Object.fromEntries(this.compositionWeights),
        compositionWeightMeta: Object.fromEntries(this.compositionWeightMeta),
        behaviorOutcomeAt: Object.fromEntries(this.behaviorOutcomeAt),
        behaviorOutcomes: Object.fromEntries(
          Object.entries(this.behaviorOutcomes).map(([option, record]) => [option, { ...record }])
        ) as Record<string, { wins: number; losses: number }>,
        exposureCounts: Object.fromEntries(this.exposureCounts),
        encounterCounts: Object.fromEntries(this.encounterCounts),
        drillFailures: Object.fromEntries(this.drillFailures),
        goalStalls: Object.fromEntries(this.goalStalls),
        graderTrust: Object.fromEntries(this.graderTrust),
        curriculumCursors: Object.fromEntries(this.curriculumCursors),
        grownWords: this.grownWordList(),
        producedCues: [...this.producedConversationCues],
        cueConfidence: Object.fromEntries(this.cueConfidence),
        bootstrapImportedMeta: this.bootstrapImportedMeta ?? undefined,
        graderReliability: this.reliabilityModel.snapshot()
      };

      return {
        version: BOOTSTRAP_VERSION,
        vocabularyScheme: BOOTSTRAP_VOCABULARY_SCHEME,
        deck,
        generatedAt: now,
        encoding: 'q16' as const,
        primeBasis: primeBasis.length > 0 ? primeBasis : undefined,
        source: {
          words: wordStates.map((state) => state.word),
          conversation: this.conversationTraceIds.size > 0,
          definitionsFilled: definitions.length > 0
        },
        traces,
        wordStates,
        definitions,
        relations: this.chaperoneRelations.length > 0 ? this.chaperoneRelations : undefined,
        compiledRules: this.compiledRules.length > 0 ? this.compiledRules : undefined,
        answerGrades: this.answerGrades.length > 0 ? this.answerGrades : undefined,
        edgeConfidence:
          this.edgeConfidence.size > 0 ? Object.fromEntries(this.edgeConfidence) : undefined,
        edgeSources: this.edgeSources.size > 0 ? Object.fromEntries(this.edgeSources) : undefined,
        negations: this.negations.length > 0 ? this.negations : undefined,
        resolvedSweepConflicts:
          this.resolvedSweepConflicts.size > 0 ? [...this.resolvedSweepConflicts] : undefined,
        rewriteRules:
          this.ruleStore.all().filter((rule) => rule.origin !== 'authored').length > 0
            ? this.ruleStore
                .all()
                .filter((rule) => rule.origin !== 'authored')
                .map((rule) => ({ ...rule }))
            : undefined,
        rewriteDenials: this.ruleStore.allDenials().length > 0 ? this.ruleStore.allDenials() : undefined,
        ruleResolutions: this.ruleResolutions.size > 0 ? [...this.ruleResolutions] : undefined,
        authoredAnswers:
          this.authoredAnswers.size > 0
            ? [...this.authoredAnswers.entries()].map(([utterance, entry]) => ({
                utterance,
                traceIds: entry.traceIds,
                at: entry.at,
                score: typeof entry.score === 'number' ? entry.score : undefined,
                provider: typeof entry.provider === 'string' ? entry.provider : undefined,
                template: typeof entry.template === 'string' ? entry.template : undefined
              }))
            : undefined,
        driveWeights: Object.keys(weights).length > 0 ? weights : undefined,
        goalHistory: Object.keys(goalHistory).length > 0 ? goalHistory : undefined,
        learningState
      };
    }

    /** The last-imported bootstrap meta (read-only, null = never imported). */
    lastBootstrapImported(): { generatedAt: string; words: number } | null {
      return this.bootstrapImportedMeta;
    }

    /** Record that a bootstrap deploy was imported (persisted in the
     *  learning state so the comparison survives reloads). */
    markBootstrapImported(meta: { generatedAt: string; words: number }): void {
      this.bootstrapImportedMeta = meta;
      this.maybePersist();
    }
  };
}
