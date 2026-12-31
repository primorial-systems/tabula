/**
 * MULTI-PROVIDER CIRCUIT-BREAKER & FAILOVER CHAPERONE (`FailoverChaperoneProvider`).
 *
 * Wraps an ordered priority chain of `ChaperoneProvider` backends (e.g. primary
 * local LM Studio -> local Ollama -> free cloud OpenAI-compatible services such
 * as Hugging Face Inference Router, Google Gemini Free Tier, Groq, Cerebras, or
 * OpenRouter `:free`) behind a single `ChaperoneProvider` interface:
 *
 *   1. **Zero-Stall Circuit Breakers:** When a local server (`127.0.0.1:1234` or
 *      `127.0.0.1:11434`) refuses connection (`ECONNREFUSED`), its circuit opens
 *      for `localOfflineCooldownMs` (`60s` default) and the request immediately
 *      fails over to the next healthy backup in `< 10 ms`. Once the cooldown
 *      elapses, the primary is automatically re-probed on the next turn so
 *      starting LM Studio restores primary local inference without restarting
 *      Tabula.
 *   2. **Rate-Limit (`429`) & Auth (`401/402/403`) Isolation:** Free cloud tiers
 *      that hit `429 Too Many Requests` enter exponential backoff (`60s..480s`)
 *      and roll smoothly to the next backup provider; invalid/expired keys cool
 *      down for `15 min`.
 *   3. **Dynamic Grader Identity (`get name()`):** Always exposes the `name` of
 *      whichever provider slot most recently answered (or is next eligible), so
 *      Tabula's `checkGrader` trust ledger audits each backup LLM honestly under
 *      its own identity.
 *   4. **Sanitized Status Snapshot:** Exposes live health, cooldown timers, and
 *      failover counts for `/api/state` and the web UI with zero API keys ever
 *      retained in the snapshot.
 */

import type { ChaperoneProvider } from './chaperone';

export interface ChaperoneSlotSpec {
  id: string;
  label: string;
  model: string;
  endpointHost: string;
  isLocal: boolean;
  provider: ChaperoneProvider;
}

export type ProviderHealthStatus = 'untested' | 'healthy' | 'cooldown';

export interface ChaperoneSlotSnapshot {
  id: string;
  label: string;
  model: string;
  endpointHost: string;
  isLocal: boolean;
  status: ProviderHealthStatus;
  cooldownRemainingMs: number;
  successes: number;
  failures: number;
  lastError: string | null;
}

export interface ChaperoneChainSnapshot {
  configured: boolean;
  activeProviderId: string | null;
  activeProviderLabel: string | null;
  usingBackup: boolean;
  usingRemoteBackup: boolean;
  allCoolingDown: boolean;
  failovers: number;
  providers: ChaperoneSlotSnapshot[];
}

export interface FailoverChaperoneOptions {
  /** Cooldown when a local loopback server (`127.0.0.1` / `localhost`) refuses connection (default 60_000 ms). */
  localOfflineCooldownMs?: number;
  /** Base cooldown on HTTP 429 rate-limit responses (default 60_000 ms, exponential up to 8x). */
  rateLimitCooldownMs?: number;
  /** Cooldown on HTTP 401/402/403 auth or quota rejections (default 900_000 ms = 15 min). */
  authCooldownMs?: number;
  /** Cooldown on transient 5xx / timeout errors (default 30_000 ms). */
  transientCooldownMs?: number;
  /** Clock hook for deterministic unit tests. */
  now?: () => number;
  /** Optional callback fired whenever active provider switches (e.g. primary -> backup or backup -> primary). */
  onSwitch?: (info: { from: string | null; to: string; reason: string; isBackup: boolean }) => void;
}

interface SlotRuntime {
  spec: ChaperoneSlotSpec;
  status: ProviderHealthStatus;
  cooldownUntil: number;
  consecutiveFailures: number;
  successes: number;
  failures: number;
  lastError: string | null;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted === true) return true;
  if (error instanceof Error && error.name === 'AbortError') {
    if (/aborted due to timeout/i.test(error.message)) return false;
    return true;
  }
  return false;
}

function classifyCooldownMs(
  errorMessage: string,
  isLocal: boolean,
  consecutiveFailures: number,
  opts: Required<Pick<FailoverChaperoneOptions, 'localOfflineCooldownMs' | 'rateLimitCooldownMs' | 'authCooldownMs' | 'transientCooldownMs'>>
): number {
  if (/returned\s+(?:401|402|403)\b/i.test(errorMessage) || /\b(?:invalid_api_key|unauthorized|insufficient_quota)\b/i.test(errorMessage)) {
    return opts.authCooldownMs;
  }
  if (/returned\s+429\b/i.test(errorMessage) || /\brate[\s_-]*limit/i.test(errorMessage)) {
    const mult = 2 ** Math.min(Math.max(0, consecutiveFailures - 1), 3);
    return opts.rateLimitCooldownMs * mult;
  }
  if (isLocal && /\b(?:ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|fetch failed)\b/i.test(errorMessage)) {
    return opts.localOfflineCooldownMs;
  }
  return opts.transientCooldownMs;
}

