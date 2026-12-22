/**
 * DIVISOR HASSE LATTICE — Exact Prime-Divisor Taxonomic Coding
 * (SurfaceOS Open-Core Tier-1 Port, Communication VI).
 *
 * WHY THIS EXISTS (docs/IMPROVEMENT_PLAN.md §2.1 & docs/NULL_ARMS.md):
 * Fixed-width 4-prime lexical signatures (`semantic-is-a-v4`) can carry at most
 * 2 inherited category primes and must drop broad categories (`> 48` children)
 * to avoid recall interference. Over deeper taxonomies (`zebu -> cattle ->
 * bovinae -> ruminant -> ungulate -> mammal -> vertebrate -> animal`) fixed
 * 2-hop inheritance truncates valid ancestors, while undirected Jaccard overlap
 * conflates `child -> parent` entailment with `sibling <-> sibling` overlap.
 *
 * In `DivisorHasseLattice`, every concept (condensing any noisy `is-a` cycle
 * via Tarjan strongly connected components) receives a distinct intrinsic prime
 * `p_u` and an exact `BigInt` composite code:
 *
 *     C(u) = p_u · lcm_{v ∈ parents(u)} C(v)
 *
 * Then:
 *   1. `isSubkindOf(child, ancestor)` (`entails(ancestor, child)`) is exact
 *      O(1) BigInt divisibility `C(child) % C(ancestor) === 0n` at arbitrary
 *      hop depth, with **0.000 non-transitive sibling bleed** (`C(dog) % C(cat)
 *      !== 0n`).
 *   2. `gcd(C(a), C(b))` encodes the exact intersection of all common `is-a`
 *      ancestors of `a` and `b`, yielding exact Lowest Common Ancestors (LCAs)
 *      and Lin information-theoretic log-divisor similarity:
 *          sim_Hasse(a, b) = 2 · ln gcd(C(a), C(b)) / (ln C(a) + ln C(b)).
 */

import type { Relation } from './relations';

export type HasseDeniedClaim = (subject: string, predicate: string, object: string) => boolean;
const DEFAULT_NOT_DENIED: HasseDeniedClaim = () => false;

const SUPPRESSED_REVERSE_ISA_CACHE = new WeakMap<readonly Relation[], ReadonlySet<string>>();

function isProtectedIsAEdge(rel: Relation): boolean {
  if (rel.origin === 'authored' || rel.origin === 'conversation') return true;
  const classes = rel.sourceClasses;
  if (classes !== undefined) {
    for (const cls of classes) {
      if (cls === 'conversation' || cls === 'world-feedback') return true;
    }
  }
  return false;
}

function isAEdgeAuthorityScore(rel: Relation): number {
  let score = rel.strength ?? 1;
  if (isProtectedIsAEdge(rel)) score += 4;
  else if (rel.origin === 'regex') score += 1.5;
  const classes = rel.sourceClasses;
  if (classes !== undefined) {
    score += 0.5 * classes.length;
    if (classes.includes('curriculum')) score += 1;
  }
  return score;
}

/**
 * Phase 17A: Antisymmetric Hasse Reverse-Hyponym Cycle Filter.
 *
 * Noisy external knowledge graphs (e.g., ConceptNet exemplar links) frequently
 * contain reverse parent->child edges such as `(bird, is-a, eagle)` alongside
 * `(eagle, is-a, bird)`. Left unfiltered, Tarjan SCC condensation collapses
 * `bird` and `eagle` into a single equivalence class and chain walks assert
 * `"a penguin is a bird, and a bird is an eagle"`.
 *
 * This O(|E|) WeakMap-cached pass suppresses non-user-taught `is-a` edges
 * `(u, is-a, v)` that close a 1..3-hop `is-a` cycle from a broad parent `u`
 * down into a strictly narrower descendant `v`, while preserving symmetric
 * 1-to-1 mutual synonyms (`sofa <-> couch` with 0 external children each).
 */
