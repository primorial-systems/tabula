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

interface IndexedCorridorGraph {
  readonly nodeToId: Map<string, number>;
  readonly idToNode: string[];
  readonly fwdOffsets: Int32Array;
  readonly fwdTargets: Int32Array;
  readonly fwdConds: Float64Array;
  readonly revOffsets: Int32Array;
  readonly revSources: Int32Array;
  readonly seenFwd: Uint32Array;
  readonly seenRev: Uint32Array;
  readonly bfsQueue: Int32Array;
  readonly localIdx: Int32Array;
  epoch: number;
}

const INDEXED_CORRIDOR_CACHE = new WeakMap<readonly Relation[], IndexedCorridorGraph>();

function getIndexedCorridorGraph(relations: readonly Relation[]): IndexedCorridorGraph {
  const cached = INDEXED_CORRIDOR_CACHE.get(relations);
  if (cached !== undefined) return cached;

  const nodeToId = new Map<string, number>();
  const idToNode: string[] = [];
  const intern = (name: string): number => {
    const hit = nodeToId.get(name);
    if (hit !== undefined) return hit;
    const id = idToNode.length;
    idToNode.push(name);
    nodeToId.set(name, id);
    return id;
  };

  const fwdMaps: Array<Map<number, number>> = [];
  const revLists: number[][] = [];

  for (const rel of relations) {
    if (rel.predicate !== 'is-a') continue;
    const uName = rel.subject.trim().toLowerCase();
    const vName = rel.object.trim().toLowerCase();
    if (uName === vName) continue;
    const u = intern(uName);
    const v = intern(vName);
    while (fwdMaps.length <= Math.max(u, v)) {
      fwdMaps.push(new Map());
      revLists.push([]);
    }
    const g = edgeConductance(rel);
    const prev = fwdMaps[u].get(v);
    if (prev === undefined) {
      fwdMaps[u].set(v, g);
      revLists[v].push(u);
    } else {
      fwdMaps[u].set(v, prev + g);
    }
  }

  const n = idToNode.length;
  const fwdOffsets = new Int32Array(n + 1);
  let totalEdges = 0;
  for (let u = 0; u < n; u += 1) {
    fwdOffsets[u] = totalEdges;
    totalEdges += fwdMaps[u]?.size ?? 0;
  }
  fwdOffsets[n] = totalEdges;
  const fwdTargets = new Int32Array(totalEdges);
  const fwdConds = new Float64Array(totalEdges);
  let ptr = 0;
  for (let u = 0; u < n; u += 1) {
    if (fwdMaps[u] !== undefined) {
      for (const [v, g] of fwdMaps[u]) {
        fwdTargets[ptr] = v;
        fwdConds[ptr] = g;
        ptr += 1;
      }
    }
  }

  const revOffsets = new Int32Array(n + 1);
  let revTotal = 0;
  for (let v = 0; v < n; v += 1) {
    revOffsets[v] = revTotal;
    revTotal += revLists[v]?.length ?? 0;
  }
  revOffsets[n] = revTotal;
  const revSources = new Int32Array(revTotal);
  let rPtr = 0;
  for (let v = 0; v < n; v += 1) {
    const list = revLists[v];
    if (list !== undefined) {
      for (let k = 0; k < list.length; k += 1) {
        revSources[rPtr++] = list[k];
      }
    }
  }

  const graph: IndexedCorridorGraph = {
    nodeToId,
    idToNode,
    fwdOffsets,
    fwdTargets,
    fwdConds,
    revOffsets,
    revSources,
    seenFwd: new Uint32Array(n),
    seenRev: new Uint32Array(n),
    bfsQueue: new Int32Array(Math.max(1, n)),
    localIdx: new Int32Array(n).fill(-1),
    epoch: 0
  };
  INDEXED_CORRIDOR_CACHE.set(relations, graph);
  return graph;
}

