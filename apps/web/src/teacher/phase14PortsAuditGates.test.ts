/**
 * @jest-environment node
 *
 * PHASE 14 FALSIFICATION & IP-HYGIENE GATES (Tabula v2 Refinement Plan):
 *   - Gate 14A: `@primorial/tabula-core` exports all five domain-neutral `EnterprisePorts`
 *     (`CandidateDisambiguatorPort`, `SequenceHolonomyPort`, `CouncilIsolationPort`,
 *     `ResourceAllocatorPort`, `KnowledgeEditorPort`), works 100% standalone via
 *     `createDefaultOpenCoreExtensions()` in `TeacherAgent` and `ObserverNetwork`,
 *     and passes `architecture.test.ts` + `constants.test.ts` with zero browser-bundle leaks.
 */
import { describe, expect, test } from '@jest/globals';
import { createDefaultOpenCoreExtensions } from '@primorial/tabula-core';
import { ObserverSession } from '../observer/engine';
import { TeacherAgent } from './TeacherAgent';
import { ObserverNetwork } from './network';

describe('Phase 14 Gates: Zero-Leak Public Extension Ports & Standalone Open-Core Defaults', () => {
  test('Gate 14A: Open-Core extension suite works standalone across all 5 ports and attaches cleanly to TeacherAgent and ObserverNetwork', async () => {
    const defaults = createDefaultOpenCoreExtensions();
    expect(defaults.suiteName).toBe('tabula-open-core-v2');

    // 1. Disambiguator port
    const clearDecision = defaults.disambiguator.disambiguate([
      { id: 'sense_a', score: 0.85, contextSupport: 0.6 },
      { id: 'sense_b', score: 0.35, contextSupport: 0.1 }
    ]);
    expect(clearDecision.abstain).toBe(false);
    expect(clearDecision.winnerId).toBe('sense_a');

    const tieDecision = defaults.disambiguator.disambiguate([
      { id: 'sense_a', score: 0.50, contextSupport: 0.20 },
      { id: 'sense_b', score: 0.495, contextSupport: 0.20 }
    ]);
    expect(tieDecision.abstain).toBe(true);

    // 2. Sequence holonomy port
    const divOrder = defaults.sequenceHolonomy.sequenceDivergence(
      [
        { symbol: 'dog', primes: [2, 11] },
        { symbol: 'chases', primes: [3, 17] },
        { symbol: 'cat', primes: [5, 23] }
      ],
      [
        { symbol: 'cat', primes: [5, 23] },
        { symbol: 'chases', primes: [3, 17] },
        { symbol: 'dog', primes: [2, 11] }
      ]
    );
    expect(divOrder).toBeGreaterThan(0.1);

    // 3. Council isolation port
    const councilCheck = defaults.councilIsolation.isolateAnomalousPeers([
      { peerId: 'p1', claimKey: 'penguin cannot fly', confidence: 0.9, citedEdgeKeys: ['e1'] },
      { peerId: 'p2', claimKey: 'penguin cannot fly', confidence: 0.88, citedEdgeKeys: ['e1'] },
      { peerId: 'rogue', claimKey: 'penguin orbits mars', confidence: 0.95, citedEdgeKeys: [] }
    ]);
    expect(councilCheck.isolatedPeerIds).toEqual(['rogue']);
    expect(councilCheck.trustedPeerIds).toEqual(['p1', 'p2']);

    // 4. Resource allocator port
    const plan = defaults.resourceAllocator.allocateSearchBudget(
      [
        { branchId: 'b_high', fluxMagnitude: 3.0, obstacleKeys: ['obs1'] },
        { branchId: 'b_low', fluxMagnitude: 1.0, obstacleKeys: ['obs2'] }
      ],
      1000
    );
    expect(plan.fuelByBranch.b_high).toBeGreaterThan(plan.fuelByBranch.b_low);
    expect(plan.distinctEquivalenceClasses).toBe(2);

    // 5. Knowledge editor port
    const edit = defaults.knowledgeEditor.applyScopedEdit(
      new Float64Array([1.0, 1.0, 0.5, 0.5]),
      [2, 3, 5, 7],
      new Float64Array([0.0, 0.0, 1.0, -1.0]),
      { learningRate: 0.2 }
    );
    expect(edit.coreSubspaceDrift).toBe(0);
    expect(edit.updatedWeights[2]).toBeCloseTo(0.7, 6);

    // 6. TeacherAgent & ObserverNetwork runtime wiring
    const session = new ObserverSession({ primeCount: 32, gridSize: 64, memoryMode: 'compact' }, 50);
    await session.initialize();
    const teacher = new TeacherAgent(session, [{ word: 'robin', definition: 'a small bird', example: 'A robin sang.' }]);
    expect(teacher.getExtensionSuite().suiteName).toBe('tabula-open-core-v2');

    const net = new ObserverNetwork([
      { name: 'm1', teacher },
      { name: 'm2', teacher }
    ]);
    const netIso = net.isolateAnomalousVerdicts([
      { name: 'm1', mode: 'grounded', response: 'Yes', confidence: 0.9, citedEdges: [] },
      { name: 'm2', mode: 'grounded', response: 'Yes', confidence: 0.85, citedEdges: [] },
      { name: 'm3', mode: 'creative', response: 'Contradiction', confidence: 0.8, citedEdges: [] }
    ]);
    expect(netIso.isolatedPeerIds).toEqual(['m3']);
    session.dispose();
  });
});
