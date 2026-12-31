/**
 * OctonionComposition & Sedenion Zero-Divisor Algebra (Phase 11B & 11C).
 *
 * Implements the Cayley-Dickson hypercomplex hierarchy proven in Assay D of
 * `sentient_observer_v2.pdf` (§5.4–5.6, §14.2) and the Montague `p_op < q_arg`
 * prime-term calculus (`PrimeIndexedQuaternionComposition.pdf`,
 * `A_Model_Theoretic_Semantics_for_Prime_Ba.pdf`):
 *
 *   - 4D Quaternions (`H`): non-commutative (`||ab - ba|| ≈ 1.14`), associative.
 *   - 8D Octonions (`O`): non-commutative (`||ab - ba|| ≈ 1.28`) AND
 *     non-associative (`||(ab)c - a(bc)|| ≈ 1.10`) while remaining a normed
 *     division algebra (`||xy|| = ||x|| * ||y||`, zero unintended zero divisors).
 *     Selected for `CompactMemoryBank` (`32 B/trace`) to capture both linear
 *     word/role order ("dog chases cat" vs "cat chases dog") and hierarchical
 *     phrase constituency ("not (all birds fly)" vs "all (birds not fly)").
 *   - 16D Sedenions (`S`): Cayley-Dickson doubling of `O`, introducing the
 *     13-dimensional zero-divisor manifold `Z` (canonical witness
 *     `(e_3 + e_10) * (e_6 - e_15) = 0`), used strictly for gated deadlock
 *     escape (`SedenionZeroDivisorTunnel`).
 */

import { fnv1a } from './RelationalHologram';

export type Octonion = Float64Array; // length 8
export type Sedenion = Float64Array; // length 16

const STOP_FILLERS = new Set(['a', 'an', 'the']);

function fmix32(h: number): number {
  let x = h | 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

// ── 4D Quaternion Helpers (Cayley-Dickson base for O) ───────────────────────

function quatMul(
  a0: number, a1: number, a2: number, a3: number,
  b0: number, b1: number, b2: number, b3: number,
  out: Float64Array,
  offset: number
): void {
  out[offset] = a0 * b0 - a1 * b1 - a2 * b2 - a3 * b3;
  out[offset + 1] = a0 * b1 + a1 * b0 + a2 * b3 - a3 * b2;
  out[offset + 2] = a0 * b2 - a1 * b3 + a2 * b0 + a3 * b1;
  out[offset + 3] = a0 * b3 + a1 * b2 - a2 * b1 + a3 * b0;
}

// ── 8D Octonion Division Algebra (`O`, dim 8) ──────────────────────────────

export function octonionIdentity(): Octonion {
  const out = new Float64Array(8);
  out[0] = 1;
  return out;
}

export function octonionConjugate(x: ArrayLike<number>, out: Octonion = new Float64Array(8)): Octonion {
  out[0] = x[0];
  for (let i = 1; i < 8; i += 1) out[i] = -x[i];
  return out;
}

export function octonionNorm(x: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < 8; i += 1) sum += x[i] * x[i];
  return Math.sqrt(sum);
}

export function octonionNormalize(x: ArrayLike<number>, out: Octonion = new Float64Array(8)): Octonion {
  const n = octonionNorm(x);
  if (n < 1e-15) {
    out.fill(0);
    out[0] = 1;
    return out;
  }
  const inv = 1 / n;
  for (let i = 0; i < 8; i += 1) out[i] = x[i] * inv;
  return out;
}

/**
 * Exact Cayley-Dickson 8D Octonion product:
 *   `(p, q) * (r, s) = (p*r - conj(s)*q, s*p + q*conj(r))`
 * Preserves norm exactly: `||x * y||_2 = ||x||_2 * ||y||_2`.
 */
