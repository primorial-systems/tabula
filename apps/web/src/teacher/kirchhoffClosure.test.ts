/**
 * @jest-environment node
 *
 * KIRCHHOFF / KRON EFFECTIVE RESISTANCE CLOSURE & CHIRAL 108° PROPAGATION
 * (SurfaceOS Open-Core Tier-1 Port, Communications III & VIII).
 */
import { describe, expect, test } from '@jest/globals';
import {
  Chiral108GraphLayer,
  effectiveConductance,
  kirchhoffClosureEntropy,
  kronEffectiveResistance
} from './kirchhoffClosure';
import { networkEntropy } from './networkEntropy';
import { hedgedByPaths, pathEvidence } from './pathEvidence';
import type { Relation } from './relations';

const edge = (
  subject: string,
  predicate: Relation['predicate'],
  object: string,
  strength = 1.0,
  corroborated = true
): Relation => ({
  subject,
  predicate,
  object,
  strength,
  source: 'test',
  origin: 'authored',
  sourceClasses: corroborated ? ['curriculum', 'reading'] : ['reading']
});

describe('Kirchhoff / Kron effective resistance & inferential closure entropy', () => {
  test('Ohm series law & Rayleigh parallel monotonicity on multi-hop is-a corridors', () => {
    const singleChain: Relation[] = [
      edge('zebu', 'is-a', 'cattle'),
      edge('cattle', 'is-a', 'mammal')
    ];
    // Two corroborated unit-conductance edges in series -> R_eff = 2.0, G_eff = 0.5.
    expect(kronEffectiveResistance(singleChain, 'zebu', 'mammal')).toBeCloseTo(2.0, 6);
    expect(effectiveConductance(singleChain, 'zebu', 'mammal')).toBeCloseTo(0.5, 6);

    // Adding an independent parallel 2-hop route halves R_eff to 1.0 (G_eff = 1.0).
    const parallelDiamond: Relation[] = [
      ...singleChain,
      edge('zebu', 'is-a', 'ungulate'),
      edge('ungulate', 'is-a', 'mammal')
    ];
    expect(kronEffectiveResistance(parallelDiamond, 'zebu', 'mammal')).toBeCloseTo(1.0, 6);
    expect(effectiveConductance(parallelDiamond, 'zebu', 'mammal')).toBeCloseTo(1.0, 6);
  });

  test('NULL-MODEL ABLATION (Task 41 paradox): parallel corroborating paths lower Kirchhoff closure entropy while flat inherited slot entropy misses them', () => {
    const words = [
      { word: 'zebu', definition: 'humped cattle' },
      { word: 'cattle', definition: 'farm bovines' },
      { word: 'ungulate', definition: 'hoofed mammal' },
      { word: 'mammal', definition: 'warm-blooded vertebrate' }
    ];
    const focus = new Set(['zebu']);

    // Base graph: one 2-hop path from zebu -> cattle -> mammal, and mammal holds 3 properties.
    const baseRelations: Relation[] = [
      edge('zebu', 'is-a', 'cattle'),
      edge('cattle', 'is-a', 'mammal'),
      edge('mammal', 'has-part', 'hair'),
      edge('mammal', 'capable-of', 'breathe'),
      edge('mammal', 'has-property', 'warm')
    ];

    // Add a second independent corroborating path via `ungulate` (zebu already has ungulate in is-a,
    // now connect ungulate -> mammal so mammal's 3 properties have two independent routes!).
    const singleRouteWithStub: Relation[] = [
      ...baseRelations,
      edge('zebu', 'is-a', 'ungulate')
    ];
    const corroboratedRoutes: Relation[] = [
      ...singleRouteWithStub,
      edge('ungulate', 'is-a', 'mammal')
    ];

    // Flat `networkEntropy` on `zebu` already reached `cattle`, `ungulate`, `mammal`, and
    // mammal's 3 properties at flat `0.70` confidence — so adding `ungulate -> mammal` moves
    // flat slot entropy on `zebu` by 0.000 bits!
    const flatBefore = networkEntropy({ words, relations: singleRouteWithStub, negations: [], concepts: focus });
    const flatAfter = networkEntropy({ words, relations: corroboratedRoutes, negations: [], concepts: focus });
    expect(flatAfter.total).toBe(flatBefore.total);

    // Kirchhoff closure entropy strictly decreases because R_eff(zebu, mammal) drops from 2.0 -> 1.0!
    const kirchBefore = kirchhoffClosureEntropy({ words, relations: singleRouteWithStub, negations: [], concepts: focus });
    const kirchAfter = kirchhoffClosureEntropy({ words, relations: corroboratedRoutes, negations: [], concepts: focus });
    expect(kirchAfter.totalBits).toBeLessThan(kirchBefore.totalBits);
  });

  test('Kron bottleneck honesty: downstream branching behind a single weak edge cannot fool effectiveConductance', () => {
    // Y-junction: `zebu -> bovinae` is grade-weakened (strength 0.2 -> r = 5.0),
    // then splits into TWO strong branches to `mammal`.
    const yJunction: Relation[] = [
      edge('zebu', 'is-a', 'bovinae', 0.2, true),
      edge('bovinae', 'is-a', 'ruminant', 1.0, true),
      edge('ruminant', 'is-a', 'mammal', 1.0, true),
      edge('bovinae', 'is-a', 'livestock', 1.0, true),
      edge('livestock', 'is-a', 'mammal', 1.0, true)
    ];

    const ev = pathEvidence(yJunction, 'zebu', 'mammal');
    // Naive path counting sees 2 distinct paths (`singlePath === false`), so `hedgedByPaths` misses the bottleneck:
    expect(ev.count).toBe(2);
    expect(hedgedByPaths(ev)).toBe(false);
    // Exact Kron effective resistance sees `5.0 + (2.0 || 2.0) = 6.0` (conductance 1/6 < 0.2)!
    expect(ev.effectiveResistance).toBeCloseTo(6.0, 6);
    expect(ev.effectiveConductance).toBeLessThan(0.2);
  });
});

