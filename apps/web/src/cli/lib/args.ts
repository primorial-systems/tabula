/**
 * Shared CLI argument parsing — ONE implementation for the bench scripts.
 *
 * The hand-rolled `argv[argv.indexOf(flag) + 1]` pattern fails exactly when
 * the flag is absent: indexOf returns −1, +1 lands on argv[0] (the runner
 * path) and the value becomes NaN, which then flows into deck slicing and
 * probe counts as silent nonsense.
 */

export interface NumericArgOptions {
  min?: number;
  max?: number;
  /** Default true: flags name counts. */
  integer?: boolean;
}

/** The value after `--name`, or the fallback when the flag is absent. */
export function argValue(name: string, fallback: string, argv: readonly string[] = process.argv): string {
  const value = optionalArg(name, argv);
  return value === null || value === '' ? fallback : value;
}

/** The value after `--name`, or null when the flag is absent. A flag
 *  followed by another flag reads as '' (present, valueless). */
export function optionalArg(name: string, argv: readonly string[] = process.argv): string | null {
  const index = argv.indexOf(name);
  if (index === -1) return null;
  const value = argv[index + 1];
  return value === undefined || value.startsWith('--') ? '' : value;
}

/** Non-flag arguments, skipping the values of flags known to take one. */
export function positionalArgs(flagsWithValue: readonly string[], argv: readonly string[] = process.argv): string[] {
  const withValue = new Set(flagsWithValue);
  const out: string[] = [];
  for (let i = 2; i < argv.length; i += 1) {
    const token = argv[i];
    if (withValue.has(token)) {
      i += 1;
      continue;
    }
    if (token.startsWith('-')) continue;
    out.push(token);
  }
  return out;
}

/** A finite numeric flag, validated and clamped — never NaN. */
export function numericArg(
  name: string,
  fallback: number,
  options: NumericArgOptions = {},
  argv: readonly string[] = process.argv
): number {
  const raw = argValue(name, String(fallback), argv);
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`${name} must be a finite number, got "${raw}"`);
  }
  let value = options.integer === false ? parsed : Math.floor(parsed);
  if (options.min !== undefined) value = Math.max(options.min, value);
  if (options.max !== undefined) value = Math.min(options.max, value);
  return value;
}

/** Whether a boolean flag is present. */
export function hasFlag(name: string, argv: readonly string[] = process.argv): boolean {
  return argv.includes(name);
}