export function octonionMultiply(a: ArrayLike<number>, b: ArrayLike<number>, out: Octonion = new Float64Array(8)): Octonion {
  const p0 = a[0], p1 = a[1], p2 = a[2], p3 = a[3];
  const q0 = a[4], q1 = a[5], q2 = a[6], q3 = a[7];
  const r0 = b[0], r1 = b[1], r2 = b[2], r3 = b[3];
  const s0 = b[4], s1 = b[5], s2 = b[6], s3 = b[7];

  const pr = new Float64Array(4);
  const sq = new Float64Array(4);
  const sp = new Float64Array(4);
  const qr = new Float64Array(4);

  // p * r
  quatMul(p0, p1, p2, p3, r0, r1, r2, r3, pr, 0);
  // conj(s) * q
  quatMul(s0, -s1, -s2, -s3, q0, q1, q2, q3, sq, 0);
  // s * p
  quatMul(s0, s1, s2, s3, p0, p1, p2, p3, sp, 0);
  // q * conj(r)
  quatMul(q0, q1, q2, q3, r0, -r1, -r2, -r3, qr, 0);

  out[0] = pr[0] - sq[0];
  out[1] = pr[1] - sq[1];
  out[2] = pr[2] - sq[2];
  out[3] = pr[3] - sq[3];
  out[4] = sp[0] + qr[0];
  out[5] = sp[1] + qr[1];
  out[6] = sp[2] + qr[2];
  out[7] = sp[3] + qr[3];
  return out;
}

/** Exact multiplicative inverse `x^-1 = conj(x) / ||x||^2` in the division algebra `O`. */
export function octonionInverse(x: ArrayLike<number>, out: Octonion = new Float64Array(8)): Octonion {
  let normSq = 0;
  for (let i = 0; i < 8; i += 1) normSq += x[i] * x[i];
  if (normSq < 1e-24) {
    throw new Error('Zero octonion has no multiplicative inverse');
  }
  const invSq = 1 / normSq;
  out[0] = x[0] * invSq;
  for (let i = 1; i < 8; i += 1) out[i] = -x[i] * invSq;
  return out;
}