describe('Chiral108GraphLayer — +18.24 dB forward-biased inheritance vs symmetric diffusion null', () => {
  test('transmits parent properties downward while suppressing child-to-parent upward contamination by > 18 dB', () => {
    expect(Chiral108GraphLayer.isolationDb()).toBeGreaterThan(18.2);

    const chiral = new Chiral108GraphLayer(0.45);
    // Node 0 = `bird` (carries general property [1, 0]), Node 1 = `penguin` (carries exception [0, 1]).
    // Directed inheritance edge `0 -> 1` (`bird -> penguin`).
    const initial = [
      [1.0, 0.0],
      [0.0, 1.0]
    ];
    const edges: ReadonlyArray<readonly [number, number]> = [[0, 1]];

    const afterChiral = chiral.propagate(initial, edges);
    const downwardGain = afterChiral[1][0]; // how much `bird`'s dim-0 reached `penguin`
    const upwardLeak = afterChiral[0][1]; // how much `penguin`'s dim-1 leaked upward into `bird`

    // Symmetric undirected Laplacian diffusion null (`fwd = rev = 1.0`, same stepGain = 0.45):
    const symmetricDownward = 0.45 * (1.0 - 0.0);
    const symmetricUpward = 0.45 * (1.0 - 0.0);
    expect(symmetricDownward).toBeCloseTo(symmetricUpward, 12); // 0 dB isolation in null!

    // Chiral 108° achieves 0.45 * sqrt(0.8194) downward gain while holding upward leakage < 0.05:
    expect(downwardGain).toBeCloseTo(0.45 * Math.sqrt(Chiral108GraphLayer.S21_POWER), 6);
    expect(upwardLeak).toBeCloseTo(0.45 * Math.sqrt(Chiral108GraphLayer.S12_POWER), 6);
    expect(downwardGain / upwardLeak).toBeGreaterThan(8.1);
  });
});
