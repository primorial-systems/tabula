/**
 * Non-blocking chunked JSON serializer for portable `BootstrapRecord` exports
 * (`model.json`, Phase 4A).
 *
 * Produces UTF-8 output byte-for-byte identical to `JSON.stringify(record)`
 * while streaming arrays and large nested maps in ~256 KB slices with
 * `setImmediate` yields between slices, eliminating the 144 MB single-string
 * V8 allocation and keeping HTTP event-loop lag under a few milliseconds.
 */
import { open } from 'node:fs/promises';
import type { BootstrapRecord } from '../teacher/bootstrap';

const FLUSH_CHAR_THRESHOLD = 262_144;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export async function writeBootstrapJsonChunked(
  targetPath: string,
  record: BootstrapRecord,
  itemsPerSlice = 400
): Promise<number> {
  const fh = await open(targetPath, 'w');
  let totalBytes = 0;
  let parts: string[] = [];
  let bufferedChars = 0;

  const push = (chunk: string): void => {
    parts.push(chunk);
    bufferedChars += chunk.length;
  };

  const flush = async (doYield: boolean): Promise<void> => {
    if (parts.length > 0) {
      const joined = parts.join('');
      parts = [];
      bufferedChars = 0;
      const buf = Buffer.from(joined, 'utf8');
      await fh.write(buf);
      totalBytes += buf.byteLength;
    }
    if (doYield) {
      await yieldToEventLoop();
    }
  };

  const writeValue = async (val: unknown, depth: number): Promise<void> => {
    if (Array.isArray(val)) {
      if (val.length <= itemsPerSlice) {
        push(JSON.stringify(val));
        if (bufferedChars >= FLUSH_CHAR_THRESHOLD) await flush(true);
        return;
      }
      push('[');
      for (let i = 0; i < val.length; i += 1) {
        if (i > 0) push(',');
        const elemJson = JSON.stringify(val[i]);
        push(elemJson ?? 'null');
        if ((i + 1) % itemsPerSlice === 0 || bufferedChars >= FLUSH_CHAR_THRESHOLD) {
          await flush(true);
        }
      }
      push(']');
      return;
    }

    if (depth < 2 && typeof val === 'object' && val !== null) {
      const obj = val as Record<string, unknown>;
      const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
      if (keys.length <= itemsPerSlice && depth === 2) {
        push(JSON.stringify(obj));
        if (bufferedChars >= FLUSH_CHAR_THRESHOLD) await flush(true);
        return;
      }
      push('{');
      for (let i = 0; i < keys.length; i += 1) {
        const k = keys[i];
        if (i > 0) push(',');
        push(`${JSON.stringify(k)}:`);
        await writeValue(obj[k], depth + 1);
        if ((i + 1) % itemsPerSlice === 0 || bufferedChars >= FLUSH_CHAR_THRESHOLD) {
          await flush(true);
        }
      }
      push('}');
      return;
    }

    push(JSON.stringify(val));
    if (bufferedChars >= FLUSH_CHAR_THRESHOLD) await flush(true);
  };

  try {
    await writeValue(record, 0);
    await flush(false);
    return totalBytes;
  } finally {
    await fh.close();
  }
}
