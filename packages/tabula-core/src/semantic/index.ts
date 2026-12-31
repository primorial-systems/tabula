/**
 * Semantic Engine
 *
 * TypeScript port of the legacy JS semantic stack (lib/prsc.js, lib/smf.js,
 * lib/hqe.js, lib/temporal.js, lib/entanglement.js, lib/tabula-core.js,
 * lib/sentient-memory.js, lib/safety.js).
 *
 * The legacy implementation was broken in ways that made its output
 * meaningless (and sometimes dangerous); this port re-implements the ideas
 * correctly. The headline fixes, cross-referenced by the review:
 *
 *   - ESM loading: `@aleph-ai/tinyaleph` is ESM-only. The legacy code
 *     `require()`d it (crash) AND destroyed its own lazy loading by
 *     destructuring getters at require time, so the real library never ran and
 *     every metric was a hardcoded stub value. `tinyaleph.ts` provides an
 *     async, memoized, surface-validating loader with an explicit degraded
 *     mode - no silent substitutions, ever.
 *
 *   - Inverted damping sign in `lib/hqe.js` evolve(): high-energy cells were
 *     damped LESS, so the field grew without bound. `HolographicMemory.evolve`
 *     uses the correct sign and ASSERTS the non-increasing-energy invariant.
 *
 *   - Fake "inverse DFT": `lib/hqe.js` reconstruct() applied an orthogonal
 *     kernel to golden-ratio/log-prime frequencies that are not an orthogonal
 *     basis, so it never round-tripped. `HolographicMemory` uses integer
 *     wavenumbers (k = 2π·n/N multiples), making encode→reconstruct exact.
 *
 *   - Phase-blind similarity: `lib/hqe.js` correlated |H|², so a pattern and
 *     its phase-inverse scored 1.0. `HolographicMemory.similarity` is the
 *     signed real part of the complex correlation.
 *
 *   - Dead entropy lock: `lib/sentient-memory.js` hardwired trace entropy to
 *     1.0 against a 0.8 threshold, so `locked` was permanently empty.
 *     `SemanticMemoryBank` implements a working consolidation rule over real
 *     normalized SMF entropy, and a prune pass that no longer double-counts
 *     weak removals.
 *
 *   - Fail-open safety: `lib/safety.js` returned `safe: true` unconditionally.
 *     `SafetyMonitor` is fail-closed: unknown action types, unknown
 *     constraints, non-finite metrics and evaluation errors all deny.
 *
 *   - EventEmitter crash: `lib/tabula-core.js` emitted 'error' with no
 *     listener from inside a catch block. `SemanticObserver` publishes on
 *     typed Subjects (`src/common/patterns/Observable.ts`), which is safe
 *     without subscribers.
 */

// Loading & wrappers around @aleph-ai/tinyaleph
export {
  SemanticKernel,
  TinyalephLoadError,
  TinyalephNotReadyError,
  loadTinyaleph,
  getTinyaleph,
  isTinyalephLoaded,
  describeTinyalephStatus,
  resetTinyalephLoader,
  getSharedKernel,
  initializeSemanticKernel,
  resetSharedKernel
} from './tinyaleph';
export type {
  TinyalephModule,
  TinyalephStatus,
  TinyalephLoaderFns,
  TAHypercomplex,
  TAOscillator,
  TAOscillatorBank,
  TAKuramotoModel,
  TASemanticBackend,
  TAAlephEngine,
  TAMultiplyIndex,
  TAStabilityClass,
  TABornOutcome
} from './tinyaleph';

// Prime oscillator field
export {
  PrimeOscillatorField,
  phaseClusterMetrics,
  PHASE_CLUSTER_DEFAULTS
} from './PrimeOscillatorField';
export type {
  PrimeOscillatorFieldOptions,
  CompetitionConfig,
  OscillatorFieldTick,
  OscillatorFieldState,
  PrimeOscillatorSnapshot,
  PhaseClusterMetrics,
  PhaseClusterOptions
} from './PrimeOscillatorField';

// H6 (Phase 23): Hebbian coupling — the experiment-gated learned coupling.
export { HebbianCouplingStore, normalizeHebbianOptions } from './HebbianCoupling';
export type { HebbianOptions, HebbianConfig, HebbianSnapshot } from './HebbianCoupling';