function kronEffectiveResistanceFastIndexed(
  graph: IndexedCorridorGraph,
  sName: string,
  tName: string
): number {
  const sId = graph.nodeToId.get(sName);
  const tId = graph.nodeToId.get(tName);
  if (sId === undefined || tId === undefined) return Infinity;
  if (graph.fwdOffsets[sId] === graph.fwdOffsets[sId + 1]) return Infinity;

  graph.epoch = (graph.epoch + 1) >>> 0;
  if (graph.epoch === 0) {
    graph.seenFwd.fill(0);
    graph.seenRev.fill(0);
    graph.epoch = 1;
  }
  const ep = graph.epoch;
  const { fwdOffsets, fwdTargets, fwdConds, revOffsets, revSources, seenFwd, seenRev, bfsQueue, localIdx } = graph;

  // Forward BFS from sId
  seenFwd[sId] = ep;
  bfsQueue[0] = sId;
  let head = 0;
  let tail = 1;
  let reachedT = false;
  while (head < tail) {
    const u = bfsQueue[head++];
    for (let e = fwdOffsets[u]; e < fwdOffsets[u + 1]; e += 1) {
      const v = fwdTargets[e];
      if (seenFwd[v] !== ep) {
        seenFwd[v] = ep;
        if (v === tId) reachedT = true;
        bfsQueue[tail++] = v;
      }
    }
  }
  if (!reachedT) return Infinity;

  // Reverse BFS from tId restricted to seenFwd === ep
  seenRev[tId] = ep;
  bfsQueue[0] = tId;
  head = 0;
  tail = 1;
  const activeNodes: number[] = [];
  while (head < tail) {
    const v = bfsQueue[head++];
    for (let e = revOffsets[v]; e < revOffsets[v + 1]; e += 1) {
      const u = revSources[e];
      if (seenFwd[u] === ep && seenRev[u] !== ep) {
        seenRev[u] = ep;
        bfsQueue[tail++] = u;
        activeNodes.push(u);
      }
    }
  }
  if (seenRev[sId] !== ep) return Infinity;

  const m = activeNodes.length;
  for (let i = 0; i < m; i += 1) localIdx[activeNodes[i]] = i;
  const srcIdx = localIdx[sId];

  const mat = new Float64Array(m * m);
  for (let i = 0; i < m; i += 1) mat[i * m + i] = 1e-12;

  for (let i = 0; i < m; i += 1) {
    const u = activeNodes[i];
    for (let e = fwdOffsets[u]; e < fwdOffsets[u + 1]; e += 1) {
      const v = fwdTargets[e];
      if (seenRev[v] !== ep) continue;
      const g = fwdConds[e];
      mat[i * m + i] += g;
      if (v !== tId) {
        const j = localIdx[v];
        mat[j * m + j] += g;
        mat[i * m + j] -= g;
        mat[j * m + i] -= g;
      }
    }
  }

  for (let i = 0; i < m; i += 1) localIdx[activeNodes[i]] = -1;

  const rhs = new Float64Array(m);
  rhs[srcIdx] = 1.0;

  for (let col = 0; col < m; col += 1) {
    let pivotRow = col;
    let pivotAbs = Math.abs(mat[col * m + col]);
    for (let row = col + 1; row < m; row += 1) {
      const cand = Math.abs(mat[row * m + col]);
      if (cand > pivotAbs) {
        pivotAbs = cand;
        pivotRow = row;
      }
    }
    if (pivotAbs <= 1e-15) return Infinity;
    if (pivotRow !== col) {
      for (let j = col; j < m; j += 1) {
        const tmp = mat[col * m + j];
        mat[col * m + j] = mat[pivotRow * m + j];
        mat[pivotRow * m + j] = tmp;
      }
      const tmpR = rhs[col];
      rhs[col] = rhs[pivotRow];
      rhs[pivotRow] = tmpR;
    }
    const invPivot = 1 / mat[col * m + col];
    for (let j = col; j < m; j += 1) mat[col * m + j] *= invPivot;
    rhs[col] *= invPivot;
    for (let row = 0; row < m; row += 1) {
      if (row === col) continue;
      const factor = mat[row * m + col];
      if (factor === 0) continue;
      for (let j = col; j < m; j += 1) {
        mat[row * m + j] -= factor * mat[col * m + j];
      }
      rhs[row] -= factor * rhs[col];
    }
  }

  return Math.max(0, rhs[srcIdx]);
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
  if (denied === NOT_DENIED) {
    return kronEffectiveResistanceFastIndexed(getIndexedCorridorGraph(relations), sName, tName);
  }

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

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 12A — PARTITIONED DIRICHLET-TO-NEUMANN (DtN) SCHUR ENGINE,
//             SHERMAN-MORRISON UPDATES & SUB-THRESHOLD SUPER-Q COMPENSATION
// ═══════════════════════════════════════════════════════════════════════════

function invertSpdMatrix(n: number, aIn: Float64Array): Float64Array {
  const a = new Float64Array(aIn);
  const inv = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) inv[i * n + i] = 1.0;

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let pivotAbs = Math.abs(a[col * n + col]);
    for (let row = col + 1; row < n; row += 1) {
      const cand = Math.abs(a[row * n + col]);
      if (cand > pivotAbs) {
        pivotAbs = cand;
        pivotRow = row;
      }
    }
    if (pivotAbs <= 1e-15) {
      throw new Error('DtNKirchhoffEngine: singular SPD block');
    }
    if (pivotRow !== col) {
      for (let j = 0; j < n; j += 1) {
        const tmpA = a[col * n + j];
        a[col * n + j] = a[pivotRow * n + j];
        a[pivotRow * n + j] = tmpA;
        const tmpI = inv[col * n + j];
        inv[col * n + j] = inv[pivotRow * n + j];
        inv[pivotRow * n + j] = tmpI;
      }
    }
    const invPiv = 1 / a[col * n + col];
    for (let j = 0; j < n; j += 1) {
      a[col * n + j] *= invPiv;
      inv[col * n + j] *= invPiv;
    }
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = a[row * n + col];
      if (factor === 0) continue;
      for (let j = 0; j < n; j += 1) {
        a[row * n + j] -= factor * a[col * n + j];
        inv[row * n + j] -= factor * inv[col * n + j];
      }
    }
  }
  return inv;
}

interface DtNRoomFactor {
  readonly roomId: number;
  readonly nodes: readonly number[];
  readonly interior: readonly number[];
  readonly boundary: readonly number[];
  readonly localIntIdx: ReadonlyMap<number, number>;
  readonly boundaryGlobalIdx: Int32Array;
  /** `|I_k| × |I_k|` interior Green's operator `(L_II^{(k)})^{-1}`. */
  readonly gII: Float64Array;
  /** `|I_k| × |B_k|` harmonic hitting matrix `P_k = (L_II^{(k)})^{-1} (-L_IB^{(k)})`. */
  readonly harmonicP: Float64Array;
  /** `|B_k| × |B_k|` Dirichlet-to-Neumann Schur complement `Lambda_sigma^{(k)}`. */
  readonly lambdaBB: Float64Array;
  readonly separatorRatio: number;
  readonly reduced: boolean;
}

interface DtNComponentState {
  readonly compId: number;
  readonly boundaryNodes: readonly number[];
  readonly globalToCompBIdx: ReadonlyMap<number, number>;
  /** `(|B_c| - 1) × (|B_c| - 1)` grounded inverse boundary Schur matrix `S_BB^{-1}` (last boundary node grounded at 0). */
  sInvGrounded: Float64Array;
  readonly bDim: number;
}

export interface DtNKirchhoffOptions {
  /** Target room cluster size `|Omega_k|` (default `32`). */
  targetRoomSize?: number;
  /** Separator ratio threshold `|B_k|/|Omega_k|` above which a room stays unreduced (default `0.45`). */
  maxSeparatorRatio?: number;
  /** Predicates included in the symmetric conductance backbone (default `['is-a']`). */
  predicates?: readonly RelationPredicate[];
}

