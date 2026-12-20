/**
 * Phase 9B Falsification Gate — Two-Tier Chaperone Dispatcher
 * (`createTwoTierSemanticGrader` + `checkGrader` Automatic Fallback).
 *
 * KEEP Gate:
 *   1. Achieving >= 4.0x routine grading throughput when the lightweight fast
 *      tier (`OBSERVER_CHAPERONE_FAST_MODEL`) passes `checkGrader`.
 *   2. Automatic fail-safe demotion to the primary model (`OBSERVER_CHAPERONE_MODEL`)
 *      whenever the fast tier fails `checkGrader` (`trusted === false`) or hits
 *      3 consecutive transport/schema failures — zero corrupted world-feedback
 *      grades applied!
 */

import { describe, expect, test } from '@jest/globals';
import { performance } from 'node:perf_hooks';
import {
  createTwoTierSemanticGrader,
  semanticGrader,
  semanticGraderForSettings,
  type ChaperoneProvider,
  type ChaperoneSettings
} from './chaperone';
import { checkGrader, graderProbesFrom } from './graderCheck';
import { ALL_CONVERSATION_PAIRS } from './conversation';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeSimulatedProvider(
  name: string,
  latencyMs: number,
  scorer: (prompt: string) => { score: number; feedback: string } | 'throw'
): ChaperoneProvider {
  return {
    name,
    async complete(): Promise<string> {
      throw new Error('not used in grader gate');
    },
    async completeRaw(prompt: string): Promise<string> {
      if (latencyMs > 0) await sleep(latencyMs);
      const out = scorer(prompt);
      if (out === 'throw') throw new Error(`${name} transport failure`);
      return JSON.stringify(out);
    }
  };
}

