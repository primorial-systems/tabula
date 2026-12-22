/**
 * Lossless & block-quantized binary codecs for SQLite persistence (Phase 4).
 *
 * SQLite (`node:sqlite` DatabaseSync) stores `Uint8Array` bindings with the
 * native `BLOB` storage class even inside columns originally declared `TEXT`
 * (SQLite Datatypes §3.1: BLOB values are never coerced by column affinity),
 * while returning legacy rows as `string`. Every decoder here transparently
 * accepts both `string` (legacy ASCII JSON) and `Uint8Array` (`TAB0` / `TAB1`
 * / `TAB2` / `TAB4` binary frames), enabling zero-downtime migration and
 * bit-exact parity (`firstDiff === null`) with `FilePersistenceStore`.
 *
 * Frame headers (4-byte magic):
 *   - `TAB0` (0x54 0x41 0x42 0x00): raw UTF-8 JSON (< 96 bytes, no zlib header)
 *   - `TAB1` (0x54 0x41 0x42 0x01): `deflateRawSync` level-1 UTF-8 JSON
 *   - `TAB2` (0x54 0x41 0x42 0x02): sparse IEEE-754 float64 amplitudes +
 *       deduplicated standard prime basis + exact int8 (`q8`) or float64 SMF
 *       + raw/deflated JSON metadata tail (100% lossless, ~10x smaller)
 *   - `TAB4` (0x54 0x41 0x42 0x04): optional block-32 `INT4` (`q4`) SMF sketch
 *       arm (4-bit signed nibbles + float32 per-32-dim scale) for storage vs.
 *       sibling-margin ablation benchmarking.
 */
import { promisify } from 'node:util';
import { deflateRaw, deflateRawSync, inflateRawSync } from 'node:zlib';

const deflateRawAsync = promisify(deflateRaw);
import { SedenionMemoryField, type SerializedTrace, type SerializedTraceData } from '@primorial/tabula-core';

const MAGIC_B0 = 0x54; // 'T'
const MAGIC_B1 = 0x41; // 'A'
const MAGIC_B2 = 0x42; // 'B'
const FRAME_RAW_JSON = 0x00;
const FRAME_DEFLATE_JSON = 0x01;
const FRAME_SPARSE_TRACE_LOSSLESS = 0x02;
const FRAME_LEAN_V2_TRACE = 0x03;
const FRAME_SPARSE_TRACE_Q4 = 0x04;

const DEFLATE_MIN_BYTES = 96;

// Flag bits in TAB2 / TAB3 / TAB4 uint16 header (bytes 4..5)
const FLAG_STD_BASIS = 1 << 0;
const FLAG_SMF_Q8_INT8 = 1 << 1;
const FLAG_HAS_PHASE_PRIMES = 1 << 2;
const FLAG_HAS_PHASES = 1 << 3;
const FLAG_HAS_STORED_SIM_TIME = 1 << 4;
const FLAG_HAS_PHASE_FREQS = 1 << 5;
const FLAG_HAS_BANK = 1 << 6;
const FLAG_HAS_SMF_ENCODING = 1 << 7;
const FLAG_HAS_SMF_MAX = 1 << 8;
const FLAG_HAS_UTILITY_EXTRA = 1 << 9;
const FLAG_CONSOLIDATED = 1 << 10;
const FLAG_TAIL_DEFLATED = 1 << 11;
const FLAG_HAS_OCTONION = 1 << 12;

export type TraceBinaryEncodingMode = 'lossless' | 'lean-v2' | 'q4';

/** First 512 primes, computed once so standard 64- or 256-prime bases take 0 bytes. */
const FIRST_512_PRIMES: readonly number[] = (() => {
  const primes: number[] = [];
  let candidate = 2;
  while (primes.length < 512) {
    let isPrime = true;
    for (let i = 0; i < primes.length; i += 1) {
      const p = primes[i];
      if (p * p > candidate) break;
      if (candidate % p === 0) {
        isPrime = false;
        break;
      }
    }
    if (isPrime) primes.push(candidate);
    candidate += candidate === 2 ? 1 : 2;
  }
  return primes;
})();

const KNOWN_TRACE_KEYS = new Set<string>([
  'id',
  'content',
  'smf',
  'primes',
  'amplitudes',
  'phasePrimes',
  'phases',
  'storedSimTime',
  'phaseFrequencies',
  'createdAt',
  'lastAccessAt',
  'accessCount',
  'strength',
  'importance',
  'consolidated',
  'smfEntropy',
  'metadata',
  'bank',
  'smfEncoding',
  'smfMax',
  'utilityExtra',
  'octonion'
]);

function isFiniteNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

