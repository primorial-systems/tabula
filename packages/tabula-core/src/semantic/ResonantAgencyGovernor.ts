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
