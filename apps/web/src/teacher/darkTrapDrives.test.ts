/**
 * @jest-environment node
 *
 * DARK-TRAP ABSORBING-STATE DRIVE TEMPERATURE & NULL-MODEL ABLATION
 * (SurfaceOS Open-Core Tier-1 Port, Communication VIII).
 */
import { describe, expect, test } from '@jest/globals';
import { mulberry32 } from '@primorial/tabula-core';
import {
  BEHAVIOR_TEMPERATURE_MAX,
  BEHAVIOR_TEMPERATURE_MIN,
  behaviorTemperature,
  chooseBehavior,
  computeDrives,
  darkTrapBehaviorTemperature,
  darkTrapTemperature
} from './drives';

describe('DarkTrap absorbing-state drive temperature (T_eff(U) = alpha * U^2 / (U_c + U))', () => {
  test('quadratic-zero dark lock at U = 0, monotone growth for U > 0, and exact 1.0 ceiling at U = 1', () => {
    expect(darkTrapTemperature(0)).toBe(0);
    expect(darkTrapTemperature(-0.1)).toBe(0);

    // Quadratic tangency T(ε) / ε -> 0 as ε -> 0+ (zero linear slope at origin).
    const eps = 1e-4;
    expect(darkTrapTemperature(eps) / eps).toBeLessThan(1e-3);

    // Strict monotonicity on (0, 1].
    const grid = [0, 0.05, 0.1, 0.25, 0.5, 0.75, 1.0];
    for (let i = 0; i + 1 < grid.length; i += 1) {
      expect(darkTrapTemperature(grid[i + 1])).toBeGreaterThan(darkTrapTemperature(grid[i]));
    }
    expect(darkTrapTemperature(1.0)).toBeCloseTo(BEHAVIOR_TEMPERATURE_MAX, 12);
  });

  test('NULL-MODEL ABLATION: eliminates residual Boltzmann jitter at U = 0 while preserving full hot exploration at U = 1', () => {
    // Completely calm, zero-uncertainty state (curiosity = 0, novelty = 0) where two
    // actions have a narrow learned preference margin Δ = 0.04 (`compose: 0.34` vs `practice: 0.30`).
    const settled = computeDrives({
      coherence: 1.0,
      curiosity: 0,
      novelty: 0,
      conservation: 0,
      selfConsistency: 1.0
    });
    const weights = { compose: 0.34, practice: 0.30 };

    expect(behaviorTemperature(settled)).toBe(BEHAVIOR_TEMPERATURE_MIN); // 0.05 residual noise floor
    expect(darkTrapBehaviorTemperature(settled)).toBe(0); // exact absorbing lock!

    const rngLinear = mulberry32(42);
    const rngDark = mulberry32(42);
    let linearSuboptimalFlips = 0;
    let darkSuboptimalFlips = 0;
    const trials = 400;

    for (let i = 0; i < trials; i += 1) {
      if (chooseBehavior(settled, ['compose', 'practice'], weights, undefined, rngLinear, 'linear') !== 'compose') {
        linearSuboptimalFlips += 1;
      }
      if (chooseBehavior(settled, ['compose', 'practice'], weights, undefined, rngDark, 'dark-trap') !== 'compose') {
        darkSuboptimalFlips += 1;
      }
    }

    // Linear T_MIN = 0.05 flips away from the settled optimum ~31% of the time;
    // Dark-Trap locks onto the optimum 100% of the time (0 flips)!
    expect(darkSuboptimalFlips).toBe(0);
    expect(linearSuboptimalFlips).toBeGreaterThan(80);

    // Under high epistemic uncertainty (curiosity = 1, novelty = 1), Dark-Trap still explores
    // every available behavior without starvation.
    const hot = computeDrives({
      coherence: 0.4,
      curiosity: 1.0,
      novelty: 1.0,
      conservation: 0.4,
      selfConsistency: 0.4
    });
    const rngHot = mulberry32(99);
    const visited = new Set<string>();
    for (let i = 0; i < 400; i += 1) {
      const pick = chooseBehavior(hot, ['answer', 'ask', 'compose', 'practice'], {}, undefined, rngHot, 'dark-trap');
      if (pick !== null) visited.add(pick);
    }
    expect(visited).toEqual(new Set(['answer', 'ask', 'compose', 'practice']));
  });
});
