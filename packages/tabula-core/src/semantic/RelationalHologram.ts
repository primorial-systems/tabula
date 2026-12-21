/**
 * RelationalHologram — VSA/HRR binding for typed relations (the P1 substrate).
 *
 * The symbolic relation graph answers only what was explicitly extracted or
 * authored. This module binds role–filler pairs into distributed vectors
 * (FHRR — the frequency-domain form of Plate's HRR): a word's whole
 * relational content becomes ONE complex vector
 *
 *     H(robin) = IS_A ⊛ bird + HAS_PART ⊛ wings + CAPABLE_OF ⊛ fly
 *
 * so queries become unbind + cleanup, chains become repeated unbind, and a
 * graph-silent question degrades to a SCORED guess instead of a hard ASK.
 *
 * Why this is FHRR: each symbol is a fixed unit-modulus complex vector over
 * K slots (v[k] = e^{iθ_k} with deterministic seeded phases). Unit modulus
 * makes unbinding exact-inverse (multiply by the conjugate) — element-wise
 * complex multiplication in the coefficient domain is exactly circular
 * convolution of the corresponding grid signals, so the "convolution
 * binding" claim holds by construction. `bundle` is coefficient-wise
 * summation, the same superposition semantics as the observer's field.
 *
 * Crosstalk: unbinding a bundled trace returns the desired filler plus
 * ~√(pairs)/√K of interference, so the correct object's cleanup cosine is
 * ≈ 1/√(pairs) while unrelated objects sit near √(pairs)/√K — a clean
 * separation the caller gates with a threshold. K is the fidelity knob.
 *
 * This module is pure math with no dependency on the ESM library; it does
 * not replace HolographicMemory (the observer's prime-grid field) — it is a
 * separate, cheap, relational-only association store.
 */

// ─══════════════════════════════════════════════════════════════════════════
// DETERMINISTIC PRNG + HASH
// ─══════════════════════════════════════════════════════════════════════════

/** The core's ONE seeded PRNG (see SketchProjection) — re-exported here so
 *  this module's public surface is unchanged. */
import { mulberry32 } from './SketchProjection';
export { mulberry32 };