/**
 * Partitioned Dirichlet-to-Neumann (`DtN`) Boundary Schur Complement Kirchhoff Engine.
 *
 * Eliminates room interiors `I_k` via exact block Schur complements
 *   `Lambda_sigma^{(k)} = L_BB^{(k)} - L_BI^{(k)} (L_II^{(k)})^{-1} L_IB^{(k)}`
 * satisfying Tellegen's Bulk-Boundary energy identity to `< 10^-12` relative error,
 * and supports O(|B|^2) rank-1 Sherman-Morrison single-edge conductance updates.
 */
export class DtNKirchhoffEngine {
  private readonly nodeToId = new Map<string, number>();
  private readonly idToNode: string[] = [];
  private readonly adj: Array<Map<number, number>> = [];
  private readonly compOfNode: Int32Array;
  private readonly roomOfNode: Int32Array;
  private readonly rooms: DtNRoomFactor[] = [];
  private readonly components = new Map<number, DtNComponentState>();
  private readonly maxSepRatio: number;

  constructor(relations: readonly Relation[], options: DtNKirchhoffOptions = {}) {
    const targetRoom = Math.max(4, options.targetRoomSize ?? 32);
    this.maxSepRatio = options.maxSeparatorRatio ?? 0.45;
    const allowed = new Set<RelationPredicate>(options.predicates ?? ['is-a']);

    const intern = (raw: string): number => {
      const name = raw.trim().toLowerCase();
      const hit = this.nodeToId.get(name);
      if (hit !== undefined) return hit;
      const id = this.idToNode.length;
      this.idToNode.push(name);
      this.nodeToId.set(name, id);
      this.adj.push(new Map());
      return id;
    };

    for (const rel of relations) {
      if (!allowed.has(rel.predicate)) continue;
      const uName = rel.subject.trim().toLowerCase();
      const vName = rel.object.trim().toLowerCase();
      if (uName === vName) continue;
      const u = intern(uName);
      const v = intern(vName);
      const g = edgeConductance(rel);
      this.adj[u].set(v, (this.adj[u].get(v) ?? 0) + g);
      this.adj[v].set(u, (this.adj[v].get(u) ?? 0) + g);
    }

    const n = this.idToNode.length;
    this.compOfNode = new Int32Array(n).fill(-1);
    this.roomOfNode = new Int32Array(n).fill(-1);
    if (n === 0) return;

    // 1. Connected components + greedy BFS room clustering within each component
    let compCounter = 0;
    const compNodesList: number[][] = [];
    for (let start = 0; start < n; start += 1) {
      if (this.compOfNode[start] !== -1) continue;
      const cId = compCounter++;
      const cNodes: number[] = [];
      const q = [start];
      this.compOfNode[start] = cId;
      for (let h = 0; h < q.length; h += 1) {
        const u = q[h];
        cNodes.push(u);
        for (const v of this.adj[u].keys()) {
          if (this.compOfNode[v] === -1) {
            this.compOfNode[v] = cId;
            q.push(v);
          }
        }
      }
      compNodesList.push(cNodes);
    }

    const roomNodesList: number[][] = [];
    for (const cNodes of compNodesList) {
      for (const seed of cNodes) {
        if (this.roomOfNode[seed] !== -1) continue;
        const rId = roomNodesList.length;
        const rNodes: number[] = [seed];
        this.roomOfNode[seed] = rId;
        for (let h = 0; h < rNodes.length && rNodes.length < targetRoom; h += 1) {
          const u = rNodes[h];
          for (const v of this.adj[u].keys()) {
            if (this.roomOfNode[v] === -1) {
              this.roomOfNode[v] = rId;
              rNodes.push(v);
              if (rNodes.length >= targetRoom) break;
            }
          }
        }
        roomNodesList.push(rNodes);
      }
    }

    // Ensure every connected component has at least 1 boundary node so S_BB is non-empty
    const compHasBoundary = new Set<number>();
    const forcedBoundary = new Set<number>();
    for (let u = 0; u < n; u += 1) {
      const rU = this.roomOfNode[u];
      for (const v of this.adj[u].keys()) {
        if (this.roomOfNode[v] !== rU) {
          compHasBoundary.add(this.compOfNode[u]);
          break;
        }
      }
    }
    for (let cId = 0; cId < compNodesList.length; cId += 1) {
      if (!compHasBoundary.has(cId) && compNodesList[cId].length > 0) {
        forcedBoundary.add(compNodesList[cId][0]);
      }
    }

    // 2. Factor each room into `(I_k, B_k)` and compute `Lambda_sigma^{(k)}`
    for (let rId = 0; rId < roomNodesList.length; rId += 1) {
      this.rooms.push(this.factorRoom(rId, roomNodesList[rId], forcedBoundary));
    }

    // 3. Assemble & invert grounded boundary Schur matrix `S_BB` per component
    for (let cId = 0; cId < compNodesList.length; cId += 1) {
      this.assembleComponentBoundary(cId, compNodesList[cId]);
    }
  }

  get nodeCount(): number {
    return this.idToNode.length;
  }

  get roomCount(): number {
    return this.rooms.length;
  }

