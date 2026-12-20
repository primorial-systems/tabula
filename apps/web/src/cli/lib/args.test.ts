/**
 * @jest-environment node
 *
 * THE SHARED CLI PARSER CONTRACT — the flags that used to be parsed by 30
 * hand-rolled `argv[argv.indexOf(flag) + 1]` copies, whose absent-flag path
 * landed on argv[0] (the runner path) and produced NaN.
 */
import { describe, it, expect } from '@jest/globals';
import { argValue, hasFlag, numericArg, optionalArg, positionalArgs } from './args';

const argv = ['node', 'script.ts', '--words', '42', '--save', '--no-fuzz', 'question text'];

describe('shared CLI args', () => {
  it('argValue returns the token after the flag', () => {
    expect(argValue('--words', '0', argv)).toBe('42');
  });

  it('argValue falls back when the flag is absent OR followed by another flag', () => {
    expect(argValue('--missing', 'fallback', argv)).toBe('fallback');
    // The old pattern returned the NEXT FLAG as the value here.
    expect(argValue('--save', 'fallback', argv)).toBe('fallback');
  });

  it('optionalArg distinguishes absent (null) from valueless (empty string)', () => {
    expect(optionalArg('--missing', argv)).toBeNull();
    expect(optionalArg('--save', argv)).toBe('');
    expect(optionalArg('--words', argv)).toBe('42');
  });

  it('numericArg never yields NaN and validates loudly', () => {
    expect(numericArg('--words', 400, {}, argv)).toBe(42);
    expect(numericArg('--missing', 400, {}, argv)).toBe(400);
    expect(() => numericArg('--missing', Number.NaN, {}, argv)).toThrow(/finite number/);
  });

  it('numericArg clamps and floors when asked', () => {
    expect(numericArg('--words', 400, { min: 100 }, argv)).toBe(100);
    const fractional = ['node', 'script.ts', '--ratio', '2.9'];
    expect(numericArg('--ratio', 1, {}, fractional)).toBe(2);
    expect(numericArg('--ratio', 1, { integer: false }, fractional)).toBeCloseTo(2.9);
  });

  it('hasFlag sees boolean flags', () => {
    expect(hasFlag('--no-fuzz', argv)).toBe(true);
    expect(hasFlag('--fuzz', argv)).toBe(false);
  });

  it('positionalArgs skips flag values and flag tokens', () => {
    expect(positionalArgs(['--words', '--save'], argv)).toEqual(['question text']);
    // Without knowing --words takes a value, '42' would read as positional.
    expect(positionalArgs([], argv)).toEqual(['42', 'question text']);
  });
});