/** FNV-1a 32-bit over code points — seeds each symbol's phases. */
export function fnv1a(word: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < word.length; i += 1) {
    hash ^= word.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// ─══════════════════════════════════════════════════════════════════════════
// TYPES
// ─══════════════════════════════════════════════════════════════════════════

export interface RelationalHologramOptions {
  /** Complex slot count (default 128). More slots = lower crosstalk. */
  slots?: number;
  /** Determinism seed mixed into every symbol's phases (default 0x5eed). */
  seed?: number;
  /**
   * Phase 11C (`SurfaceOS` Tier-1 Port): Storage quantization mode.
   *   - `'fp64'` (default): uncompressed interleaved `Float64Array` (`16 B/slot`).
   *   - `'so2-int4'`: `SO(2)` plane-isotropic block-16 rotary gauge + packed
   *     signed `INT4` I/Q nibbles (`1 B/slot` + `Float32` block scales, `>12x`
   *     shrink) queried via capacity-matched `alpha* = 1/3` 2-slice `Delta-Sigma`
   *     `INT4` runtime unbinding (`0` gauge FLOPs, `<0.5%` top-1 drift).
   */
  quantization?: 'fp64' | 'so2-int4';
}

/** One role–filler edge contributing to a subject's trace. */
export interface RoleFillerPair {
  predicate: string;
  object: string;
}

/** A cleanup candidate: the bound filler and its cosine score. */
export interface HologramCandidate {
  object: string;
  score: number;
}

const DEFAULT_SLOTS = 128;
const DEFAULT_SEED = 0x5eed;

// ─══════════════════════════════════════════════════════════════════════════
// VECTOR OPS (interleaved re/im Float64Array)
// ─══════════════════════════════════════════════════════════════════════════

interface PackedSo2Int4Trace {
  /** Per-16-slot isotropic `SO(2)` plane amplitude scales (`ceil(slots / 16)` float32s). */
  scales: Float32Array;
  /** `1 byte` per complex slot: low nibble = `re + 8`, high nibble = `im + 8` (`q in [-7, 7]`). */
  iqNibbles: Uint8Array;
}

export class RelationalHologram {
  private readonly slots: number;
  private readonly seed: number;
  private readonly quantization: 'fp64' | 'so2-int4';
  private readonly symbols = new Map<string, Float64Array>();
  private readonly traces = new Map<string, Float64Array>();
  private readonly packedTraces = new Map<string, PackedSo2Int4Trace>();
  private readonly objects = new Set<string>();

  constructor(options: RelationalHologramOptions = {}) {
    this.slots = Math.max(16, Math.floor(options.slots ?? DEFAULT_SLOTS));
    this.seed = options.seed ?? DEFAULT_SEED;
    this.quantization = options.quantization ?? 'fp64';
  }

  /** The complex slot count (2× this = the vector length). */
  get slotCount(): number {
    return this.slots;
  }

  /** The number of subjects with stored traces. */
  get traceCount(): number {
    return this.quantization === 'so2-int4' ? this.packedTraces.size : this.traces.size;
  }

  /** Total resident bytes used by stored subject traces (for compression gates). */
  traceMemoryBytes(): number {
    if (this.quantization === 'so2-int4') {
      let bytes = 0;
      for (const p of this.packedTraces.values()) {
        bytes += p.scales.byteLength + p.iqNibbles.byteLength;
      }
      return bytes;
    }
    return this.traces.size * this.slots * 16;
  }

  /** The number of distinct candidate objects in the cleanup set. */
  get objectCount(): number {
    return this.objects.size;
  }

  /**
   * The unit complex vector for a symbol, cached and deterministic. Every
   * symbol (word or role) gets its own pseudo-random unit-modulus phases, so
   * no symbol is ever a scalar multiple of another.
   */
  vector(symbol: string): Float64Array {
    let vector = this.symbols.get(symbol);
    if (vector === undefined) {
      vector = new Float64Array(2 * this.slots);
      const rng = mulberry32((fnv1a(symbol) ^ this.seed) >>> 0);
      for (let k = 0; k < this.slots; k += 1) {
        const theta = rng() * 2 * Math.PI;
        vector[2 * k] = Math.cos(theta);
        vector[2 * k + 1] = Math.sin(theta);
      }
      this.symbols.set(symbol, vector);
    }
    return vector;
  }

  /** bind(a, b): element-wise complex multiply (circular convolution). */
  static bind(a: Float64Array, b: Float64Array): Float64Array {
    const n = Math.min(a.length, b.length);
    const out = new Float64Array(n);
    for (let k = 0; k < n; k += 2) {
      out[k] = a[k] * b[k] - a[k + 1] * b[k + 1];
      out[k + 1] = a[k] * b[k + 1] + a[k + 1] * b[k];
    }
    return out;
  }

  /** unbind(h, role): multiply by the conjugate of role (exact inverse). */
  static unbind(h: Float64Array, role: Float64Array): Float64Array {
    const n = Math.min(h.length, role.length);
    const out = new Float64Array(n);
    for (let k = 0; k < n; k += 2) {
      out[k] = h[k] * role[k] + h[k + 1] * role[k + 1];
      out[k + 1] = h[k + 1] * role[k] - h[k] * role[k + 1];
    }
    return out;
  }

  /** bundle(...): coefficient-wise sum (superposition). */
  static bundle(vectors: readonly Float64Array[]): Float64Array {
    const out = new Float64Array(vectors[0]?.length ?? 0);
    for (const vector of vectors) {
      for (let k = 0; k < out.length; k += 1) out[k] += vector[k];
    }
    return out;
  }

  /**
   * Cosine of complex vectors: the real part of the normalized Hermitian
   * inner product, in [-1, 1]. A zero vector scores 0 (never NaN).
   */
  static cosine(a: Float64Array, b: Float64Array): number {
    const n = Math.min(a.length, b.length);
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let k = 0; k < n; k += 2) {
      dot += a[k] * b[k] + a[k + 1] * b[k + 1];
      normA += a[k] * a[k] + a[k + 1] * a[k + 1];
      normB += b[k] * b[k] + b[k + 1] * b[k + 1];
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  // ── Trace population ─────────────────────────────────────────────────────

  /**
   * Set a subject's bundled trace: H(subject) = Σ bind(role, object) over its
   * edges. Empty pairs remove the subject. The trace is a VIEW of the caller's
   * relation set — rebuilt, never persisted.
   */
  private static packSo2Int4(trace: Float64Array, slots: number): PackedSo2Int4Trace {
    const blocks = Math.ceil(slots / 16);
    const scales = new Float32Array(blocks);
    const iqNibbles = new Uint8Array(slots);
    for (let b = 0; b < blocks; b += 1) {
      const start = b * 16;
      const end = Math.min(slots, start + 16);
      // Isotropic SO(2) rotary gauge: shared scalar scale across (Re, Im) per 16-slot block
      // commutes identically with complex phasor unbinding `exp(-i * theta_role)`.
      let maxComp = 0;
      for (let k = start; k < end; k += 1) {
        const re = Math.abs(trace[2 * k]);
        const im = Math.abs(trace[2 * k + 1]);
        if (re > maxComp) maxComp = re;
        if (im > maxComp) maxComp = im;
      }
      const scale = maxComp > 0 ? maxComp / 7 : 0;
      scales[b] = scale;
      const inv = scale > 0 ? 1 / scale : 0;
      for (let k = start; k < end; k += 1) {
        const qRe = scale > 0 ? Math.max(-7, Math.min(7, Math.round(trace[2 * k] * inv))) : 0;
        const qIm = scale > 0 ? Math.max(-7, Math.min(7, Math.round(trace[2 * k + 1] * inv))) : 0;
        iqNibbles[k] = ((qRe + 8) & 0x0f) | (((qIm + 8) & 0x0f) << 4);
      }
    }
    return { scales, iqNibbles };
  }

  /**
   * Capacity-matched asymmetric `MX-W4A4` (`alpha* = 1/3`): 2-slice `Delta-Sigma`
   * `INT4` runtime query vector (`q^(0) + q^(1)`, effective dynamic resolution 225)
   * unbound against the 1-slice static `SO(2)`-gauged `INT4` trace.
   */
  private unbindPackedDeltaSigma(packed: PackedSo2Int4Trace, role: Float64Array): Float64Array {
    const out = new Float64Array(2 * this.slots);
    const s0 = 1 / 7;
    const s1 = s0 / 15;
    for (let k = 0; k < this.slots; k += 1) {
      const scale = packed.scales[k >> 4] ?? 0;
      if (scale === 0) continue;
      const byteVal = packed.iqNibbles[k];
      const hRe = ((byteVal & 0x0f) - 8) * scale;
      const hIm = (((byteVal >> 4) & 0x0f) - 8) * scale;

      // 2-slice Delta-Sigma INT4 quantization of unit-phasor `role`
      const rRe = role[2 * k];
      const rIm = role[2 * k + 1];
      const q0Re = Math.max(-7, Math.min(7, Math.round(rRe / s0))) * s0;
      const q0Im = Math.max(-7, Math.min(7, Math.round(rIm / s0))) * s0;
      const q1Re = Math.max(-7, Math.min(7, Math.round((rRe - q0Re) / s1))) * s1;
      const q1Im = Math.max(-7, Math.min(7, Math.round((rIm - q0Im) / s1))) * s1;
      const effRe = q0Re + q1Re;
      const effIm = q0Im + q1Im;

      out[2 * k] = hRe * effRe + hIm * effIm;
      out[2 * k + 1] = hIm * effRe - hRe * effIm;
    }
    return out;
  }

  setTrace(subject: string, pairs: readonly RoleFillerPair[]): void {
    if (pairs.length === 0) {
      this.traces.delete(subject);
      this.packedTraces.delete(subject);
      return;
    }
    const components = pairs.map((pair) => RelationalHologram.bind(this.vector(pair.predicate), this.vector(pair.object)));
    const bundled = RelationalHologram.bundle(components);
    if (this.quantization === 'so2-int4') {
      this.packedTraces.set(subject, RelationalHologram.packSo2Int4(bundled, this.slots));
    } else {
      this.traces.set(subject, bundled);
    }
    for (const pair of pairs) this.objects.add(pair.object);
  }

  /** Drop every trace and the cleanup set (rebuild on relation change). */
  clear(): void {
    this.traces.clear();
    this.packedTraces.clear();
    this.objects.clear();
  }

  // ── Queries ──────────────────────────────────────────────────────────────

  /**
   * Unbind H(subject) by a role and rank the known objects by cosine.
   * Returns the top-K above the cleanup floor. An empty result is the honest
   * "the subject holds nothing under this role".
   */
  candidates(subject: string, predicate: string, topK = 3, floor = 0): HologramCandidate[] {
    let query: Float64Array;
    if (this.quantization === 'so2-int4') {
      const packed = this.packedTraces.get(subject);
      if (packed === undefined) return [];
      query = this.unbindPackedDeltaSigma(packed, this.vector(predicate));
    } else {
      const trace = this.traces.get(subject);
      if (trace === undefined) return [];
      query = RelationalHologram.unbind(trace, this.vector(predicate));
    }
    const scored: HologramCandidate[] = [];
    for (const object of this.objects) {
      const score = RelationalHologram.cosine(query, this.vector(object));
      if (score >= floor) scored.push({ object, score });
    }
    scored.sort((a, b) => b.score - a.score || a.object.localeCompare(b.object));
    return scored.slice(0, topK);
  }

  /**
   * The cleanup score of one specific object under (subject, predicate) — the
   * closed-form check ("is a robin a bird?"). 0 when the subject has no trace.
   */
  scoreOf(subject: string, predicate: string, object: string): number {
    let query: Float64Array;
    if (this.quantization === 'so2-int4') {
      const packed = this.packedTraces.get(subject);
      if (packed === undefined) return 0;
      query = this.unbindPackedDeltaSigma(packed, this.vector(predicate));
    } else {
      const trace = this.traces.get(subject);
      if (trace === undefined) return 0;
      query = RelationalHologram.unbind(trace, this.vector(predicate));
    }
    return RelationalHologram.cosine(query, this.vector(object));
  }
}

function wrapPhasePi(delta: number): number {
  let d = delta % (2 * Math.PI);
  if (d <= -Math.PI) d += 2 * Math.PI;
  else if (d > Math.PI) d -= 2 * Math.PI;
  return d;
}

/**
 * Phase 11C (`SurfaceOS` Tier-1 Port — `PlaquetteVortexRegister2D`):
 * Blind `2 x 2` continuous-phase plaquette winding number detector over a
 * `width x height` wrapped phase sheet (`phases[y * width + x] in [-pi, pi]`).
 *
 * Returns integer topological charges `w_{x,y} in {-1, 0, +1}` of length
 * `(width - 1) * (height - 1)`, preserving exact discrete vortices with a
 * 100% plateau up to `~36%` phase noise without reading ground-truth coordinates.
 */
export function plaquettePhaseWinding2D(
  phases: ArrayLike<number>,
  width: number,
  height: number
): Int8Array {
  if (width < 2 || height < 2 || phases.length < width * height) {
    return new Int8Array(0);
  }
  const out = new Int8Array((width - 1) * (height - 1));
  const invTwoPi = 1 / (2 * Math.PI);
  for (let y = 0; y < height - 1; y += 1) {
    for (let x = 0; x < width - 1; x += 1) {
      const p00 = phases[y * width + x];
      const p10 = phases[y * width + (x + 1)];
      const p11 = phases[(y + 1) * width + (x + 1)];
      const p01 = phases[(y + 1) * width + x];
      const loop =
        wrapPhasePi(p10 - p00) +
        wrapPhasePi(p11 - p10) +
        wrapPhasePi(p01 - p11) +
        wrapPhasePi(p00 - p01);
      out[y * (width - 1) + x] = Math.round(loop * invTwoPi);
    }
  }
  return out;
}