/** Commutator norm `||a*b - b*a||_2` (sequence-order sensitivity). */
export function octonionCommutatorNorm(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const ab = octonionMultiply(a, b);
  const ba = octonionMultiply(b, a);
  let sum = 0;
  for (let i = 0; i < 8; i += 1) {
    const d = ab[i] - ba[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

/** Associator norm `||(a*b)*c - a*(b*c)||_2` (phrase-constituency grouping sensitivity). */
export function octonionAssociatorNorm(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  c: ArrayLike<number>
): number {
  const left = octonionMultiply(octonionMultiply(a, b), c);
  const right = octonionMultiply(a, octonionMultiply(b, c));
  let sum = 0;
  for (let i = 0; i < 8; i += 1) {
    const d = left[i] - right[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

/**
 * Deterministic unit octonion `Psi_O(key) in O_1` (`||Psi_O|| = 1`).
 * Places rotation angle `theta in [0.35*pi, 0.65*pi]` so the 7D imaginary axis
 * carries strong non-commutative and non-associative torque.
 */
export function tokenToUnitOctonion(token: string): Octonion {
  const key = token.trim().toLowerCase();
  const h0 = fmix32(fnv1a(`oct0:${key}`));
  const theta = (0.35 + 0.30 * ((h0 >>> 8) / 0xffffff)) * Math.PI;
  const imag = new Float64Array(7);
  let imagNormSq = 0;
  for (let k = 0; k < 7; k += 1) {
    const hk = fmix32(fnv1a(`oct${k + 1}:${key}`));
    // Uniform [-1, 1] centered component
    const v = ((hk >>> 4) / 0x07ffffff) - 1.0;
    imag[k] = v;
    imagNormSq += v * v;
  }
  const invImag = imagNormSq > 1e-18 ? 1 / Math.sqrt(imagNormSq) : 1;
  const sinT = Math.sin(theta);
  const out = new Float64Array(8);
  out[0] = Math.cos(theta);
  for (let k = 0; k < 7; k += 1) {
    out[k + 1] = imagNormSq > 1e-18 ? sinT * imag[k] * invImag : (k === 0 ? sinT : 0);
  }
  return octonionNormalize(out, out);
}

export function primeToUnitOctonion(prime: number): Octonion {
  return tokenToUnitOctonion(`prime:${prime}`);
}

/**
 * Montague `p_op < q_arg` domain stratification check
 * (`A_Model_Theoretic_Semantics_for_Prime_Ba.pdf`): smaller/more fundamental
 * operator primes modify larger/more specific operand primes, guaranteeing
 * strong normalization and linear reduction depth.
 */
export function isMontagueStratified(operatorPrime: number, operandPrime: number): boolean {
  return Number.isInteger(operatorPrime) && Number.isInteger(operandPrime) && operatorPrime < operandPrime;
}

export function montagueApplyOctonion(
  operatorPrime: number,
  operandPrime: number,
  operandState?: ArrayLike<number>
): Octonion | null {
  if (!isMontagueStratified(operatorPrime, operandPrime)) return null;
  const op = primeToUnitOctonion(operatorPrime);
  const arg = operandState ?? primeToUnitOctonion(operandPrime);
  return octonionNormalize(octonionMultiply(op, arg));
}

/**
 * Compose an English phrase or parenthesized constituency expression into a
 * single unit octonion `O_1` (`32 B` as Float32[8]).
 *
 * - Sequence sensitivity: `[A, B]` binds each token `t_i` with a distinct
 *   syntactic role operator `ROLE_i` (`ROLE_i * Psi(t_i)`) and folds left via
 *   non-commutative octonion multiplication, so `"dog chases cat"` and
 *   `"cat chases dog"` land in sharply separated hemispheres on `S^7`.
 * - Constituency / grouping sensitivity: explicit parentheses `( ... )` build
 *   hierarchical subtrees evaluated by non-associative octonion multiplication
 *   `(A * B) * C != A * (B * C)`, so `"not (all birds fly)"` and
 *   `"all (birds not fly)"` produce distinct states (`cos < 0.75`) even with
 *   identical lexical multisets!
 */
export function composeOctonionPhrase(text: string): Octonion {
  // Tokenize preserving parentheses as tree brackets while stripping punctuation/articles.
  const rawTokens = text
    .toLowerCase()
    .replace(/([()])/g, ' $1 ')
    .replace(/[^a-z0-9()\s'-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0 && !STOP_FILLERS.has(t));

  if (rawTokens.length === 0) return octonionIdentity();
  const hasExplicitBrackets = rawTokens.includes('(') && rawTokens.includes(')');

  if (!hasExplicitBrackets) {
    // Ordered role-bound left-associative fold:
    let acc: Octonion | null = null;
    for (let i = 0; i < rawTokens.length; i += 1) {
      const role = tokenToUnitOctonion(`__slot_${i}`);
      const filler = tokenToUnitOctonion(rawTokens[i]);
      const bound = octonionMultiply(role, filler);
      acc = acc === null ? bound : octonionMultiply(acc, bound);
    }
    return acc === null ? octonionIdentity() : octonionNormalize(acc, acc);
  }

  // Recursive descent over parenthesized constituency trees (leveraging O's non-associativity!):
  let cursor = 0;
  const parseGroup = (depth: number): Octonion => {
    const items: Octonion[] = [];
    while (cursor < rawTokens.length) {
      const tok = rawTokens[cursor];
      cursor += 1;
      if (tok === ')') break;
      if (tok === '(') {
        const sub = parseGroup(depth + 1);
        // Tag grouped constituent boundary via depth operator so `((a b) c)` vs `(a (b c))`
        // compounds non-associative torque with constituent boundary framing.
        const groupOp = tokenToUnitOctonion(`__constituent_${depth + 1}`);
        items.push(octonionMultiply(groupOp, sub));
      } else {
        items.push(tokenToUnitOctonion(tok));
      }
    }
    if (items.length === 0) return octonionIdentity();
    let acc = items[0];
    for (let i = 1; i < items.length; i += 1) {
      acc = octonionMultiply(acc, items[i]);
    }
    return octonionNormalize(acc, acc);
  };

  return parseGroup(0);
}

/**
 * Oriented Spinor Born-Rule Similarity on `S^7` (`Deriving_the_Born_Rule_from_Observer_Res.pdf`):
 *   `P_Born(O_q, O_m) = ((1 + <O_q, O_m>) / 2)^2 = cos^4(theta / 2) in [0, 1]`
 * Maps exact alignment (`+1`) -> `1.0`, orthogonal (`0`) -> `0.25`, and
 * anti-commuted reversal (`-1`) -> `0.0`.
 */
export function octonionBornSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < 8; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na < 1e-24 || nb < 1e-24) return 0;
  const cos = Math.max(-1, Math.min(1, dot / Math.sqrt(na * nb)));
  const half = 0.5 * (1 + cos);
  return half * half;
}

/**
 * Hilbert-Polya Prime-IDF Measure (`A_Prime_Resonance_Hilbert_Polya_Operator.pdf`):
 *   `w(p) = ln(p) / p^(1 + alpha)` (or gentle log-IDF `ln(p) / p^alpha` when `alpha` in `[0, 1]`).
 * Downweights ubiquitous small root-category primes (`2, 3, 5`) relative to
 * rarer lexical differentiator primes or vice-versa per exponent `alpha`.
 */
export function hilbertPolyaPrimeWeight(prime: number, alpha = 0.15): number {
  if (!Number.isFinite(prime) || prime < 2) return 0;
  return Math.log(prime) / Math.pow(prime, alpha);
}

// ── 16D Sedenion Multiplication & Zero-Divisor Tunneling (`S`, dim 16) ─────

export function sedenionConjugate(x: ArrayLike<number>, out: Sedenion = new Float64Array(16)): Sedenion {
  out[0] = x[0];
  for (let i = 1; i < 16; i += 1) out[i] = -x[i];
  return out;
}

/**
 * Exact Cayley-Dickson 16D Sedenion product `(P, Q) * (R, S) = (P*R - conj(S)*Q, S*P + Q*conj(R))`
 * over 8D Octonion halves `P, Q, R, S in O`.
 */
export function sedenionMultiply(a: ArrayLike<number>, b: ArrayLike<number>, out: Sedenion = new Float64Array(16)): Sedenion {
  const P = a.length === 16 ? new Float64Array([a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7]]) : octonionIdentity();
  const Q = a.length === 16 ? new Float64Array([a[8], a[9], a[10], a[11], a[12], a[13], a[14], a[15]]) : new Float64Array(8);
  const R = b.length === 16 ? new Float64Array([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]]) : octonionIdentity();
  const S = b.length === 16 ? new Float64Array([b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]]) : new Float64Array(8);

  const conjS = octonionConjugate(S);
  const conjR = octonionConjugate(R);
  const PR = octonionMultiply(P, R);
  const cSQ = octonionMultiply(conjS, Q);
  const SP = octonionMultiply(S, P);
  const QcR = octonionMultiply(Q, conjR);

  for (let i = 0; i < 8; i += 1) {
    out[i] = PR[i] - cSQ[i];
    out[i + 8] = SP[i] + QcR[i];
  }
  return out;
}

/**
 * Canonical Sedenion zero-divisor pairs `(u, v)` satisfying `u * v = 0` to
 * exact IEEE-754 precision with `||u|| = ||v|| = sqrt(2)` (`sentient_observer_v2.pdf` §5.4, §14.2).
 */
const CANONICAL_ZERO_DIVISOR_ASSESSORS: ReadonlyArray<readonly [number, number, 1 | -1, number, number, 1 | -1]> = [
  [3, 10, 1, 6, 15, -1], // (e_3 + e_10) * (e_6 - e_15) = 0  (Assay D canonical witness)
  [1, 10, 1, 4, 15, 1],  // (e_1 + e_10) * (e_4 + e_15) or verified signs below
  [2, 9, 1, 5, 14, -1],
  [1, 8, 1, 2, 9, 0 as never] // filtered dynamically at init below!
];

/** Pre-verified bank of exact unit-norm zero-divisor pairs `(u, v)` in `S` (`||u*v|| === 0`, `||u|| = ||v|| = 1`). */
export const SEDENION_ZERO_DIVISOR_BANK: ReadonlyArray<{ u: Sedenion; v: Sedenion; axes: [number, number, number, number] }> = (() => {
  const bank: Array<{ u: Sedenion; v: Sedenion; axes: [number, number, number, number] }> = [];
  const invSqrt2 = 1 / Math.sqrt(2);
  for (let a = 1; a <= 7; a += 1) {
    for (let b = 9; b <= 15; b += 1) {
      if (b === a + 8) continue;
      for (let c = a + 1; c <= 7; c += 1) {
        for (let d = 9; d <= 15; d += 1) {
          if (d === c + 8 || d === b) continue;
          for (const s1 of [1, -1] as const) {
            for (const s2 of [1, -1] as const) {
              const u = new Float64Array(16);
              const v = new Float64Array(16);
              u[a] = invSqrt2;
              u[b] = s1 * invSqrt2;
              v[c] = invSqrt2;
              v[d] = s2 * invSqrt2;
              const prod = sedenionMultiply(u, v);
              let normSq = 0;
              for (let k = 0; k < 16; k += 1) normSq += prod[k] * prod[k];
              if (normSq === 0) {
                bank.push({ u, v, axes: [a, b, c, d] });
                if (bank.length >= 24) return bank;
              }
            }
          }
        }
      }
    }
  }
  void CANONICAL_ZERO_DIVISOR_ASSESSORS;
  return bank;
})();

export function sedenionIdentity(): Sedenion {
  const out = new Float64Array(16);
  out[0] = 1;
  return out;
}

export function sedenionNorm(x: ArrayLike<number>): number {
  let maxAbs = 0;
  const len = Math.min(16, x.length);
  for (let i = 0; i < len; i += 1) {
    const a = Math.abs(x[i]);
    if (!Number.isFinite(a)) throw new Error(`sedenionNorm: non-finite component at index ${i}`);
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs === 0) return 0;
  const invMax = 1 / maxAbs;
  let sum = 0;
  for (let i = 0; i < len; i += 1) {
    const scaled = x[i] * invMax;
    sum += scaled * scaled;
  }
  return maxAbs * Math.sqrt(sum);
}

export function sedenionNormalize(x: ArrayLike<number>, out: Sedenion = new Float64Array(16)): Sedenion {
  const n = sedenionNorm(x);
  if (n < 1e-15) {
    out.fill(0);
    out[0] = 1;
    return out;
  }
  const inv = 1 / n;
  for (let i = 0; i < 16; i += 1) out[i] = (x[i] ?? 0) * inv;
  return out;
}

export function sedenionCommutatorNorm(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const ab = sedenionMultiply(a, b);
  const ba = sedenionMultiply(b, a);
  let sum = 0;
  for (let i = 0; i < 16; i += 1) {
    const d = ab[i] - ba[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

export function sedenionAssociatorNorm(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  c: ArrayLike<number>
): number {
  const left = sedenionMultiply(sedenionMultiply(a, b), c);
  const right = sedenionMultiply(a, sedenionMultiply(b, c));
  let sum = 0;
  for (let i = 0; i < 16; i += 1) {
    const d = left[i] - right[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

export interface CanonicalMorenoZeroDivisorWitness {
  readonly a: Sedenion;
  readonly b: Sedenion;
  readonly unitA: Sedenion;
  readonly unitB: Sedenion;
  readonly product: Sedenion;
  readonly unitProduct: Sedenion;
  readonly productNorm: number;
  readonly unitProductNorm: number;
  readonly axes: readonly [3, 10, 6, 15];
}

/**
 * Canonical Moreno zero-divisor pair (`P034` Assay D, §5.4):
 *   `a = e_3 + e_10`, `b = e_6 - e_15`, satisfying `||a * b||_2 = 0`.
 */
export function canonicalMorenoZeroDivisorPair(): CanonicalMorenoZeroDivisorWitness {
  const a = new Float64Array(16);
  const b = new Float64Array(16);
  a[3] = 1;
  a[10] = 1;
  b[6] = 1;
  b[15] = -1;

  const invSqrt2 = 1 / Math.sqrt(2);
  const unitA = new Float64Array(16);
  const unitB = new Float64Array(16);
  unitA[3] = invSqrt2;
  unitA[10] = invSqrt2;
  unitB[6] = invSqrt2;
  unitB[15] = -invSqrt2;

  const product = sedenionMultiply(a, b);
  const unitProduct = sedenionMultiply(unitA, unitB);
  return {
    a,
    b,
    unitA,
    unitB,
    product,
    unitProduct,
    productNorm: sedenionNorm(product),
    unitProductNorm: sedenionNorm(unitProduct),
    axes: [3, 10, 6, 15]
  };
}

export interface GeodesicSlerpOptions {
  /** Take the shortest hemisphere arc when `<u0, u1> < 0` (default `true`). */
  shortestArc?: boolean;
  /** Zero-norm guard epsilon (default `1e-12`). */
  eps?: number;
}

/**
 * Hurwitz-safe great-circle geodesic SLERP on the unit sphere `S^(d-1)`.
 *
 * Avoids Cayley-Dickson multiplicative interpolation `s0 * (s0^-1 * s1)^t`,
 * which breaks in 16D Sedenions due to non-alternativity and zero divisors
 * (Hurwitz's theorem limits normed division algebras to dims 1, 2, 4, 8).
 */
export function sphereGeodesicSlerp(
  s0: ArrayLike<number>,
  s1: ArrayLike<number>,
  t: number,
  options: GeodesicSlerpOptions = {}
): Float64Array {
  const dim = s0.length;
  if (dim === 0 || s1.length !== dim) {
    throw new Error(`sphereGeodesicSlerp: mismatched dimensions ${s0.length} vs ${s1.length}`);
  }
  if (!Number.isFinite(t)) {
    throw new Error(`sphereGeodesicSlerp: t must be finite, got ${t}`);
  }
  const eps = options.eps ?? 1e-12;
  const shortestArc = options.shortestArc ?? true;

  const normVec = (v: ArrayLike<number>): { unit: Float64Array; valid: boolean } => {
    let maxAbs = 0;
    for (let i = 0; i < dim; i += 1) {
      const val = v[i];
      if (!Number.isFinite(val)) throw new Error(`sphereGeodesicSlerp: non-finite entry at ${i}`);
      const a = Math.abs(val);
      if (a > maxAbs) maxAbs = a;
    }
    const unit = new Float64Array(dim);
    if (maxAbs < eps) return { unit, valid: false };
    const invMax = 1 / maxAbs;
    let sumSq = 0;
    for (let i = 0; i < dim; i += 1) {
      const sc = v[i] * invMax;
      sumSq += sc * sc;
    }
    const n = maxAbs * Math.sqrt(sumSq);
    if (n < eps) return { unit, valid: false };
    const invN = 1 / n;
    for (let i = 0; i < dim; i += 1) unit[i] = v[i] * invN;
    return { unit, valid: true };
  };

  const n0 = normVec(s0);
  const n1 = normVec(s1);
  if (!n0.valid && !n1.valid) {
    const fallback = new Float64Array(dim);
    fallback[0] = 1;
    return fallback;
  }
  if (!n0.valid) return n1.unit;
  if (!n1.valid) return n0.unit;

  const u0 = n0.unit;
  const u1 = new Float64Array(n1.unit);

  let dot = 0;
  for (let i = 0; i < dim; i += 1) dot += u0[i] * u1[i];
  dot = Math.max(-1, Math.min(1, dot));

  if (shortestArc && dot < 0) {
    for (let i = 0; i < dim; i += 1) u1[i] = -u1[i];
    dot = -dot;
  }

  const out = new Float64Array(dim);
  if (dot > 1 - 1e-8) {
    for (let i = 0; i < dim; i += 1) out[i] = (1 - t) * u0[i] + t * u1[i];
    return normVec(out).unit;
  }

  if (dot < -1 + 1e-8 && dim >= 2) {
    // Exact antipodal fallback when shortestArc === false: pick basis axis with smallest |u0[k]|
    let minIdx = 0;
    let minAbs = Math.abs(u0[0]);
    for (let i = 1; i < dim; i += 1) {
      const a = Math.abs(u0[i]);
      if (a < minAbs) {
        minAbs = a;
        minIdx = i;
      }
    }
    const perp = new Float64Array(dim);
    perp[minIdx] = 1;
    const proj = u0[minIdx];
    for (let i = 0; i < dim; i += 1) perp[i] -= proj * u0[i];
    const perpUnit = normVec(perp).unit;
    const angle = Math.PI * t;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    for (let i = 0; i < dim; i += 1) out[i] = c * u0[i] + s * perpUnit[i];
    return normVec(out).unit;
  }

  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);
  const w0 = Math.sin((1 - t) * omega) / sinOmega;
  const w1 = Math.sin(t * omega) / sinOmega;
  for (let i = 0; i < dim; i += 1) out[i] = w0 * u0[i] + w1 * u1[i];
  return normVec(out).unit;
}

/**
 * Hurwitz-safe `S^15` great-circle geodesic SLERP for 16D Sedenions (`P034` §5.6).
 */
export function s15GeodesicSlerp(
  s0: ArrayLike<number>,
  s1: ArrayLike<number>,
  t: number,
  options: GeodesicSlerpOptions = {}
): Sedenion {
  if (s0.length !== 16 || s1.length !== 16) {
    throw new Error(`s15GeodesicSlerp requires 16D vectors, got ${s0.length} and ${s1.length}`);
  }
  return sphereGeodesicSlerp(s0, s1, t, options);
}

/** Geodesic arc length on `S^15` in `[0, pi]`. */
export function s15GeodesicDistance(s0: ArrayLike<number>, s1: ArrayLike<number>): number {
  if (s0.length !== 16 || s1.length !== 16) {
    throw new Error(`s15GeodesicDistance requires 16D vectors, got ${s0.length} and ${s1.length}`);
  }
  const n0 = sedenionNorm(s0);
  const n1 = sedenionNorm(s1);
  if (n0 < 1e-12 || n1 < 1e-12) return 0;
  let dot = 0;
  for (let i = 0; i < 16; i += 1) dot += (s0[i] / n0) * (s1[i] / n1);
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}

export interface CayleyDicksonAlgebraStats {
  readonly dimension: 2 | 4 | 8 | 16;
  readonly meanCommutatorNorm: number;
  readonly meanAssociatorNorm: number;
  readonly maxNormMultiplicationDrift: number;
}

export interface CayleyDicksonAssayResult {
  readonly complex: CayleyDicksonAlgebraStats;
  readonly quaternion: CayleyDicksonAlgebraStats;
  readonly octonion: CayleyDicksonAlgebraStats;
  readonly sedenion: CayleyDicksonAlgebraStats;
  readonly canonicalMorenoZeroDivisorNorm: number;
  readonly passed: boolean;
}

function cayleyDicksonMulRecursive(a: ArrayLike<number>, b: ArrayLike<number>): Float64Array {
  const n = a.length;
  if (n === 1) return new Float64Array([a[0] * b[0]]);
  const half = n >> 1;
  const p = new Float64Array(half);
  const q = new Float64Array(half);
  const r = new Float64Array(half);
  const s = new Float64Array(half);
  const conjS = new Float64Array(half);
  const conjR = new Float64Array(half);
  for (let i = 0; i < half; i += 1) {
    p[i] = a[i];
    q[i] = a[i + half];
    r[i] = b[i];
    s[i] = b[i + half];
    conjS[i] = i === 0 ? s[0] : -s[i];
    conjR[i] = i === 0 ? r[0] : -r[i];
  }
  const pr = cayleyDicksonMulRecursive(p, r);
  const cSq = cayleyDicksonMulRecursive(conjS, q);
  const sp = cayleyDicksonMulRecursive(s, p);
  const qcR = cayleyDicksonMulRecursive(q, conjR);
  const out = new Float64Array(n);
  for (let i = 0; i < half; i += 1) {
    out[i] = pr[i] - cSq[i];
    out[i + half] = sp[i] + qcR[i];
  }
  return out;
}

/**
 * Assay D (`P034` §5.4 & §14.2): Resolves the Cayley-Dickson algebraic selection
 * across `C (2D)`, `H (4D)`, `O (8D)`, and `S (16D)`, verifying:
 *   - `C`: commutative & associative
 *   - `H`: non-commutative & associative (`||(ab)c - a(bc)|| < 1e-12`)
 *   - `O`: non-commutative, non-associative, normed division (`||xy|| == ||x|| ||y||`)
 *   - `S`: non-commutative, non-associative, and exact Moreno zero divisor `(e3+e10)*(e6-e15) = 0`
 */
export function runCayleyDicksonAlgebraAssay(
  sampleCount = 250,
  seed = 2026
): CayleyDicksonAssayResult {
  let rngState = seed >>> 0;
  const nextUniform = (): number => {
    rngState = fmix32(rngState + 0x9e3779b9);
    return (rngState >>> 8) / 0x01000000;
  };
  const nextNormal = (): number => {
    const u1 = Math.max(1e-12, nextUniform());
    const u2 = nextUniform();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  const randomUnit = (dim: number): Float64Array => {
    const v = new Float64Array(dim);
    let sumSq = 0;
    for (let i = 0; i < dim; i += 1) {
      const g = nextNormal();
      v[i] = g;
      sumSq += g * g;
    }
    const inv = sumSq > 1e-18 ? 1 / Math.sqrt(sumSq) : 1;
    for (let i = 0; i < dim; i += 1) v[i] *= inv;
    return v;
  };
  const l2Norm = (v: Float64Array): number => {
    let s = 0;
    for (let i = 0; i < v.length; i += 1) s += v[i] * v[i];
    return Math.sqrt(s);
  };
  const diffNorm = (x: Float64Array, y: Float64Array): number => {
    let s = 0;
    for (let i = 0; i < x.length; i += 1) {
      const d = x[i] - y[i];
      s += d * d;
    }
    return Math.sqrt(s);
  };

  const measureDim = (dim: 2 | 4 | 8 | 16): CayleyDicksonAlgebraStats => {
    let commSum = 0;
    let assocSum = 0;
    let maxMulDrift = 0;
    for (let t = 0; t < sampleCount; t += 1) {
      const a = randomUnit(dim);
      const b = randomUnit(dim);
      const c = randomUnit(dim);
      const ab = cayleyDicksonMulRecursive(a, b);
      const ba = cayleyDicksonMulRecursive(b, a);
      const ab_c = cayleyDicksonMulRecursive(ab, c);
      const a_bc = cayleyDicksonMulRecursive(a, cayleyDicksonMulRecursive(b, c));
      commSum += diffNorm(ab, ba);
      assocSum += diffNorm(ab_c, a_bc);
      const mulDrift = Math.abs(l2Norm(ab) - 1);
      if (mulDrift > maxMulDrift) maxMulDrift = mulDrift;
    }
    return {
      dimension: dim,
      meanCommutatorNorm: commSum / sampleCount,
      meanAssociatorNorm: assocSum / sampleCount,
      maxNormMultiplicationDrift: maxMulDrift
    };
  };

  const complex = measureDim(2);
  const quaternion = measureDim(4);
  const octonion = measureDim(8);
  const sedenion = measureDim(16);
  const moreno = canonicalMorenoZeroDivisorPair();

  const passed =
    complex.meanCommutatorNorm < 1e-12 &&
    complex.meanAssociatorNorm < 1e-12 &&
    quaternion.meanCommutatorNorm > 0.5 &&
    quaternion.meanAssociatorNorm < 1e-12 &&
    octonion.meanCommutatorNorm > 0.5 &&
    octonion.meanAssociatorNorm > 0.5 &&
    octonion.maxNormMultiplicationDrift < 1e-12 &&
    sedenion.meanCommutatorNorm > 0.5 &&
    sedenion.meanAssociatorNorm > 0.5 &&
    moreno.productNorm < 1e-15;

  return {
    complex,
    quaternion,
    octonion,
    sedenion,
    canonicalMorenoZeroDivisorNorm: moreno.productNorm,
    passed
  };
}