export function suppressedReverseIsAEdges(relations: readonly Relation[]): ReadonlySet<string> {
  const cached = SUPPRESSED_REVERSE_ISA_CACHE.get(relations);
  if (cached !== undefined) return cached;

  const parentsOf = new Map<string, Set<string>>();
  const childrenOf = new Map<string, Set<string>>();
  const bestEdge = new Map<string, Relation>();

  for (const rel of relations) {
    if (rel.predicate !== 'is-a' || rel.subject === rel.object) continue;
    const key = `${rel.subject}\u0000${rel.object}`;
    const prev = bestEdge.get(key);
    if (prev === undefined || isAEdgeAuthorityScore(rel) > isAEdgeAuthorityScore(prev)) {
      bestEdge.set(key, rel);
    }
    let pSet = parentsOf.get(rel.subject);
    if (pSet === undefined) {
      pSet = new Set<string>();
      parentsOf.set(rel.subject, pSet);
    }
    pSet.add(rel.object);

    let cSet = childrenOf.get(rel.object);
    if (cSet === undefined) {
      cSet = new Set<string>();
      childrenOf.set(rel.object, cSet);
    }
    cSet.add(rel.subject);
  }

  const extChildCount = (node: string, exclude: string): number => {
    const set = childrenOf.get(node);
    if (set === undefined) return 0;
    return set.has(exclude) ? set.size - 1 : set.size;
  };

  const reachesIn3Hops = (start: string, target: string): boolean => {
    const hop1 = parentsOf.get(start);
    if (hop1 === undefined) return false;
    if (hop1.has(target)) return true;
    for (const w1 of hop1) {
      const hop2 = parentsOf.get(w1);
      if (hop2 === undefined) continue;
      if (hop2.has(target)) return true;
      for (const w2 of hop2) {
        if (w2 === start) continue;
        if (parentsOf.get(w2)?.has(target) === true) return true;
      }
    }
    return false;
  };

  const suppressed = new Set<string>();
  for (const [key, rel] of bestEdge.entries()) {
    if (isProtectedIsAEdge(rel)) continue;
    const u = rel.subject;
    const v = rel.object;
    const extU = extChildCount(u, v);
    const extV = extChildCount(v, u);
    const reverseKey = `${v}\u0000${u}`;
    const reverseRel = bestEdge.get(reverseKey);

    if (reverseRel !== undefined) {
      const uMuchBroader =
        (extU >= 1 && extV === 0) ||
        (extU >= 2 && extU >= 2 * Math.max(1, extV));
      const reverseMoreAuthoritative =
        extU >= extV && isAEdgeAuthorityScore(reverseRel) > isAEdgeAuthorityScore(rel) + 0.49;
      if (uMuchBroader || reverseMoreAuthoritative) {
        suppressed.add(key);
      }
      continue;
    }

    // 2..3-hop downward cycle closure (e.g. `eagle -> raptor -> bird` + noisy `bird -> eagle`):
    if (extU >= Math.max(3, 3 * Math.max(1, extV)) && reachesIn3Hops(v, u)) {
      suppressed.add(key);
    }
  }

  SUPPRESSED_REVERSE_ISA_CACHE.set(relations, suppressed);
  return suppressed;
}

/** O(1) cached check whether `(subject, 'is-a', object)` is a suppressed reverse-hyponym leak. */
export function isSuppressedReverseIsA(relations: readonly Relation[], subject: string, object: string): boolean {
  return suppressedReverseIsAEdges(relations).has(`${subject}\u0000${object}`);
}

/** Canonical 6-prime basis from SurfaceOS `DivisorHasseEmbedding` (Comm. VI). */
export const HASSE_BASIS_PRIMES_6D = [2, 3, 5, 7, 11, 13] as const;

/** Encode a positive integer's exponents over the 6-prime basis `(2,3,5,7,11,13)`. */
export function encodeInteger6D(n: number): readonly [number, number, number, number, number, number] {
  if (!Number.isInteger(n) || n < 1) {
    throw new RangeError(`encodeInteger6D expects an integer >= 1, got ${String(n)}`);
  }
  let rem = n;
  const exps = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < HASSE_BASIS_PRIMES_6D.length; i += 1) {
    const p = HASSE_BASIS_PRIMES_6D[i];
    while (rem % p === 0) {
      rem = Math.floor(rem / p);
      exps[i] += 1;
    }
  }
  return exps as unknown as readonly [number, number, number, number, number, number];
}

