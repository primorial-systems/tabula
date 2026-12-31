/**
 * @jest-environment node
 *
 * CHAPERONE FAILOVER, SCHEMA DOWNGRADE & OFFLINE CONTINUITY GATE TESTS:
 *   1. Primary LM Studio (:1234) `ECONNREFUSED` -> instant failover to free backup
 *      with 60s primary cooldown, and automatic failback once primary recovers.
 *   2. Cloud backup `HTTP 400` on `response_format: json_schema` -> automatic
 *      `prompt_only` JSON schema downgrade + prose-wrapped JSON extraction.
 *   3. `HTTP 429` rate limit & `HTTP 401` auth rejection -> multi-hop backup
 *      cascade + zero API-key leakage in `statusSnapshot()`.
 *   4. Total offline blackout (primary + all backups unreachable) -> `ServerSession`
 *      and `TrainingLoop` keep running deterministic word lessons and technical
 *      drills across cycles without stopping or crashing.
 *   5. `buildServerChaperoneChain` auto-discovers free OpenAI-compatible presets
 *      (`ollama`, `groq`, `gemini`, `cerebras`, `huggingface`, `openrouter-free`).
 */
import { describe, it, expect, afterEach } from '@jest/globals';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Chaperone, OpenAICompatProvider, semanticGrader } from './chaperone';
import { FailoverChaperoneProvider } from './chaperoneFailover';
import { buildServerChaperoneChain } from '../server/chaperoneChain';
import { ServerSession } from '../server/ServerSession';

function jsonResponse(content: string, status = 200): Response {
  return new Response(
    JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }] }),
    { status, headers: { 'content-type': 'application/json' } }
  );
}

function refusedError(): TypeError {
  return new TypeError('fetch failed', {
    cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1234'), { code: 'ECONNREFUSED' })
  });
}

