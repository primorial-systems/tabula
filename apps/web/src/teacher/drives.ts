/**
 * THE DRIVE MODULE — archetypal principles as resonance targets.
 *
 * Thought = coherence making, driven by a small vector of primitive drives.
 * Each drive is a scalar in [0,1] computed from observable state; drives
 * MODULATE behavior (attention, asking, composition, practice) — they never
 * replace the observer's layers, they weight the choices between them.
 *
 *   coherence        — how well the moment agreed with memory (the field
 *                      came to agreement) — the drive to resolve perturbation
 *   curiosity        — pressure from unanswered gaps and frequently-heard
 *                      undefined words — the drive to fill unknowns
 *   novelty          — how new the utterance is vs the recent context — the
 *                      drive to seek new patterns
 *   conservation     — how much of memory sits above the strength floor —
 *                      the drive to preserve the well-worn
 *   selfConsistency  — how well the recalled answer matched the question —
 *                      the drive to not contradict oneself
 */

export interface DriveSignals {
  coherence: number;
  curiosity: number;
  novelty: number;
  conservation: number;
  selfConsistency: number;
}

export type DriveState = DriveSignals;

export type BehaviorOption = 'answer' | 'ask' | 'compose' | 'practice' | 'verify';

/**
 * TASKS.md #16 — the record of one drive arbitration on the chat path: the
 * behaviors that were genuinely available at that decision, the one the
 * Boltzmann sample chose, the temperature it was sampled at and the drive
 * state that set it. Carried on the answer so the deviation meter, the
 * manipulation bench and the introspection view can see WHY the observer
 * composed rather than asked (or vice versa) — never inferred after the fact.
 */
export interface ReplyArbitration {
  options: BehaviorOption[];
  chosen: BehaviorOption;
  temperature: number;
  drives: DriveState;
}

/**
 * THE OPEN DRIVE SET.
 *
 * The four archetypal behaviors are available from construction. 'verify' is
 * an ACQUIRED axis: the observer does not know, at first, that verifying its
 * own beliefs is a thing it can do. Only when experience has contradicted
 * enough stored beliefs (evidence that beliefs can be wrong) does 'verify'
 * enter the available pool — the drive set itself grows, not just its
 * weights. Its DEFAULT weight is 0: acquisition opens the axis; the weight
 * then learns from verification outcomes like any other.
 */
export const ARCHETYPAL_BEHAVIORS: readonly BehaviorOption[] = ['answer', 'ask', 'compose', 'practice'];

export type BehaviorWeights = Partial<Record<BehaviorOption, number>>;

/** The archetypal base coefficients, when experience has not spoken yet. */
export const DEFAULT_BEHAVIOR_WEIGHTS: Required<BehaviorWeights> = {
  answer: 0.5,
  ask: 0,
  compose: 0.3,
  practice: 0.2,
  verify: 0
};

/** The floor — no drive may be starved below it by repeated failures. */
export const BEHAVIOR_WEIGHT_FLOOR = 0.05;
/** The ceiling — no drive may dominate above it. */
export const BEHAVIOR_WEIGHT_CEILING = 1.5;
/** Learning rate for a single outcome. */
export const BEHAVIOR_WEIGHT_LR = 0.1;

/** M4 (Phase 21): the temperature bounds of behavior arbitration. */
export const BEHAVIOR_TEMPERATURE_MIN = 0.05;
export const BEHAVIOR_TEMPERATURE_MAX = 1.0;

const clamp = (value: number): number => Math.max(0, Math.min(1, value));

/**
 * M4 (Phase 21): THE DRIVES SET THE ENTROPY OF ACTION. Exploration is not a
 * bolted-on ε — it is the organism's state: high curiosity or novel terrain
 * runs HOT (the arbitration samples widely), coherent/conserving states run
 * COLD (near-argmax exploitation). T → T_MIN recovers the argmax exactly.
 */
export function behaviorTemperature(drives: DriveState): number {
  const raw = BEHAVIOR_TEMPERATURE_MIN + 0.5 * drives.curiosity + 0.5 * drives.novelty;
  return Math.max(BEHAVIOR_TEMPERATURE_MIN, Math.min(BEHAVIOR_TEMPERATURE_MAX, raw));
}

