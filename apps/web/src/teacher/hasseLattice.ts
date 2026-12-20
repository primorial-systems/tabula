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

  constructor(relations: readonly Relation[], denied: HasseDeniedClaim = DEFAULT_NOT_DENIED) {
    // 1. Collect directed `child -> parent` `is-a` edges respecting `denied`.
    const nodesSet = new Set<string>();
    const rawParents = new Map<string, Set<string>>();
    for (const rel of relations) {
      if (rel.predicate !== 'is-a') continue;
      if (rel.subject === rel.object) continue;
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
}
