/**
 * KIRCHHOFF / KRON EFFECTIVE RESISTANCE CLOSURE & CHIRAL 108° PROPAGATION
 * (SurfaceOS Open-Core Tier-1 Port, Communications III & VIII).
 *
 * WHY THIS EXISTS (docs/SYNTHETIC_MIND.md §6, Task 41 & §4.3 Path Evidence):
 * 1. Task 41 found that local slot entropy failed to track held-out recovery
 *    because adding a second corroborating `is-a` route into an already-reached
 *    ancestor moved the flat `SLOT_CONFIDENCE.inherited = 0.70` measure by
 *    0.000 bits. Conversely, naive path counting (`paths.length >= 2`) in
 *    `pathEvidence.ts` treated a shared fragile bottleneck followed by a
 *    downstream fork (a Y-junction) as "multi-path corroborated".
 *
 *    Modeling the active `is-a` inference corridor between `source` and `sink`
 *    as a Kirchhoff conductance network (`L · V = I`, Schur/Kron boundary
 *    reduction from `DtNSchurLayer2D`) fixes both simultaneously:
 *      - Series chains add resistance (`R_series = r_1 + r_2 + ...`);
 *      - Independent parallel corroborating chains strictly lower effective
 *        resistance (`1 / R_eff = 1 / R_1 + 1 / R_2`, Rayleigh monotonicity);
 *      - Shared bottlenecks cannot be bypassed by downstream branching
 *        (`R_eff >= r_bottleneck`, Kron invariance).
 *
 * 2. `Chiral108GraphLayer` (`|S_21|^2 = 0.8194` forward downward inheritance vs
 *    `|S_12|^2 = 0.0123` reverse upward leak, `+18.24 dB` isolation) propagates
 *    graded property features from hypernyms to hyponyms (`bird -> penguin`)
 *    while suppressing reverse upward contamination (`penguin -> bird`) by 66×
 *    in power relative to an undirected symmetric Laplacian diffusion null.
 */

import { classesOf, distinctClasses } from './corroboration';
import type { Negation, Relation, RelationPredicate } from './relations';

export type KirchhoffDenied = (subject: string, predicate: string, object: string) => boolean;
const NOT_DENIED: KirchhoffDenied = () => false;

const ENTROPY_PREDICATES: readonly RelationPredicate[] = [
  'is-a',
  'has-part',
  'has-property',
  'capable-of',
  'used-for',
  'made-of',
  'located-in',
  'causes',
  'requires',
  'opposite-of'
];

/**
 * Conductance `g_e > 0` of one asserted relation edge: corroborated edges
 * (`>= 2` independent source classes) carry base conductance `1.0`, single-source
 * edges carry `0.65`, scaled by the edge's world-grade `strength`.
 */
export function edgeConductance(edge: Relation): number {
  const classes = distinctClasses(classesOf(edge));
  const base = classes.length >= 2 ? 1.0 : 0.65;
  const strength = Math.max(0.05, edge.strength ?? 1.0);
  return base * strength;
}

/**
 * Exact Kron-invariant effective resistance `R_eff(source, sink)` across the
 * directed-reachable `is-a` corridor from `source` to `sink` (`Infinity` when
 * unreachable; `0` when `source === sink`).
 *
 * Restricting to nodes that lie on at least one directed `source ->* u ->* sink`
 * walk guarantees every component in the corridor connects to grounded `sink`,
 * making the grounded `(M - 1) × (M - 1)` Kirchhoff Laplacian strictly SPD.
 */
