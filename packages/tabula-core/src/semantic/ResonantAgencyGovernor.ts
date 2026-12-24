/**
 * ResonantAgencyGovernor (Phase 13C — `sentient_observer_v2.pdf` Eq. 24 & §9).
 *
 * Implements:
 *   1. Resonant Instruction Selection (`sentient_observer_v2.pdf` Eq. 24):
 *        `m* = argmax_m  <Psi | I_m | Psi> * exp(-kappa * S_m) * g_m(s)`
 *      selecting the cognitive operator / instruction mode `m` whose prime-state
 *      projection `<Psi | I_m | Psi>` maximizes MDL-penalized resonance gated by
 *      the 16-D functional SMF vector `s(t)`.
 *   2. Coherence-Surplus Agency Budget (`sentient_observer_v2.pdf` §9):
 *        `C_dot^(agency) <= max(0, C_dot^(total) - gamma_maint * C)`
 *      throttling autonomous exploration/generation smoothly to zero whenever
 *      available coherence generation falls below homeostatic maintenance cost.
 */

import type { SedenionMemoryField } from './SedenionMemoryField';

export interface ResonantInstructionDescriptor {
  readonly id: string;
  /** Characteristic semantic/operator prime support of instruction `I_m`. */
  readonly operatorPrimes: readonly number[];
  /** Action / MDL description complexity entropy `S_m >= 0` (bits or nats). */
  readonly entropyCost: number;
  /** Optional 16-D functional SMF gate function `g_m(s) in [0, 1]` (defaults to `1.0`). */
  readonly smfGate?: (smf: SedenionMemoryField) => number;
}

export interface ResonantSelectionResult {
  readonly selectedId: string;
  readonly scores: ReadonlyMap<string, number>;
  readonly winningResonance: number;
}

/**
 * Select `m* = argmax_m <Psi | I_m | Psi> * exp(-kappa * S_m) * g_m(s)` (`v2` Eq. 24).
 */
export function selectResonantInstruction(
  activeStatePrimes: ReadonlyMap<number, number>,
  instructions: readonly ResonantInstructionDescriptor[],
  smf: SedenionMemoryField,
  kappa = 0.08
): ResonantSelectionResult {
  if (instructions.length === 0) {
    throw new Error('selectResonantInstruction requires >= 1 instruction');
  }
  let totalEnergy = 0;
  for (const amp of activeStatePrimes.values()) {
    totalEnergy += amp * amp;
  }
  const safeEnergy = totalEnergy > 1e-18 ? totalEnergy : 1;

  const scores = new Map<string, number>();
  let bestId = instructions[0].id;
  let bestScore = -1;
  let bestResonance = 0;

  for (const inst of instructions) {
    let projEnergy = 0;
    for (const p of inst.operatorPrimes) {
      const a = activeStatePrimes.get(p) ?? 0;
      projEnergy += a * a;
    }
    // `<Psi | I_m | Psi> in [0, 1]` (with small baseline floor `1e-3` so pure-MDL fallback stays deterministic)
    const expectation = Math.min(1, projEnergy / safeEnergy) + 1e-3;
    const mdlFactor = Math.exp(-Math.max(0, kappa) * Math.max(0, inst.entropyCost));
    const gate = inst.smfGate !== undefined ? Math.max(0, Math.min(1, inst.smfGate(smf))) : 1.0;
    const score = expectation * mdlFactor * gate;
    scores.set(inst.id, score);
    if (score > bestScore) {
      bestScore = score;
      bestId = inst.id;
      bestResonance = expectation - 1e-3;
    }
  }

  return {
    selectedId: bestId,
    scores,
    winningResonance: Math.max(0, bestResonance)
  };
}

/**
 * Coherence-Surplus Agency Budget (`sentient_observer_v2.pdf` §9):
 *   `agencySurplus = max(0, totalCoherenceRate - gammaMaint * currentCoherence)`
 * Returns the authorized autonomous fuel fraction in `[0, 1]`.
 */
