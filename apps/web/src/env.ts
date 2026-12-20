/**
 * .env loading — ONE implementation for the server and the CLI scripts.
 *
 * Real environment values win over the file (an exported OBSERVER_PORT is
 * not clobbered by .env), and a missing or unreadable file is a convenience
 * failure, never a crash.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function loadEnvFile(path: string = resolve(process.cwd(), '.env')): void {
  if (!existsSync(path)) return;
  try {
    for (const rawLine of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.length === 0 || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      const value = line.slice(eq + 1).trim();
      if (key.length > 0 && process.env[key] === undefined) process.env[key] = value;
    }
  } catch {
    // A broken .env is a convenience failure, never a boot failure.
  }
}