function isStandardPrimePrefix(primes: readonly number[]): boolean {
  if (primes.length === 0 || primes.length > FIRST_512_PRIMES.length) return false;
  for (let i = 0; i < primes.length; i += 1) {
    if (primes[i] !== FIRST_512_PRIMES[i]) return false;
  }
  return true;
}

function isUint32List(arr: readonly number[]): boolean {
  for (let i = 0; i < arr.length; i += 1) {
    const v = arr[i];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 0xffff_ffff) return false;
  }
  return true;
}

function isFiniteFloatList(arr: readonly number[]): boolean {
  for (let i = 0; i < arr.length; i += 1) {
    if (!isFiniteNumber(arr[i])) return false;
  }
  return true;
}

function isInt8List(arr: readonly number[]): boolean {
  for (let i = 0; i < arr.length; i += 1) {
    const v = arr[i];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < -128 || v > 127) {
      return false;
    }
  }
  return true;
}

/** Encode any JSON-serializable record into a `TAB0` or `TAB1` binary BLOB. */
export function encodeJsonBlob(value: unknown): Uint8Array {
  const utf8 = Buffer.from(JSON.stringify(value), 'utf8');
  if (utf8.byteLength < DEFLATE_MIN_BYTES) {
    const out = new Uint8Array(4 + utf8.byteLength);
    out[0] = MAGIC_B0;
    out[1] = MAGIC_B1;
    out[2] = MAGIC_B2;
    out[3] = FRAME_RAW_JSON;
    out.set(utf8, 4);
    return out;
  }
  const deflated = deflateRawSync(utf8, { level: 1 });
  const out = new Uint8Array(4 + deflated.byteLength);
  out[0] = MAGIC_B0;
  out[1] = MAGIC_B1;
  out[2] = MAGIC_B2;
  out[3] = FRAME_DEFLATE_JSON;
  out.set(deflated, 4);
  return out;
}

/** Off-thread libuv worker-pool `TAB0`/`TAB1` encoder so 30+ MB relation arrays never block the HTTP event loop. */
export async function encodeJsonBlobAsync(value: unknown): Promise<Uint8Array> {
  const utf8 = Buffer.from(JSON.stringify(value), 'utf8');
  if (utf8.byteLength < DEFLATE_MIN_BYTES) {
    const out = new Uint8Array(4 + utf8.byteLength);
    out[0] = MAGIC_B0;
    out[1] = MAGIC_B1;
    out[2] = MAGIC_B2;
    out[3] = FRAME_RAW_JSON;
    out.set(utf8, 4);
    return out;
  }
  const deflated = await deflateRawAsync(utf8, { level: 1 });
  const out = new Uint8Array(4 + deflated.byteLength);
  out[0] = MAGIC_B0;
  out[1] = MAGIC_B1;
  out[2] = MAGIC_B2;
  out[3] = FRAME_DEFLATE_JSON;
  out.set(deflated, 4);
  return out;
}

/** Decode a legacy JSON `string` or a `TAB0` / `TAB1` `Uint8Array` BLOB. */
export function decodeJsonBlob<T>(raw: string | Uint8Array): T {
  if (typeof raw === 'string') {
    return JSON.parse(raw) as T;
  }
  if (
    raw.byteLength >= 4 &&
    raw[0] === MAGIC_B0 &&
    raw[1] === MAGIC_B1 &&
    raw[2] === MAGIC_B2
  ) {
    const kind = raw[3];
    const body = Buffer.from(raw.buffer, raw.byteOffset + 4, raw.byteLength - 4);
    if (kind === FRAME_RAW_JSON) {
      return JSON.parse(body.toString('utf8')) as T;
    }
    if (kind === FRAME_DEFLATE_JSON) {
      return JSON.parse(inflateRawSync(body).toString('utf8')) as T;
    }
  }
  // Unprefixed UTF-8 bytes fallback.
  return JSON.parse(Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString('utf8')) as T;
}

interface TraceTailEnvelope {
  i: string;
  c: string;
  m: Record<string, unknown>;
  b?: 'compact';
  e?: 'q8';
}

/**
 * Quantize a float SMF vector into block-32 signed INT4 (`[-7, 7]`), returning
 * per-block `Float32Array` scales and packed nibble bytes (`2` dims per byte).
 */
