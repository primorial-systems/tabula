/**
 * @jest-environment node
 *
 * DIVISOR HASSE LATTICE — Prime-Divisor Taxonomic Coding & Null-Model Ablation
 * (SurfaceOS Open-Core Tier-1 Port, Communication VI).
 */
import { describe, expect, test } from '@jest/globals';
import {
  DivisorHasseLattice,
  encodeInteger6D,
  entails6D,
  multiplicityBarycenter6D
} from './hasseLattice';
import { analogyGuess, isATypeOf } from './chain';
import { PRIME_SPACE } from './primeSignature';
import { semanticVocabulary, jaccard } from './semanticSignature';
import type { Relation } from './relations';

const edge = (subject: string, predicate: Relation['predicate'], object: string): Relation => ({
  subject,
  predicate,
  object,
  source: 'test',
  origin: 'authored'
});

describe('DivisorHasseLattice — exact prime-divisor taxonomic coding', () => {
  test('6D Gor’kov prime-divisor encoding and 108 = 2^2 · 3^3 multiplicity barycenter', () => {
    expect(encodeInteger6D(108)).toEqual([2, 3, 0, 0, 0, 0]);
    expect(multiplicityBarycenter6D(108)).toEqual({ 2: 0.4, 3: 0.6 });
    expect(entails6D(6, 108)).toBe(true); // 6 = 2 * 3 divides 108
    expect(entails6D(35, 108)).toBe(false); // 5*7 does not divide 108
  });

  test('NULL-MODEL ABLATION: DivisorHasseLattice achieves 100% deep transitive entailment & 0% sibling bleed vs 2-hop semantic-is-a-v4 signatures', () => {
    // 7-level biological taxonomy + distinct sibling branches.
    const deck = [
      { word: 'zebu', definition: 'a humped cattle of south asia' },
      { word: 'yak', definition: 'a long-haired cattle of central asia' },
      { word: 'cattle', definition: 'a domesticated bovinae kept on farms' },
      { word: 'goat', definition: 'a horned caprine kept for milk' },
      { word: 'caprine', definition: 'a medium-sized ruminant with horns' },
      { word: 'bovinae', definition: 'a large heavy ruminant subfamily' },
      { word: 'ruminant', definition: 'an even-toed ungulate that chews cud' },
      { word: 'ungulate', definition: 'a hoofed mammal' },
      { word: 'mammal', definition: 'a warm-blooded vertebrate that produces milk' },
      { word: 'bird', definition: 'a feathered vertebrate with wings' },
      { word: 'eagle', definition: 'a large predatory bird' },
      { word: 'vertebrate', definition: 'an animal with a backbone' },
      { word: 'animal', definition: 'a living multicellular organism' }
    ];

    const relations: Relation[] = [
      edge('zebu', 'is-a', 'cattle'),
      edge('yak', 'is-a', 'cattle'),
      edge('cattle', 'is-a', 'bovinae'),
      edge('bovinae', 'is-a', 'ruminant'),
      edge('goat', 'is-a', 'caprine'),
      edge('caprine', 'is-a', 'ruminant'),
      edge('ruminant', 'is-a', 'ungulate'),
      edge('ungulate', 'is-a', 'mammal'),
      edge('mammal', 'is-a', 'vertebrate'),
      edge('bird', 'is-a', 'vertebrate'),
      edge('eagle', 'is-a', 'bird'),
      edge('vertebrate', 'is-a', 'animal')
    ];

    const lattice = new DivisorHasseLattice(relations);
    const v4 = semanticVocabulary(deck, PRIME_SPACE);

    // Exact unbounded transitive ground-truth reachability over `is-a`.
    const exactReachable = (start: string, goal: string): boolean => {
      const seen = new Set<string>([start]);
      const queue = [start];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const r of relations) {
          if (r.predicate === 'is-a' && r.subject === cur && !seen.has(r.object)) {
            if (r.object === goal) return true;
            seen.add(r.object);
            queue.push(r.object);
          }
        }
      }
      return false;
    };

    // 1. Every true multi-hop entailment (1..7 hops) and every non-entailment pair
    //    agrees 100% with unbounded transitive closure in O(1) BigInt modulo —
    //    surpassing both 4-hop `isATypeOf` and 2-hop `semantic-is-a-v4`!
    const words = deck.map((d) => d.word);
    let truePositives = 0;
    let hasseDeepHits = 0;
    let bfs4HopHits = 0;
    let v4DeepOverlapHits = 0;
    let hasseSiblingFalsePositives = 0;
    let v4SiblingOverlaps = 0;

    for (const child of words) {
      for (const target of words) {
        if (child === target) continue;
        const truth = exactReachable(child, target);
        expect(lattice.isSubkindOf(child, target)).toBe(truth);
        if (truth) {
          truePositives += 1;
          hasseDeepHits += 1;
          if (isATypeOf(relations, child, target)) bfs4HopHits += 1;
          if (jaccard(v4[child], v4[target]) > 0) v4DeepOverlapHits += 1;
        }
      }
    }
    expect(truePositives).toBeGreaterThan(25);
    expect(hasseDeepHits).toBe(truePositives); // 100% recall across all 7 hops!
    expect(bfs4HopHits).toBeLessThan(hasseDeepHits); // 4-hop BFS truncates hops 5..7
    expect(v4DeepOverlapHits).toBeLessThan(hasseDeepHits); // 2-hop fixed signatures truncate hops 3..7

    // 2. Directed sibling bleed: siblings (`zebu` vs `yak`, `cattle` vs `caprine`, `mammal` vs `bird`)
    //    have positive symmetric Jaccard in v4 (`> 0`), whereas directed Hasse divisibility has 0.000 bleed!
    const siblingPairs: Array<[string, string]> = [
      ['zebu', 'yak'],
      ['yak', 'zebu'],
      ['mammal', 'bird'],
      ['bird', 'mammal'],
      ['animal', 'zebu'] // reverse upward leak!
    ];
    for (const [a, b] of siblingPairs) {
      if (lattice.isSubkindOf(a, b)) hasseSiblingFalsePositives += 1;
      if (jaccard(v4[a], v4[b]) > 0) v4SiblingOverlaps += 1;
    }
    expect(hasseSiblingFalsePositives).toBe(0);
    expect(v4SiblingOverlaps).toBeGreaterThan(0);

    // 3. Taxonomic similarity & Lowest Common Ancestor ordering:
    //    sim(zebu, yak) > sim(zebu, goat) > sim(zebu, eagle).
    expect(lattice.lowestCommonAncestors('zebu', 'yak')).toEqual(['cattle']);
    expect(lattice.lowestCommonAncestors('zebu', 'goat')).toEqual(['ruminant']);
    expect(lattice.lowestCommonAncestors('zebu', 'eagle')).toEqual(['vertebrate']);
    expect(lattice.similarity('zebu', 'yak')).toBeGreaterThan(lattice.similarity('zebu', 'goat'));
    expect(lattice.similarity('zebu', 'goat')).toBeGreaterThan(lattice.similarity('zebu', 'eagle'));
  });

  test('Tarjan SCC condensation safely handles noisy cyclic is-a loops and multi-hop LCA powers analogyGuess', () => {
    const cyclic: Relation[] = [
      edge('sofa', 'is-a', 'couch'),
      edge('couch', 'is-a', 'sofa'),
      edge('couch', 'is-a', 'furniture')
    ];
    const cyclicLattice = new DivisorHasseLattice(cyclic);
    expect(cyclicLattice.isSubkindOf('sofa', 'furniture')).toBe(true);
    expect(cyclicLattice.isSubkindOf('furniture', 'sofa')).toBe(false);

    // Multi-hop LCA analogy: `zebu -> cattle -> ruminant` and `goat -> caprine -> ruminant`
    // share NO 1-hop is-a parent, yet share 2-hop LCA `ruminant` + 2 shared features!
    const multiHop: Relation[] = [
      edge('zebu', 'is-a', 'cattle'),
      edge('cattle', 'is-a', 'ruminant'),
      edge('goat', 'is-a', 'caprine'),
      edge('caprine', 'is-a', 'ruminant'),
      edge('zebu', 'has-part', 'hoof'),
      edge('goat', 'has-part', 'hoof'),
      edge('zebu', 'located-in', 'farm'),
      edge('goat', 'located-in', 'farm'),
      edge('goat', 'capable-of', 'graze')
    ];
    const guess = analogyGuess(multiHop, 'zebu', 'capable-of', 'graze');
    expect(guess).not.toBeNull();
    expect(guess?.sharedParent).toBe('ruminant');
    expect(guess?.analogue).toBe('goat');
    expect(guess?.supportingEdges.length).toBe(5); // 2 hops zebu->ruminant + 2 hops goat->ruminant + goat capable-of graze
  });
});
