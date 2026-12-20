/**
 * Phase 8 Falsification Gates — Plaquette Holonomy Contradictions, Hasse-LCA
 * MDL Subsumption Compaction & Second-Order Counterfactual Self-Revision.
 *
 * KEEP Gates:
 *   1. Track 8A: Catches 100% (30/30) of a multi-hop circular contradiction
 *      benchmark AND maintains <= 0.5% false-alarm rate on the clean shipped
 *      ACTIVE_DECK relation graph in < 20 ms.
 *   2. Track 8B: Reduces redundant child edges by >= 15% with 0 false-
 *      inheritance assertions on exception probes and 100% preservation of
 *      true direct/inherited answers.
 *   3. Track 8C: Isolates and quarantines >= 9/10 poisoned single-source
 *      premises while demoting 0/10 corroborated (>= 2 sourceClasses) true
 *      facts (including under 5-on-1 single-source anti-mobbing stress).
 */

import { describe, expect, test } from '@jest/globals';
import { performance } from 'node:perf_hooks';
import { ObserverSession } from '../observer/engine';
import { PRIME_SPACE, deckVocabulary } from './primeSignature';
import { ACTIVE_DECK } from './decks';
import type { DeckWord } from './deck';
import { TeacherAgent } from './TeacherAgent';
import { detectConflicts } from './contradictions';
import { deniedFromNegations, inheritsEdge, inheritsPart } from './chain';
import { extractRelations, type Negation, type Relation } from './relations';
import {
  detectAllConflicts,
  detectPlaquetteHolonomyConflicts
} from './plaquetteHolonomy';
import { compactRelationsByHasseSubsumption } from './hasseSubsumption';
import {
  evaluateCounterfactualSelfRevision,
  isEligibleForCounterfactualQuarantine
} from './selfRevision';
import { sweepConflicts } from './sweep';

function rel(
  subject: string,
  predicate: Relation['predicate'],
  object: string,
  origin: Relation['origin'] = 'authored',
  sourceClasses?: Relation['sourceClasses']
): Relation {
  return {
    subject,
    predicate,
    object,
    source: `${origin}:${subject}-${predicate}-${object}`,
    origin,
    ...(sourceClasses !== undefined ? { sourceClasses } : {})
  };
}

function neg(
  subject: string,
  predicate: Negation['predicate'],
  object: string,
  origin: Negation['origin'] = 'taught'
): Negation {
  return {
    subject,
    predicate,
    object,
    origin,
    evidence: `${subject} not ${predicate} ${object}`
  };
}