export function quantizeSmfBlock32Q4(values: readonly number[]): {
  scales: Float32Array;
  packed: Uint8Array;
} {
  const len = values.length;
  const numBlocks = Math.ceil(len / 32);
  const scales = new Float32Array(numBlocks);
  const packed = new Uint8Array(Math.ceil(len / 2));

  for (let b = 0; b < numBlocks; b += 1) {
    const start = b * 32;
    const end = Math.min(len, start + 32);
    let maxAbs = 0;
    for (let i = start; i < end; i += 1) {
      const a = Math.abs(values[i]);
      if (a > maxAbs) maxAbs = a;
    }
    const scale = maxAbs > 0 ? maxAbs / 7 : 0;
    scales[b] = scale;
    const inv = scale > 0 ? 1 / scale : 0;
    for (let i = start; i < end; i += 1) {
      const q = scale > 0 ? Math.max(-7, Math.min(7, Math.round(values[i] * inv))) : 0;
      const nibble = (q + 8) & 0x0f;
      const byteIdx = i >> 1;
      if ((i & 1) === 0) {
        packed[byteIdx] = (packed[byteIdx] & 0xf0) | nibble;
      } else {
        packed[byteIdx] = (packed[byteIdx] & 0x0f) | (nibble << 4);
      }
    }
  }
  return { scales, packed };
}

/** Dequantize block-32 signed INT4 nibbles back to float numbers. */
export function dequantizeSmfBlock32Q4(
  scales: Float32Array,
  packed: Uint8Array,
  smfLen: number
): number[] {
  const out = new Array<number>(smfLen);
  for (let i = 0; i < smfLen; i += 1) {
    const scale = scales[i >> 5] ?? 0;
    const byteVal = packed[i >> 1] ?? 0;
    const nibble = (i & 1) === 0 ? byteVal & 0x0f : (byteVal >> 4) & 0x0f;
    const q = nibble - 8;
    out[i] = q * scale;
  }
  return out;
}

/**
 * Encode a `SerializedTrace` into a compact `TAB2` (lossless) or `TAB4` (`q4`)
 * binary BLOB. Any non-standard fixture shape falls back automatically to
 * lossless `TAB1` (`encodeJsonBlob`) so arbitrary test objects round-trip with
 * zero structural drift.
 */
