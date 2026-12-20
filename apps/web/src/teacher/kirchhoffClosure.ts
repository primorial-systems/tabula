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