  private factorRoom(rId: number, rNodes: readonly number[], forcedBoundary: ReadonlySet<number>): DtNRoomFactor {
    const rawInterior: number[] = [];
    const rawBoundary: number[] = [];
    for (const u of rNodes) {
      let onBoundary = forcedBoundary.has(u);
      if (!onBoundary) {
        for (const v of this.adj[u].keys()) {
          if (this.roomOfNode[v] !== rId) {
            onBoundary = true;
            break;
          }
        }
      }
      if (onBoundary) rawBoundary.push(u);
      else rawInterior.push(u);
    }

    const sepRatio = rNodes.length > 0 ? rawBoundary.length / rNodes.length : 1;
    // Safety clause: if separator ratio > maxSepRatio (0.45) or no interior, fall back to unreduced boundary nodes
    if (rawInterior.length === 0 || sepRatio > this.maxSepRatio) {
      return {
        roomId: rId,
        nodes: rNodes,
        interior: [],
        boundary: rNodes,
        localIntIdx: new Map(),
        boundaryGlobalIdx: new Int32Array(rNodes.length),
        gII: new Float64Array(0),
        harmonicP: new Float64Array(0),
        lambdaBB: this.buildDirectRoomLaplacian(rNodes),
        separatorRatio: sepRatio,
        reduced: false
      };
    }

    const nI = rawInterior.length;
    const nB = rawBoundary.length;
    const localIntIdx = new Map<number, number>();
    const localBndIdx = new Map<number, number>();
    for (let i = 0; i < nI; i += 1) localIntIdx.set(rawInterior[i], i);
    for (let b = 0; b < nB; b += 1) localBndIdx.set(rawBoundary[b], b);

    // Assemble room-local Laplacian blocks `L_II`, `W = -L_IB`, `L_BB` (strictly over intra-room edges!)
    const lII = new Float64Array(nI * nI);
    const wIB = new Float64Array(nI * nB);
    const lBB = new Float64Array(nB * nB);

    for (const u of rNodes) {
      const uI = localIntIdx.get(u);
      const uB = localBndIdx.get(u);
      for (const [v, g] of this.adj[u]) {
        if (this.roomOfNode[v] !== rId || v <= u) continue;
        const vI = localIntIdx.get(v);
        const vB = localBndIdx.get(v);
        if (uI !== undefined && vI !== undefined) {
          lII[uI * nI + uI] += g;
          lII[vI * nI + vI] += g;
          lII[uI * nI + vI] -= g;
          lII[vI * nI + uI] -= g;
        } else if (uI !== undefined && vB !== undefined) {
          lII[uI * nI + uI] += g;
          lBB[vB * nB + vB] += g;
          wIB[uI * nB + vB] += g;
        } else if (uB !== undefined && vI !== undefined) {
          lBB[uB * nB + uB] += g;
          lII[vI * nI + vI] += g;
          wIB[vI * nB + uB] += g;
        } else if (uB !== undefined && vB !== undefined) {
          lBB[uB * nB + uB] += g;
          lBB[vB * nB + vB] += g;
          lBB[uB * nB + vB] -= g;
          lBB[vB * nB + uB] -= g;
        }
      }
    }

    const gII = invertSpdMatrix(nI, lII);
    // `P = G_II * W_IB` (`nI × nB`)
    const harmonicP = new Float64Array(nI * nB);
    for (let i = 0; i < nI; i += 1) {
      for (let k = 0; k < nI; k += 1) {
        const gik = gII[i * nI + k];
        if (gik === 0) continue;
        for (let b = 0; b < nB; b += 1) {
          harmonicP[i * nB + b] += gik * wIB[k * nB + b];
        }
      }
    }

    // `Lambda_BB = L_BB - W_IB^T * P` (`nB × nB`)
    const lambdaBB = new Float64Array(lBB);
    for (let b1 = 0; b1 < nB; b1 += 1) {
      for (let k = 0; k < nI; k += 1) {
        const wkb1 = wIB[k * nB + b1];
        if (wkb1 === 0) continue;
        for (let b2 = 0; b2 < nB; b2 += 1) {
          lambdaBB[b1 * nB + b2] -= wkb1 * harmonicP[k * nB + b2];
        }
      }
    }

    return {
      roomId: rId,
      nodes: rNodes,
      interior: rawInterior,
      boundary: rawBoundary,
      localIntIdx,
      boundaryGlobalIdx: new Int32Array(nB),
      gII,
      harmonicP,
      lambdaBB,
      separatorRatio: sepRatio,
      reduced: true
    };
  }

  private buildDirectRoomLaplacian(rNodes: readonly number[]): Float64Array {
    const nB = rNodes.length;
    const idx = new Map<number, number>();
    for (let i = 0; i < nB; i += 1) idx.set(rNodes[i], i);
    const lBB = new Float64Array(nB * nB);
    const rId = rNodes.length > 0 ? this.roomOfNode[rNodes[0]] : -1;
    for (const u of rNodes) {
      const ui = idx.get(u)!;
      for (const [v, g] of this.adj[u]) {
        if (this.roomOfNode[v] !== rId || v <= u) continue;
        const vi = idx.get(v)!;
        lBB[ui * nB + ui] += g;
        lBB[vi * nB + vi] += g;
        lBB[ui * nB + vi] -= g;
        lBB[vi * nB + ui] -= g;
      }
    }
    return lBB;
  }