export function encodeTraceBlob(
  inputTrace: SerializedTrace,
  mode: TraceBinaryEncodingMode = 'lossless'
): Uint8Array {
  const trace = inputTrace as SerializedTraceData;
  const keys = Object.keys(trace);
  for (let i = 0; i < keys.length; i += 1) {
    if (!KNOWN_TRACE_KEYS.has(keys[i])) {
      return encodeJsonBlob(trace);
    }
  }

  if (
    typeof trace.id !== 'string' ||
    typeof trace.content !== 'string' ||
    !Array.isArray(trace.primes) ||
    !Array.isArray(trace.amplitudes) ||
    !Array.isArray(trace.smf) ||
    trace.primes.length > 65535 ||
    trace.amplitudes.length > 65535 ||
    trace.smf.length > 65535 ||
    typeof trace.consolidated !== 'boolean' ||
    typeof trace.metadata !== 'object' ||
    trace.metadata === null ||
    Array.isArray(trace.metadata) ||
    !isFiniteNumber(trace.createdAt) ||
    !isFiniteNumber(trace.lastAccessAt) ||
    !isFiniteNumber(trace.accessCount) ||
    !isFiniteNumber(trace.strength) ||
    !isFiniteNumber(trace.importance) ||
    !isFiniteNumber(trace.smfEntropy) ||
    !isUint32List(trace.primes) ||
    !isFiniteFloatList(trace.amplitudes) ||
    !isFiniteFloatList(trace.smf)
  ) {
    return encodeJsonBlob(trace);
  }

  const hasPhasePrimes = trace.phasePrimes !== undefined;
  const hasPhases = trace.phases !== undefined;
  const hasStoredSimTime = trace.storedSimTime !== undefined;
  const hasPhaseFreqs = trace.phaseFrequencies !== undefined;
  const hasBank = trace.bank !== undefined;
  const hasSmfEncoding = trace.smfEncoding !== undefined;
  const hasSmfMax = trace.smfMax !== undefined;
  const hasUtilityExtra = trace.utilityExtra !== undefined;

  if (hasPhasePrimes && (!Array.isArray(trace.phasePrimes) || trace.phasePrimes.length > 65535 || !isUint32List(trace.phasePrimes))) {
    return encodeJsonBlob(trace);
  }
  if (hasPhases && (!Array.isArray(trace.phases) || trace.phases.length > 65535 || !isFiniteFloatList(trace.phases))) {
    return encodeJsonBlob(trace);
  }
  if (hasPhaseFreqs && (!Array.isArray(trace.phaseFrequencies) || trace.phaseFrequencies.length > 65535 || !isFiniteFloatList(trace.phaseFrequencies))) {
    return encodeJsonBlob(trace);
  }
  if (hasStoredSimTime && !isFiniteNumber(trace.storedSimTime)) return encodeJsonBlob(trace);
  if (hasSmfMax && !isFiniteNumber(trace.smfMax)) return encodeJsonBlob(trace);
  if (hasUtilityExtra && !isFiniteNumber(trace.utilityExtra)) return encodeJsonBlob(trace);
  const hasOctonion = trace.octonion !== undefined;
  if (
    hasOctonion &&
    (!Array.isArray(trace.octonion) || trace.octonion.length !== 8 || !isFiniteFloatList(trace.octonion))
  ) {
    return encodeJsonBlob(trace);
  }

  // Phase 10A: Lean v2 binary codec (`TAB3`) — strips unused 112-dim random
  // sketch tail down to 16-D functional SMF (`16 B q8` + `float32` scale),
  // stores sparse active amplitudes in `float32` (`6 B` per non-zero prime),
  // and optionally packs the 8D unit Octonion (`32 B` `float32`).
  if (mode === 'lean-v2') {
    const stdBasisV2 = isStandardPrimePrefix(trace.primes);
    const nzIdx: number[] = [];
    for (let i = 0; i < trace.amplitudes.length; i += 1) {
      if (trace.amplitudes[i] !== 0) nzIdx.push(i);
    }
    const floatSmf =
      trace.smfEncoding === 'q8'
        ? SedenionMemoryField.fromCompact(trace.smf, trace.smfMax ?? 0)
        : trace.smf;
    const smfActiveLen = Math.min(16, floatSmf.length);
    let maxAbs16 = 0;
    for (let i = 0; i < smfActiveLen; i += 1) {
      const a = Math.abs(floatSmf[i]);
      if (a > maxAbs16) maxAbs16 = a;
    }
    const invScale16 = maxAbs16 > 0 ? 127 / maxAbs16 : 0;

    const tailObjV2: TraceTailEnvelope = {
      i: trace.id,
      c: trace.content,
      m: trace.metadata,
      ...(hasBank ? { b: trace.bank } : {})
    };
    const tailUtf8V2 = Buffer.from(JSON.stringify(tailObjV2), 'utf8');
    const tailDeflatedV2 = tailUtf8V2.byteLength >= DEFLATE_MIN_BYTES;
    const tailBytesV2 = tailDeflatedV2 ? deflateRawSync(tailUtf8V2, { level: 1 }) : tailUtf8V2;

    let flagsV2 = 0;
    if (stdBasisV2) flagsV2 |= FLAG_STD_BASIS;
    if (hasUtilityExtra) flagsV2 |= FLAG_HAS_UTILITY_EXTRA;
    if (trace.consolidated) flagsV2 |= FLAG_CONSOLIDATED;
    if (tailDeflatedV2) flagsV2 |= FLAG_TAIL_DEFLATED;
    if (hasBank) flagsV2 |= FLAG_HAS_BANK;
    if (hasOctonion) flagsV2 |= FLAG_HAS_OCTONION;

    const totalV2 =
      14 + // header (magic4 + flags2 + primes2 + amps2 + nz2 + origSmfLen2)
      16 + // createdAt(f64) + lastAccessAt(f64)
      16 + // accessCount(u32) + strength(f32) + importance(f32) + smfEntropy(f32)
      (hasUtilityExtra ? 4 : 0) +
      (stdBasisV2 ? 0 : trace.primes.length * 4) +
      nzIdx.length * 6 + // uint16 idx + float32 amp
      (4 + smfActiveLen) + // float32 scale + up to 16 int8 components
      (hasOctonion ? 32 : 0) + // 8 x float32
      tailBytesV2.byteLength;

    const bufV2 = new ArrayBuffer(totalV2);
    const u8V2 = new Uint8Array(bufV2);
    const viewV2 = new DataView(bufV2);
    u8V2[0] = MAGIC_B0;
    u8V2[1] = MAGIC_B1;
    u8V2[2] = MAGIC_B2;
    u8V2[3] = FRAME_LEAN_V2_TRACE;
    viewV2.setUint16(4, flagsV2, true);
    viewV2.setUint16(6, trace.primes.length, true);
    viewV2.setUint16(8, trace.amplitudes.length, true);
    viewV2.setUint16(10, nzIdx.length, true);
    viewV2.setUint16(12, trace.smf.length, true);

    let off = 14;
    viewV2.setFloat64(off, trace.createdAt, true);
    off += 8;
    viewV2.setFloat64(off, trace.lastAccessAt, true);
    off += 8;
    viewV2.setUint32(off, Math.max(0, Math.trunc(trace.accessCount)), true);
    off += 4;
    viewV2.setFloat32(off, trace.strength, true);
    off += 4;
    viewV2.setFloat32(off, trace.importance, true);
    off += 4;
    viewV2.setFloat32(off, trace.smfEntropy, true);
    off += 4;
    if (hasUtilityExtra) {
      viewV2.setFloat32(off, trace.utilityExtra!, true);
      off += 4;
    }
    if (!stdBasisV2) {
      for (let i = 0; i < trace.primes.length; i += 1) {
        viewV2.setUint32(off, trace.primes[i], true);
        off += 4;
      }
    }
    for (let i = 0; i < nzIdx.length; i += 1) {
      const idx = nzIdx[i];
      viewV2.setUint16(off, idx, true);
      viewV2.setFloat32(off + 2, trace.amplitudes[idx], true);
      off += 6;
    }
    viewV2.setFloat32(off, maxAbs16, true);
    off += 4;
    for (let i = 0; i < smfActiveLen; i += 1) {
      const q = maxAbs16 > 0 ? Math.max(-127, Math.min(127, Math.round(floatSmf[i] * invScale16))) : 0;
      viewV2.setInt8(off, q);
      off += 1;
    }
    if (hasOctonion) {
      for (let i = 0; i < 8; i += 1) {
        viewV2.setFloat32(off, trace.octonion![i], true);
        off += 4;
      }
    }
    u8V2.set(tailBytesV2, off);
    return u8V2;
  }

  const stdBasis = isStandardPrimePrefix(trace.primes);
  const useQ4 = mode === 'q4' && trace.smf.length > 0;
  const smfIsQ8Int8 = !useQ4 && trace.smfEncoding === 'q8' && isInt8List(trace.smf);

  const nonZeroIndices: number[] = [];
  for (let i = 0; i < trace.amplitudes.length; i += 1) {
    if (trace.amplitudes[i] !== 0) nonZeroIndices.push(i);
  }

  const tailObj: TraceTailEnvelope = {
    i: trace.id,
    c: trace.content,
    m: trace.metadata
  };
  if (hasBank) tailObj.b = trace.bank;
  if (!useQ4 && hasSmfEncoding) tailObj.e = trace.smfEncoding;

  const tailUtf8 = Buffer.from(JSON.stringify(tailObj), 'utf8');
  const tailDeflated = tailUtf8.byteLength >= DEFLATE_MIN_BYTES;
  const tailBytes = tailDeflated ? deflateRawSync(tailUtf8, { level: 1 }) : tailUtf8;

  let flags = 0;
  if (stdBasis) flags |= FLAG_STD_BASIS;
  if (smfIsQ8Int8) flags |= FLAG_SMF_Q8_INT8;
  if (hasPhasePrimes) flags |= FLAG_HAS_PHASE_PRIMES;
  if (hasPhases) flags |= FLAG_HAS_PHASES;
  if (hasStoredSimTime) flags |= FLAG_HAS_STORED_SIM_TIME;
  if (hasPhaseFreqs) flags |= FLAG_HAS_PHASE_FREQS;
  if (hasBank) flags |= FLAG_HAS_BANK;
  if (!useQ4 && hasSmfEncoding) flags |= FLAG_HAS_SMF_ENCODING;
  if (!useQ4 && hasSmfMax) flags |= FLAG_HAS_SMF_MAX;
  if (hasUtilityExtra) flags |= FLAG_HAS_UTILITY_EXTRA;
  if (trace.consolidated) flags |= FLAG_CONSOLIDATED;
  if (tailDeflated) flags |= FLAG_TAIL_DEFLATED;
  if (hasOctonion) flags |= FLAG_HAS_OCTONION;

  const scalarCount =
    6 +
    (hasStoredSimTime ? 1 : 0) +
    (!useQ4 && hasSmfMax ? 1 : 0) +
    (hasUtilityExtra ? 1 : 0);

  let q4Payload: { scales: Float32Array; packed: Uint8Array } | null = null;
  if (useQ4) {
    const floatSmf =
      trace.smfEncoding === 'q8'
        ? SedenionMemoryField.fromCompact(trace.smf, trace.smfMax ?? 0)
        : trace.smf;
    q4Payload = quantizeSmfBlock32Q4(floatSmf);
  }

  const smfByteLen = useQ4
    ? q4Payload!.scales.byteLength + q4Payload!.packed.byteLength
    : smfIsQ8Int8
      ? trace.smf.length
      : trace.smf.length * 8;

  const primesByteLen = stdBasis ? 0 : trace.primes.length * 4;
  const sparseAmpByteLen = nonZeroIndices.length * 10;
  const phasePrimesByteLen = hasPhasePrimes ? 2 + trace.phasePrimes!.length * 4 : 0;
  const phasesByteLen = hasPhases ? 2 + trace.phases!.length * 8 : 0;
  const phaseFreqsByteLen = hasPhaseFreqs ? 2 + trace.phaseFrequencies!.length * 8 : 0;

  const totalBytes =
    14 +
    scalarCount * 8 +
    primesByteLen +
    sparseAmpByteLen +
    smfByteLen +
    phasePrimesByteLen +
    phasesByteLen +
    phaseFreqsByteLen +
    (hasOctonion ? 32 : 0) +
    tailBytes.byteLength;

  const buf = new ArrayBuffer(totalBytes);
  const u8 = new Uint8Array(buf);
  const view = new DataView(buf);

  u8[0] = MAGIC_B0;
  u8[1] = MAGIC_B1;
  u8[2] = MAGIC_B2;
  u8[3] = useQ4 ? FRAME_SPARSE_TRACE_Q4 : FRAME_SPARSE_TRACE_LOSSLESS;
  view.setUint16(4, flags, true);
  view.setUint16(6, trace.primes.length, true);
  view.setUint16(8, trace.amplitudes.length, true);
  view.setUint16(10, nonZeroIndices.length, true);
  view.setUint16(12, trace.smf.length, true);

  let offset = 14;
  const writeF64 = (val: number): void => {
    view.setFloat64(offset, val === 0 ? 0 : val, true);
    offset += 8;
  };
  writeF64(trace.createdAt);
  writeF64(trace.lastAccessAt);
  writeF64(trace.accessCount);
  writeF64(trace.strength);
  writeF64(trace.importance);
  writeF64(trace.smfEntropy);
  if (hasStoredSimTime) writeF64(trace.storedSimTime!);
  if (!useQ4 && hasSmfMax) writeF64(trace.smfMax!);
  if (hasUtilityExtra) writeF64(trace.utilityExtra!);

  if (!stdBasis) {
    for (let i = 0; i < trace.primes.length; i += 1) {
      view.setUint32(offset, trace.primes[i], true);
      offset += 4;
    }
  }

  for (let i = 0; i < nonZeroIndices.length; i += 1) {
    const idx = nonZeroIndices[i];
    const amp = trace.amplitudes[idx];
    view.setUint16(offset, idx, true);
    view.setFloat64(offset + 2, amp === 0 ? 0 : amp, true);
    offset += 10;
  }

  if (useQ4) {
    const scales = q4Payload!.scales;
    for (let i = 0; i < scales.length; i += 1) {
      view.setFloat32(offset, scales[i], true);
      offset += 4;
    }
    u8.set(q4Payload!.packed, offset);
    offset += q4Payload!.packed.byteLength;
  } else if (smfIsQ8Int8) {
    for (let i = 0; i < trace.smf.length; i += 1) {
      const q = trace.smf[i];
      view.setInt8(offset, q === 0 ? 0 : q);
      offset += 1;
    }
  } else {
    for (let i = 0; i < trace.smf.length; i += 1) {
      const v = trace.smf[i];
      view.setFloat64(offset, v === 0 ? 0 : v, true);
      offset += 8;
    }
  }

  if (hasPhasePrimes) {
    const arr = trace.phasePrimes!;
    view.setUint16(offset, arr.length, true);
    offset += 2;
    for (let i = 0; i < arr.length; i += 1) {
      view.setUint32(offset, arr[i], true);
      offset += 4;
    }
  }

  if (hasPhases) {
    const arr = trace.phases!;
    view.setUint16(offset, arr.length, true);
    offset += 2;
    for (let i = 0; i < arr.length; i += 1) {
      const v = arr[i];
      view.setFloat64(offset, v === 0 ? 0 : v, true);
      offset += 8;
    }
  }

  if (hasPhaseFreqs) {
    const arr = trace.phaseFrequencies!;
    view.setUint16(offset, arr.length, true);
    offset += 2;
    for (let i = 0; i < arr.length; i += 1) {
      const v = arr[i];
      view.setFloat64(offset, v === 0 ? 0 : v, true);
      offset += 8;
    }
  }

  if (hasOctonion) {
    for (let i = 0; i < 8; i += 1) {
      view.setFloat32(offset, trace.octonion![i], true);
      offset += 4;
    }
  }

  u8.set(tailBytes, offset);
  return u8;
}

