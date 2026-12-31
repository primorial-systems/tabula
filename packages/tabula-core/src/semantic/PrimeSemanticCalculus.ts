/**
 * PrimeSemanticCalculus (P036, P037, P038, P039)
 *
 * Implements the confluent & strongly-normalizing prime semantic calculi:
 *
 *   1. P036 / P037 Inflationary Prime Operator Chains & Stratified Grammar:
 *      - Terms: `N(p)` (noun prime), `A(p, e)` (modifier `p < lb(e)`), `FUSE(e1, e2, e3)`.
 *      - Inflationary operator `q (+) p = min { r in P : r >= q + p } > q`, guaranteeing
 *        subject reduction (`p_outer < lb(e)`) and finite-step confluence via Newman's Lemma.
 *      - Discourse sequencing `s1 o s2` in `P*` and Heyting prefix entailment `s1 <= s2`.
 *
 *   2. P039 k >= 1 108-deg Triadic Prime Fusion:
 *      - Distinct odd primes `{p, q, r}` summing to prime `P = p + q + r`.
 *      - Canonicalizer minimizes `min_{k >= 1} |360/p + 360/q + 360/r - 108*k|`,
 *        eliminating the `k = 0` asymptotic collapse on higher primes (e.g. `P = 601`).
 *
 *   3. P038 Mod-30 3x7 Matrix Symbolic Language & Non-Commutative Unit-Sedenion Rotor Folds:
 *      - Mod-30 prime basis `{7, 11, 13, 17, 19, 23, 29} = R_30 \ {1}` x 3 twist modes `{alpha, mu, omega}`.
 *      - Exact p-adic closure (`count(p) % p === 0` for every prime) & `k >= 1` epsilon closure.
 *      - Left-associative Cayley-Dickson unit-sedenion rotor fold `S(w) in S^15`, yielding genuine
 *        order sensitivity (`||S('OL') - S('LO')||_2 > 0.2`).
 */

import {
  sedenionIdentity,
  sedenionMultiply,
  sedenionNormalize,
  type Sedenion
} from './OctonionComposition';

// ═══════════════════════════════════════════════════════════════════════════
// PRIME ARITHMETIC
// ═══════════════════════════════════════════════════════════════════════════

export function isPrime(n: number): boolean {
  if (!Number.isInteger(n) || n < 2) return false;
  if (n === 2 || n === 3) return true;
  if (n % 2 === 0 || n % 3 === 0) return false;
  for (let d = 5; d * d <= n; d += 6) {
    if (n % d === 0 || n % (d + 2) === 0) return false;
  }
  return true;
}

export function nextPrimeAtLeast(n: number): number {
  let candidate = Math.max(2, Math.floor(n));
  while (!isPrime(candidate)) candidate += 1;
  return candidate;
}

// ═══════════════════════════════════════════════════════════════════════════
// P036 / P037: STRATIFIED PRIME TERMS, INFLATIONARY CHAINS & CONFLUENCE
// ═══════════════════════════════════════════════════════════════════════════

export type PrimeTerm =
  | { readonly kind: 'N'; readonly prime: number }
  | { readonly kind: 'A'; readonly operatorPrime: number; readonly target: PrimeTerm }
  | {
      readonly kind: 'FUSE';
      readonly left: PrimeTerm;
      readonly middle: PrimeTerm;
      readonly right: PrimeTerm;
    };

export function primeNoun(prime: number): PrimeTerm {
  return { kind: 'N', prime };
}

export function primeModifier(operatorPrime: number, target: PrimeTerm): PrimeTerm {
  return { kind: 'A', operatorPrime, target };
}

export function primeFuse(left: PrimeTerm, middle: PrimeTerm, right: PrimeTerm): PrimeTerm {
  return { kind: 'FUSE', left, middle, right };
}

/**
 * Strict termination measure (`P036` Lemma 1): every one-step reduction strictly decreases `termMeasure`.
 */
export function termMeasure(term: PrimeTerm): number {
  switch (term.kind) {
    case 'N':
      return 1;
    case 'A':
      return 1 + termMeasure(term.target);
    case 'FUSE':
      return 2 + termMeasure(term.left) + termMeasure(term.middle) + termMeasure(term.right);
  }
}

/**
 * Static lower-bound index `lb(e)` (`P037` Healed v1.1 Theorem 6.1):
 * guarantees subject reduction under inflationary prime operators (`f_p(q) >= q`).
 */