  private assembleComponentBoundary(cId: number, cNodes: readonly number[]): void {
    const roomSet = new Set<number>();
    for (const u of cNodes) roomSet.add(this.roomOfNode[u]);

    const boundaryNodes: number[] = [];
    const globalToCompBIdx = new Map<number, number>();
    for (const rId of roomSet) {
      const room = this.rooms[rId];
      for (let b = 0; b < room.boundary.length; b += 1) {
        const u = room.boundary[b];
        const bIdx = boundaryNodes.length;
        boundaryNodes.push(u);
        globalToCompBIdx.set(u, bIdx);
        room.boundaryGlobalIdx[b] = bIdx;
      }
    }

    const nB = boundaryNodes.length;
    const bDim = Math.max(0, nB - 1); // ground last boundary node `nB - 1` at V = 0
    if (bDim === 0) {
      this.components.set(cId, {
        compId: cId,
        boundaryNodes,
        globalToCompBIdx,
        sInvGrounded: new Float64Array(0),
        bDim: 0
      });
      return;
    }

    const sFull = new Float64Array(nB * nB);
    // Sum room Schur complements `Lambda_sigma^{(k)}`
    for (const rId of roomSet) {
      const room = this.rooms[rId];
      const rbLen = room.boundary.length;
      for (let i = 0; i < rbLen; i += 1) {
        const gi = room.boundaryGlobalIdx[i];
        for (let j = 0; j < rbLen; j += 1) {
          const gj = room.boundaryGlobalIdx[j];
          sFull[gi * nB + gj] += room.lambdaBB[i * rbLen + j];
        }
      }
    }
    // Add inter-room boundary edges (`room(u) !== room(v)`)
    for (const u of boundaryNodes) {
      const rU = this.roomOfNode[u];
      const bu = globalToCompBIdx.get(u)!;
      for (const [v, g] of this.adj[u]) {
        if (v <= u || this.roomOfNode[v] === rU) continue;
        const bv = globalToCompBIdx.get(v)!;
        sFull[bu * nB + bu] += g;
        sFull[bv * nB + bv] += g;
        sFull[bu * nB + bv] -= g;
        sFull[bv * nB + bu] -= g;
      }
    }

    const sGrounded = new Float64Array(bDim * bDim);
    for (let i = 0; i < bDim; i += 1) {
      for (let j = 0; j < bDim; j += 1) {
        sGrounded[i * bDim + j] = sFull[i * nB + j];
      }
    }

    this.components.set(cId, {
      compId: cId,
      boundaryNodes,
      globalToCompBIdx,
      sInvGrounded: invertSpdMatrix(bDim, sGrounded),
      bDim
    });
  }

  /**
   * Exact effective resistance `R_eff(source, sink)` evaluated in O(|B_room|^2)
   * from pre-factored `DtN` room Schur complements (Tellegen Bulk-Boundary exact).
   */
  effectiveResistance(source: string, sink: string): number {
    const sId = this.nodeToId.get(source.trim().toLowerCase());
    const tId = this.nodeToId.get(sink.trim().toLowerCase());
    if (sId === undefined || tId === undefined) return Infinity;
    if (sId === tId) return 0;
    const cId = this.compOfNode[sId];
    if (cId !== this.compOfNode[tId]) return Infinity;

    const comp = this.components.get(cId)!;
    const rS = this.rooms[this.roomOfNode[sId]];
    const rT = this.rooms[this.roomOfNode[tId]];
    const sInt = rS.localIntIdx.get(sId);
    const tInt = rT.localIntIdx.get(tId);

    // 1. Local interior Green's energy `d_I^T * L_II^{-1} * d_I`
    let localEnergy = 0;
    if (sInt !== undefined && tInt !== undefined && rS.roomId === rT.roomId) {
      const nI = rS.interior.length;
      localEnergy = rS.gII[sInt * nI + sInt] + rS.gII[tInt * nI + tInt] - 2 * rS.gII[sInt * nI + tInt];
    } else {
      if (sInt !== undefined) {
        const nI = rS.interior.length;
        localEnergy += rS.gII[sInt * nI + sInt];
      }
      if (tInt !== undefined) {
        const nI = rT.interior.length;
        localEnergy += rT.gII[tInt * nI + tInt];
      }
    }

    if (comp.bDim === 0) return Math.max(0, localEnergy);

    // 2. Sparse projected boundary current `d_tilde_B = d_B + P^T * d_I` (at most |B_rS| + |B_rT| non-zeros!)
    const nzIdx: number[] = [];
    const nzVal: number[] = [];
    const addBoundaryWeight = (bCompIdx: number, w: number): void => {
      if (bCompIdx >= comp.bDim || Math.abs(w) < 1e-18) return; // last boundary node is grounded (V = 0)
      const existing = nzIdx.indexOf(bCompIdx);
      if (existing >= 0) nzVal[existing] += w;
      else {
        nzIdx.push(bCompIdx);
        nzVal.push(w);
      }
    };

    if (sInt !== undefined) {
      const nB = rS.boundary.length;
      for (let b = 0; b < nB; b += 1) {
        addBoundaryWeight(rS.boundaryGlobalIdx[b], rS.harmonicP[sInt * nB + b]);
      }
    } else {
      addBoundaryWeight(comp.globalToCompBIdx.get(sId)!, 1.0);
    }

    if (tInt !== undefined) {
      const nB = rT.boundary.length;
      for (let b = 0; b < nB; b += 1) {
        addBoundaryWeight(rT.boundaryGlobalIdx[b], -rT.harmonicP[tInt * nB + b]);
      }
    } else {
      addBoundaryWeight(comp.globalToCompBIdx.get(tId)!, -1.0);
    }

    // 3. Quadratic boundary Schur energy `d_tilde_B^T * S_BB^{-1} * d_tilde_B`
    const sInv = comp.sInvGrounded;
    const bDim = comp.bDim;
    let boundaryEnergy = 0;
    const kLen = nzIdx.length;
    for (let a = 0; a < kLen; a += 1) {
      const ia = nzIdx[a];
      const va = nzVal[a];
      for (let b = 0; b < kLen; b += 1) {
        boundaryEnergy += va * sInv[ia * bDim + nzIdx[b]] * nzVal[b];
      }
    }

    return Math.max(0, localEnergy + boundaryEnergy);
  }