/** Exact 6D prime-exponent Hasse entailment (`generalCode | specificCode`). */
export function entails6D(generalCode: number, specificCode: number): boolean {
  const ea = encodeInteger6D(generalCode);
  const eb = encodeInteger6D(specificCode);
  for (let i = 0; i < 6; i += 1) {
    if (ea[i] > eb[i]) return false;
  }
  return true;
}

/** Gor'kov-equalized prime multiplicity barycenter (`108 = 2^2 * 3^3` -> `{2: 0.4, 3: 0.6}`). */
export function multiplicityBarycenter6D(n: number): Record<number, number> {
  const exps = encodeInteger6D(n);
  const total = exps.reduce((sum, e) => sum + e, 0);
  if (total === 0) return {};
  const out: Record<number, number> = {};
  for (let i = 0; i < HASSE_BASIS_PRIMES_6D.length; i += 1) {
    if (exps[i] > 0) out[HASSE_BASIS_PRIMES_6D[i]] = exps[i] / total;
  }
  return out;
}

// ── BigInt arithmetic & deterministic prime cache ──────────────────────────

export function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

export function lcmBigInt(a: bigint, b: bigint): bigint {
  if (a === 0n || b === 0n) return 0n;
  return (a / gcdBigInt(a, b)) * b;
}

/** Exact `ln(n)` for arbitrary-magnitude positive `BigInt` without `Number` overflow. */
export function lnBigInt(n: bigint): number {
  if (n <= 1n) return 0;
  const bits = n.toString(2).length;
  if (bits <= 52) return Math.log(Number(n));
  const shift = bits - 52;
  const top = Number(n >> BigInt(shift));
  return Math.log(top) + shift * Math.LN2;
}

const cachedPrimes: bigint[] = [2n, 3n];
let nextCandidate = 5;

function ensurePrimes(count: number): readonly bigint[] {
  while (cachedPrimes.length < count) {
    let isPrime = true;
    const limit = Math.floor(Math.sqrt(nextCandidate));
    for (let i = 1; i < cachedPrimes.length; i += 1) {
      const p = Number(cachedPrimes[i]);
      if (p > limit) break;
      if (nextCandidate % p === 0) {
        isPrime = false;
        break;
      }
    }
    if (isPrime) cachedPrimes.push(BigInt(nextCandidate));
    nextCandidate += 2;
  }
  return cachedPrimes;
}

export class DivisorHasseLattice {
  /** Intrinsic prime `p_u` assigned to each concept (shared only within an `is-a` cycle SCC). */
  private readonly intrinsicPrime = new Map<string, bigint>();
  /** Composite Hasse code `C(u) = p_u · lcm_{parent} C(parent)`. */
  private readonly codeOf = new Map<string, bigint>();
  /** Precomputed `ln C(u)` for fast O(1) Lin taxonomic similarity. */
  private readonly logCodeOf = new Map<string, number>();
  /** Reverse map from intrinsic prime to representative concept name(s). */
  private readonly conceptsByPrime = new Map<bigint, string[]>();
  /** Condensed DAG structure retained for lazy bitset-accelerated Phase 12C IC & 8D Lorentz cones. */
  private readonly sccMembersList: string[][] = [];
  private readonly sccParentsList: Array<Set<number>> = [];
  private totalConceptCount = 0;
  private icComputed = false;
  private lorentzComputed = false;
  /** Phase 12C: Exact transitive descendant count `|desc(word)|` in the condensed DAG. */
  private readonly descCountOf = new Map<string, number>();
  /** Phase 12C: Smooth Information Content `IC(word) = -ln((|desc(word)| + 1) / (|V| + 1))`. */
  private readonly icOf = new Map<string, number>();
  /** Phase 12C: 8D Lorentz-Hyperboloid spatial coordinate `x in R^8` (`32 B/concept`, `x_0 = sqrt(1 + ||x||^2)`). */
  private readonly lorentzOf = new Map<string, Float32Array>();