export function termLowerBound(term: PrimeTerm): number {
  switch (term.kind) {
    case 'N':
      return term.prime;
    case 'A':
      return termLowerBound(term.target);
    case 'FUSE':
      return (
        termLowerBound(term.left) +
        termLowerBound(term.middle) +
        termLowerBound(term.right)
      );
  }
}

/**
 * Inflationary prime-preserving operator application (`P036` / `P037` Healed v1.1):
 * `q (+) p = min { r in P : r >= q + p } > q` for prime `p < q`.
 */
export function inflationaryPrimeApply(operandPrime: number, operatorPrime: number): number {
  if (!isPrime(operatorPrime)) {
    throw new Error(`inflationaryPrimeApply: operatorPrime ${operatorPrime} must be prime`);
  }
  if (!isPrime(operandPrime)) {
    throw new Error(`inflationaryPrimeApply: operandPrime ${operandPrime} must be prime`);
  }
  if (operatorPrime >= operandPrime) {
    throw new Error(
      `inflationaryPrimeApply: domain violation requires operatorPrime (${operatorPrime}) < operandPrime (${operandPrime})`
    );
  }
  return nextPrimeAtLeast(operandPrime + operatorPrime);
}

/**
 * Check syntactic & arithmetic well-formedness for stratified prime terms.
 */
export function isWellFormedPrimeTerm(term: PrimeTerm): boolean {
  try {
    const check = (t: PrimeTerm): number => {
      if (t.kind === 'N') {
        if (!isPrime(t.prime)) throw new Error('non-prime noun');
        return t.prime;
      }
      if (t.kind === 'A') {
        if (!isPrime(t.operatorPrime)) throw new Error('non-prime operator');
        const lb = termLowerBound(t.target);
        if (t.operatorPrime >= lb) throw new Error('stratification violation');
        const val = check(t.target);
        return inflationaryPrimeApply(val, t.operatorPrime);
      }
      const p1 = check(t.left);
      const p2 = check(t.middle);
      const p3 = check(t.right);
      if (p1 === p2 || p1 === p3 || p2 === p3) throw new Error('non-distinct fusion primes');
      if (p1 % 2 === 0 || p2 % 2 === 0 || p3 % 2 === 0) throw new Error('even prime in fusion');
      const sum = p1 + p2 + p3;
      if (!isPrime(sum)) throw new Error('composite fusion sum');
      return sum;
    };
    check(term);
    return true;
  } catch {
    return false;
  }
}

export function serializePrimeTerm(term: PrimeTerm): string {
  switch (term.kind) {
    case 'N':
      return `N(${term.prime})`;
    case 'A':
      return `A(${term.operatorPrime},${serializePrimeTerm(term.target)})`;
    case 'FUSE':
      return `FUSE(${serializePrimeTerm(term.left)},${serializePrimeTerm(term.middle)},${serializePrimeTerm(term.right)})`;
  }
}

/**
 * All valid one-step small-step reductions `e -> e'` (`P036` §3.3).
 */
export function oneStepPrimeReductions(term: PrimeTerm): PrimeTerm[] {
  if (term.kind === 'N') return [];
  if (term.kind === 'A') {
    if (term.target.kind === 'N') {
      return [primeNoun(inflationaryPrimeApply(term.target.prime, term.operatorPrime))];
    }
    return oneStepPrimeReductions(term.target).map(sub => primeModifier(term.operatorPrime, sub));
  }
  const { left, middle, right } = term;
  if (left.kind === 'N' && middle.kind === 'N' && right.kind === 'N') {
    const p1 = left.prime;
    const p2 = middle.prime;
    const p3 = right.prime;
    if (p1 === p2 || p1 === p3 || p2 === p3 || p1 % 2 === 0 || p2 % 2 === 0 || p3 % 2 === 0) {
      throw new Error(`FUSE requires 3 distinct odd primes, got [${p1}, ${p2}, ${p3}]`);
    }
    const sum = p1 + p2 + p3;
    if (!isPrime(sum)) {
      throw new Error(`Triadic fusion sum ${sum} of [${p1}, ${p2}, ${p3}] is composite`);
    }
    return [primeNoun(sum)];
  }
  const outs: PrimeTerm[] = [];
  for (const r1 of oneStepPrimeReductions(left)) outs.push(primeFuse(r1, middle, right));
  for (const r2 of oneStepPrimeReductions(middle)) outs.push(primeFuse(left, r2, right));
  for (const r3 of oneStepPrimeReductions(right)) outs.push(primeFuse(left, middle, r3));
  return outs;
}