// Sedenion memory field
export {
  SedenionMemoryField,
  UnknownSMFAxisError,
  SMF_DIMENSION,
  MAX_SMF_WIDTH,
  SMF_FUNCTIONAL_AXIS_NAMES,
  computeAllSMFFunctionalObservables,
  runSedenionMorenoTunnelAssay
} from './SedenionMemoryField';
export type {
  SMFAxisRef,
  DominantAxis,
  SMFSnapshot,
  PrimeActivitySample,
  PrimeActivityOptions,
  SedenionMemoryFieldOptions,
  SMFFunctionalObservables,
  SMFObservableTelemetryInput,
  SedenionTunnelGateInput,
  SedenionTunnelReport,
  SedenionMorenoAssayResult
} from './SedenionMemoryField';

// Phase 11B & 11C: 8D Octonion composition, Montague p<q stratification, & 16D Sedenion zero-divisor / S^15 geodesic algebra
export {
  octonionIdentity,
  octonionConjugate,
  octonionNorm,
  octonionNormalize,
  octonionMultiply,
  octonionInverse,
  octonionCommutatorNorm,
  octonionAssociatorNorm,
  tokenToUnitOctonion,
  primeToUnitOctonion,
  isMontagueStratified,
  montagueApplyOctonion,
  composeOctonionPhrase,
  octonionBornSimilarity,
  hilbertPolyaPrimeWeight,
  sedenionIdentity,
  sedenionNorm,
  sedenionNormalize,
  sedenionConjugate,
  sedenionMultiply,
  sedenionCommutatorNorm,
  sedenionAssociatorNorm,
  canonicalMorenoZeroDivisorPair,
  sphereGeodesicSlerp,
  s15GeodesicSlerp,
  s15GeodesicDistance,
  runCayleyDicksonAlgebraAssay,
  SEDENION_ZERO_DIVISOR_BANK
} from './OctonionComposition';
export type {
  Octonion,
  Sedenion,
  CanonicalMorenoZeroDivisorWitness,
  GeodesicSlerpOptions,
  CayleyDicksonAlgebraStats,
  CayleyDicksonAssayResult
} from './OctonionComposition';

// Confluent Prime Semantic Calculi (P036, P037, P038, P039)
export {
  isPrime,
  nextPrimeAtLeast,
  primeNoun,
  primeModifier,
  primeFuse,
  termMeasure,
  termLowerBound,
  inflationaryPrimeApply,
  isWellFormedPrimeTerm,
  serializePrimeTerm,
  oneStepPrimeReductions,
  reducePrimeTermStep,
  evaluatePrimeTerm,
  verifyPrimeTermConfluence,
  evaluateDiscourseSequence,
  discoursePrefixEntails,
  triadTwistDegrees,
  enumerateTriadicFusionRoutes,
  canonical108Triad,
  verifyTriadicSeedClosure,
  MOD30_COPRIME_RESIDUES,
  MOD30_MATRIX_PRIMES,
  TWIST_MODE_WEIGHTS,
  MOD30_LETTER_TABLE,
  isExactPadicTwistClosed,
  isApproxTwistClosed,
  parseMod30Word,
  mod30LetterRotor,
  foldPrimeModeSequenceToSedenion,
  foldMod30WordToSedenion,
  sedenionSemanticDistance
} from './PrimeSemanticCalculus';
export type {
  PrimeTerm,
  PrimeEvaluationResult,
  PrimeConfluenceReport,
  TriadicFusionCandidate,
  CanonicalTriadSelection,
  TriadicSeedClosureReport,
  Mod30MatrixPrime,
  TwistMode,
  Mod30MatrixLetter,
  Mod30ParseResult
} from './PrimeSemanticCalculus';

// Signed random projection (the SMF imprint's JL sketch)
export { SignedRandomProjection, mulberry32 } from './SketchProjection';
export type { SignedRandomProjectionOptions } from './SketchProjection';

// E.2 (§6.2): the slow context field — the second timescale (priming)
export {
  SlowContextField,
  slowContextRetention,
  SLOW_CONTEXT_DEFAULTS,
  SLOW_CONTEXT_FORGETTING_FACTOR,
  SLOW_CONTEXT_RETENTION_EXPONENT,
  MAX_SLOW_CONTEXT_BLEND_WEIGHT
} from './SlowContextField';
export type { SlowContextFieldOptions } from './SlowContextField';

// SurfaceOS Open-Core Tier-1 Port: pairwise-coprime CRT episodic ring memory
export {
  PrimorialRingSSM,
  PrimorialVectorRingSSM,
  PrimorialContextPrimer,
  primorialHorizon,
  encodeTopicVector,
  DEFAULT_PRIMORIAL_PERIODS
} from './PrimorialRingSSM';
export type {
  PrimorialRingSnapshot,
  PrimorialVectorRingOptions,
  PrimorialVectorRingSnapshot,
  PrimorialContextPrimerOptions,
  LagProbeResult
} from './PrimorialRingSSM';

