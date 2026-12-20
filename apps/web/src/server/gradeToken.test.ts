/**
 * THE GRADE-TOKEN CONTRACT. Reinforcement is attributed to the provenance
 * the server composed from; the token is one-shot and bounded so a caller
 * cannot replay it or invent ids. Complements the HTTP route, which accepts
 * nothing else.
 *
 * @jest-environment node
 */
import { describe, it, expect } from '@jest/globals';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ServerSession } from './ServerSession';

function server(): { session: ServerSession; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'tabula-grade-token-'));
  const session = new ServerSession({ dataDir: dir, words: 0, conversation: false, tickImmediately: false, train: false });
  return { session, dir };
}

describe('grade tokens', () => {
  it('registers provenance and consumes the token exactly once', () => {
    const { session, dir } = server();
    const provenance = { traceIds: ['trace-1'], edges: [], templateIds: ['fixed:is-a'] };
    const token = session.registerComposedProvenance(provenance);

    expect(session.takeComposedProvenance(token)).toBe(provenance);
    // One use only: a replayed grade request must not reinforce twice.
    expect(session.takeComposedProvenance(token)).toBeNull();
    rmSync(dir, { recursive: true, force: true });
  });

  it('returns null for unknown tokens', () => {
    const { session, dir } = server();
    expect(session.takeComposedProvenance('not-a-token')).toBeNull();
    rmSync(dir, { recursive: true, force: true });
  });

  it('issues distinct tokens for distinct compositions', () => {
    const { session, dir } = server();
    const a = session.registerComposedProvenance({ traceIds: ['a'], edges: [], templateIds: [] });
    const b = session.registerComposedProvenance({ traceIds: ['b'], edges: [], templateIds: [] });
    expect(a).not.toBe(b);
    expect(session.takeComposedProvenance(a)?.traceIds).toEqual(['a']);
    expect(session.takeComposedProvenance(b)?.traceIds).toEqual(['b']);
    rmSync(dir, { recursive: true, force: true });
  });
});