  /**
   * Exact rank-1 Sherman-Morrison update on `S_BB^{-1}` when an inter-room / boundary
   * edge `(u, v)` changes conductance by `deltaG` (no full graph refactorization!).
   */
  updateBoundaryEdgeShermanMorrison(uRaw: string, vRaw: string, deltaG: number): boolean {
    const u = this.nodeToId.get(uRaw.trim().toLowerCase());
    const v = this.nodeToId.get(vRaw.trim().toLowerCase());
    if (u === undefined || v === undefined || u === v) return false;
    const cId = this.compOfNode[u];
    if (cId !== this.compOfNode[v]) return false;
    const comp = this.components.get(cId);
    if (comp === undefined || comp.bDim === 0) return false;
    const bu = comp.globalToCompBIdx.get(u);
    const bv = comp.globalToCompBIdx.get(v);
    if (bu === undefined || bv === undefined) return false;

    const prevG = this.adj[u].get(v) ?? 0;
    if (prevG + deltaG <= 1e-9) return false;
    this.adj[u].set(v, prevG + deltaG);
    this.adj[v].set(u, prevG + deltaG);

    const bDim = comp.bDim;
    const sInv = comp.sInvGrounded;
    // `z = S^{-1} (e_bu - e_bv)`
    const z = new Float64Array(bDim);
    for (let i = 0; i < bDim; i += 1) {
      const su = bu < bDim ? sInv[i * bDim + bu] : 0;
      const sv = bv < bDim ? sInv[i * bDim + bv] : 0;
      z[i] = su - sv;
    }
    const bTz = (bu < bDim ? z[bu] : 0) - (bv < bDim ? z[bv] : 0);
    const denom = 1 + deltaG * bTz;
    if (denom <= 1e-12) return false;
    const scale = deltaG / denom;
    for (let i = 0; i < bDim; i += 1) {
      const zi = z[i];
      if (zi === 0) continue;
      const rowScale = scale * zi;
      for (let j = 0; j < bDim; j += 1) {
        sInv[i * bDim + j] -= rowScale * z[j];
      }
    }
    return true;
  }
}

/**
 * Sub-threshold `Super-Q` shunt-compensated transfer conductance across a deep
 * (`> 8`-hop) taxonomic chain (`eta <= 0.994` strictly clamped for unconditional
 * diagonal dominance & SPD stability `lambda_min > 0`).
 */