export function kronEffectiveResistance(
  relations: readonly Relation[],
  source: string,
  sink: string,
  denied: KirchhoffDenied = NOT_DENIED
): number {
  const sName = source.trim().toLowerCase();
  const tName = sink.trim().toLowerCase();
  if (sName === tName) return 0;

  // Build forward (`child -> parent`) and reverse (`parent -> child`) adjacency
  // with summed parallel conductances for duplicate edges.
  const fwd = new Map<string, Map<string, number>>();
  const rev = new Map<string, string[]>();
  for (const rel of relations) {
    if (rel.predicate !== 'is-a') continue;
    const u = rel.subject.trim().toLowerCase();
    const v = rel.object.trim().toLowerCase();
    if (u === v || denied(u, 'is-a', v)) continue;
    const g = edgeConductance(rel);
    let outMap = fwd.get(u);
    if (outMap === undefined) {
      outMap = new Map<string, number>();
      fwd.set(u, outMap);
    }
    // Parallel edges between the same (u, v) add conductances.
    outMap.set(v, (outMap.get(v) ?? 0) + g);
    const rList = rev.get(v) ?? [];
    rList.push(u);
    rev.set(v, rList);
  }

  if (!fwd.has(sName)) return Infinity;

  // Forward BFS from `sName`.
  const fromSource = new Set<string>([sName]);
  const qFwd = [sName];
  while (qFwd.length > 0) {
    const cur = qFwd.shift()!;
    for (const nxt of fwd.get(cur)?.keys() ?? []) {
      if (!fromSource.has(nxt)) {
        fromSource.add(nxt);
        qFwd.push(nxt);
      }
    }
  }
  if (!fromSource.has(tName)) return Infinity;

  // Reverse BFS from `tName` restricted to `fromSource`.
  const corridor = new Set<string>([tName]);
  const qRev = [tName];
  while (qRev.length > 0) {
    const cur = qRev.shift()!;
    for (const prev of rev.get(cur) ?? []) {
      if (fromSource.has(prev) && !corridor.has(prev)) {
        corridor.add(prev);
        qRev.push(prev);
      }
    }
  }
  if (!corridor.has(sName)) return Infinity;

  // Index non-sink corridor nodes `0 .. m - 1` (ground `tName` at V = 0).
  const activeNodes = [...corridor].filter((n) => n !== tName);
  const m = activeNodes.length;
  const idxOf = new Map<string, number>();
  for (let i = 0; i < m; i += 1) idxOf.set(activeNodes[i], i);
  const srcIdx = idxOf.get(sName)!;

  // Assemble grounded SPD Kirchhoff Laplacian `L` (`m × m`).
  const mat: Float64Array[] = Array.from({ length: m }, () => new Float64Array(m));
  for (let i = 0; i < m; i += 1) mat[i][i] = 1e-12;

  for (const u of corridor) {
    const uIdx = idxOf.get(u); // undefined if u === tName
    for (const [v, g] of fwd.get(u)?.entries() ?? []) {
      if (!corridor.has(v)) continue;
      const vIdx = idxOf.get(v); // undefined if v === tName
      if (uIdx !== undefined) mat[uIdx][uIdx] += g;
      if (vIdx !== undefined) mat[vIdx][vIdx] += g;
      if (uIdx !== undefined && vIdx !== undefined) {
        mat[uIdx][vIdx] -= g;
        mat[vIdx][uIdx] -= g;
      }
    }
  }

  // Solve `L · V = e_{srcIdx}` via Gaussian elimination with partial pivoting.
  const rhs = new Float64Array(m);
  rhs[srcIdx] = 1.0;

  for (let col = 0; col < m; col += 1) {
    let pivotRow = col;
    let pivotAbs = Math.abs(mat[col][col]);
    for (let row = col + 1; row < m; row += 1) {
      const cand = Math.abs(mat[row][col]);
      if (cand > pivotAbs) {
        pivotAbs = cand;
        pivotRow = row;
      }
    }
    if (pivotAbs <= 1e-15) return Infinity;
    if (pivotRow !== col) {
      const tmpRow = mat[col];
      mat[col] = mat[pivotRow];
      mat[pivotRow] = tmpRow;
      const tmpRhs = rhs[col];
      rhs[col] = rhs[pivotRow];
      rhs[pivotRow] = tmpRhs;
    }
    const pivot = mat[col][col];
    for (let j = col; j < m; j += 1) mat[col][j] /= pivot;
    rhs[col] /= pivot;

    for (let row = 0; row < m; row += 1) {
      if (row === col) continue;
      const factor = mat[row][col];
      if (factor === 0) continue;
      for (let j = col; j < m; j += 1) {
        mat[row][j] -= factor * mat[col][j];
      }
      rhs[row] -= factor * rhs[col];
    }
  }

  return Math.max(0, rhs[srcIdx]);
}

/** Effective conductance `G_eff = 1 / R_eff` (`0` when unreachable, `Infinity` at 0 hops). */
export function effectiveConductance(
  relations: readonly Relation[],
  source: string,
  sink: string,
  denied: KirchhoffDenied = NOT_DENIED
): number {
  const r = kronEffectiveResistance(relations, source, sink, denied);
  if (!Number.isFinite(r)) return 0;
  return r === 0 ? Infinity : 1 / r;
}