  constructor(relations: readonly Relation[], denied: HasseDeniedClaim = DEFAULT_NOT_DENIED) {
    // 1. Collect directed `child -> parent` `is-a` edges respecting `denied`
    //    and filtering asymmetric reverse-hyponym cycle leaks (`bird -> eagle`).
    const suppressedReverse = suppressedReverseIsAEdges(relations);
    const nodesSet = new Set<string>();
    const rawParents = new Map<string, Set<string>>();
    for (const rel of relations) {
      if (rel.predicate !== 'is-a') continue;
      if (rel.subject === rel.object) continue;
      if (suppressedReverse.has(`${rel.subject}\u0000${rel.object}`)) continue;
      if (denied(rel.subject, 'is-a', rel.object)) continue;
      nodesSet.add(rel.subject);
      nodesSet.add(rel.object);
      let set = rawParents.get(rel.subject);
      if (set === undefined) {
        set = new Set<string>();
        rawParents.set(rel.subject, set);
      }
      set.add(rel.object);
    }

    const sortedNodes = [...nodesSet].sort();
    if (sortedNodes.length === 0) return;

    // 2. Tarjan's SCC condensation (`child -> parent` edges) so cyclic graphs
    //    (e.g. noisy ConceptNet mutual synonyms) form a clean DAG without hanging.
    let index = 0;
    const indices = new Map<string, number>();
    const lowlink = new Map<string, number>();
    const onStack = new Set<string>();
    const stack: string[] = [];
    const sccOf = new Map<string, number>();
    const sccMembers: string[][] = [];

    const strongConnect = (v: string): void => {
      indices.set(v, index);
      lowlink.set(v, index);
      index += 1;
      stack.push(v);
      onStack.add(v);

      for (const w of rawParents.get(v) ?? []) {
        if (!indices.has(w)) {
          strongConnect(w);
          lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
        } else if (onStack.has(w)) {
          lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
        }
      }

      if (lowlink.get(v) === indices.get(v)) {
        const sccId = sccMembers.length;
        const members: string[] = [];
        for (;;) {
          const w = stack.pop()!;
          onStack.delete(w);
          sccOf.set(w, sccId);
          members.push(w);
          if (w === v) break;
        }
        members.sort();
        sccMembers.push(members);
      }
    };

    for (const node of sortedNodes) {
      if (!indices.has(node)) strongConnect(node);
    }

    // Notice: in Tarjan's DFS over `child -> parent` edges, parent SCCs finish
    // BEFORE child SCCs! So `sccId = 0 .. sccMembers.length - 1` is ALREADY in
    // reverse-topological (ancestors-first!) order!
    const primes = ensurePrimes(sccMembers.length);
    const sccParents: Array<Set<number>> = Array.from({ length: sccMembers.length }, () => new Set<number>());
    for (const [child, parents] of rawParents.entries()) {
      const cId = sccOf.get(child)!;
      for (const parent of parents) {
        const pId = sccOf.get(parent)!;
        if (pId !== cId) sccParents[cId].add(pId);
      }
    }

    const sccCode = new Array<bigint>(sccMembers.length);
    for (let sccId = 0; sccId < sccMembers.length; sccId += 1) {
      const p = primes[sccId];
      let composite = p;
      for (const parentScc of sccParents[sccId]) {
        composite = lcmBigInt(composite, sccCode[parentScc]);
      }
      sccCode[sccId] = composite;
      const logC = lnBigInt(composite);
      const members = sccMembers[sccId];
      this.conceptsByPrime.set(p, members);
      for (const word of members) {
        this.intrinsicPrime.set(word, p);
        this.codeOf.set(word, composite);
        this.logCodeOf.set(word, logC);
      }
    }

    this.sccMembersList = sccMembers;
    this.sccParentsList = sccParents;
    this.totalConceptCount = sortedNodes.length;
  }