function summarizeProviderError(raw: string): string {
  if (/ECONNREFUSED/i.test(raw)) return 'offline (connection refused)';
  if (/returned\s+429\b/i.test(raw)) return 'rate-limited (HTTP 429)';
  if (/returned\s+401\b/i.test(raw)) return 'unauthorized (HTTP 401)';
  if (/returned\s+402\b/i.test(raw)) return 'credits/quota exhausted (HTTP 402)';
  if (/returned\s+403\b/i.test(raw)) return 'forbidden (HTTP 403)';
  if (/returned\s+404\b/i.test(raw)) return 'model/endpoint not found (HTTP 404)';
  if (/aborted due to timeout|TimeoutError/i.test(raw)) return 'timed out';
  return raw.length > 140 ? `${raw.slice(0, 137)}...` : raw;
}

export class FailoverChaperoneProvider implements ChaperoneProvider {
  private readonly slots: SlotRuntime[];
  private readonly clock: () => number;
  private readonly cooldowns: {
    localOfflineCooldownMs: number;
    rateLimitCooldownMs: number;
    authCooldownMs: number;
    transientCooldownMs: number;
  };
  private readonly onSwitch?: FailoverChaperoneOptions['onSwitch'];
  private activeIndex = 0;
  private lastAnnouncedId: string | null = null;
  private failoverCount = 0;

  constructor(specs: readonly ChaperoneSlotSpec[], options: FailoverChaperoneOptions = {}) {
    this.slots = specs.map((spec) => ({
      spec,
      status: 'untested',
      cooldownUntil: 0,
      consecutiveFailures: 0,
      successes: 0,
      failures: 0,
      lastError: null
    }));
    this.clock = options.now ?? (() => Date.now());
    this.cooldowns = {
      localOfflineCooldownMs: options.localOfflineCooldownMs ?? 60_000,
      rateLimitCooldownMs: options.rateLimitCooldownMs ?? 60_000,
      authCooldownMs: options.authCooldownMs ?? 15 * 60_000,
      transientCooldownMs: options.transientCooldownMs ?? 30_000
    };
    this.onSwitch = options.onSwitch;
  }

  /** Dynamic identity of the currently active (or next eligible) provider. */
  get name(): string {
    if (this.slots.length === 0) return 'none';
    const idx = this.preferredAvailableIndex();
    const chosen = this.slots[idx >= 0 ? idx : this.activeIndex] ?? this.slots[0];
    return chosen.spec.provider.name;
  }

  /** Number of configured providers in the chain. */
  get size(): number {
    return this.slots.length;
  }

  /** True when at least one provider is configured and not currently in cooldown. */
  hasAvailableProvider(): boolean {
    if (this.slots.length === 0) return false;
    const now = this.clock();
    return this.slots.some((slot) => slot.cooldownUntil <= now);
  }

  /** Shortest remaining cooldown in ms when all providers are cooling down (`0` if one is ready or none configured). */
  nextAvailableInMs(): number {
    if (this.slots.length === 0) return 0;
    const now = this.clock();
    let best = Number.POSITIVE_INFINITY;
    for (const slot of this.slots) {
      if (slot.cooldownUntil <= now) return 0;
      best = Math.min(best, slot.cooldownUntil - now);
    }
    return Number.isFinite(best) ? Math.max(0, best) : 0;
  }

  /** True when the currently eligible/active provider is a remote cloud backup (`!isLocal`). */
  isActiveRemote(): boolean {
    if (this.slots.length === 0) return false;
    const idx = this.preferredAvailableIndex();
    if (idx < 0) return false;
    return !this.slots[idx].spec.isLocal;
  }

  /** Clear all active cooldowns (e.g. manual operator retry from UI/API). */
  resetCooldowns(): void {
    for (const slot of this.slots) {
      slot.cooldownUntil = 0;
      if (slot.status === 'cooldown') slot.status = 'untested';
    }
  }

  private preferredAvailableIndex(): number {
    const now = this.clock();
    for (let i = 0; i < this.slots.length; i += 1) {
      if (this.slots[i].cooldownUntil <= now) return i;
    }
    return -1;
  }