describe('Phase 9B Falsification Gate: Two-Tier Chaperone Dispatcher', () => {
  test('Track 9B.1: Trusted fast tier achieves >= 4.0x grading throughput vs. primary-only control with identical checkGrader trust', async () => {
    const pairs = ALL_CONVERSATION_PAIRS.slice(0, 12);
    const pairMap = new Map(pairs.map((p) => [p.cue.toLowerCase(), p.response.toLowerCase()]));

    const accurateScorer = (prompt: string): { score: number; feedback: string } => {
      const uMatch = /Utterance:\s*"([^"]+)"/i.exec(prompt);
      const aMatch = /Learner's answer:\s*"([^"]+)"/i.exec(prompt);
      const cue = (uMatch?.[1] ?? '').trim().toLowerCase();
      const ans = (aMatch?.[1] ?? '').trim().toLowerCase();
      const expected = pairMap.get(cue);
      const good = expected !== undefined && ans === expected;
      return {
        score: good ? 0.94 : 0.12,
        feedback: good ? 'Accurate and natural response.' : 'Unrelated response for the cue.'
      };
    };

    // Realistic ratio between a 35B primary model (~16 ms simulated token/prefill slice)
    // and a 1B–4B fast routine grader (~2 ms simulated slice):
    const primaryProvider = makeSimulatedProvider('qwen4-35b-primary', 18, accurateScorer);
    const fastProvider = makeSimulatedProvider('tinyllama-1b-fast', 2, accurateScorer);

    const primaryOnly = semanticGrader(primaryProvider)!;
    const twoTier = createTwoTierSemanticGrader(primaryProvider, fastProvider)!;
    expect(twoTier.isFastTierActive()).toBe(true);
    expect(twoTier.name).toBe('tinyllama-1b-fast');

    const probes = graderProbesFrom(pairs, 6, () => 0.42);
    const fastCheck = await checkGrader(twoTier, probes);
    expect(fastCheck.trusted).toBe(true);

    // Timed 20-call batch A/B comparison:
    const batch = pairs.slice(0, 10);
    const tPrimary0 = performance.now();
    for (const p of batch) {
      const g = await primaryOnly.grade(p.cue, p.response);
      expect(g?.score).toBeGreaterThan(0.9);
    }
    const primaryElapsedMs = performance.now() - tPrimary0;

    const tTwoTier0 = performance.now();
    for (const p of batch) {
      const g = await twoTier.grade(p.cue, p.response);
      expect(g?.score).toBeGreaterThan(0.9);
    }
    const twoTierElapsedMs = performance.now() - tTwoTier0;
    const throughputMultiplier = primaryElapsedMs / Math.max(0.1, twoTierElapsedMs);

    // eslint-disable-next-line no-console
    console.log(
      `[Phase 9B Two-Tier Chaperone Gate] 10 grades: primary=${primaryElapsedMs.toFixed(1)} ms vs twoTier=${twoTierElapsedMs.toFixed(1)} ms (${throughputMultiplier.toFixed(2)}x throughput, gate >= 4.0x)`
    );

    expect(throughputMultiplier).toBeGreaterThanOrEqual(4.0);
    expect(twoTier.stats().primaryCalls).toBe(0);
  });

  test('Track 9B.2: Untrusted or failing fast tier automatically demotes and falls back seamlessly to primary model', async () => {
    const pairs = ALL_CONVERSATION_PAIRS.slice(0, 12);
    const pairMap = new Map(pairs.map((p) => [p.cue.toLowerCase(), p.response.toLowerCase()]));

    const accuratePrimary = makeSimulatedProvider('qwen4-35b-primary', 0, (prompt) => {
      const uMatch = /Utterance:\s*"([^"]+)"/i.exec(prompt);
      const aMatch = /Learner's answer:\s*"([^"]+)"/i.exec(prompt);
      const good = pairMap.get((uMatch?.[1] ?? '').toLowerCase()) === (aMatch?.[1] ?? '').toLowerCase();
      return { score: good ? 0.95 : 0.1, feedback: good ? 'Good reply.' : 'Wrong reply.' };
    });

    // Degenerate fast model that gives flat 0.20 to everything (fails checkGrader reachability & separation!):
    const degenerateFast = makeSimulatedProvider('broken-fast-1b', 0, () => ({
      score: 0.2,
      feedback: 'Always harsh.'
    }));

    const settings: ChaperoneSettings = {
      endpoint: 'http://127.0.0.1:1234/v1',
      apiKey: '',
      model: 'qwen4-35b-primary',
      fastModel: 'broken-fast-1b'
    };
    const twoTier = semanticGraderForSettings(settings, (s) =>
      s.model === 'broken-fast-1b' ? degenerateFast : accuratePrimary
    )!;

    const probes = graderProbesFrom(pairs, 6, () => 0.37);
    const initialCheck = await checkGrader(twoTier, probes);
    expect(initialCheck.trusted).toBe(false);

    // Demote fast tier upon failed checkGrader (exact TrainingLoop.graderCheckStep behavior):
    twoTier.demoteFastTier(initialCheck.reason);
    expect(twoTier.isFastTierActive()).toBe(false);
    expect(twoTier.name).toBe('qwen4-35b-primary');
    expect(twoTier.fastDemotionReason()).toContain('good');

    const fallbackCheck = await checkGrader(twoTier, probes);
    expect(fallbackCheck.trusted).toBe(true);

    // Also verify automatic 3-strike transport-failure demotion:
    const crashingFast = makeSimulatedProvider('crashing-fast-1b', 0, () => 'throw');
    const resilient = createTwoTierSemanticGrader(accuratePrimary, crashingFast)!;
    expect(resilient.isFastTierActive()).toBe(true);

    for (let k = 0; k < 3; k += 1) {
      const res = await resilient.grade(pairs[0].cue, pairs[0].response);
      // Every single call still succeeded transparently via primary fallback!
      expect(res?.score).toBe(0.95);
    }
    expect(resilient.isFastTierActive()).toBe(false);
    expect(resilient.stats().fallbacks).toBe(3);
  });
});