  /** Lazy 32-bit hardware-popcount bitset DAG transitive descendant & smooth IC computation (`< 15 ms` at 35k nodes). */
  private ensureIcComputed(): void {
    if (this.icComputed) return;
    this.icComputed = true;
    const S = this.sccMembersList.length;
    if (S === 0) return;

    const sccChildren: Array<number[]> = Array.from({ length: S }, () => []);
    for (let cId = 0; cId < S; cId += 1) {
      for (const pId of this.sccParentsList[cId]) sccChildren[pId].push(cId);
    }

    const wordsPerScc = Math.ceil(S / 32);
    const bitsets = new Uint32Array(S * wordsPerScc);
    const sccCard = new Int32Array(S);
    for (let i = 0; i < S; i += 1) sccCard[i] = this.sccMembersList[i].length;
    const totalConcepts = this.totalConceptCount;

    for (let sccId = S - 1; sccId >= 0; sccId -= 1) {
      const base = sccId * wordsPerScc;
      for (const chScc of sccChildren[sccId]) {
        bitsets[base + (chScc >>> 5)] |= 1 << (chScc & 31);
        const chBase = chScc * wordsPerScc;
        for (let w = 0; w < wordsPerScc; w += 1) {
          bitsets[base + w] |= bitsets[chBase + w];
        }
      }

      let descWords = Math.max(0, sccCard[sccId] - 1);
      for (let w = 0; w < wordsPerScc; w += 1) {
        let mask = bitsets[base + w];
        while (mask !== 0) {
          const tz = 31 - Math.clz32(mask & -mask);
          descWords += sccCard[(w << 5) + tz];
          mask &= mask - 1;
        }
      }
      const ic = -Math.log((descWords + 1) / (totalConcepts + 1));
      for (const word of this.sccMembersList[sccId]) {
        this.descCountOf.set(word, descWords);
        this.icOf.set(word, ic);
      }
    }
  }

  /** Lazy 8D Lorentz-Hyperboloid (`H_L^8 subset R^{8,1}`, `32 B/concept`) cone embedding. */
  private ensureLorentzComputed(): void {
    if (this.lorentzComputed) return;
    this.ensureIcComputed();
    this.lorentzComputed = true;
    const S = this.sccMembersList.length;
    if (S === 0) return;

    let maxIc = 1e-6;
    const sccIc = new Float64Array(S);
    for (let sccId = 0; sccId < S; sccId += 1) {
      const ic = this.icOf.get(this.sccMembersList[sccId][0]) ?? 0;
      sccIc[sccId] = ic;
      if (ic > maxIc) maxIc = ic;
    }

    const fnv = (str: string): number => {
      let h = 0x811c9dc5;
      for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
      }
      return h >>> 0;
    };
    const unitHashDir8 = (seedStr: string): Float64Array => {
      const v = new Float64Array(8);
      let nSq = 0;
      for (let d = 0; d < 8; d += 1) {
        const h = fnv(`${d}:${seedStr}`);
        const val = (h / 0xffffffff) * 2 - 1;
        v[d] = val;
        nSq += val * val;
      }
      const inv = nSq > 1e-18 ? 1 / Math.sqrt(nSq) : 1;
      for (let d = 0; d < 8; d += 1) v[d] *= inv;
      return v;
    };

    const sccDir: Float64Array[] = new Array(S);
    const sccRadius = new Float64Array(S);
    const CONE_K = 0.45;