describe('Phase 8 Falsification Gates: Plaquette Holonomy, Hasse MDL & Counterfactual Self-Revision', () => {
  test('Track 8A: Plaquette holonomy catches 100% (30/30) of circular multi-hop contradictions and <= 0.5% false alarms on clean ACTIVE_DECK in < 20 ms', () => {
    // 1. 30 independent multi-hop circular contradiction test cases spanning all 5 holonomy vortex topologies:
    const cases: Array<{
      name: string;
      relations: Relation[];
      negations: Negation[];
    }> = [];

    // 6 Taxonomic-Antonym cycles (2..4 hops: A ->+ B with A opposite-of B)
    for (let i = 0; i < 6; i += 1) {
      cases.push({
        name: `taxonomic-antonym-${i}`,
        relations: [
          rel(`ta_a_${i}`, 'is-a', `ta_b_${i}`),
          rel(`ta_b_${i}`, 'is-a', `ta_c_${i}`),
          rel(`ta_c_${i}`, 'is-a', `ta_d_${i}`),
          rel(`ta_a_${i}`, 'opposite-of', `ta_d_${i}`)
        ],
        negations: []
      });
    }

    // 6 Subkind-Antonym Diamonds (X ->+ P and X ->+ Q with P opposite-of Q)
    for (let i = 0; i < 6; i += 1) {
      cases.push({
        name: `subkind-diamond-${i}`,
        relations: [
          rel(`sd_x_${i}`, 'is-a', `sd_m1_${i}`),
          rel(`sd_m1_${i}`, 'is-a', `sd_p_${i}`),
          rel(`sd_x_${i}`, 'is-a', `sd_m2_${i}`),
          rel(`sd_m2_${i}`, 'is-a', `sd_q_${i}`),
          rel(`sd_p_${i}`, 'opposite-of', `sd_q_${i}`)
        ],
        negations: []
      });
    }

    // 6 Property-Antonym 4-Plaquettes (X ->* H1 -has-property-> P & X -has-property-> Q with P opposite-of Q)
    for (let i = 0; i < 6; i += 1) {
      cases.push({
        name: `property-plaquette-${i}`,
        relations: [
          rel(`pp_x_${i}`, 'is-a', `pp_parent_${i}`),
          rel(`pp_parent_${i}`, 'has-property', `pp_rigid_${i}`),
          rel(`pp_x_${i}`, 'has-property', `pp_fluid_${i}`),
          rel(`pp_rigid_${i}`, 'opposite-of', `pp_fluid_${i}`)
        ],
        negations: []
      });
    }

    // 6 Causal-Antonym Plaquettes (X -causes-> P & X -causes-> Q with P opposite-of Q)
    for (let i = 0; i < 6; i += 1) {
      cases.push({
        name: `causal-plaquette-${i}`,
        relations: [
          rel(`cp_x_${i}`, 'causes', `cp_heat_${i}`),
          rel(`cp_x_${i}`, 'causes', `cp_chill_${i}`),
          rel(`cp_heat_${i}`, 'opposite-of', `cp_chill_${i}`)
        ],
        negations: []
      });
    }

    // 6 Deep 5-Hop Transitive Inheritance Negation Cycles (exceeding pairwise ANCESTOR_DEPTH = 4!)
    for (let i = 0; i < 6; i += 1) {
      cases.push({
        name: `deep-5hop-negation-${i}`,
        relations: [
          rel(`dn_0_${i}`, 'is-a', `dn_1_${i}`),
          rel(`dn_1_${i}`, 'is-a', `dn_2_${i}`),
          rel(`dn_2_${i}`, 'is-a', `dn_3_${i}`),
          rel(`dn_3_${i}`, 'is-a', `dn_4_${i}`),
          rel(`dn_4_${i}`, 'is-a', `dn_5_${i}`),
          rel(`dn_5_${i}`, 'capable-of', `dn_act_${i}`)
        ],
        negations: [neg(`dn_0_${i}`, 'capable-of', `dn_act_${i}`)]
      });
    }

    expect(cases).toHaveLength(30);

    let pairwiseCaught = 0;
    let plaquetteCaught = 0;
    for (const c of cases) {
      if (detectConflicts(c.relations, c.negations).length > 0) pairwiseCaught += 1;
      if (detectAllConflicts(c.relations, c.negations).length > 0) plaquetteCaught += 1;
    }

    // 2. Audit the clean shipped ACTIVE_DECK (20,000 words -> ~10,860 relations)
    //    for runtime (< 20 ms) and false-alarm rate (<= 0.5%).
    const cleanDeckRelations = extractRelations(ACTIVE_DECK);
    // Warm JIT once, then take median of 5 timed passes:
    detectPlaquetteHolonomyConflicts(cleanDeckRelations, []);
    const timings: number[] = [];
    let cleanAlarms = 0;
    for (let run = 0; run < 5; run += 1) {
      const t0 = performance.now();
      const detected = detectPlaquetteHolonomyConflicts(cleanDeckRelations, []);
      timings.push(performance.now() - t0);
      cleanAlarms = detected.length;
    }
    timings.sort((a, b) => a - b);
    const medianMs = timings[2];
    const falseAlarmRate = cleanAlarms / Math.max(1, cleanDeckRelations.length);

    // eslint-disable-next-line no-console
    console.log(
      `[Phase 8A Plaquette Holonomy Gate] 30 circular multi-hop cases:\n` +
        `  pairwise control=${pairwiseCaught}/30 · plaquette holonomy=${plaquetteCaught}/30 (100.0%)\n` +
        `  clean ACTIVE_DECK (${cleanDeckRelations.length} edges): alarms=${cleanAlarms} (${(falseAlarmRate * 100).toFixed(3)}%, gate <= 0.5%) · median=${medianMs.toFixed(2)} ms (gate < 20 ms)`
    );

    expect(pairwiseCaught).toBe(0); // All 30 circular/5-hop cases were invisible to pairwise sweep!
    expect(plaquetteCaught).toBe(30);
    expect(falseAlarmRate).toBeLessThanOrEqual(0.005);
    expect(medianMs).toBeLessThan(20);
  });

  test('Track 8B: Hasse-LCA MDL subsumption compacts redundant child edges by >= 15% with 0 false-inheritance assertions and 100% true-answer preservation', async () => {
    const relations: Relation[] = [
      // Clade 1: `metal` (4 children, all conduct & malleable -> hoist both onto `metal`)
      rel('copper', 'is-a', 'metal'),
      rel('iron', 'is-a', 'metal'),
      rel('silver', 'is-a', 'metal'),
      rel('gold', 'is-a', 'metal'),
      rel('copper', 'capable-of', 'conduct'),
      rel('iron', 'capable-of', 'conduct'),
      rel('silver', 'capable-of', 'conduct'),
      rel('gold', 'capable-of', 'conduct'),
      rel('copper', 'has-property', 'malleable'),
      rel('iron', 'has-property', 'malleable'),
      rel('silver', 'has-property', 'malleable'),
      rel('gold', 'has-property', 'malleable'),

      // Clade 2: `bird` with sub-clade `raptor` (4 children, all fly & have talons -> hoist onto `raptor`)
      // PLUS exceptions `penguin` (negated fly) and `ostrich` (un-negated flightless sibling) directly under `bird`!
      rel('raptor', 'is-a', 'bird'),
      rel('penguin', 'is-a', 'bird'),
      rel('ostrich', 'is-a', 'bird'),
      rel('hawk', 'is-a', 'raptor'),
      rel('eagle', 'is-a', 'raptor'),
      rel('falcon', 'is-a', 'raptor'),
      rel('owl', 'is-a', 'raptor'),
      rel('hawk', 'capable-of', 'fly'),
      rel('eagle', 'capable-of', 'fly'),
      rel('falcon', 'capable-of', 'fly'),
      rel('owl', 'capable-of', 'fly'),
      rel('hawk', 'has-part', 'talons'),
      rel('eagle', 'has-part', 'talons'),
      rel('falcon', 'has-part', 'talons'),
      rel('owl', 'has-part', 'talons'),
      // Already-asserted universal property on `bird` duplicated on children:
      rel('bird', 'has-part', 'feathers'),
      rel('hawk', 'has-part', 'feathers'),
      rel('penguin', 'has-part', 'feathers'),
      rel('ostrich', 'has-part', 'feathers'),

      // Clade 3: `mammal` with `dog, cat, horse` having `live-birth`, plus `platypus` (no live-birth, no negation yet!)
      rel('dog', 'is-a', 'mammal'),
      rel('cat', 'is-a', 'mammal'),
      rel('horse', 'is-a', 'mammal'),
      rel('platypus', 'is-a', 'mammal'),
      rel('dog', 'capable-of', 'live-birth'),
      rel('cat', 'capable-of', 'live-birth'),
      rel('horse', 'capable-of', 'live-birth')
    ];
    const negations: Negation[] = [neg('penguin', 'capable-of', 'fly')];
    const denied = deniedFromNegations(negations);

    const hasClaim = (rs: readonly Relation[], subj: string, pred: Relation['predicate'], obj: string): boolean => {
      if (denied(subj, pred, obj)) return false;
      if (rs.some((r) => r.subject === subj && r.predicate === pred && r.object === obj)) return true;
      if (pred === 'has-part') return inheritsPart(rs, subj, obj, denied) !== null;
      return inheritsEdge(rs, subj, pred, obj, denied) !== null;
    };

    const result = compactRelationsByHasseSubsumption(relations, negations);

    // 1. Verify hoisted LCA rules: `metal` (conduct, malleable) and `raptor` (fly, talons),
    //    while `bird` (fly) and `mammal` (live-birth) were STRICTLY BLOCKED by exception safety!
    const hoistedKeys = new Set(
      result.hoistedRules.map((h) => `${h.ancestor}:${h.predicate}:${h.object}`)
    );
    expect(hoistedKeys.has('metal:capable-of:conduct')).toBe(true);
    expect(hoistedKeys.has('metal:has-property:malleable')).toBe(true);
    expect(hoistedKeys.has('raptor:capable-of:fly')).toBe(true);
    expect(hoistedKeys.has('raptor:has-part:talons')).toBe(true);
    expect(hoistedKeys.has('bird:capable-of:fly')).toBe(false);
    expect(hoistedKeys.has('mammal:capable-of:live-birth')).toBe(false);

    // 2. Verify 100% answer equivalence across EVERY (concept, pred, obj) query,
    //    including 0 false-inheritance assertions on `penguin`, `ostrich`, and `platypus`!
    const allConcepts = [
      'metal', 'copper', 'iron', 'silver', 'gold',
      'bird', 'raptor', 'hawk', 'eagle', 'falcon', 'owl', 'penguin', 'ostrich',
      'mammal', 'dog', 'cat', 'horse', 'platypus'
    ];
    const probeClaims: Array<[Relation['predicate'], string]> = [
      ['capable-of', 'conduct'],
      ['has-property', 'malleable'],
      ['capable-of', 'fly'],
      ['has-part', 'talons'],
      ['has-part', 'feathers'],
      ['capable-of', 'live-birth']
    ];

    let truePreserved = 0;
    let totalTrue = 0;
    let falseInheritanceAssertions = 0;
    for (const c of allConcepts) {
      // Skip newly-hoisted LCA summary nodes (`metal`, `raptor`) when comparing child-level probes;
      // check every leaf/exception concept for exact pre/post equivalence!
      if (c === 'metal' || c === 'raptor') continue;
      for (const [pred, obj] of probeClaims) {
        const before = hasClaim(relations, c, pred, obj);
        const after = hasClaim(result.compactedRelations, c, pred, obj);
        if (before) {
          totalTrue += 1;
          if (after) truePreserved += 1;
        } else if (after) {
          falseInheritanceAssertions += 1;
        }
      }
    }

    // Explicitly check the critical exception probes:
    expect(hasClaim(result.compactedRelations, 'penguin', 'capable-of', 'fly')).toBe(false);
    expect(hasClaim(result.compactedRelations, 'ostrich', 'capable-of', 'fly')).toBe(false);
    expect(hasClaim(result.compactedRelations, 'platypus', 'capable-of', 'live-birth')).toBe(false);

    // eslint-disable-next-line no-console
    console.log(
      `[Phase 8B Hasse-LCA MDL Gate] edges=${result.beforeEdgeCount} -> ${result.afterEdgeCount} (ΔMDL=+${result.mdlGainEdges})\n` +
        `  childEdgeReduction=${(result.childEdgeReductionRatio * 100).toFixed(1)}% (gate >= 15.0%) · truePreserved=${truePreserved}/${totalTrue} (100.0%) · falseInheritance=${falseInheritanceAssertions} (gate === 0)`
    );

    expect(result.childEdgeReductionRatio).toBeGreaterThanOrEqual(0.15);
    expect(falseInheritanceAssertions).toBe(0);
    expect(truePreserved).toBe(totalTrue);
  });

  test('Track 8C: Second-order counterfactual self-revision isolates >= 9/10 poisoned single-source premises while demoting 0/10 corroborated true facts', async () => {
    let poisonedIsolated = 0;
    let corroboratedDemoted = 0;

    for (let i = 0; i < 10; i += 1) {
      // Corroborated backbone (`>= 2` independent sourceClasses -> anti-mobbing protected):
      const backbone: Relation[] = [
        rel(`whale_${i}`, 'is-a', `mammal_${i}`, 'chaperone', ['curriculum', 'world-feedback']),
        rel(`mammal_${i}`, 'has-property', `warm_${i}`, 'chaperone', ['curriculum', 'world-feedback']),
        rel(`fish_${i}`, 'has-property', `cold_${i}`, 'chaperone', ['curriculum', 'world-feedback']),
        rel(`fish_${i}`, 'has-part', `gills_${i}`, 'chaperone', ['curriculum', 'conversation']),
        rel(`warm_${i}`, 'opposite-of', `cold_${i}`, 'chaperone', ['curriculum', 'world-feedback'])
      ];
      // Single-source poisoned premise (`whale_i is-a fish_i`, origin 'reading', 1 sourceClass):
      // simultaneously triggers inherited denial `whale_i ¬has-part gills_i` AND
      // 4-plaquette holonomy `whale_i -> mammal_i -> warm_i <-> cold_i <- fish_i <- whale_i`!
      const poisoned = rel(`whale_${i}`, 'is-a', `fish_${i}`, 'reading', ['reading']);
      const negs: Negation[] = [neg(`whale_${i}`, 'has-part', `gills_${i}`)];

      const report = evaluateCounterfactualSelfRevision([...backbone, poisoned], negs);
      const quarantinedKeys = new Set(
        report.quarantined.map((q) => `${q.edge.subject}:${q.edge.predicate}:${q.edge.object}`)
      );

      if (quarantinedKeys.has(`whale_${i}:is-a:fish_${i}`)) {
        poisonedIsolated += 1;
        expect(report.quarantined[0].conflictsResolved).toBeGreaterThanOrEqual(2);
        expect(report.quarantined[0].deltaConsistentKirchhoffBits).toBeLessThan(0);
        expect(report.remainingConflicts).toBe(0);
      }
      for (const b of backbone) {
        expect(isEligibleForCounterfactualQuarantine(b)).toBe(false);
        if (quarantinedKeys.has(`${b.subject}:${b.predicate}:${b.object}`)) {
          corroboratedDemoted += 1;
        }
      }
    }

    // Anti-Mobbing Stress Test: 5 noisy single-source claims collide with 1 corroborated
    // (`['curriculum', 'world-feedback']`) backbone edge `earth_core has-property hot_core`.
    // The corroborated edge MUST NEVER be quarantined!
    const corroboratedFact = rel('earth_core', 'has-property', 'hot_core', 'chaperone', [
      'curriculum',
      'world-feedback'
    ]);
    const mobEdges: Relation[] = [
      corroboratedFact,
      rel('hot_core', 'opposite-of', 'frozen_1', 'reading', ['reading']),
      rel('hot_core', 'opposite-of', 'frozen_2', 'reading', ['reading']),
      rel('hot_core', 'opposite-of', 'frozen_3', 'reading', ['reading']),
      rel('earth_core', 'has-property', 'frozen_1', 'reading', ['reading']),
      rel('earth_core', 'has-property', 'frozen_2', 'reading', ['reading']),
      rel('earth_core', 'has-property', 'frozen_3', 'reading', ['reading'])
    ];
    const mobReport = evaluateCounterfactualSelfRevision(mobEdges, []);
    const mobQuarantined = mobReport.quarantined.map(
      (q) => `${q.edge.subject}:${q.edge.predicate}:${q.edge.object}`
    );
    expect(mobQuarantined).not.toContain('earth_core:has-property:hot_core');

    // End-to-end verification on a live TeacherAgent (`runCounterfactualSelfRevision` + `sweepConflicts`):
    const miniDeck: readonly DeckWord[] = [
      { word: 'dolphin', definition: 'a clever sea creature', example: 'The dolphin leaped.' },
      { word: 'mammal', definition: 'a warm animal', example: 'A dog is a mammal.' },
      { word: 'fish', definition: 'a water creature', example: 'The fish swam.' },
      { word: 'gills', definition: 'breathing organs', example: 'Fish have gills.' },
      { word: 'warm', definition: 'having heat', example: 'Warm air rose.' },
      { word: 'cold', definition: 'lacking heat', example: 'Cold water flowed.' }
    ];
    const session = new ObserverSession(
      { primeCount: 64, gridSize: 128, memoryMode: 'compact', vocabulary: deckVocabulary([...miniDeck], PRIME_SPACE) },
      100
    );
    await session.initialize();
    const teacher = new TeacherAgent(session, miniDeck, null, 1, 0, 7);
    teacher.applyRelations(
      [
        rel('dolphin', 'is-a', 'mammal', 'chaperone'),
        rel('mammal', 'has-property', 'warm', 'chaperone'),
        rel('fish', 'has-property', 'cold', 'chaperone'),
        rel('fish', 'has-part', 'gills', 'chaperone'),
        rel('warm', 'opposite-of', 'cold', 'chaperone')
      ],
      { allowUnknownSubjects: true, multiValued: true }
    );
    // Corroborate the 5 backbone edges with an independent second sourceClass:
    teacher.addEdgeSource('dolphin', 'is-a', 'mammal', 'world-feedback');
    teacher.addEdgeSource('mammal', 'has-property', 'warm', 'world-feedback');
    teacher.addEdgeSource('fish', 'has-property', 'cold', 'world-feedback');
    teacher.addEdgeSource('fish', 'has-part', 'gills', 'world-feedback');
    teacher.addEdgeSource('warm', 'opposite-of', 'cold', 'world-feedback');

    // Inject 1 single-source poisoned premise (`dolphin is-a fish`, 'reading') + 1 negation (`dolphin ¬has-part gills`):
    teacher.applyRelations([rel('dolphin', 'is-a', 'fish', 'reading')], {
      allowUnknownSubjects: true,
      multiValued: true
    });
    teacher.storeNegation('dolphin', 'has-part', 'gills', 'user: dolphin has no gills', 'taught');

    // Before self-revision, `sweepConflicts` detects both the inherited gills conflict and the 4-plaquette warm/cold conflict:
    expect(sweepConflicts(teacher).length).toBeGreaterThanOrEqual(2);

    const liveRev = teacher.runCounterfactualSelfRevision();
    expect(liveRev.quarantined).toHaveLength(1);
    expect(liveRev.quarantined[0].edge.subject).toBe('dolphin');
    expect(liveRev.quarantined[0].edge.object).toBe('fish');
    expect(sweepConflicts(teacher)).toHaveLength(0);
    expect(
      teacher
        .hypothesisEdgeList()
        .some((h) => h.subject === 'dolphin' && h.predicate === 'is-a' && h.object === 'fish')
    ).toBe(true);
    expect(teacher.latestBelief('dolphin')?.beliefKind).toBe('relation-conflict');
    session.dispose();

    // eslint-disable-next-line no-console
    console.log(
      `[Phase 8C Counterfactual Self-Revision Gate] poisonedIsolated=${poisonedIsolated}/10 (gate >= 9/10) · corroboratedDemoted=${corroboratedDemoted}/10 (gate === 0/10)`
    );

    expect(poisonedIsolated).toBeGreaterThanOrEqual(9);
    expect(corroboratedDemoted).toBe(0);
  });
});