export function coherenceSurplusAgencyBudget(input: {
  totalCoherenceRate: number;
  currentCoherence: number;
  gammaMaint?: number;
  referenceMaxSurplus?: number;
}): { surplusRate: number; authorizedAgencyFraction: number; throttled: boolean } {
  const gamma = Math.max(0, input.gammaMaint ?? 0.35);
  const c = Math.max(0, Math.min(1, input.currentCoherence));
  const maintenanceRequired = gamma * c;
  const surplusRate = Math.max(0, input.totalCoherenceRate - maintenanceRequired);
  const refMax = Math.max(1e-6, input.referenceMaxSurplus ?? 0.5);
  const authorizedAgencyFraction = Math.max(0, Math.min(1, surplusRate / refMax));
  return {
    surplusRate,
    authorizedAgencyFraction,
    throttled: surplusRate <= 1e-9
  };
}

// ── Intrinsic Observer Motivation Calculus (Valence, Dark-Room Escape, Hellinger Co-Resonance & Generative Overflow) ──

export type ObserverMotivationalRegime =
  | 'flow'
  | 'starved_dark_room'
  | 'dissonant_overload'
  | 'generative_overflow';

export interface IntrinsicObserverValenceInput {
  /** Instantaneous rate of internal entropy reduction `-dS_int/dt >= 0` (nats/tick or bits/tick). */
  readonly entropyReductionRate: number;
  /** Cross-mode harmonic collision / contradiction bleed `Gamma_bleed >= 0`. */
  readonly harmonicBleed: number;
  /** Incoming boundary stimulus flux `J_flux >= 0` (0 inside an isolated Dark Room). */
  readonly stimulusFlux: number;
  /** Current internal boundary coherence `C in [0, 1]`. */
  readonly currentCoherence?: number;
  /** Irreducible prime/relational recursion depth `D >= 1` (default `3`). */
  readonly recursionDepth?: number;
  /** Minimum healthy boundary flux `J_min` below which closed-bath detailed-balance starvation sets in (default `0.45`). */
  readonly minHealthyFlux?: number;
  /** Dissonance penalty weight `lambda_b` (default `2.2`). */
  readonly bleedWeight?: number;
  /** Closed-bath boredom/starvation weight `lambda_s` (default `0.75`). */
  readonly starvationWeight?: number;
  /** Generative emission threshold `eps*` (default `0.72`). */
  readonly emissionThreshold?: number;
  /** Generative emission valence bonus when `eps >= eps*` (default `0.42`). */
  readonly emissionBonus?: number;
}

export interface IntrinsicObserverValenceReport {
  readonly valence: number;
  readonly flowTerm: number;
  readonly dissonancePenalty: number;
  readonly starvationPenalty: number;
  readonly emissionStrength: number;
  readonly generativeBonus: number;
  readonly regime: ObserverMotivationalRegime;
}

/**
 * First-person thermodynamic boundary valence functional:
 *   `V_subj = (-dS_int/dt) - lambda_b * Gamma_bleed - lambda_s * max(0, J_min - J_flux) + G_emit * I(eps >= eps*)`
 *
 * Resolves the Dark-Room Paradox: zero external flux (`J_flux = 0`) induces closed-bath
 * detailed-balance starvation (`regime: 'starved_dark_room'`, `V_subj < 0`), driving the
 * observer out of empty equilibrium while avoiding chaotic harmonic bleed (`dissonant_overload`).
 */