  /** Sanitized read-only snapshot safe for `/api/state` and browser display (no API keys). */
  statusSnapshot(): ChaperoneChainSnapshot {
    const now = this.clock();
    const prefIdx = this.preferredAvailableIndex();
    const activeSlot = prefIdx >= 0 ? this.slots[prefIdx] : null;
    return {
      configured: this.slots.length > 0,
      activeProviderId: activeSlot?.spec.id ?? null,
      activeProviderLabel: activeSlot !== null ? `${activeSlot.spec.label} (${activeSlot.spec.model})` : null,
      usingBackup: prefIdx > 0,
      usingRemoteBackup: activeSlot !== null && !activeSlot.spec.isLocal && prefIdx > 0,
      allCoolingDown: this.slots.length > 0 && prefIdx < 0,
      failovers: this.failoverCount,
      providers: this.slots.map((slot) => {
        const cooling = slot.cooldownUntil > now;
        const effectiveStatus: ProviderHealthStatus = cooling
          ? 'cooldown'
          : slot.status === 'cooldown'
            ? 'untested'
            : slot.status;
        return {
          id: slot.spec.id,
          label: slot.spec.label,
          model: slot.spec.model,
          endpointHost: slot.spec.endpointHost,
          isLocal: slot.spec.isLocal,
          status: effectiveStatus,
          cooldownRemainingMs: cooling ? Math.max(0, slot.cooldownUntil - now) : 0,
          successes: slot.successes,
          failures: slot.failures,
          lastError: slot.lastError
        };
      })
    };
  }

  private async executeWithFailover<T>(
    invoke: (provider: ChaperoneProvider) => Promise<T>,
    options?: { signal?: AbortSignal; forceProbeIfAllCoolingDown?: boolean }
  ): Promise<T> {
    if (this.slots.length === 0) {
      throw new Error('no LLM provider configured — configure LM Studio, Ollama, or a free backup API key in apps/web/.env');
    }

    const now = this.clock();
    let candidateIndices: number[] = [];
    for (let i = 0; i < this.slots.length; i += 1) {
      if (this.slots[i].cooldownUntil <= now) candidateIndices.push(i);
    }

    // Interactive clicks ("ask the teacher model to answer") may pass
    // `forceProbeIfAllCoolingDown` or, if all are cooling down, try the one
    // closest to expiring if its error was transient; for background loops
    // callers check `hasAvailableProvider()` first.
    if (candidateIndices.length === 0) {
      if (options?.forceProbeIfAllCoolingDown === true) {
        candidateIndices = this.slots.map((_, idx) => idx);
      } else {
        const summary = this.slots
          .map((s) => `${s.spec.label}: ${s.lastError ?? 'cooling down'} (${Math.ceil(Math.max(0, s.cooldownUntil - now) / 1000)}s)`)
          .join('; ');
        throw new Error(`all configured LLM providers are offline or rate-limited (${summary})`);
      }
    }

    const attemptErrors: string[] = [];
    for (const idx of candidateIndices) {
      const slot = this.slots[idx];
      try {
        const result = await invoke(slot.spec.provider);
        const prevId = this.lastAnnouncedId;
        slot.status = 'healthy';
        slot.cooldownUntil = 0;
        slot.consecutiveFailures = 0;
        slot.successes += 1;
        slot.lastError = null;
        this.activeIndex = idx;
        if (prevId !== slot.spec.id) {
          if (idx > 0 || (prevId !== null && prevId !== slot.spec.id)) {
            if (idx > 0) this.failoverCount += 1;
            const reason =
              idx > 0
                ? this.slots[0].lastError ?? 'primary unavailable'
                : 'primary provider back online';
            this.onSwitch?.({
              from: prevId,
              to: `${slot.spec.label} (${slot.spec.model})`,
              reason,
              isBackup: idx > 0
            });
          }
          this.lastAnnouncedId = slot.spec.id;
        }
        return result;
      } catch (error) {
        if (isAbortError(error, options?.signal)) {
          throw error;
        }
        const rawMsg = error instanceof Error ? error.message : String(error);
        const shortErr = summarizeProviderError(rawMsg);
        slot.failures += 1;
        slot.consecutiveFailures += 1;
        slot.status = 'cooldown';
        slot.lastError = shortErr;
        const cd = classifyCooldownMs(rawMsg, slot.spec.isLocal, slot.consecutiveFailures, this.cooldowns);
        slot.cooldownUntil = this.clock() + cd;
        attemptErrors.push(`${slot.spec.label}: ${shortErr}`);
      }
    }

    throw new Error(`all tried LLM providers failed (${attemptErrors.join('; ')})`);
  }

  async complete(
    prompt: string,
    options?: { signal?: AbortSignal; words?: readonly string[]; forceProbeIfAllCoolingDown?: boolean }
  ): Promise<string> {
    return this.executeWithFailover(
      (provider) => provider.complete(prompt, { signal: options?.signal, words: options?.words }),
      options
    );
  }

  async completeRaw(
    prompt: string,
    options: {
      signal?: AbortSignal;
      responseFormat?: unknown;
      systemPrompt?: string;
      temperature?: number;
      maxTokens?: number;
      forceProbeIfAllCoolingDown?: boolean;
    } = {}
  ): Promise<string> {
    return this.executeWithFailover((provider) => {
      if (typeof provider.completeRaw !== 'function') {
        return provider.complete(prompt, { signal: options.signal });
      }
      return provider.completeRaw(prompt, options);
    }, options);
  }
}