/**
 * Deterministic leftmost-innermost one-step reduction (`P036` Definition 4).
 */
export function reducePrimeTermStep(term: PrimeTerm): PrimeTerm | null {
  const all = oneStepPrimeReductions(term);
  return all.length > 0 ? all[0] : null;
}

export interface PrimeEvaluationResult {
  readonly value: number;
  readonly steps: number;
  readonly normalForm: PrimeTerm;
}

export function evaluatePrimeTerm(term: PrimeTerm): PrimeEvaluationResult {
  let cur = term;
  let steps = 0;
  while (cur.kind !== 'N') {
    const next = reducePrimeTermStep(cur);
    if (next === null) break;
    if (termMeasure(next) >= termMeasure(cur)) {
      throw new Error('Termination invariant violated: measure did not decrease');
    }
    cur = next;
    steps += 1;
  }
  if (cur.kind !== 'N') {
    throw new Error(`Term did not normalize to N(p): ${serializePrimeTerm(cur)}`);
  }
  return { value: cur.prime, steps, normalForm: cur };
}

export interface PrimeConfluenceReport {
  readonly confluent: boolean;
  readonly stronglyNormalizing: boolean;
  readonly visitedEdges: number;
  readonly normalForms: readonly string[];
  readonly uniqueValue: number | null;
}

/**
 * Exhaustively traverse all reduction paths of a closed term to verify
 * strong normalization (`termMeasure(next) < termMeasure(cur)`) and unique normal form.
 */
export function verifyPrimeTermConfluence(term: PrimeTerm): PrimeConfluenceReport {
  const stack: PrimeTerm[] = [term];
  const normalFormSet = new Set<string>();
  let uniqueValue: number | null = null;
  let visitedEdges = 0;
  let stronglyNormalizing = true;

  while (stack.length > 0) {
    const cur = stack.pop()!;
    const mCur = termMeasure(cur);
    const reds = oneStepPrimeReductions(cur);
    if (reds.length === 0) {
      normalFormSet.add(serializePrimeTerm(cur));
      if (cur.kind === 'N') {
        uniqueValue = uniqueValue === null || uniqueValue === cur.prime ? cur.prime : -1;
      }
      continue;
    }
    for (const nxt of reds) {
      visitedEdges += 1;
      if (termMeasure(nxt) >= mCur) stronglyNormalizing = false;
      stack.push(nxt);
    }
  }

  const normalForms = Array.from(normalFormSet);
  const confluent =
    stronglyNormalizing &&
    normalForms.length === 1 &&
    uniqueValue !== null &&
    uniqueValue > 0;

  return {
    confluent,
    stronglyNormalizing,
    visitedEdges,
    normalForms,
    uniqueValue: confluent ? uniqueValue : null
  };
}

/** Evaluate a discourse sequence `e_1 o e_2 o ... o e_n` into `P*` (`P037` §9.4). */
export function evaluateDiscourseSequence(terms: readonly PrimeTerm[]): number[] {
  return terms.map(t => evaluatePrimeTerm(t).value);
}

/** Heyting prefix entailment `s1 |= s2` on `P*` (`P037` Healed v1.1 §9.4). */
export function discoursePrefixEntails(
  antecedent: readonly number[],
  consequent: readonly number[]
): boolean {
  if (antecedent.length > consequent.length) return false;
  for (let i = 0; i < antecedent.length; i += 1) {
    if (antecedent[i] !== consequent[i]) return false;
  }
  return true;
}

// ═══════════════════════════════════════════════════════════════════════════
// P039: k >= 1 108-DEGREE TRIADIC PRIME FUSION
// ═══════════════════════════════════════════════════════════════════════════

export interface TriadicFusionCandidate {
  readonly triad: readonly [number, number, number];
  readonly targetPrime: number;
  readonly twistDeg: number;
  readonly harmonicK: number;
  readonly deltaDeg: number;
}

export interface CanonicalTriadSelection extends TriadicFusionCandidate {
  readonly routeCount: number;
}

export function triadTwistDegrees(p: number, q: number, r: number): number {
  return 360 / p + 360 / q + 360 / r;
}