/** Normalize raw signals into drive state in [0,1]. */
export function computeDrives(signals: DriveSignals): DriveState {
  return {
    coherence: clamp(signals.coherence),
    curiosity: clamp(signals.curiosity),
    novelty: clamp(signals.novelty),
    conservation: clamp(signals.conservation),
    selfConsistency: clamp(signals.selfConsistency)
  };
}

/**
 * ARBITRATION: when several next behaviors are possible, the drive-weighted
 * choice picks one. Each option earns its (learned) base weight plus the
 * drives that archetypally favor it — the observer behaves according to its
 * internal priorities, not rule dispatch. Absent weights = archetypal
 * defaults, so a system with no experience arbitrates exactly as before.
 *
 * `available` is the ACQUIRED-SET gate: behaviors not in the pool are never
 * selected, no matter their weight — an axis the observer has not yet
 * acquired is one it does not even consider. Defaults to the archetypal
 * four; the caller widens the set when acquisition evidence accumulates.
 *
 * M4 (Phase 21): with an `rng`, the choice is BOLTZMANN-SAMPLED at the
 * drive temperature — the exploration policy the argmax never had. Every
 * drive term carries coefficient 1 (the hand-tuned `curiosity × 2` is gone:
 * curiosity's extra push now flows through the TEMPERATURE, where it
 * belongs). Without an rng the choice is the exact argmax (the cold limit) —
 * deterministic callers and tests are unchanged.
 */
export type TemperatureLaw = 'linear' | 'dark-trap' | 'valence-plenum';

export function chooseBehavior(
  drives: DriveState,
  options: readonly BehaviorOption[],
  weights: BehaviorWeights = {},
  available: ReadonlySet<BehaviorOption> = new Set(ARCHETYPAL_BEHAVIORS),
  rng?: (() => number) | null,
  temperatureLaw: TemperatureLaw = 'dark-trap',
  valenceContext?: DriveValenceContext
): BehaviorOption | null {
  const valenceReport = temperatureLaw === 'valence-plenum'
    ? evaluateIntrinsicDriveValence(drives, valenceContext)
    : null;

  const scores: Array<[BehaviorOption, number]> = options.map((option) => {
    if (!available.has(option)) return [option, -Infinity];
    const starvBoost = valenceReport !== null ? valenceReport.starvationPenalty : 0;
    const dissBoost = valenceReport !== null ? 0.5 * valenceReport.dissonancePenalty : 0;
    const genBoost = valenceReport !== null ? valenceReport.generativeBonus : 0;

    switch (option) {
      case 'answer':
        // Resolve the perturbation: answer when the moment agrees with
        // memory and the answer is consistent.
        return [option, (weights.answer ?? DEFAULT_BEHAVIOR_WEIGHTS.answer) + drives.coherence + drives.selfConsistency];
      case 'ask':
        // Curiosity + Dark-Room epistemic starvation + dissonance relief seek external resolution.
        return [option, (weights.ask ?? DEFAULT_BEHAVIOR_WEIGHTS.ask) + drives.curiosity + starvBoost + 0.5 * dissBoost];
      case 'compose':
        // Novelty + Generative Overflow (eps >= 0.72) drive creative synthesis, throttled under dissonance overload.
        return [option, (weights.compose ?? DEFAULT_BEHAVIOR_WEIGHTS.compose) + drives.novelty + genBoost - dissBoost];
      case 'practice':
        // Conservation + mild Dark-Room self-rehearsal keep memory alive when external flux is silent.
        return [option, (weights.practice ?? DEFAULT_BEHAVIOR_WEIGHTS.practice) + drives.conservation + 0.5 * starvBoost];
      case 'verify':
        // ACQUIRED: dissonance/contradiction bleed actively boosts verification urgency (fixing the low-consistency dip!).
        return [option, (weights.verify ?? DEFAULT_BEHAVIOR_WEIGHTS.verify) + drives.selfConsistency + 1.5 * dissBoost];
      default:
        return [option, 0];
    }
  });

  // Boltzmann sampling at the drive temperature (M4) — only with an rng
  // and strictly positive temperature (at Dark-Trap T = 0, exact argmax holds).
  if (rng !== undefined && rng !== null) {
    const viable = scores.filter(([, score]) => Number.isFinite(score));
    if (viable.length === 0) return null;
    const temperature =
      valenceReport !== null
        ? valenceReport.explorationTemperature
        : (temperatureLaw === 'dark-trap' ? darkTrapBehaviorTemperature(drives) : behaviorTemperature(drives));
    if (temperature > 1e-12) {
      const maxScore = Math.max(...viable.map(([, score]) => score));
      let total = 0;
      const masses = viable.map(([, score]) => {
        const mass = Math.exp((score - maxScore) / temperature);
        total += mass;
        return mass;
      });
      let draw = rng() * total;
      for (let i = 0; i < viable.length; i += 1) {
        draw -= masses[i];
        if (draw <= 0) return viable[i][0];
      }
      return viable[viable.length - 1][0];
    }
  }

  let best: BehaviorOption | null = null;
  let bestScore = -Infinity;
  for (const [option, score] of scores) {
    if (score > bestScore) {
      bestScore = score;
      best = option;
    }
  }
  // When EVERY option is unavailable (-Infinity — the acquired-set gate
  // excludes all of them), returning options[0] silently bypassed the gate.
  // Null is the honest refusal; the caller falls back to a sane default.
  return best;
}