    for (let sccId = 0; sccId < S; sccId += 1) {
      const rep = this.sccMembersList[sccId][0];
      const parents = [...this.sccParentsList[sccId]];
      if (parents.length === 0) {
        sccDir[sccId] = unitHashDir8(`root:${rep}`);
        sccRadius[sccId] = 0.35 + 0.25 * (sccIc[sccId] / maxIc);
      } else {
        const bary = new Float64Array(8);
        let maxParentR = 0;
        for (const pId of parents) {
          const w = Math.max(0.1, sccIc[pId]);
          for (let d = 0; d < 8; d += 1) bary[d] += w * sccDir[pId][d];
          if (sccRadius[pId] > maxParentR) maxParentR = sccRadius[pId];
        }
        let bNorm = Math.hypot(...bary);
        if (bNorm < 1e-12) {
          const fallback = unitHashDir8(`fb:${rep}`);
          bary.set(fallback);
          bNorm = 1;
        } else {
          for (let d = 0; d < 8; d += 1) bary[d] /= bNorm;
        }

        const rawPert = unitHashDir8(`child:${rep}`);
        let dot = 0;
        for (let d = 0; d < 8; d += 1) dot += rawPert[d] * bary[d];
        let tNormSq = 0;
        for (let d = 0; d < 8; d += 1) {
          rawPert[d] -= dot * bary[d];
          tNormSq += rawPert[d] * rawPert[d];
        }
        const tInv = tNormSq > 1e-18 ? 1 / Math.sqrt(tNormSq) : 0;
        const parentSinh = Math.max(0.25, Math.sinh(maxParentR));
        const halfAperture = Math.asin(Math.min(0.75, CONE_K / parentSinh));
        const theta = 0.38 * halfAperture;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const dir = new Float64Array(8);
        for (let d = 0; d < 8; d += 1) {
          dir[d] = cosT * bary[d] + sinT * (rawPert[d] * tInv);
        }
        sccDir[sccId] = dir;
        sccRadius[sccId] = maxParentR + 0.32 + 0.25 * (sccIc[sccId] / maxIc);
      }

      const sinhR = Math.sinh(sccRadius[sccId]);
      for (const word of this.sccMembersList[sccId]) {
        const coords = new Float32Array(8);
        for (let d = 0; d < 8; d += 1) coords[d] = sccDir[sccId][d] * sinhR;
        this.lorentzOf.set(word, coords);
      }
    }
  }

  /** Number of taxonomically indexed concepts. */
  get size(): number {
    return this.codeOf.size;
  }

  /** Composite BigInt divisor code `C(word)`, or `null` if absent from `is-a` graph. */
  code(word: string): bigint | null {
    return this.codeOf.get(word.trim().toLowerCase()) ?? null;
  }

  /** Intrinsic prime `p_word`, or `null` if absent. */
  primeOf(word: string): bigint | null {
    return this.intrinsicPrime.get(word.trim().toLowerCase()) ?? null;
  }

  /**
   * Exact transitive `is-a` check (`child` is a subkind of `ancestor`) via O(1)
   * integer divisibility `C(child) % C(ancestor) === 0n`.
   *
   * Matches `chain.ts` `isATypeOf(relations, child, ancestor)`: strictly
   * irreflexive unless `child === ancestor` is excluded (`child !== ancestor`).
   */
  isSubkindOf(child: string, ancestor: string): boolean {
    const cName = child.trim().toLowerCase();
    const aName = ancestor.trim().toLowerCase();
    if (cName === aName) return false;
    const cCode = this.codeOf.get(cName);
    const aCode = this.codeOf.get(aName);
    if (cCode === undefined || aCode === undefined) return false;
    return cCode % aCode === 0n;
  }

  /**
   * SurfaceOS `DivisorHasseEmbedding.entails(general, specific)`: returns true
   * when `general` divides `specific` (`C(specific) % C(general) === 0n`,
   * reflexive + transitive partial order).
   */
  entails(general: string, specific: string): boolean {
    const gName = general.trim().toLowerCase();
    const sName = specific.trim().toLowerCase();
    if (gName === sName) return true;
    const gCode = this.codeOf.get(gName);
    const sCode = this.codeOf.get(sName);
    if (gCode === undefined || sCode === undefined) return false;
    return sCode % gCode === 0n;
  }

  /**
   * Information-theoretic Lin log-GCD similarity in `[0, 1]`:
   *   `2 * ln gcd(C(a), C(b)) / (ln C(a) + ln C(b))`.
   * Equals `0` when `a` and `b` share no `is-a` ancestor (`gcd === 1n`), and
   * rises monotonically with shared ancestor depth while keeping directed
   * sibling entailment strictly `false` (`0.000` sibling bleed).
   */
  similarity(a: string, b: string): number {
    const aName = a.trim().toLowerCase();
    const bName = b.trim().toLowerCase();
    if (aName === bName) return this.codeOf.has(aName) ? 1 : 0;
    const codeA = this.codeOf.get(aName);
    const codeB = this.codeOf.get(bName);
    if (codeA === undefined || codeB === undefined) return 0;
    const g = gcdBigInt(codeA, codeB);
    if (g <= 1n) return 0;
    const denom = (this.logCodeOf.get(aName) ?? 0) + (this.logCodeOf.get(bName) ?? 0);
    return denom > 0 ? Math.min(1, (2 * lnBigInt(g)) / denom) : 0;
  }

  /**
   * Lowest Common Ancestors (most specific shared hypernyms) of `a` and `b`:
   * concepts `w` dividing `gcd(C(a), C(b))` whose code is maximal in the Hasse
   * divisibility order (no stricter shared ancestor `w'` has `C(w') % C(w) === 0n`).
   */
  lowestCommonAncestors(a: string, b: string): string[] {
    const aName = a.trim().toLowerCase();
    const bName = b.trim().toLowerCase();
    const codeA = this.codeOf.get(aName);
    const codeB = this.codeOf.get(bName);
    if (codeA === undefined || codeB === undefined) return [];
    const g = gcdBigInt(codeA, codeB);
    if (g <= 1n) return [];

    // Find every concept whose intrinsic prime divides `g` (meaning its full
    // composite code also divides `g`!).
    const shared: Array<{ word: string; code: bigint; logCode: number }> = [];
    for (const [p, members] of this.conceptsByPrime.entries()) {
      if (g % p !== 0n) continue;
      const rep = members[0];
      const c = this.codeOf.get(rep)!;
      if (g % c === 0n) {
        shared.push({ word: rep, code: c, logCode: this.logCodeOf.get(rep) ?? 0 });
      }
    }
    // Keep Hasse-maximal elements (no other shared concept is a strict multiple).
    shared.sort((x, y) => y.logCode - x.logCode || x.word.localeCompare(y.word));
    const maximal: Array<{ word: string; code: bigint }> = [];
    for (const cand of shared) {
      if (maximal.some((m) => m.code !== cand.code && m.code % cand.code === 0n)) continue;
      maximal.push({ word: cand.word, code: cand.code });
    }
    return maximal.map((m) => m.word);
  }

  /** Exact transitive descendant count `|desc(word)|` in the Hasse DAG. */
  descendantCount(word: string): number {
    this.ensureIcComputed();
    return this.descCountOf.get(word.trim().toLowerCase()) ?? 0;
  }

  /**
   * Smooth Information Content `IC(word) = -ln((|desc(word)| + 1) / (|V| + 1))` (Phase 12C).
   * Rises smoothly from ubiquitous root categories (`animal`, `entity`) to specific leaves (`zebu`).
   */
  informationContent(word: string): number {
    this.ensureIcComputed();
    return this.icOf.get(word.trim().toLowerCase()) ?? 0;
  }

  /**
   * Smooth Information-Content Lin Similarity over Lowest Common Ancestors:
   *   `2 * max_{w in LCA(a, b)} IC(w) / (IC(a) + IC(b))` in `[0, 1]`.
   */
  icSimilarity(a: string, b: string): number {
    this.ensureIcComputed();
    const aName = a.trim().toLowerCase();
    const bName = b.trim().toLowerCase();
    if (aName === bName) return this.icOf.has(aName) ? 1 : 0;
    const lcas = this.lowestCommonAncestors(aName, bName);
    if (lcas.length === 0) return 0;
    let bestLcaIc = 0;
    for (const w of lcas) {
      const wIc = this.icOf.get(w) ?? 0;
      if (wIc > bestLcaIc) bestLcaIc = wIc;
    }
    const denom = (this.icOf.get(aName) ?? 0) + (this.icOf.get(bName) ?? 0);
    return denom > 0 ? Math.min(1, (2 * bestLcaIc) / denom) : 0;
  }

  /** 8D Lorentz-Hyperboloid spatial coordinate `x in R^8` (`32 B/concept`), or `null` if unindexed. */
  lorentzCoords(word: string): Float32Array | null {
    this.ensureLorentzComputed();
    return this.lorentzOf.get(word.trim().toLowerCase()) ?? null;
  }

  /** Exact geodesic distance `d_L(a, b) = arcosh(x_{a,0}*x_{b,0} - <x_a, x_b>)` on `H_L^8`. */
  lorentzDistance(a: string, b: string): number {
    const xa = this.lorentzCoords(a);
    const xb = this.lorentzCoords(b);
    if (xa === null || xb === null) return Infinity;
    let naSq = 0;
    let nbSq = 0;
    let dot = 0;
    for (let d = 0; d < 8; d += 1) {
      naSq += xa[d] * xa[d];
      nbSq += xb[d] * xb[d];
      dot += xa[d] * xb[d];
    }
    const xa0 = Math.sqrt(1 + naSq);
    const xb0 = Math.sqrt(1 + nbSq);
    const minkowskiNeg = Math.max(1, xa0 * xb0 - dot);
    return Math.acosh(minkowskiNeg);
  }

  /**
   * 8D Lorentz-Hyperboloid Entailment-Cone Scorer (`H_L^8`, `32 B/concept`):
   *   - `exactDivisorEntails`: true iff `C(specific) % C(general) === 0n` (required for flat assertions -> 0% sibling FP!).
   *   - `hedgedConeScore` in `[0, 1]`: continuous graded hyperbolic entailment score for hedged analogical / held-out
   *     ConceptNet hypernym recovery (`TASKS.md #62`), combining radial specificity order `r_specific > r_general`
   *     with Lorentz angular aperture inclusion.
   */
  lorentzConeScore(general: string, specific: string): {
    exactDivisorEntails: boolean;
    insideCone: boolean;
    hedgedConeScore: number;
    hedgedOnly: true;
  } {
    const exactDivisorEntails = this.isSubkindOf(specific, general);
    const xu = this.lorentzCoords(general);
    const xv = this.lorentzCoords(specific);
    if (xu === null || xv === null) {
      return { exactDivisorEntails, insideCone: false, hedgedConeScore: 0, hedgedOnly: true };
    }
    let ruSq = 0;
    let rvSq = 0;
    let dot = 0;
    for (let d = 0; d < 8; d += 1) {
      ruSq += xu[d] * xu[d];
      rvSq += xv[d] * xv[d];
      dot += xu[d] * xv[d];
    }
    const ru = Math.sqrt(ruSq);
    const rv = Math.sqrt(rvSq);
    if (rv <= ru + 1e-6) {
      // A less-specific or equal-depth sibling/parent cannot sit strictly deeper inside general's cone
      return { exactDivisorEntails, insideCone: false, hedgedConeScore: 0, hedgedOnly: true };
    }
    const xu0 = Math.sqrt(1 + ruSq);
    const xv0 = Math.sqrt(1 + rvSq);
    const innerNeg = Math.max(1 + 1e-12, xu0 * xv0 - dot);
    const denom = Math.max(1e-12, ru * Math.sqrt(innerNeg * innerNeg - 1));
    const cosXi = Math.max(-1, Math.min(1, (xv0 - xu0 * innerNeg) / denom));
    const xi = Math.acos(cosXi);
    const halfAperture = Math.asin(Math.min(0.85, 0.45 / Math.max(0.25, ru)));
    const insideCone = xi <= halfAperture;
    const angularScore = Math.max(0, 1 - xi / Math.PI);
    const distPenalty = Math.exp(-0.35 * Math.acosh(innerNeg));
    const hedgedConeScore = Math.max(0, Math.min(1, (insideCone ? 0.65 : 0.25) * angularScore + 0.35 * distPenalty));
    return { exactDivisorEntails, insideCone, hedgedConeScore, hedgedOnly: true };
  }
}