export interface KirchhoffClosureSummary {
  concepts: number;
  totalBits: number;
  meanBits: number;
  perConcept: ReadonlyMap<string, number>;
}

/**
 * Kirchhoff/Kron inferential closure entropy over a concept set:
 * every reachable `(ancestor, predicate, object)` pair contributes its series
 * conductance `1 / (R_eff(concept, ancestor) + 1 / g_edge)`, so adding parallel
 * corroborating `is-a` routes or shortening inference chains strictly lowers
 * closure entropy (resolving Task 41's flat-slot paradox).
 */
export function kirchhoffClosureEntropy(input: {
  words: ReadonlyArray<{ word: string; definition: string }>;
  relations: readonly Relation[];
  negations: readonly Negation[];
  concepts?: ReadonlySet<string>;
}): KirchhoffClosureSummary {
  const key3 = (s: string, p: string, o: string): string => `${s}\u0000${p}\u0000${o}`;
  const deniedSet = new Set(input.negations.map((n) => key3(n.subject.toLowerCase(), n.predicate, n.object.toLowerCase())));
  const denied: KirchhoffDenied = (s, p, o) => deniedSet.has(key3(s.toLowerCase(), p, o.toLowerCase()));

  const bySubjectPred = new Map<string, Relation[]>();
  const isAParents = new Map<string, string[]>();
  for (const rel of input.relations) {
    const subj = rel.subject.toLowerCase();
    const obj = rel.object.toLowerCase();
    const k = `${subj}\u0000${rel.predicate}`;
    const list = bySubjectPred.get(k) ?? [];
    list.push(rel);
    bySubjectPred.set(k, list);
    if (rel.predicate === 'is-a' && !denied(subj, 'is-a', obj)) {
      const pList = isAParents.get(subj) ?? [];
      if (!pList.includes(obj)) pList.push(obj);
      isAParents.set(subj, pList);
    }
  }

  const reachableAncestors = (start: string): string[] => {
    const out: string[] = [];
    const seen = new Set<string>([start]);
    const queue = [start];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const p of isAParents.get(cur) ?? []) {
        if (!seen.has(p)) {
          seen.add(p);
          out.push(p);
          queue.push(p);
        }
      }
    }
    return out;
  };

  const rEffCache = new Map<string, number>();
  const rEffBetween = (a: string, b: string): number => {
    const k = `${a}\u0000${b}`;
    const hit = rEffCache.get(k);
    if (hit !== undefined) return hit;
    const val = kronEffectiveResistance(input.relations, a, b, denied);
    rEffCache.set(k, val);
    return val;
  };

  const perConcept = new Map<string, number>();
  let totalBits = 0;

  for (const entry of input.words) {
    const word = entry.word.toLowerCase();
    if (input.concepts !== undefined && !input.concepts.has(word)) continue;
    const ancestors = reachableAncestors(word);
    let conceptBits = 0;

    for (const predicate of ENTROPY_PREDICATES) {
      const rawOwn = bySubjectPred.get(`${word}\u0000${predicate}`) ?? [];
      const conflicted = rawOwn.some((e) => denied(word, predicate, e.object.toLowerCase()));
      if (conflicted) {
        conceptBits += 1;
        continue;
      }

      // Parallel conductances into each derivable object `obj` add (`G_obj = Σ g_path`).
      const conductanceByObject = new Map<string, number>();
      for (const e of rawOwn) {
        const obj = e.object.toLowerCase();
        if (denied(word, predicate, obj)) continue;
        conductanceByObject.set(obj, (conductanceByObject.get(obj) ?? 0) + edgeConductance(e));
      }

      for (const anc of ancestors) {
        const rAnc = rEffBetween(word, anc);
        if (!Number.isFinite(rAnc)) continue;
        if (predicate === 'is-a' && !denied(word, 'is-a', anc)) {
          const gAnc = rAnc > 0 ? 1 / rAnc : 1;
          conductanceByObject.set(anc, Math.max(conductanceByObject.get(anc) ?? 0, gAnc));
        }
        const ancEdges = bySubjectPred.get(`${anc}\u0000${predicate}`) ?? [];
        for (const e of ancEdges) {
          const obj = e.object.toLowerCase();
          if (denied(word, predicate, obj) || denied(anc, predicate, obj)) continue;
          const rTotal = rAnc + 1 / edgeConductance(e);
          const gPath = 1 / rTotal;
          conductanceByObject.set(obj, (conductanceByObject.get(obj) ?? 0) + gPath);
        }
      }

      let totalConductance = 0;
      for (const g of conductanceByObject.values()) totalConductance += g;
      conceptBits += 1 / (1 + totalConductance);
    }

    const defConductance = entry.definition.trim().length > 0 ? 1.0 : 0.0;
    conceptBits += 1 / (1 + defConductance);
    perConcept.set(word, conceptBits);
    totalBits += conceptBits;
  }

  return {
    concepts: perConcept.size,
    totalBits: Math.round(totalBits * 1000) / 1000,
    meanBits: perConcept.size === 0 ? 0 : Math.round((totalBits / perConcept.size) * 1000) / 1000,
    perConcept
  };
}