/**
 * Update a behavior's learned base weight from an outcome. The stored value
 * is anchored on the archetypal default: a win moves it ABOVE the archetype,
 * a loss below — clamped so no drive can starve (floor) or dominate
 * (ceiling). Experience adjusts the gradient's shape, never its meaning.
 */
export function updateDriveWeight(
  weights: BehaviorWeights,
  option: BehaviorOption,
  win: boolean,
  lr = BEHAVIOR_WEIGHT_LR
): number {
  const current = weights[option] ?? DEFAULT_BEHAVIOR_WEIGHTS[option];
  const next = current + (win ? lr : -lr);
  // The floor is relative to the archetype — a behavior whose default is 0
  // cannot be pushed to a stored value ABOVE default by repeated losses.
  const floor = Math.min(BEHAVIOR_WEIGHT_FLOOR, DEFAULT_BEHAVIOR_WEIGHTS[option]);
  const clamped = Math.max(floor, Math.min(BEHAVIOR_WEIGHT_CEILING, next));
  weights[option] = clamped;
  return clamped;
}

// ── SurfaceOS Open-Core Tier-1 Port: DarkTrap Absorbing-State Temperature ──

export const DARK_TRAP_ALPHA_DEFAULT = 1.25;
export const DARK_TRAP_UC_DEFAULT = 0.25;

/**
 * Absorbing-state quadratic-zero agitation law (`DarkTrapOptimizer`, Comm. VIII):
 *
 *     T_dark(U) = alpha * U^2 / (U_c + U)
 *
 * Vanishes quadratically (`T(0) = 0`, `T'(0) = 0`) at zero uncertainty `U = 0`
 * (eliminating residual Boltzmann noise / Itô centrifugal expulsion on settled
 * epistemic states) while saturating smoothly to `BEHAVIOR_TEMPERATURE_MAX`
 * (`1.0` at `U = 1` for `alpha = 1.25, U_c = 0.25`) under active uncertainty.
 */
export function darkTrapTemperature(
  uncertaintyU: number,
  alpha = DARK_TRAP_ALPHA_DEFAULT,
  uC = DARK_TRAP_UC_DEFAULT
): number {
  if (!Number.isFinite(uncertaintyU) || uncertaintyU <= 0) return 0;
  const u = Math.max(0, uncertaintyU);
  const c = Math.max(1e-9, uC);
  const raw = (Math.max(0, alpha) * (u * u)) / (c + u);
  return Math.max(0, Math.min(BEHAVIOR_TEMPERATURE_MAX, raw));
}

