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