/**
 * Chiral 108° Bosma Forward-Biased Directed Graph Propagation Layer
 * (SurfaceOS Open-Core Tier-1 Port, Communication III).
 *
 * Forward transmission power `|S_21|^2 = 0.8194` vs reverse leakage power
 * `|S_12|^2 = 0.0123` (`+18.24 dB` forward-to-reverse isolation). Used to
 * propagate hypernym feature vectors downward (`parent -> child`) while
 * suppressing upward reverse leakage (`child -> parent`).
 */
export class Chiral108GraphLayer {
  static readonly S21_POWER = 0.8194;
  static readonly S12_POWER = 0.0123;

  readonly stepGain: number;
  readonly fwdAmp: number;
  readonly revAmp: number;

  constructor(stepGain = 0.45) {
    this.stepGain = stepGain;
    this.fwdAmp = Math.sqrt(Chiral108GraphLayer.S21_POWER);
    this.revAmp = Math.sqrt(Chiral108GraphLayer.S12_POWER);
  }

  /** Forward-to-reverse power isolation in decibels (`+18.24 dB`). */
  static isolationDb(): number {
    return 10 * Math.log10(Chiral108GraphLayer.S21_POWER / Chiral108GraphLayer.S12_POWER);
  }

  /**
   * Propagate one directed chiral step along `(u -> v)` edges (e.g. `parent -> child`
   * for downward property inheritance).
   */
  propagate(
    nodeStates: ReadonlyArray<ArrayLike<number>>,
    directedEdges: ReadonlyArray<readonly [number, number]>
  ): Float64Array[] {
    const n = nodeStates.length;
    if (n === 0) return [];
    const dim = nodeStates[0].length;
    const delta = Array.from({ length: n }, () => new Float64Array(dim));
    const deg = new Float64Array(n);

    for (const [u, v] of directedEdges) {
      if (u < 0 || u >= n || v < 0 || v >= n) continue;
      const su = nodeStates[u];
      const sv = nodeStates[v];
      for (let d = 0; d < dim; d += 1) {
        delta[v][d] += this.fwdAmp * (su[d] - sv[d]);
        delta[u][d] += this.revAmp * (sv[d] - su[d]);
      }
      deg[v] += this.fwdAmp;
      deg[u] += this.revAmp;
    }

    return nodeStates.map((state, i) => {
      const scale = this.stepGain / Math.max(1.0, deg[i]);
      const out = new Float64Array(dim);
      for (let d = 0; d < dim; d += 1) {
        out[d] = state[d] + scale * delta[i][d];
      }
      return out;
    });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 7A — KRON EFFECTIVE-RESISTANCE SURGICAL BLAME LOCALIZATION
// ═══════════════════════════════════════════════════════════════════════════

export interface SurgicalEdgeRef {
  readonly subject: string;
  readonly predicate: RelationPredicate;
  readonly object: string;
}

/**
 * Compute max-normalized Kron effective-resistance surgical blame weights
 * `w_i in (0, 1]` for a cited multi-edge derivation `edges`.
 *
 * Physics & epistemic properties:
 *   1. Single-edge citation (`edges.length <= 1`) returns `[1.0]` (bit-identical
 *      to legacy single-edge world feedback).
 *   2. For each cited edge `e = (u, p, v)`, local effective resistance `R_e`
 *      equals `kronEffectiveResistance(relations, u, v, denied)` when `p === 'is-a'`
 *      (strictly lowered by independent parallel `is-a` routes via Rayleigh
 *      monotonicity) and `1 / edgeConductance(e)` otherwise.
 *   3. Vulnerability scales as `v_e = R_e / (C_e^3 * (1 + 0.75 * D_e))`, where
 *      `C_e >= 1` is the distinct source-class corroboration count and `D_e` is
 *      the downstream `is-a` fan-in of `u` (protecting shared taxonomic hubs
 *      whose properties are corroborated across multiple subkinds).
 *   4. Normalizing by `max_j v_j` assigns full `1.0` demotion weight to the
 *      weakest uncorroborated bottleneck while shielding corroborated backbone
 *      edges from collateral damage.
 */
export function computeKronSurgicalBlameWeights(
  edges: readonly SurgicalEdgeRef[],
  relations: readonly Relation[],
  denied: KirchhoffDenied = NOT_DENIED
): number[] {
  if (edges.length === 0) return [];
  if (edges.length === 1) return [1.0];

  // Index stored relations by `(subject, predicate, object)` and `is-a` child fan-in per parent.
  const storedByKey = new Map<string, Relation[]>();
  const childFanIn = new Map<string, Set<string>>();
  for (const r of relations) {
    const s = r.subject.trim().toLowerCase();
    const o = r.object.trim().toLowerCase();
    const k = `${s}\u0000${r.predicate}\u0000${o}`;
    const bucket = storedByKey.get(k);
    if (bucket === undefined) storedByKey.set(k, [r]);
    else bucket.push(r);
    if (r.predicate === 'is-a' && s !== o && !denied(s, 'is-a', o)) {
      let children = childFanIn.get(o);
      if (children === undefined) {
        children = new Set<string>();
        childFanIn.set(o, children);
      }
      children.add(s);
    }
  }

  const rawVuln = new Float64Array(edges.length);
  let maxVuln = 0;

  for (let i = 0; i < edges.length; i += 1) {
    const e = edges[i];
    const u = e.subject.trim().toLowerCase();
    const v = e.object.trim().toLowerCase();
    const matches = storedByKey.get(`${u}\u0000${e.predicate}\u0000${v}`) ?? [];

    let corroboration = 1;
    let gSum = 0;
    if (matches.length > 0) {
      const mergedClasses = new Set<string>();
      for (const m of matches) {
        for (const cls of distinctClasses(classesOf(m))) mergedClasses.add(cls);
        gSum += edgeConductance(m);
      }
      corroboration = Math.max(1, mergedClasses.size);
    } else {
      gSum = 0.65;
    }

    let rLocal = 1 / Math.max(0.05, gSum);
    if (e.predicate === 'is-a') {
      const rKron = kronEffectiveResistance(relations, u, v, denied);
      if (Number.isFinite(rKron) && rKron > 0) {
        rLocal = rKron;
      }
    }

    const fanIn = childFanIn.get(u)?.size ?? 0;
    const hubShield = 1 + 0.75 * fanIn;
    const corrShield = corroboration * corroboration * corroboration;
    const vuln = rLocal / (corrShield * hubShield);
    rawVuln[i] = vuln;
    if (vuln > maxVuln) maxVuln = vuln;
  }

  if (maxVuln <= 0) return edges.map(() => 1.0);
  const weights = new Array<number>(edges.length);
  for (let i = 0; i < edges.length; i += 1) {
    weights[i] = Math.max(0.02, Math.min(1.0, rawVuln[i] / maxVuln));
  }
  return weights;
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 7B — ACTIVE CURIOSITY DRIVEN BY EXPECTED ΔH_KIRCHHOFF REDUCTION
// ═══════════════════════════════════════════════════════════════════════════

export interface KirchhoffCuriosityCandidate {
  /** Candidate edge `(subject, predicate, object)` whose verification is being queried. */
  readonly subject: string;
  readonly predicate: RelationPredicate;
  readonly object: string;
  /** Human-readable question to ask the teacher/user. */
  readonly question: string;
  /** Optional prior plausibility in `(0, 1]` (default `1.0`). */
  readonly prior?: number;
}

export interface RankedKirchhoffQuestion extends KirchhoffCuriosityCandidate {
  /** Expected Kirchhoff closure entropy reduction `E[ΔH_Kirchhoff]` in bits (`>= 0`). */
  readonly expectedBitsGain: number;
  /** Number of concepts in `subject`'s `is-a` descendant subtree unlocked by this edge. */
  readonly affectedConcepts: number;
}

/**
 * Rank candidate curiosity questions by expected Kirchhoff closure entropy
 * reduction `E[ΔH_Kirchhoff]` in O(local subtree * predicates) time (`< 5 ms`
 * on 500-node graphs), without running a full-graph Laplacian rebuild per candidate.
 */
export function rankKirchhoffCuriosityCandidates(input: {
  relations: readonly Relation[];
  negations?: readonly Negation[];
  candidates: readonly KirchhoffCuriosityCandidate[];
  concepts?: ReadonlySet<string>;
  hypotheticalConductance?: number;
}): RankedKirchhoffQuestion[] {
  const { relations, candidates } = input;
  if (candidates.length === 0) return [];
  const gNew = Math.max(0.1, input.hypotheticalConductance ?? 0.65);
  const rNew = 1 / gNew;

  const key3 = (s: string, p: string, o: string): string => `${s}\u0000${p}\u0000${o}`;
  const deniedSet = new Set(
    (input.negations ?? []).map((n) => key3(n.subject.toLowerCase(), n.predicate, n.object.toLowerCase()))
  );
  const denied: KirchhoffDenied = (s, p, o) => deniedSet.has(key3(s.toLowerCase(), p, o.toLowerCase()));

  const isAParents = new Map<string, Array<{ parent: string; g: number }>>();
  const isAChildren = new Map<string, Array<{ child: string; g: number }>>();
  const ownByNodePred = new Map<string, Map<string, number>>();
  const existingTriples = new Set<string>();

  for (const rel of relations) {
    const s = rel.subject.trim().toLowerCase();
    const o = rel.object.trim().toLowerCase();
    if (denied(s, rel.predicate, o)) continue;
    existingTriples.add(key3(s, rel.predicate, o));
    const g = edgeConductance(rel);

    const npKey = `${s}\u0000${rel.predicate}`;
    let objMap = ownByNodePred.get(npKey);
    if (objMap === undefined) {
      objMap = new Map<string, number>();
      ownByNodePred.set(npKey, objMap);
    }
    objMap.set(o, (objMap.get(o) ?? 0) + g);

    if (rel.predicate === 'is-a' && s !== o) {
      const pList = isAParents.get(s) ?? [];
      pList.push({ parent: o, g });
      isAParents.set(s, pList);

      const cList = isAChildren.get(o) ?? [];
      cList.push({ child: s, g });
      isAChildren.set(o, cList);
    }
  }

  // Shortest series resistance `R(a ->* b)` cache via bounded BFS over `is-a` parents:
  const MAX_ANC_NODES = 64;
  const ancestorsCache = new Map<string, Map<string, number>>();
  const ancestorsOf = (start: string): Map<string, number> => {
    const hit = ancestorsCache.get(start);
    if (hit !== undefined) return hit;
    const dist = new Map<string, number>([[start, 0]]);
    const queue: string[] = [start];
    let qHead = 0;
    while (qHead < queue.length && dist.size < MAX_ANC_NODES) {
      const cur = queue[qHead++];
      const dCur = dist.get(cur)!;
      for (const { parent, g } of isAParents.get(cur) ?? []) {
        const dNext = dCur + 1 / g;
        const prev = dist.get(parent);
        if (prev === undefined || dNext < prev - 1e-9) {
          if (prev === undefined && dist.size >= MAX_ANC_NODES) break;
          dist.set(parent, dNext);
          queue.push(parent);
        }
      }
    }
    ancestorsCache.set(start, dist);
    return dist;
  };

  // Reverse `is-a` descendants `desc(u)` with series resistance `R(desc ->* u)`
  // (bounded at 256 descendants so 100k-edge ConceptNet root hubs stay < 5 ms):
  const MAX_DESC_NODES = 256;
  const descendantsCache = new Map<string, Map<string, number>>();
  const descendantsOf = (hub: string): Map<string, number> => {
    const hit = descendantsCache.get(hub);
    if (hit !== undefined) return hit;
    const dist = new Map<string, number>([[hub, 0]]);
    const queue: string[] = [hub];
    let qHead = 0;
    while (qHead < queue.length && dist.size < MAX_DESC_NODES) {
      const cur = queue[qHead++];
      const dCur = dist.get(cur)!;
      for (const { child, g } of isAChildren.get(cur) ?? []) {
        const dNext = dCur + 1 / g;
        const prev = dist.get(child);
        if (prev === undefined || dNext < prev - 1e-9) {
          if (prev === undefined && dist.size >= MAX_DESC_NODES) break;
          dist.set(child, dNext);
          queue.push(child);
        }
      }
    }
    descendantsCache.set(hub, dist);
    return dist;
  };

  // Baseline total conductance `G_0(concept, predicate)` memoized lazily per `(concept, predicate)`:
  const baseCondCache = new Map<string, number>();
  const baseConductanceOf = (concept: string, predicate: RelationPredicate): number => {
    const ck = `${concept}\u0000${predicate}`;
    const cached = baseCondCache.get(ck);
    if (cached !== undefined) return cached;

    let totalG = 0;
    const own = ownByNodePred.get(ck);
    if (own !== undefined) {
      for (const g of own.values()) totalG += g;
    }
    const ancs = ancestorsOf(concept);
    for (const [anc, rAnc] of ancs) {
      if (anc === concept) continue;
      if (predicate === 'is-a' && !denied(concept, 'is-a', anc)) {
        totalG += rAnc > 0 ? 1 / rAnc : 1;
      }
      const ancOwn = ownByNodePred.get(`${anc}\u0000${predicate}`);
      if (ancOwn !== undefined) {
        for (const [obj, gEdge] of ancOwn) {
          if (denied(concept, predicate, obj)) continue;
          totalG += 1 / (rAnc + 1 / gEdge);
        }
      }
    }
    baseCondCache.set(ck, totalG);
    return totalG;
  };

  const unlockedByTargetCache = new Map<string, Map<RelationPredicate, Array<{ obj: string; rTail: number }>>>();
  const unlockedByTarget = (v: string): Map<RelationPredicate, Array<{ obj: string; rTail: number }>> => {
    const cached = unlockedByTargetCache.get(v);
    if (cached !== undefined) return cached;
    const targetAncs = ancestorsOf(v);
    const unlockedByPred = new Map<RelationPredicate, Array<{ obj: string; rTail: number }>>();
    for (const [anc, rFromV] of targetAncs) {
      const isAList = unlockedByPred.get('is-a') ?? [];
      isAList.push({ obj: anc, rTail: rFromV });
      unlockedByPred.set('is-a', isAList);

      for (const p of ENTROPY_PREDICATES) {
        if (p === 'is-a') continue;
        const ancOwn = ownByNodePred.get(`${anc}\u0000${p}`);
        if (ancOwn === undefined) continue;
        let list = unlockedByPred.get(p);
        if (list === undefined) {
          list = [];
          unlockedByPred.set(p, list);
        }
        for (const [obj, gEdge] of ancOwn) {
          list.push({ obj, rTail: rFromV + 1 / gEdge });
        }
      }
    }
    unlockedByTargetCache.set(v, unlockedByPred);
    return unlockedByPred;
  };

  const ranked: RankedKirchhoffQuestion[] = [];

  for (const cand of candidates) {
    const u = cand.subject.trim().toLowerCase();
    const v = cand.object.trim().toLowerCase();
    const pred = cand.predicate;
    const prior = Math.max(0, Math.min(1, cand.prior ?? 1.0));

    if (u === v || denied(u, pred, v) || existingTriples.has(key3(u, pred, v))) {
      ranked.push({ ...cand, expectedBitsGain: 0, affectedConcepts: 0 });
      continue;
    }

    const descMap = descendantsOf(u);
    let gain = 0;
    let affected = 0;

    if (pred === 'is-a') {
      // Prevent cycles (`v ->* u`):
      if (ancestorsOf(v).has(u)) {
        ranked.push({ ...cand, expectedBitsGain: 0, affectedConcepts: 0 });
        continue;
      }
      const unlockedByPred = unlockedByTarget(v);

      for (const [desc, rDescToU] of descMap) {
        if (input.concepts !== undefined && !input.concepts.has(desc)) continue;
        let descMoved = false;
        for (const [p, items] of unlockedByPred) {
          let deltaG = 0;
          for (const item of items) {
            if (denied(desc, p, item.obj)) continue;
            const rPath = rDescToU + rNew + item.rTail;
            deltaG += rPath > 0 ? 1 / rPath : gNew;
          }
          if (deltaG > 0) {
            const g0 = baseConductanceOf(desc, p);
            gain += 1 / (1 + g0) - 1 / (1 + g0 + deltaG);
            descMoved = true;
          }
        }
        if (descMoved) affected += 1;
      }
    } else {
      // Property edge `(u, pred, v)` unlocks `(pred, v)` for every `desc` in `descendantsOf(u)`:
      for (const [desc, rDescToU] of descMap) {
        if (input.concepts !== undefined && !input.concepts.has(desc)) continue;
        if (denied(desc, pred, v)) continue;
        const deltaG = 1 / (rDescToU + rNew);
        const g0 = baseConductanceOf(desc, pred);
        gain += 1 / (1 + g0) - 1 / (1 + g0 + deltaG);
        affected += 1;
      }
    }

    ranked.push({
      ...cand,
      expectedBitsGain: prior * gain,
      affectedConcepts: affected
    });
  }

  ranked.sort((a, b) => b.expectedBitsGain - a.expectedBitsGain || b.affectedConcepts - a.affectedConcepts);
  return ranked;
}

/**
 * Discover structural bridge and hub-property curiosity candidates directly
 * from a fragmented relation graph and rank them by `E[ΔH_Kirchhoff]`.
 */
const DISCOVER_CURIOSITY_CACHE = new WeakMap<readonly Relation[], RankedKirchhoffQuestion[]>();

export function discoverKirchhoffCuriosityQuestions(input: {
  relations: readonly Relation[];
  negations?: readonly Negation[];
  concepts?: ReadonlySet<string>;
  maxCandidates?: number;
}): RankedKirchhoffQuestion[] {
  const { relations } = input;
  const maxCands = input.maxCandidates ?? 96;
  if (input.concepts === undefined && maxCands === 96) {
    const cached = DISCOVER_CURIOSITY_CACHE.get(relations);
    if (cached !== undefined) return cached;
  }
  const hasParent = new Set<string>();
  const childCount = new Map<string, number>();
  const propCount = new Map<string, number>();
  const allNodes = new Set<string>();

  for (const r of relations) {
    const s = r.subject.trim().toLowerCase();
    const o = r.object.trim().toLowerCase();
    allNodes.add(s);
    if (r.predicate === 'is-a' && s !== o) {
      hasParent.add(s);
      allNodes.add(o);
      childCount.set(o, (childCount.get(o) ?? 0) + 1);
    } else {
      propCount.set(s, (propCount.get(s) ?? 0) + 1);
    }
  }

  // Unrooted sub-hubs (have children, no parent) and property-rich superclass roots:
  const unrootedSubHubs = [...allNodes]
    .filter((n) => !hasParent.has(n) && (childCount.get(n) ?? 0) > 0)
    .sort((a, b) => (childCount.get(b) ?? 0) - (childCount.get(a) ?? 0))
    .slice(0, 16);

  const superHubs = [...allNodes]
    .filter((n) => (propCount.get(n) ?? 0) >= 2)
    .sort((a, b) => (propCount.get(b) ?? 0) + (childCount.get(b) ?? 0) - ((propCount.get(a) ?? 0) + (childCount.get(a) ?? 0)))
    .slice(0, 12);

  const candidates: KirchhoffCuriosityCandidate[] = [];
  for (const sub of unrootedSubHubs) {
    for (const sup of superHubs) {
      if (sub === sup) continue;
      candidates.push({
        subject: sub,
        predicate: 'is-a',
        object: sup,
        question: `Is a ${sub} a kind of ${sup}?`
      });
      if (candidates.length >= maxCands) break;
    }
    if (candidates.length >= maxCands) break;
  }

  const result = rankKirchhoffCuriosityCandidates({
    relations,
    negations: input.negations,
    concepts: input.concepts,
    candidates
  });
  if (input.concepts === undefined && maxCands === 96) {
    DISCOVER_CURIOSITY_CACHE.set(relations, result);
  }
  return result;
}