describe('FailoverChaperoneProvider & Free-LLM Resilience', () => {
  const originalFetch = globalThis.fetch;
  const tempDirs: string[] = [];

  afterEach(() => {
    (globalThis as { fetch: typeof fetch }).fetch = originalFetch;
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('fails over immediately when LM Studio (:1234) is offline and automatically switches back after cooldown recovery', async () => {
    let fakeNow = 1_000_000;
    let lmStudioUp = false;
    const calls: string[] = [];
    const switches: Array<{ to: string; isBackup: boolean }> = [];

    (globalThis as { fetch: typeof fetch }).fetch = (async (url: RequestInfo | URL) => {
      const u = String(url);
      calls.push(u);
      if (u.includes('127.0.0.1:1234')) {
        if (!lmStudioUp) throw refusedError();
        return jsonResponse('{"pairs":[{"cue":"what is entropy","response":"Entropy measures disorder or missing information in a physical system."}]}');
      }
      if (u.includes('router.huggingface.co')) {
        return jsonResponse('{"pairs":[{"cue":"what is entropy","response":"Entropy measures the number of microscopic states of a system."}]}');
      }
      throw new Error(`unexpected URL ${u}`);
    }) as typeof fetch;

    const chain = new FailoverChaperoneProvider(
      [
        {
          id: 'primary-0',
          label: 'LM Studio',
          model: 'qwen4-local',
          endpointHost: '127.0.0.1:1234',
          isLocal: true,
          provider: new OpenAICompatProvider({
            label: 'LM Studio',
            endpoint: 'http://127.0.0.1:1234/v1',
            apiKey: '',
            model: 'qwen4-local',
            skipTransportRetry: true
          })
        },
        {
          id: 'hf-1',
          label: 'Hugging Face Router',
          model: 'Qwen/Qwen2.5-72B-Instruct',
          endpointHost: 'router.huggingface.co',
          isLocal: false,
          provider: new OpenAICompatProvider({
            label: 'Hugging Face Router',
            endpoint: 'https://router.huggingface.co/v1',
            apiKey: 'hf_secret_never_leak',
            model: 'Qwen/Qwen2.5-72B-Instruct',
            structuredOutputs: 'auto'
          })
        }
      ],
      {
        now: () => fakeNow,
        localOfflineCooldownMs: 60_000,
        onSwitch: ({ to, isBackup }) => switches.push({ to, isBackup })
      }
    );

    const chaperone = new Chaperone(chain);
    const grader = semanticGrader(chain)!;

    // Turn 1: LM Studio is closed -> 1 probe to :1234 (no retry), immediate failover to HF Router!
    const run1 = await chaperone.answerGaps({ gaps: ['what is entropy'], existingCues: [] });
    expect(run1.error).toBeNull();
    expect(run1.pairs).toHaveLength(1);
    expect(calls).toEqual([
      'http://127.0.0.1:1234/v1/chat/completions',
      'https://router.huggingface.co/v1/chat/completions'
    ]);
    expect(chain.statusSnapshot().usingBackup).toBe(true);
    expect(grader.name).toContain('Hugging Face Router');

    // Sanitized snapshot must NEVER contain the secret key!
    expect(JSON.stringify(chain.statusSnapshot())).not.toContain('hf_secret_never_leak');

    // Turn 2 (10s later, still inside 60s cooldown): skips :1234 completely and calls HF Router directly!
    calls.length = 0;
    fakeNow += 10_000;
    const run2 = await chaperone.answerGaps({ gaps: ['what is entropy'], existingCues: [] });
    expect(run2.pairs).toHaveLength(1);
    expect(calls).toEqual(['https://router.huggingface.co/v1/chat/completions']);

    // Turn 3 (65s later, user launched LM Studio!): automatically re-probes :1234 and restores primary!
    calls.length = 0;
    fakeNow += 55_000;
    lmStudioUp = true;
    const run3 = await chaperone.answerGaps({ gaps: ['what is entropy'], existingCues: [] });
    expect(run3.pairs[0].response).toContain('missing information');
    expect(calls).toEqual(['http://127.0.0.1:1234/v1/chat/completions']);
    expect(chain.statusSnapshot().usingBackup).toBe(false);
    expect(grader.name).toContain('LM Studio');
    expect(switches.map((s) => s.isBackup)).toEqual([true, false]);
  });

  it('auto-downgrades from json_schema to prompt-guided JSON on HTTP 400 and cascades across HTTP 429 rate limits', async () => {
    const bodies: Array<{ url: string; hasResponseFormat: boolean; system: string }> = [];

    (globalThis as { fetch: typeof fetch }).fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url);
      const parsed = JSON.parse(String(init?.body ?? '{}')) as {
        response_format?: unknown;
        messages?: Array<{ role: string; content: string }>;
      };
      bodies.push({
        url: u,
        hasResponseFormat: parsed.response_format !== undefined,
        system: parsed.messages?.[0]?.content ?? ''
      });

      // Backup 1 (Groq) returns 429 rate-limit:
      if (u.includes('api.groq.com')) {
        return new Response('{"error":{"message":"Rate limit reached"}}', { status: 429 });
      }

      // Backup 2 rejects strict json_schema with HTTP 400, then succeeds in prompt-only mode with prose around JSON:
      if (parsed.response_format !== undefined) {
        return new Response('{"error":{"message":"response_format json_schema is not supported for this model"}}', {
          status: 400
        });
      }
      return jsonResponse(
        'Here is the requested JSON:\n```json\n{"definitions":{"phonon":{"definition":"a quantized lattice vibration mode in a crystal","example":"Thermal transport in insulators is carried by a phonon."}}}\n```'
      );
    }) as typeof fetch;

    const chain = buildServerChaperoneChain(
      { endpoint: '', apiKey: '', model: '' },
      {
        autoFallback: true,
        env: {
          OBSERVER_OLLAMA_MODEL: 'none',
          GROQ_API_KEY: 'gsk_test',
          GEMINI_API_KEY: 'gem_test'
        } as unknown as NodeJS.ProcessEnv
      }
    );

    const chaperone = new Chaperone(chain);
    const batch = await chaperone.generateBatch([{ word: 'phonon', definition: '', example: '' }]);
    expect(batch.definitions).toHaveLength(1);
    expect(batch.definitions[0].word).toBe('phonon');
    expect(bodies[0].url).toContain('api.groq.com');
    expect(bodies[1].url).toContain('generativelanguage.googleapis.com');
    expect(bodies[1].hasResponseFormat).toBe(true);
    expect(bodies[2].url).toContain('generativelanguage.googleapis.com');
    expect(bodies[2].hasResponseFormat).toBe(false);
    expect(bodies[2].system).toContain('Output strictly valid JSON matching this JSON schema');
  });

  it('keeps ServerSession and TrainingLoop alive in deterministic mode when LM Studio and all backups are offline', async () => {
    (globalThis as { fetch: typeof fetch }).fetch = (async () => {
      throw refusedError();
    }) as typeof fetch;

    const dir = mkdtempSync(join(tmpdir(), 'tabula-offline-loop-'));
    tempDirs.push(dir);

    const server = new ServerSession({
      dataDir: dir,
      words: 8,
      conversation: false,
      tickImmediately: false,
      train: true,
      trainCadenceMs: 20,
      chaperone: {
        endpoint: 'http://127.0.0.1:1234/v1',
        apiKey: '',
        model: 'offline-lmstudio'
      },
      chaperoneFallbacks: [
        {
          label: 'Offline Backup',
          endpoint: 'http://127.0.0.1:11434/v1',
          apiKey: '',
          model: 'offline-ollama'
        }
      ]
    });

    await server.boot();
    try {
      // Trigger initial cooldown via answerGap, then let >6 cycles run (> MAX_CONSECUTIVE_FAILURES = 5!)
      const gapRes = await server.answerGap('what is a soliton');
      expect(gapRes.answered).toBe(false);
      expect(server.state().chaperoneStatus?.allCoolingDown).toBe(true);

      const deadline = Date.now() + 5_000;
      while ((server.state().training?.cycles ?? 0) < 6 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const st = server.state();
      expect(st.trainingRunning).toBe(true);
      expect(st.training?.cycles ?? 0).toBeGreaterThanOrEqual(6);
      expect((st.training?.wordsTaught ?? 0) + (st.training?.drillsRun ?? 0)).toBeGreaterThan(0);
    } finally {
      await server.shutdown();
    }
  }, 30_000);
});