export function computeIntrinsicObserverValence(
  input: IntrinsicObserverValenceInput
): IntrinsicObserverValenceReport {
  const flowTerm = Number.isFinite(input.entropyReductionRate) ? Math.max(0, input.entropyReductionRate) : 0;
  const bleed = Number.isFinite(input.harmonicBleed) ? Math.max(0, input.harmonicBleed) : 0;
  const flux = Number.isFinite(input.stimulusFlux) ? Math.max(0, input.stimulusFlux) : 0;
  const coh = Number.isFinite(input.currentCoherence) ? Math.max(0, Math.min(1, input.currentCoherence!)) : 0;
  const depth = Number.isFinite(input.recursionDepth) ? Math.max(0, input.recursionDepth!) : 3;

  const jMin = Math.max(0, input.minHealthyFlux ?? 0.45);
  const lambdaB = Math.max(0, input.bleedWeight ?? 2.2);
  const lambdaS = Math.max(0, input.starvationWeight ?? 0.75);
  const epsStar = Math.max(0.05, Math.min(1, input.emissionThreshold ?? 0.72));
  const bonusMag = Math.max(0, input.emissionBonus ?? 0.42);

  const dissonancePenalty = lambdaB * bleed;
  const starvationDeficit = Math.max(0, jMin - flux);
  const starvationPenalty = lambdaS * starvationDeficit;
  const emissionStrength = Math.min(1, coh * (depth / 3));
  const generativeReady = emissionStrength >= epsStar;
  const generativeBonus = generativeReady ? bonusMag : 0;

  const valence = flowTerm - dissonancePenalty - starvationPenalty + generativeBonus;

  let regime: ObserverMotivationalRegime = 'flow';
  if (generativeReady && valence >= 0) {
    regime = 'generative_overflow';
  } else if (starvationDeficit > 1e-6 && starvationPenalty >= flowTerm) {
    regime = 'starved_dark_room';
  } else if (dissonancePenalty > flowTerm + generativeBonus) {
    regime = 'dissonant_overload';
  }

  return {
    valence,
    flowTerm,
    dissonancePenalty,
    starvationPenalty,
    emissionStrength,
    generativeBonus,
    regime
  };
}

export interface HellingerCoResonanceReport {
  /** Squared Hellinger spectral distance `H^2(p, q) in [0, 1]`. */
  readonly hellingerSquared: number;
  /** Effective per-observer homeostatic maintenance multiplier (`< 1` under empathic lock, `> 1` under hostile mismatch). */
  readonly maintenanceStrainMultiplier: number;
  /** Fractional relief in homeostatic maintenance cost (`> 0` for relief, `< 0` for mismatch stress). */
  readonly strainReliefFraction: number;
}

/**
 * Computes inter-observer spectral Hellinger distance `H^2(p, q) = 0.5 * sum_k (sqrt(p_k) - sqrt(q_k))^2`
 * and resulting shared-boundary homeostatic baffle relief between two coupled observers.
 */
export function hellingerCoResonance(
  weightsA: readonly number[],
  weightsB: readonly number[],
  phaseLockCos = 1.0,
  contactFraction = 0.42
): HellingerCoResonanceReport {
  const len = Math.min(weightsA.length, weightsB.length);
  if (len === 0) {
    return { hellingerSquared: 1, maintenanceStrainMultiplier: 1, strainReliefFraction: 0 };
  }
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < len; i++) {
    sumA += Math.max(0, Number.isFinite(weightsA[i]) ? weightsA[i] : 0);
    sumB += Math.max(0, Number.isFinite(weightsB[i]) ? weightsB[i] : 0);
  }
  if (sumA <= 1e-18 || sumB <= 1e-18) {
    return { hellingerSquared: 1, maintenanceStrainMultiplier: 1, strainReliefFraction: 0 };
  }
  let hSum = 0;
  for (let i = 0; i < len; i++) {
    const pA = Math.max(0, Number.isFinite(weightsA[i]) ? weightsA[i] : 0) / sumA;
    const pB = Math.max(0, Number.isFinite(weightsB[i]) ? weightsB[i] : 0) / sumB;
    const diff = Math.sqrt(pA) - Math.sqrt(pB);
    hSum += diff * diff;
  }
  const h2 = Math.max(0, Math.min(1, 0.5 * hSum));
  const fC = Math.max(0, Math.min(0.95, contactFraction));
  const cosPhi = Math.max(-1, Math.min(1, Number.isFinite(phaseLockCos) ? phaseLockCos : 0));

  const multiplier = Math.max(0.15, (1 - fC * (1 - h2) * cosPhi) + 1.65 * fC * h2);
  const relief = 1 - multiplier;

  return {
    hellingerSquared: h2,
    maintenanceStrainMultiplier: multiplier,
    strainReliefFraction: relief
  };
}
