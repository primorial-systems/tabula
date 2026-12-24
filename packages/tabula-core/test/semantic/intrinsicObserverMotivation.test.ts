import { describe, test, expect } from '@jest/globals';
import {
  computeIntrinsicObserverValence,
  hellingerCoResonance
} from '../../src/semantic/ResonantAgencyGovernor';

describe('Intrinsic Observer Motivation Calculus (Valence, Dark-Room Escape & Hellinger Empathy)', () => {
  test('escapes Friston Dark-Room trap by penalizing zero-flux detailed-balance starvation', () => {
    const darkRoom = computeIntrinsicObserverValence({
      entropyReductionRate: 0.01,
      harmonicBleed: 0.0,
      stimulusFlux: 0.0,
      currentCoherence: 0.35
    });
    const chaoticOverload = computeIntrinsicObserverValence({
      entropyReductionRate: 0.22,
      harmonicBleed: 0.50,
      stimulusFlux: 1.10,
      currentCoherence: 0.30
    });
    const learnablePrimeFrontier = computeIntrinsicObserverValence({
      entropyReductionRate: 0.88,
      harmonicBleed: 0.118,
      stimulusFlux: 0.88,
      currentCoherence: 0.65
    });

    expect(darkRoom.regime).toBe('starved_dark_room');
    expect(darkRoom.valence).toBeLessThan(0);
    expect(chaoticOverload.regime).toBe('dissonant_overload');
    expect(chaoticOverload.valence).toBeLessThan(0);
    expect(learnablePrimeFrontier.regime).toBe('flow');
    expect(learnablePrimeFrontier.valence).toBeGreaterThan(0.5);
    expect(learnablePrimeFrontier.valence).toBeGreaterThan(darkRoom.valence);
    expect(learnablePrimeFrontier.valence).toBeGreaterThan(chaoticOverload.valence);
  });

  test('triggers generative_overflow bonus once internal coherence crosses eps >= 0.72', () => {
    const generative = computeIntrinsicObserverValence({
      entropyReductionRate: 0.35,
      harmonicBleed: 0.05,
      stimulusFlux: 0.75,
      currentCoherence: 0.82,
      recursionDepth: 3
    });
    expect(generative.emissionStrength).toBeCloseTo(0.82, 5);
    expect(generative.generativeBonus).toBeCloseTo(0.42, 5);
    expect(generative.regime).toBe('generative_overflow');
  });

  test('Hellinger co-resonance collapses maintenance strain for aligned observers vs hostile mismatch', () => {
    const wA = [8, 18, 8, 10, 1, 9];
    const wAligned = [8.1, 18, 8, 10, 1, 9];
    const wMismatched = [1, 2, 1, 2, 28, 20];

    const empathic = hellingerCoResonance(wA, wAligned, 0.98, 0.42);
    const hostile = hellingerCoResonance(wA, wMismatched, -0.40, 0.42);

    expect(empathic.hellingerSquared).toBeLessThan(1e-4);
    expect(empathic.strainReliefFraction).toBeGreaterThan(0.38);
    expect(empathic.maintenanceStrainMultiplier).toBeLessThan(0.62);

    expect(hostile.hellingerSquared).toBeGreaterThan(0.30);
    expect(hostile.maintenanceStrainMultiplier).toBeGreaterThan(1.30);
    expect(hostile.strainReliefFraction).toBeLessThan(-0.30);
  });
});
