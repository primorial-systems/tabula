/**
 * @jest-environment node
 *
 * THE TRANSPORT-RETRY CONTRACT. The classroom feed showed
 * "exchange proposal failed: fetch failed" every cycle and nothing else —
 * undici's wrapper hid the socket reason and a single stale connection
 * killed the cycle. The provider now retries transport failures once and
 * reports the cause chain when they persist.
 */
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { describeFetchFailure, OpenAICompatProvider } from './chaperone';

const SETTINGS = { endpoint: 'http://127.0.0.1:9/v1', apiKey: '', model: 'test-model' };

function completion(content: string): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content } }] })
  } as unknown as Response;
}

function transportFailure(): TypeError {
  const cause = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
  return new TypeError('fetch failed', { cause });
}

describe('OpenAICompatProvider transport retry', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.useRealTimers();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('retries a fetch failed once and succeeds on the fresh connection', async () => {
    const fetchMock = jest
      .fn<() => Promise<Response>>()
      .mockRejectedValueOnce(transportFailure())
      .mockResolvedValueOnce(completion('hello'));
    global.fetch = fetchMock as unknown as typeof fetch;

    const provider = new OpenAICompatProvider(SETTINGS);
    const raw = await provider.completeRaw('say hello');

    expect(raw).toBe('hello');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports the full cause chain when the failure persists', async () => {
    const fetchMock = jest.fn<() => Promise<Response>>().mockRejectedValue(transportFailure());
    global.fetch = fetchMock as unknown as typeof fetch;

    const provider = new OpenAICompatProvider(SETTINGS);
    await expect(provider.completeRaw('say hello')).rejects.toThrow(/failed twice: fetch failed <- socket hang up \/ ECONNRESET/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never retries an HTTP error (the server may have done work)', async () => {
    const fetchMock = jest.fn<() => Promise<Response>>().mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'model crashed'
    } as unknown as Response);
    global.fetch = fetchMock as unknown as typeof fetch;

    const provider = new OpenAICompatProvider(SETTINGS);
    await expect(provider.completeRaw('say hello')).rejects.toThrow(/LLM endpoint returned 500/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never retries an abort', async () => {
    const abort = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    const fetchMock = jest.fn<() => Promise<Response>>().mockRejectedValue(abort);
    global.fetch = fetchMock as unknown as typeof fetch;

    const provider = new OpenAICompatProvider(SETTINGS);
    await expect(provider.completeRaw('say hello')).rejects.toThrow(/aborted due to timeout/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('describeFetchFailure includes nested causes', () => {
    const nested = new TypeError('fetch failed', {
      cause: Object.assign(new Error('connection refused'), { code: 'ECONNREFUSED' })
    });
    expect(describeFetchFailure(nested)).toBe('fetch failed <- connection refused / ECONNREFUSED');
  });
});
