/**
 * @jest-environment node
 */
import { describe, it, expect } from '@jest/globals';
import {
  ARCHETYPAL_BEHAVIORS,
  chooseBehavior,
  computeDrives,
  darkTrapBehaviorTemperature,
  evaluateIntrinsicDriveValence,
  type BehaviorOption
} from './drives';

describe('Valence-Plenum Behavioral Shifts in Sentient Observer', () => {
  it('1. Dark-Room Escape: wakes up exploration temperature and shifts idle choice toward ask/practice when stimulusFlux = 0', () => {
    const darkRoomIdle = computeDrives({
      coherence: 0.15,
      curiosity: 0.0,
      novelty: 0.0,
      conservation: 0.25,
      selfConsistency: 0.20
    });

    // Legacy dark-trap freezes at T = 0 in an empty Dark Room:
    expect(darkTrapBehaviorTemperature(darkRoomIdle)).toBe(0);

    // Valence-plenum detects closed-bath starvation and wakes exploration temperature > 0.30:
    const vReport = evaluateIntrinsicDriveValence(darkRoomIdle, { stimulusFlux: 0.0 });
    expect(vReport.regime).toBe('starved_dark_room');
    expect(vReport.explorationTemperature).toBeGreaterThan(0.30);

    // Shifts action selection from passive 'compose' to active 'ask' when starved:
    const weights = { ask: 0.25, compose: 0.40 };
    expect(chooseBehavior(darkRoomIdle, ['ask', 'compose'], weights, undefined, null, 'dark-trap')).toBe('compose');
    expect(
      chooseBehavior(darkRoomIdle, ['ask', 'compose'], weights, undefined, null, 'valence-plenum', { stimulusFlux: 0.0 })
    ).toBe('ask');
  });

  it('2. Generative Overflow: unlocks proactive creative synthesis (compose) once internal coherence crosses eps >= 0.72', () => {
    const highCoherenceReady = computeDrives({
      coherence: 0.90,
      curiosity: 0.35,
      novelty: 0.20,
      conservation: 0.85,
      selfConsistency: 0.95
    });

    // Under legacy dark-trap, curiosity (0.35) beats modest novelty (0.3 + 0.2 = 0.50 vs ask 0.25 + 0.35 = 0.60):
    const weights = { ask: 0.25, compose: 0.30 };
    expect(chooseBehavior(highCoherenceReady, ['ask', 'compose'], weights, undefined, null, 'dark-trap')).toBe('ask');

    // Under valence-plenum, eps = 0.90 * 0.95 = 0.855 >= 0.72 triggers generative_overflow (+0.42), promoting 'compose':
    const vGen = evaluateIntrinsicDriveValence(highCoherenceReady, { stimulusFlux: 0.65, contradictionBleed: 0.02 });
    expect(vGen.regime).toBe('generative_overflow');
    expect(
      chooseBehavior(highCoherenceReady, ['ask', 'compose'], weights, undefined, null, 'valence-plenum', {
        stimulusFlux: 0.65,
        contradictionBleed: 0.02
      })
    ).toBe('compose');
  });

  it('3. Dissonance Self-Repair: high contradiction bleed suppresses compose and prioritizes verify/ask', () => {
    const contradicted = computeDrives({
      coherence: 0.35,
      curiosity: 0.20,
      novelty: 0.55,
      conservation: 0.50,
      selfConsistency: 0.20
    });
    const withVerify = new Set<BehaviorOption>([...ARCHETYPAL_BEHAVIORS, 'verify']);
    const weights = { compose: 0.35, verify: 0.25 };

    // Legacy dark-trap picked 'compose' (0.35 + 0.55 = 0.90) over 'verify' (0.25 + 0.20 = 0.45) EVEN UNDER HIGH CONTRADICTION!
    expect(chooseBehavior(contradicted, ['compose', 'verify'], weights, withVerify, null, 'dark-trap')).toBe('compose');

    // Valence-plenum detects dissonant_overload, throttles speculative compose, and prioritizes 'verify' to repair coherence!
    expect(
      chooseBehavior(contradicted, ['compose', 'verify'], weights, withVerify, null, 'valence-plenum', {
        stimulusFlux: 0.70,
        contradictionBleed: 0.65
      })
    ).toBe('verify');
  });
});