/**
 * Decode a legacy JSON `string` or a `TAB0`/`TAB1`/`TAB2`/`TAB4` `Uint8Array`
 * BLOB back into a `SerializedTrace`. Optional keys absent at encode time are
 * omitted on the decoded object so `Object.keys` matches `JSON.parse` output.
 */
export function decodeTraceBlob(raw: string | Uint8Array): SerializedTrace {
  if (typeof raw === 'string') {
    return JSON.parse(raw) as SerializedTrace;
  }
  if (
    raw.byteLength < 14 ||
    raw[0] !== MAGIC_B0 ||
    raw[1] !== MAGIC_B1 ||
    raw[2] !== MAGIC_B2 ||
    (raw[3] !== FRAME_SPARSE_TRACE_LOSSLESS &&
      raw[3] !== FRAME_SPARSE_TRACE_Q4 &&
      raw[3] !== FRAME_LEAN_V2_TRACE)
  ) {
    return decodeJsonBlob<SerializedTrace>(raw);
  }

  if (raw[3] === FRAME_LEAN_V2_TRACE) {
    const viewV2 = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const flagsV2 = viewV2.getUint16(4, true);
    const primeCountV2 = viewV2.getUint16(6, true);
    const ampCountV2 = viewV2.getUint16(8, true);
    const nzCountV2 = viewV2.getUint16(10, true);
    const origSmfLen = viewV2.getUint16(12, true);
    let off = 14;
    const createdAt = viewV2.getFloat64(off, true);
    off += 8;
    const lastAccessAt = viewV2.getFloat64(off, true);
    off += 8;
    const accessCount = viewV2.getUint32(off, true);
    off += 4;
    const strength = viewV2.getFloat32(off, true);
    off += 4;
    const importance = viewV2.getFloat32(off, true);
    off += 4;
    const smfEntropy = viewV2.getFloat32(off, true);
    off += 4;
    const utilityExtra = (flagsV2 & FLAG_HAS_UTILITY_EXTRA) !== 0 ? viewV2.getFloat32(off, true) : undefined;
    if (utilityExtra !== undefined) off += 4;

    let primes: number[];
    if ((flagsV2 & FLAG_STD_BASIS) !== 0) {
      primes = FIRST_512_PRIMES.slice(0, primeCountV2);
    } else {
      primes = new Array<number>(primeCountV2);
      for (let i = 0; i < primeCountV2; i += 1) {
        primes[i] = viewV2.getUint32(off, true);
        off += 4;
      }
    }
    const amplitudes = new Array<number>(ampCountV2).fill(0);
    for (let i = 0; i < nzCountV2; i += 1) {
      const idx = viewV2.getUint16(off, true);
      const val = viewV2.getFloat32(off + 2, true);
      off += 6;
      if (idx < ampCountV2) amplitudes[idx] = val;
    }
    const maxAbs16 = viewV2.getFloat32(off, true);
    off += 4;
    const smfActiveLen = Math.min(16, origSmfLen);
    const smf = new Array<number>(origSmfLen).fill(0);
    for (let i = 0; i < smfActiveLen; i += 1) {
      const q = viewV2.getInt8(off);
      off += 1;
      smf[i] = maxAbs16 > 0 ? (q / 127) * maxAbs16 : 0;
    }
    let octonion: number[] | undefined;
    if ((flagsV2 & FLAG_HAS_OCTONION) !== 0) {
      octonion = new Array<number>(8);
      for (let i = 0; i < 8; i += 1) {
        octonion[i] = viewV2.getFloat32(off, true);
        off += 4;
      }
    }
    const tailBufV2 = Buffer.from(raw.buffer, raw.byteOffset + off, raw.byteLength - off);
    const tailJsonV2 =
      (flagsV2 & FLAG_TAIL_DEFLATED) !== 0
        ? inflateRawSync(tailBufV2).toString('utf8')
        : tailBufV2.toString('utf8');
    const tailV2 = JSON.parse(tailJsonV2) as TraceTailEnvelope;
    const outV2: SerializedTraceData = {
      id: tailV2.i,
      content: tailV2.c,
      smf,
      primes,
      amplitudes,
      createdAt,
      lastAccessAt,
      accessCount,
      strength,
      importance,
      consolidated: (flagsV2 & FLAG_CONSOLIDATED) !== 0,
      smfEntropy,
      metadata: tailV2.m,
      ...((flagsV2 & FLAG_HAS_BANK) !== 0 && tailV2.b !== undefined ? { bank: tailV2.b } : {}),
      ...(utilityExtra !== undefined ? { utilityExtra } : {}),
      ...(octonion !== undefined ? { octonion } : {})
    };
    return outV2 as SerializedTrace;
  }

  const isQ4 = raw[3] === FRAME_SPARSE_TRACE_Q4;
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const flags = view.getUint16(4, true);
  const primeCount = view.getUint16(6, true);
  const ampCount = view.getUint16(8, true);
  const nonZeroAmpCount = view.getUint16(10, true);
  const smfLen = view.getUint16(12, true);

  let offset = 14;
  const readF64 = (): number => {
    const val = view.getFloat64(offset, true);
    offset += 8;
    return val;
  };

  const createdAt = readF64();
  const lastAccessAt = readF64();
  const accessCount = readF64();
  const strength = readF64();
  const importance = readF64();
  const smfEntropy = readF64();
  const storedSimTime = (flags & FLAG_HAS_STORED_SIM_TIME) !== 0 ? readF64() : undefined;
  const smfMax = !isQ4 && (flags & FLAG_HAS_SMF_MAX) !== 0 ? readF64() : undefined;
  const utilityExtra = (flags & FLAG_HAS_UTILITY_EXTRA) !== 0 ? readF64() : undefined;

  let primes: number[];
  if ((flags & FLAG_STD_BASIS) !== 0) {
    primes = FIRST_512_PRIMES.slice(0, primeCount);
  } else {
    primes = new Array<number>(primeCount);
    for (let i = 0; i < primeCount; i += 1) {
      primes[i] = view.getUint32(offset, true);
      offset += 4;
    }
  }

  const amplitudes = new Array<number>(ampCount).fill(0);
  for (let i = 0; i < nonZeroAmpCount; i += 1) {
    const idx = view.getUint16(offset, true);
    const val = view.getFloat64(offset + 2, true);
    offset += 10;
    if (idx < ampCount) amplitudes[idx] = val;
  }

  let smf: number[];
  if (isQ4) {
    const numBlocks = Math.ceil(smfLen / 32);
    const scales = new Float32Array(numBlocks);
    for (let i = 0; i < numBlocks; i += 1) {
      scales[i] = view.getFloat32(offset, true);
      offset += 4;
    }
    const packedLen = Math.ceil(smfLen / 2);
    const packed = new Uint8Array(raw.buffer, raw.byteOffset + offset, packedLen);
    offset += packedLen;
    smf = dequantizeSmfBlock32Q4(scales, packed, smfLen);
  } else if ((flags & FLAG_SMF_Q8_INT8) !== 0) {
    smf = new Array<number>(smfLen);
    for (let i = 0; i < smfLen; i += 1) {
      smf[i] = view.getInt8(offset);
      offset += 1;
    }
  } else {
    smf = new Array<number>(smfLen);
    for (let i = 0; i < smfLen; i += 1) {
      smf[i] = view.getFloat64(offset, true);
      offset += 8;
    }
  }

  let phasePrimes: number[] | undefined;
  if ((flags & FLAG_HAS_PHASE_PRIMES) !== 0) {
    const len = view.getUint16(offset, true);
    offset += 2;
    phasePrimes = new Array<number>(len);
    for (let i = 0; i < len; i += 1) {
      phasePrimes[i] = view.getUint32(offset, true);
      offset += 4;
    }
  }

  let phases: number[] | undefined;
  if ((flags & FLAG_HAS_PHASES) !== 0) {
    const len = view.getUint16(offset, true);
    offset += 2;
    phases = new Array<number>(len);
    for (let i = 0; i < len; i += 1) {
      phases[i] = view.getFloat64(offset, true);
      offset += 8;
    }
  }

  let phaseFrequencies: number[] | undefined;
  if ((flags & FLAG_HAS_PHASE_FREQS) !== 0) {
    const len = view.getUint16(offset, true);
    offset += 2;
    phaseFrequencies = new Array<number>(len);
    for (let i = 0; i < len; i += 1) {
      phaseFrequencies[i] = view.getFloat64(offset, true);
      offset += 8;
    }
  }

  let octonion: number[] | undefined;
  if ((flags & FLAG_HAS_OCTONION) !== 0) {
    octonion = new Array<number>(8);
    for (let i = 0; i < 8; i += 1) {
      octonion[i] = view.getFloat32(offset, true);
      offset += 4;
    }
  }

  const tailBuf = Buffer.from(raw.buffer, raw.byteOffset + offset, raw.byteLength - offset);
  const tailJson =
    (flags & FLAG_TAIL_DEFLATED) !== 0
      ? inflateRawSync(tailBuf).toString('utf8')
      : tailBuf.toString('utf8');
  const tail = JSON.parse(tailJson) as TraceTailEnvelope;

  const out: SerializedTraceData = {
    id: tail.i,
    content: tail.c,
    smf,
    primes,
    amplitudes,
    ...(phasePrimes !== undefined ? { phasePrimes } : {}),
    ...(phases !== undefined ? { phases } : {}),
    ...(storedSimTime !== undefined ? { storedSimTime } : {}),
    ...(phaseFrequencies !== undefined ? { phaseFrequencies } : {}),
    createdAt,
    lastAccessAt,
    accessCount,
    strength,
    importance,
    consolidated: (flags & FLAG_CONSOLIDATED) !== 0,
    smfEntropy,
    metadata: tail.m,
    ...((flags & FLAG_HAS_BANK) !== 0 && tail.b !== undefined ? { bank: tail.b } : {}),
    ...(!isQ4 && (flags & FLAG_HAS_SMF_ENCODING) !== 0 && tail.e !== undefined ? { smfEncoding: tail.e } : {}),
    ...(smfMax !== undefined ? { smfMax } : {}),
    ...(utilityExtra !== undefined ? { utilityExtra } : {}),
    ...(octonion !== undefined ? { octonion } : {})
  };
  return out as SerializedTrace;
}