// Relational VSA/HRR binding (role–filler traces for graded inference)
export { RelationalHologram, fnv1a, plaquettePhaseWinding2D } from './RelationalHologram';
export type { RelationalHologramOptions, RoleFillerPair, HologramCandidate } from './RelationalHologram';

// Holographic memory
export { HolographicMemory } from './HolographicMemory';
export type {
  ComplexAmplitude,
  HoloCorrelation,
  HoloEvolution,
  HolographicMemoryOptions,
  HolographicSnapshot
} from './HolographicMemory';

// Semantic memory bank
export { SemanticMemoryBank, type SerializedTrace } from './SemanticMemoryBank';
export {
  CompactMemoryBank,
  type CompactMemoryBankOptions,
  type CompactTrace,
  type TraceLike,
  type MemoryBank,
  type RecallResultLike,
  type SerializedTraceData
} from './CompactMemoryBank';
export {
  ShardedMemoryBank,
  type ShardedMemoryBankOptions,
  retrievalInterferenceEntropy,
  jaccardPrimeSimilarity,
  partitionByPrimeJaccard
} from './ShardedMemoryBank';
export type {
  MemoryTrace,
  StoreOptions,
  RecallQuery,
  RecallResult,
  MemoryBankStats,
  SemanticMemoryBankOptions
} from './SemanticMemoryBank';

// Safety
export { SafetyMonitor, METRIC_ACTION_TYPE } from './SafetyMonitor';
export type {
  SafetySeverity,
  SafetyDenialReason,
  SafetyAction,
  SafetyViolation,
  SafetyCheckResult,
  SafetyConstraint,
  MetricBounds,
  SafetyStats,
  SafetyMonitorOptions
} from './SafetyMonitor';

// Observer
export { SemanticObserver, safetyScore, CLUSTER_MOMENT_DEFAULTS } from './SemanticObserver';
export type { Stimulus, StimulusContext, StimulusResult, AttentionFocus, LearningEventType } from './stimulus';
export {
  SignalStream,
  type ObserverSignal,
  type ObserverSignalKind,
  type MetricSignalPayload,
  type InsightSignalPayload,
  type DriftSignalPayload,
  type MemorySignalPayload
} from './ObserverSignals';
export type {
  SemanticObserverOptions,
  SemanticMoment,
  SemanticObserverState,
  SemanticObserverTickEvent,
  SemanticInput,
  MomentCriterion,
  ClusterMomentCriterionOptions,
  SlowContextOptions
} from './SemanticObserver';

// Numeric guards
export {
  NonFiniteValueError,
  requireFinite,
  requireAllFinite,
  safeDivide,
  clampRange,
  shannonEntropyBits,
  toDistribution,
  normalizedEntropy,
  stableCosineSimilarity
} from './numeric';

// Configuration & lifecycle errors
export {
  ConfigurationLimitError,
  NotInitializedError,
  SemanticObserverConfigError,
  MAX_GRID_SIZE,
  MAX_PRIME_COUNT
} from './errors';

// Phase 13A–13C: OnlineLyapunov, Kuramoto Infodynamics, Graph Dark-Zone Potts / ACT Competition,
// Kerr-Beckmann Convex Router & v2 Eq. (24) Resonant Instruction Governor
export {
  besselI0,
  besselI1,
  logBesselI0,
  vonMisesMeanResultant,
  estimateVonMisesKappa,
  kuramotoEntropyDeltaNats,
  OnlineLyapunov,
  type LyapunovRegime
} from './OnlineLyapunov';
export {
  darkZonePottsPotential,
  darkZonePottsForce,
  legendreSymbol,
  legendreQ3ChiralSign,
  resolveAmbiguityWithGraphDynamics,
  type AmbiguousCandidate,
  type GraphCompetitionEdge,
  type GraphCompetitionOptions,
  type GraphCompetitionResult
} from './GraphResonanceCompetition';
export {
  kerrBeckmannSimplexSolve,
  type KerrBeckmannOptions
} from './ShardedMemoryBank';
export {
  selectResonantInstruction,
  coherenceSurplusAgencyBudget,
  computeIntrinsicObserverValence,
  hellingerCoResonance,
  type ResonantInstructionDescriptor,
  type ResonantSelectionResult,
  type ObserverMotivationalRegime,
  type IntrinsicObserverValenceInput,
  type IntrinsicObserverValenceReport,
  type HellingerCoResonanceReport
} from './ResonantAgencyGovernor';