/**
 * Enumerate all valid distinct odd-prime fusion triads `(p, q, r)` with `p < q < r`
 * and `p + q + r = targetOddPrime`, scored strictly against `108 * k` with `k in Z_{>= 1}`.
 */
export function enumerateTriadicFusionRoutes(
  targetOddPrime: number,
  maxHarmonicK = 10
): TriadicFusionCandidate[] {
  const P = Math.floor(targetOddPrime);
  if (P < 19 || !isPrime(P) || P % 2 === 0) {
    throw new Error(`enumerateTriadicFusionRoutes: expected odd prime >= 19, got ${targetOddPrime}`);
  }
  const kMax = Math.max(1, Math.floor(maxHarmonicK));
  const oddPrimes: number[] = [];
  const primeSet = new Set<number>();
  for (let n = 3; n <= P - 6; n += 2) {
    if (isPrime(n)) {
      oddPrimes.push(n);
      primeSet.add(n);
    }
  }

  const routes: TriadicFusionCandidate[] = [];
  for (let i = 0; i < oddPrimes.length; i += 1) {
    const p = oddPrimes[i];
    if (3 * p >= P) break;
    for (let j = i + 1; j < oddPrimes.length; j += 1) {
      const q = oddPrimes[j];
      const r = P - p - q;
      if (r <= q) break;
      if (!primeSet.has(r)) continue;
      const twistDeg = triadTwistDegrees(p, q, r);
      let bestK = 1;
      let bestDelta = Math.abs(twistDeg - 108);
      for (let k = 2; k <= kMax; k += 1) {
        const d = Math.abs(twistDeg - 108 * k);
        if (d < bestDelta) {
          bestDelta = d;
          bestK = k;
        }
      }
      routes.push({
        triad: [p, q, r],
        targetPrime: P,
        twistDeg,
        harmonicK: bestK,
        deltaDeg: bestDelta
      });
    }
  }

  routes.sort((a, b) => {
    if (a.deltaDeg !== b.deltaDeg) return a.deltaDeg - b.deltaDeg;
    if (a.triad[0] !== b.triad[0]) return a.triad[0] - b.triad[0];
    if (a.triad[1] !== b.triad[1]) return a.triad[1] - b.triad[1];
    return a.triad[2] - b.triad[2];
  });
  return routes;
}

/**
 * Healed `P039` canonical triad selector enforcing `k >= 1` (`108*k >= 108 deg`),
 * eliminating the `k = 0` asymptotic collapse where large primes minimize `T -> 0`.
 */
export function canonical108Triad(
  targetOddPrime: number,
  maxHarmonicK = 10
): CanonicalTriadSelection {
  const routes = enumerateTriadicFusionRoutes(targetOddPrime, maxHarmonicK);
  if (routes.length === 0) {
    throw new Error(`canonical108Triad: no odd-prime triad found for ${targetOddPrime}`);
  }
  return {
    ...routes[0],
    routeCount: routes.length
  };
}

export interface TriadicSeedClosureReport {
  readonly limit: number;
  readonly totalOddPrimes: number;
  readonly reachableCount: number;
  readonly missingPrimes: readonly number[];
  readonly complete: boolean;
}