export function superQChainTransfer(
  edgeConductances: readonly number[],
  passiveShuntPerNode = 0.25,
  eta = 0.994
): { transferGain: number; effectiveShunt: number; minDiagonalMargin: number } {
  const hops = edgeConductances.length;
  if (hops === 0) return { transferGain: 1, effectiveShunt: 0, minDiagonalMargin: 1 };
  const clampedEta = Math.max(0, Math.min(0.994, eta));
  const residualShunt = Math.max(1e-9, passiveShuntPerNode * (1 - clampedEta));

  // Solve grounded telegrapher chain: Node 0 clamped to V_0 = 1, Nodes 1..hops solve `(L + g_res I) V = 0`
  const m = hops;
  const mat = new Float64Array(m * m);
  const rhs = new Float64Array(m);
  let minDiagMargin = Infinity;

  for (let i = 0; i < m; i += 1) {
    const gLeft = edgeConductances[i];
    const gRight = i + 1 < m ? edgeConductances[i + 1] : 0;
    mat[i * m + i] = gLeft + gRight + residualShunt;
    if (i > 0) mat[i * m + (i - 1)] = -gLeft;
    if (i + 1 < m) mat[i * m + (i + 1)] = -gRight;
    if (i === 0) rhs[0] = gLeft * 1.0;
    const margin = i === 0 ? gLeft + residualShunt : residualShunt;
    if (margin < minDiagMargin) minDiagMargin = margin;
  }

  const inv = invertSpdMatrix(m, mat);
  let vEnd = 0;
  for (let j = 0; j < m; j += 1) vEnd += inv[(m - 1) * m + j] * rhs[j];
  return {
    transferGain: Math.max(0, Math.min(1, vEnd)),
    effectiveShunt: residualShunt,
    minDiagonalMargin: minDiagMargin
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 12B — EXACT O(1) RAYLEIGH-FRECHET SENSITIVITY, SHERMAN-MORRISON ΔR_eff,
//             AND SYMMETRIC FINITE-BETA CONTRASTIVE CONDUCTANCE LEARNING
// ═══════════════════════════════════════════════════════════════════════════

export interface CorridorPotentialSolution {
  readonly rEff: number;
  readonly potentials: ReadonlyMap<string, number>;
  readonly edgeSensitivities: ReadonlyArray<{
    readonly u: string;
    readonly v: string;
    readonly g: number;
    /** Exact two-point resistance `(e_u - e_v)^T L_{st}^{-1} (e_u - e_v)` inside the `(s, t)` corridor Laplacian. */
    readonly rEffInCorridor: number;
    /** Exact Fréchet derivative `-dR_eff / dg_uv = (V_u - V_v)^2`. */
    readonly dReffDgNeg: number;
    /** Exact resistance derivative `dR_eff / dr_uv = I_uv^2 = g_uv^2 * (V_u - V_v)^2`. */
    readonly currentSquared: number;
    /** Exact Joule power share `g_uv * (V_u - V_v)^2 / R_eff` (sums to 1.0 over corridor). */
    readonly jouleShare: number;
  }>;
}

/**
 * Solve the `source ->* sink` corridor potential vector `V_{st}^{(0)}` once and
 * compute exact O(1)-per-edge Rayleigh-Fréchet derivatives for every corridor edge.
 */
export function solveCorridorRayleighFrechet(
  relations: readonly Relation[],
  source: string,
  sink: string,
  denied: KirchhoffDenied = NOT_DENIED
): CorridorPotentialSolution | null {
  const sName = source.trim().toLowerCase();
  const tName = sink.trim().toLowerCase();
  if (sName === tName) return { rEff: 0, potentials: new Map([[sName, 0]]), edgeSensitivities: [] };

  const fwd = new Map<string, Map<string, number>>();
  const rev = new Map<string, string[]>();
  for (const rel of relations) {
    if (rel.predicate !== 'is-a') continue;
    const u = rel.subject.trim().toLowerCase();
    const v = rel.object.trim().toLowerCase();
    if (u === v || denied(u, 'is-a', v)) continue;
    const g = edgeConductance(rel);
    let out = fwd.get(u);
    if (out === undefined) {
      out = new Map();
      fwd.set(u, out);
    }
    out.set(v, (out.get(v) ?? 0) + g);
    const rl = rev.get(v) ?? [];
    rl.push(u);
    rev.set(v, rl);
  }
  if (!fwd.has(sName)) return null;

  const fromS = new Set<string>([sName]);
  const qF = [sName];
  while (qF.length > 0) {
    const cur = qF.shift()!;
    for (const nxt of fwd.get(cur)?.keys() ?? []) {
      if (!fromS.has(nxt)) {
        fromS.add(nxt);
        qF.push(nxt);
      }
    }
  }
  if (!fromS.has(tName)) return null;

  const corridor = new Set<string>([tName]);
  const qR = [tName];
  while (qR.length > 0) {
    const cur = qR.shift()!;
    for (const prev of rev.get(cur) ?? []) {
      if (fromS.has(prev) && !corridor.has(prev)) {
        corridor.add(prev);
        qR.push(prev);
      }
    }
  }
  if (!corridor.has(sName)) return null;

  const active = [...corridor].filter((n) => n !== tName);
  const m = active.length;
  const idxOf = new Map<string, number>();
  for (let i = 0; i < m; i += 1) idxOf.set(active[i], i);

  const mat = new Float64Array(m * m);
  for (let i = 0; i < m; i += 1) mat[i * m + i] = 1e-12;

  const corridorEdges: Array<{ u: string; v: string; g: number }> = [];
  for (const u of corridor) {
    const ui = idxOf.get(u);
    for (const [v, g] of fwd.get(u)?.entries() ?? []) {
      if (!corridor.has(v)) continue;
      corridorEdges.push({ u, v, g });
      const vi = idxOf.get(v);
      if (ui !== undefined) mat[ui * m + ui] += g;
      if (vi !== undefined) mat[vi * m + vi] += g;
      if (ui !== undefined && vi !== undefined) {
        mat[ui * m + vi] -= g;
        mat[vi * m + ui] -= g;
      }
    }
  }

  const inv = invertSpdMatrix(m, mat);
  const srcIdx = idxOf.get(sName)!;
  const potentials = new Map<string, number>([[tName, 0]]);
  for (let i = 0; i < m; i += 1) {
    potentials.set(active[i], inv[i * m + srcIdx]);
  }
  const rEff = Math.max(0, potentials.get(sName)!);

  const edgeSensitivities = corridorEdges.map(({ u, v, g }) => {
    const ui = idxOf.get(u);
    const vi = idxOf.get(v);
    const guu = ui !== undefined ? inv[ui * m + ui] : 0;
    const gvv = vi !== undefined ? inv[vi * m + vi] : 0;
    const guv = ui !== undefined && vi !== undefined ? inv[ui * m + vi] : 0;
    const rEffInCorridor = Math.max(0, guu + gvv - 2 * guv);
    const dv = (potentials.get(u) ?? 0) - (potentials.get(v) ?? 0);
    const dvSq = dv * dv;
    const iSq = g * g * dvSq;
    const joule = rEff > 1e-15 ? (g * dvSq) / rEff : 0;
    return { u, v, g, rEffInCorridor, dReffDgNeg: dvSq, currentSquared: iSq, jouleShare: joule };
  });
  edgeSensitivities.sort((a, b) => b.currentSquared - a.currentSquared);

  return { rEff, potentials, edgeSensitivities };
}

/**
 * Exact O(1) Sherman-Morrison counterfactual effective-resistance change
 * `R_eff'(s, t) - R_eff(s, t)` when an edge `(u, v)` changes conductance by `deltaG`:
 *   `ΔR_eff(s, t) = - deltaG * (V_st(u) - V_st(v))^2 / (1 + deltaG * R_eff(u, v))`.
 */
export function shermanMorrisonDeltaReff(
  potentialsSt: ReadonlyMap<string, number>,
  u: string,
  v: string,
  rEffUv: number,
  deltaG: number
): number {
  const vu = potentialsSt.get(u.trim().toLowerCase()) ?? 0;
  const vv = potentialsSt.get(v.trim().toLowerCase()) ?? 0;
  const dv = vu - vv;
  const denom = 1 + deltaG * rEffUv;
  if (denom <= 1e-12) return Infinity;
  return -(deltaG * dv * dv) / denom;
}

/**
 * Rayleigh-Fréchet Diamond & Multi-Path Bottleneck Blame Localization:
 * ranks all candidate subgraph edges between `source` and `sink` by
 * `(I_e^2 / g_e) / (C_e^3 * (1 + 0.75 * D_e))`, isolating true single-point-of-failure
 * bottlenecks (`I_e = 1`) while shielding parallel-corroborated branches (`I_e = 1/K`)
 * and zero-current cross-bridges (`I_e = 0`).
 */
export function computeRayleighFrechetSubgraphBlame(
  relations: readonly Relation[],
  source: string,
  sink: string,
  denied: KirchhoffDenied = NOT_DENIED
): ReadonlyMap<string, number> {
  const sol = solveCorridorRayleighFrechet(relations, source, sink, denied);
  const out = new Map<string, number>();
  if (sol === null || sol.edgeSensitivities.length === 0) return out;

  const storedByKey = new Map<string, Relation[]>();
  const childFanIn = new Map<string, Set<string>>();
  for (const r of relations) {
    const s = r.subject.trim().toLowerCase();
    const o = r.object.trim().toLowerCase();
    const k = `${s}\u0000${r.predicate}\u0000${o}`;
    const b = storedByKey.get(k);
    if (b === undefined) storedByKey.set(k, [r]);
    else b.push(r);
    if (r.predicate === 'is-a' && s !== o && !denied(s, 'is-a', o)) {
      let ch = childFanIn.get(o);
      if (ch === undefined) {
        ch = new Set();
        childFanIn.set(o, ch);
      }
      ch.add(s);
    }
  }

  const corridorNodes = new Set<string>(sol.potentials.keys());
  let maxVuln = 0;
  const raw = new Map<string, number>();
  for (const item of sol.edgeSensitivities) {
    const key = `${item.u}\u0000is-a\u0000${item.v}`;
    const matches = storedByKey.get(key) ?? [];
    const mergedClasses = new Set<string>();
    for (const m of matches) {
      for (const cls of distinctClasses(classesOf(m))) mergedClasses.add(cls);
    }
    const corr = Math.max(1, mergedClasses.size);
    // Only count EXTERNAL `is-a` children outside the failed `(source ->* sink)` corridor:
    // parallel branches inside the failed corridor are victims of the same downstream bottleneck!
    let externalFanIn = 0;
    for (const ch of childFanIn.get(item.u) ?? []) {
      if (!corridorNodes.has(ch)) externalFanIn += 1;
    }
    const rWeighted = item.currentSquared / Math.max(0.05, item.g);
    const vuln = rWeighted / (corr * corr * corr * (1 + 0.75 * externalFanIn));
    raw.set(key, vuln);
    if (vuln > maxVuln) maxVuln = vuln;
  }

  if (maxVuln <= 0) return out;
  for (const [k, v] of raw) {
    out.set(k, Math.max(0.0, Math.min(1.0, v / maxVuln)));
  }
  return out;
}

/**
 * Symmetric finite-beta Contrastive Polarization Conductance Update
 * (Communications VIII Equilibrium Propagation, zero `O(beta)` bias):
 *
 * Clamps `V_source = 1`, `V_ground = 0`, and couples `outputNode` to target
 * potential `targetPotential in [0, 1]` with symmetric nudges `+beta` and `-beta`
 * around a baseline tether `gTether > 0`:
 *   `Δg_uv = -(lr / (4 * beta)) * [ (V_u^{(+β)} - V_v^{(+β)})^2 - (V_u^{(-β)} - V_v^{(-β)})^2 ]`
 * which equals the exact analytical Fréchet gradient `-lr * dL/dg_uv` to `O(beta^2)`.
 */
export function contrastiveConductanceStep(input: {
  nodes: readonly string[];
  edges: ReadonlyArray<{ u: string; v: string; g: number; corroborated?: boolean }>;
  source: string;
  ground: string;
  outputNode: string;
  targetPotential: number;
  tetherConductance?: number;
  beta?: number;
  lr?: number;
}): {
  updatedConductances: number[];
  contrastiveGradients: number[];
  freeOutputPotential: number;
} {
  const { nodes, edges, source, ground, outputNode, targetPotential } = input;
  const gTether = input.tetherConductance ?? 1.0;
  const beta = input.beta ?? 1e-3;
  const lr = input.lr ?? 0.1;

  const freeNodes = nodes.filter((n) => n !== source && n !== ground);
  const m = freeNodes.length;
  const idxOf = new Map<string, number>();
  for (let i = 0; i < m; i += 1) idxOf.set(freeNodes[i], i);

  const solveAtNudge = (nudgeBeta: number): Map<string, number> => {
    const mat = new Float64Array(m * m);
    const rhs = new Float64Array(m);
    for (let i = 0; i < m; i += 1) mat[i * m + i] = 1e-12;

    for (const { u, v, g } of edges) {
      const ui = idxOf.get(u);
      const vi = idxOf.get(v);
      if (ui !== undefined) {
        mat[ui * m + ui] += g;
        if (v === source) rhs[ui] += g * 1.0;
      }
      if (vi !== undefined) {
        mat[vi * m + vi] += g;
        if (u === source) rhs[vi] += g * 1.0;
      }
      if (ui !== undefined && vi !== undefined) {
        mat[ui * m + vi] -= g;
        mat[vi * m + ui] -= g;
      }
    }

    const outIdx = idxOf.get(outputNode);
    if (outIdx !== undefined) {
      // Base tether to 0.5 reference + symmetric nudge `nudgeBeta` toward `targetPotential`:
      // Total energy `E(V; beta) = 1/2 V^T L V + gTether/2 (V_out - 0.5)^2 + beta/2 (V_out - target)^2`
      mat[outIdx * m + outIdx] += gTether + nudgeBeta;
      rhs[outIdx] += gTether * 0.5 + nudgeBeta * targetPotential;
    }

    const inv = invertSpdMatrix(m, mat);
    const pots = new Map<string, number>([
      [source, 1.0],
      [ground, 0.0]
    ]);
    for (let i = 0; i < m; i += 1) {
      let val = 0;
      for (let j = 0; j < m; j += 1) val += inv[i * m + j] * rhs[j];
      pots.set(freeNodes[i], val);
    }
    return pots;
  };

  const vFree = solveAtNudge(0);
  const vPlus = solveAtNudge(beta);
  const vMinus = solveAtNudge(-beta);

  const contrastiveGradients: number[] = [];
  const updatedConductances: number[] = [];
  for (const e of edges) {
    const dvP = (vPlus.get(e.u) ?? 0) - (vPlus.get(e.v) ?? 0);
    const dvM = (vMinus.get(e.u) ?? 0) - (vMinus.get(e.v) ?? 0);
    // By Thompson/Dirichlet energy theorem (`dE_total / dg_uv = +1/2 (V_u - V_v)^2` at stationary V):
    // `d(1/2 (V_out - target)^2) / dg_uv = lim_{beta->0} (dE(+beta)/dg - dE(-beta)/dg) / (2 * beta) = ((dvP)^2 - (dvM)^2) / (4 * beta)`!
    const dLossDg = (dvP * dvP - dvM * dvM) / (4 * beta);
    contrastiveGradients.push(dLossDg);
    const minFloor = e.corroborated ? 0.5 : 0.05;
    updatedConductances.push(Math.max(minFloor, e.g - lr * dLossDg));
  }

  return {
    updatedConductances,
    contrastiveGradients,
    freeOutputPotential: vFree.get(outputNode) ?? 0
  };
}