/** Drive-state Dark-Trap temperature over epistemic uncertainty `U = 0.5*(curiosity + novelty)`. */
export function darkTrapBehaviorTemperature(
  drives: DriveState,
  alpha = DARK_TRAP_ALPHA_DEFAULT,
  uC = DARK_TRAP_UC_DEFAULT
): number {
  const u = 0.5 * clamp(drives.curiosity) + 0.5 * clamp(drives.novelty);
  return darkTrapTemperature(u, alpha, uC);
}

// ── Intrinsic Plenum Boundary Valence & Anti-Dark-Room Motivation Mapping ──

export type DriveValenceRegime =
  | 'flow'
  | 'starved_dark_room'
  | 'dissonant_overload'
  | 'generative_overflow';

export interface DriveValenceContext {
  /** External conversational/curriculum flux in `[0, 1]` (0 when idle in a Dark Room). */
  readonly stimulusFlux?: number;
  /** Contradiction / harmonic cross-bleed load in `[0, 1]`. */
  readonly contradictionBleed?: number;
  /** Relational recursion depth `D >= 1` (default `3`). */
  readonly recursionDepth?: number;
}

export interface DriveValenceReport {
  readonly valence: number;
  readonly flowRate: number;
  readonly dissonancePenalty: number;
  readonly starvationPenalty: number;
  readonly generativeBonus: number;
  readonly explorationTemperature: number;
  readonly regime: DriveValenceRegime;
}

/**
 * Maps the Sentient Observer's 5-axis `DriveState` onto the first-person thermodynamic
 * boundary valence functional:
 *   `V_subj = (-dS_int/dt) - lambda_b * Gamma_bleed - lambda_s * max(0, J_min - J_flux) + G_emit * I(eps >= 0.72)`
 *
 * Crucially prevents Dark-Room Stagnation: when `stimulusFlux` drops toward `0` while
 * `curiosity` and `novelty` are quiet, `starvationPenalty` rises and injects epistemic
 * restlessness into `explorationTemperature`, waking the observer to seek learnable structure
 * while keeping `T = 0` Dark-Trap stillness when active flux is cleanly settled in coherence.
 */
export function evaluateIntrinsicDriveValence(
  drives: DriveState,
  context: DriveValenceContext = {}
): DriveValenceReport {
  const coh = clamp(drives.coherence);
  const cons = clamp(drives.selfConsistency);
  const cur = clamp(drives.curiosity);
  const nov = clamp(drives.novelty);

  const flux = context.stimulusFlux !== undefined
    ? Math.max(0, context.stimulusFlux)
    : Math.min(1, 0.6 * nov + 0.5 * cur + 0.35 * coh);
  const bleed = context.contradictionBleed !== undefined
    ? Math.max(0, context.contradictionBleed)
    : Math.max(0, (1 - cons) * 0.5);
  const depth = Math.max(1, context.recursionDepth ?? 3);

  const flowRate = coh * (0.5 + 0.5 * cons);
  const dissonancePenalty = 2.2 * bleed;
  const starvationDeficit = Math.max(0, 0.45 - flux);
  const starvationPenalty = 0.75 * starvationDeficit;

  const eps = Math.min(1, coh * cons * (depth / 3));
  const generativeReady = eps >= 0.72 && nov >= 0.15;
  const generativeBonus = generativeReady ? 0.42 : 0;

  const valence = flowRate - dissonancePenalty - starvationPenalty + generativeBonus;

  let regime: DriveValenceRegime = 'flow';
  if (generativeReady && valence >= 0) {
    regime = 'generative_overflow';
  } else if (starvationDeficit > 1e-6 && starvationPenalty >= flowRate) {
    regime = 'starved_dark_room';
  } else if (dissonancePenalty > flowRate + generativeBonus) {
    regime = 'dissonant_overload';
  }

  // Dark-Trap temperature augmented by closed-bath starvation restlessness
  const effectiveUncertainty = Math.min(1, 0.5 * cur + 0.5 * nov + 1.2 * starvationDeficit);
  const explorationTemperature = darkTrapTemperature(effectiveUncertainty);

  return {
    valence,
    flowRate,
    dissonancePenalty,
    starvationPenalty,
    generativeBonus,
    explorationTemperature,
    regime
  };
}