export function verifyTriadicSeedClosure(
  seedPrimes: readonly number[] = [3, 5, 7, 11, 13, 17],
  limit = 1000
): TriadicSeedClosureReport {
  const oddPrimes: number[] = [];
  for (let n = 3; n <= limit; n += 2) {
    if (isPrime(n)) oddPrimes.push(n);
  }
  const reachable = new Set<number>(seedPrimes.filter(p => isPrime(p) && p % 2 === 1 && p <= limit));
  let changed = true;
  while (changed) {
    changed = false;
    const cur = Array.from(reachable).sort((a, b) => a - b);
    for (const p of oddPrimes) {
      if (reachable.has(p)) continue;
      let found = false;
      for (let i = 0; i < cur.length && !found; i += 1) {
        const p1 = cur[i];
        if (3 * p1 >= p) break;
        for (let j = i + 1; j < cur.length; j += 1) {
          const p2 = cur[j];
          const p3 = p - p1 - p2;
          if (p3 <= p2) break;
          if (reachable.has(p3)) {
            reachable.add(p);
            found = true;
            changed = true;
            break;
          }
        }
      }
    }
  }
  const missingPrimes = oddPrimes.filter(p => !reachable.has(p));
  return {
    limit,
    totalOddPrimes: oddPrimes.length,
    reachableCount: oddPrimes.length - missingPrimes.length,
    missingPrimes,
    complete: missingPrimes.length === 0
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// P038: MOD-30 3x7 MATRIX LANGUAGE & NON-COMMUTATIVE SEDENION ROTOR FOLDS
// ═══════════════════════════════════════════════════════════════════════════

export const MOD30_COPRIME_RESIDUES = [1, 7, 11, 13, 17, 19, 23, 29] as const;
export const MOD30_MATRIX_PRIMES = [7, 11, 13, 17, 19, 23, 29] as const;
export type Mod30MatrixPrime = (typeof MOD30_MATRIX_PRIMES)[number];
export type TwistMode = 1 | 2 | 3;

export const TWIST_MODE_WEIGHTS: Record<TwistMode, number> = {
  1: 1.0, // alpha: Initiate
  2: 0.7, // mu: Modulate
  3: 0.5  // omega: Anchor
};

const PRIME_TO_AXIS_INDEX: Record<Mod30MatrixPrime, number> = {
  7: 1,
  11: 2,
  13: 3,
  17: 4,
  19: 5,
  23: 6,
  29: 7
};

export interface Mod30MatrixLetter {
  readonly ordinal: number;
  readonly symbol: string;
  readonly name: string;
  readonly prime: Mod30MatrixPrime;
  readonly mode: TwistMode;
  readonly axis: number;
  readonly channel: number;
  readonly modeWeight: number;
  readonly twistDeg: number;
}

const RAW_MATRIX_ROWS: ReadonlyArray<readonly [number, string, string, Mod30MatrixPrime, TwistMode]> = [
  [1, 'A', 'Un', 7, 1],
  [2, 'B', 'Pa', 7, 2],
  [3, 'C', 'Veh', 7, 3],
  [4, 'D', 'Gal', 11, 1],
  [5, 'E', 'Graph', 11, 2],
  [6, 'F', 'Or', 11, 3],
  [7, 'G', 'Ged', 13, 1],
  [8, 'H', 'Na', 13, 2],
  [9, 'I', 'Gon', 13, 3],
  [10, 'L', 'Ur', 17, 1],
  [11, 'M', 'Tal', 17, 2],
  [12, 'N', 'Drux', 17, 3],
  [13, 'O', 'Med', 19, 1],
  [14, 'P', 'Mals', 19, 2],
  [15, 'Q', 'Ger', 19, 3],
  [16, 'R', 'Don', 23, 1],
  [17, 'S', 'Fam', 23, 2],
  [18, 'T', 'Gisg', 23, 3],
  [19, 'U', 'Van', 29, 1],
  [20, 'X', 'Pal', 29, 2],
  [21, 'Z', 'Ceph', 29, 3]
];

export const MOD30_LETTER_TABLE: Readonly<Record<string, Mod30MatrixLetter>> = (() => {
  const table: Record<string, Mod30MatrixLetter> = {};
  for (const [ordinal, symbol, name, prime, mode] of RAW_MATRIX_ROWS) {
    const axis = PRIME_TO_AXIS_INDEX[prime];
    const channel = Math.min(15, axis + 5 * (mode - 1));
    table[symbol] = {
      ordinal,
      symbol,
      name,
      prime,
      mode,
      axis,
      channel,
      modeWeight: TWIST_MODE_WEIGHTS[mode],
      twistDeg: 360 / prime
    };
  }
  // Canonical alternates per P038 §3.3 (K <-> C, Y <-> I, V <-> U)
  table.K = table.C;
  table.Y = table.I;
  table.V = table.U;
  return table;
})();

export interface Mod30ParseResult {
  readonly word: string;
  readonly letters: readonly Mod30MatrixLetter[];
  readonly primes: readonly Mod30MatrixPrime[];
  readonly modes: readonly TwistMode[];
  readonly totalTwistDeg: number;
  readonly exactPadicClosed: boolean;
  readonly approxTwistClosed: boolean;
}

/**
 * Exact p-adic closure theorem (`P038` Healed v1.1 Theorem 4.1):
 * `sum(1/p_i) in Z^+` iff the word is non-empty and for every prime `p`,
 * multiplicity `#_p(w) % p === 0`.
 */
export function isExactPadicTwistClosed(primes: readonly number[]): boolean {
  if (primes.length === 0) return false;
  const counts = new Map<number, number>();
  for (const p of primes) {
    if (!Number.isInteger(p) || p < 2) return false;
    counts.set(p, (counts.get(p) ?? 0) + 1);
  }
  for (const [p, count] of counts.entries()) {
    if (count % p !== 0) return false;
  }
  return true;
}

/**
 * Approximate angular twist closure (`P038` Healed v1.1 Definition 4.2):
 * enforces `k >= 1` so short words cannot vacuously wrap to `k = 0`.
 */
export function isApproxTwistClosed(primes: readonly number[], epsilonDeg = 1.0): boolean {
  if (primes.length === 0) return false;
  let totalDeg = 0;
  for (const p of primes) totalDeg += 360 / p;
  const kMax = Math.max(1, Math.ceil(totalDeg / 360) + 1);
  let bestDiff = Infinity;
  for (let k = 1; k <= kMax; k += 1) {
    const diff = Math.abs(totalDeg - 360 * k);
    if (diff < bestDiff) bestDiff = diff;
  }
  return bestDiff < epsilonDeg;
}

export function parseMod30Word(word: string, epsilonDeg = 1.0): Mod30ParseResult {
  const upper = word.toUpperCase();
  const letters: Mod30MatrixLetter[] = [];
  const primes: Mod30MatrixPrime[] = [];
  const modes: TwistMode[] = [];
  let totalTwistDeg = 0;

  for (const ch of upper) {
    const entry = MOD30_LETTER_TABLE[ch];
    if (!entry) continue;
    letters.push(entry);
    primes.push(entry.prime);
    modes.push(entry.mode);
    totalTwistDeg += entry.twistDeg;
  }

  return {
    word: upper,
    letters,
    primes,
    modes,
    totalTwistDeg,
    exactPadicClosed: isExactPadicTwistClosed(primes),
    approxTwistClosed: isApproxTwistClosed(primes, epsilonDeg)
  };
}

/**
 * Unit sedenion rotor for a `(prime, mode)` pair (`P038` Healed v1.1 §6.3 Eq. 14):
 *   `R(p, m) = cos(theta) * e_0 + sin(theta) * e_chan(p, m)`
 * with `theta = w_m * (2*pi / p)` and `chan(p, m) = min(15, axis(p) + 5*(m - 1))`.
 */
export function mod30LetterRotor(prime: Mod30MatrixPrime, mode: TwistMode): Sedenion {
  const axis = PRIME_TO_AXIS_INDEX[prime];
  const chan = Math.min(15, axis + 5 * (mode - 1));
  const theta = TWIST_MODE_WEIGHTS[mode] * ((2 * Math.PI) / prime);
  const rotor = new Float64Array(16);
  rotor[0] = Math.cos(theta);
  rotor[chan] = Math.sin(theta);
  return sedenionNormalize(rotor, rotor);
}

/**
 * Fold an ordered sequence of `(prime, mode)` pairs via left-associative
 * Cayley-Dickson sedenion multiplication onto `S^15` (`P038` Healed v1.1 Eq. 15).
 */
export function foldPrimeModeSequenceToSedenion(
  sequence: ReadonlyArray<readonly [Mod30MatrixPrime, TwistMode]>
): Sedenion {
  let state = sedenionIdentity();
  for (const [prime, mode] of sequence) {
    const rotor = mod30LetterRotor(prime, mode);
    state = sedenionMultiply(state, rotor);
    sedenionNormalize(state, state);
  }
  return state;
}

/**
 * Non-commutative unit-sedenion rotor fold of a 3x7 mod-30 matrix word (`P038` Algorithm 6).
 * Preserves word-order sensitivity: `||S('OL') - S('LO')||_2 > 0.2`.
 */
export function foldMod30WordToSedenion(word: string): Sedenion {
  const parsed = parseMod30Word(word);
  const seq = parsed.letters.map(l => [l.prime, l.mode] as const);
  return foldPrimeModeSequenceToSedenion(seq);
}

/**
 * Semantic distance `d(w1, w2) = 1 - |<s1, s2>|` (`P038` Definition 11).
 */
export function sedenionSemanticDistance(s1: ArrayLike<number>, s2: ArrayLike<number>): number {
  const u1 = sedenionNormalize(s1);
  const u2 = sedenionNormalize(s2);
  let dot = 0;
  for (let i = 0; i < 16; i += 1) dot += u1[i] * u2[i];
  return Math.max(0, 1 - Math.min(1, Math.abs(dot)));
}
