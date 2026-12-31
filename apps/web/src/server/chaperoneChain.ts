/**
 * SERVER-SIDE CHAPERONE PROVIDER CHAIN & FREE-LLM BACKUP AUTO-DISCOVERY.
 *
 * Builds an ordered `FailoverChaperoneProvider` chain from:
 *   1. The configured primary (`OBSERVER_CHAPERONE_ENDPOINT` / `MODEL` / `KEY`,
 *      typically local LM Studio at `http://127.0.0.1:1234/v1`),
 *   2. Any explicit backup (`OBSERVER_CHAPERONE_BACKUP_ENDPOINT` or
 *      `OBSERVER_CHAPERONE_FALLBACKS`),
 *   3. Auto-discovered local & free-tier OpenAI-compatible backup services
 *      whenever `autoFallback` is enabled (`OBSERVER_CHAPERONE_AUTO_FALLBACK !== '0'`):
 *        - Local **Ollama** (`http://127.0.0.1:11434/v1`, auto-detecting installed
 *          local models in `~/.ollama/models/manifests/registry.ollama.ai/library`)
 *        - **Groq Cloud Free Tier** (`https://api.groq.com/openai/v1` via `GROQ_API_KEY`)
 *        - **Google Gemini AI Studio Free Tier** (`https://generativelanguage.googleapis.com/v1beta/openai`
 *          via `GEMINI_API_KEY` / `GOOGLE_GENERATIVE_AI_API_KEY` / `GOOGLE_AI_API_KEY`)
 *        - **Cerebras Free Developer Tier** (`https://api.cerebras.ai/v1` via `CEREBRAS_API_KEY`)
 *        - **Hugging Face Inference Router** (`https://router.huggingface.co/v1` via `HF_TOKEN`)
 *        - **OpenRouter Zero-Cost `:free` Router** (`https://openrouter.ai/api/v1`,
 *          model `openrouter/free` via `OPENROUTER_API_KEY` — strictly $0 free models)
 *        - **GitHub Models / SambaNova / Mistral / Cloudflare Workers AI** free tiers
 */

import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  OpenAICompatProvider,
  type ChaperoneSettings,
  type StructuredOutputMode
} from '../teacher/chaperone';
import {
  FailoverChaperoneProvider,
  type ChaperoneSlotSpec,
  type FailoverChaperoneOptions
} from '../teacher/chaperoneFailover';

export function isLocalLoopbackEndpoint(endpoint: string): boolean {
  const trimmed = endpoint.trim().toLowerCase();
  return (
    trimmed.startsWith('http://127.0.0.1') ||
    trimmed.startsWith('http://localhost') ||
    trimmed.startsWith('http://[::1]') ||
    trimmed.startsWith('http://0.0.0.0')
  );
}

export function endpointHostOf(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return endpoint.replace(/^https?:\/\//i, '').split('/')[0] ?? endpoint;
  }
}

function inferPrimaryLabel(endpoint: string): string {
  const lower = endpoint.toLowerCase();
  if (lower.includes(':1234')) return 'LM Studio';
  if (lower.includes(':11434')) return 'Ollama';
  if (lower.includes('groq.com')) return 'Groq';
  if (lower.includes('generativelanguage.googleapis.com')) return 'Gemini';
  if (lower.includes('cerebras.ai')) return 'Cerebras';
  if (lower.includes('huggingface.co')) return 'Hugging Face Router';
  if (lower.includes('openrouter.ai')) return 'OpenRouter';
  if (isLocalLoopbackEndpoint(endpoint)) return 'Local LLM';
  return endpointHostOf(endpoint);
}

/** Detect an installed local Ollama model tag on disk without making network probes. */
export function detectInstalledOllamaModel(env: NodeJS.ProcessEnv = process.env): string | null {
  const explicit = (env.OBSERVER_OLLAMA_MODEL ?? '').trim();
  if (explicit === 'none' || explicit === 'disabled' || explicit === '0') return null;
  if (explicit.length > 0) return explicit;
  try {
    const libDir = join(homedir(), '.ollama', 'models', 'manifests', 'registry.ollama.ai', 'library');
    if (!existsSync(libDir)) return null;
    const installed: string[] = [];
    for (const modelName of readdirSync(libDir)) {
      if (modelName.startsWith('.')) continue;
      const modelPath = join(libDir, modelName);
      try {
        for (const tag of readdirSync(modelPath)) {
          if (!tag.startsWith('.')) installed.push(`${modelName}:${tag}`);
        }
      } catch {
        // Ignore non-directory entries.
      }
    }
    if (installed.length === 0) return null;
    // Prefer fast mid-sized local instruction models first for sub-second classroom cadence.
    const preferredOrder = [
      'qwen2.5:7b',
      'qwen2.5-coder:7b',
      'llama3.2:3b',
      'llama3.1:8b',
      'gemma3:12b',
      'gpt-oss:20b',
      'qwen2.5-coder:32b'
    ];
    for (const pref of preferredOrder) {
      if (installed.includes(pref)) return pref;
    }
    return installed[0];
  } catch {
    return null;
  }
}

interface PresetBuilder {
  id: string;
  build: (env: NodeJS.ProcessEnv) => ChaperoneSettings | null;
}

const FREE_BACKUP_PRESETS: readonly PresetBuilder[] = [
  {
    id: 'ollama',
    build: (env) => {
      const model = detectInstalledOllamaModel(env);
      if (model === null) return null;
      return {
        label: 'Ollama Local',
        endpoint: (env.OBSERVER_OLLAMA_ENDPOINT ?? 'http://127.0.0.1:11434/v1').trim(),
        apiKey: '',
        model,
        structuredOutputs: 'prompt_only',
        timeoutMs: 30_000,
        skipTransportRetry: true
      };
    }
  },
  {
    id: 'groq',
    build: (env) => {
      const apiKey = (env.GROQ_API_KEY ?? '').trim();
      if (apiKey.length === 0) return null;
      return {
        label: 'Groq Free',
        endpoint: 'https://api.groq.com/openai/v1',
        apiKey,
        model: (env.OBSERVER_GROQ_MODEL ?? 'llama-3.3-70b-versatile').trim(),
        structuredOutputs: 'prompt_only',
        timeoutMs: 25_000
      };
    }
  },
  {
    id: 'gemini',
    build: (env) => {
      const apiKey = (
        env.GEMINI_API_KEY ??
        env.GOOGLE_GENERATIVE_AI_API_KEY ??
        env.GOOGLE_AI_API_KEY ??
        ''
      ).trim();
      if (apiKey.length === 0) return null;
      return {
        label: 'Gemini AI Studio Free',
        endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKey,
        model: (env.OBSERVER_GEMINI_MODEL ?? 'gemini-2.5-flash').trim(),
        structuredOutputs: 'auto',
        timeoutMs: 30_000
      };
    }
  },
  {
    id: 'cerebras',
    build: (env) => {
      const apiKey = (env.CEREBRAS_API_KEY ?? '').trim();
      if (apiKey.length === 0) return null;
      return {
        label: 'Cerebras Free',
        endpoint: 'https://api.cerebras.ai/v1',
        apiKey,
        model: (env.OBSERVER_CEREBRAS_MODEL ?? 'llama-3.3-70b').trim(),
        structuredOutputs: 'auto',
        timeoutMs: 25_000
      };
    }
  },
  {
    id: 'huggingface',
    build: (env) => {
      const apiKey = (env.HF_TOKEN ?? env.HUGGINGFACE_API_KEY ?? '').trim();
      if (apiKey.length === 0) return null;
      return {
        label: 'Hugging Face Router',
        endpoint: 'https://router.huggingface.co/v1',
        apiKey,
        model: (env.OBSERVER_HF_MODEL ?? 'Qwen/Qwen2.5-72B-Instruct').trim(),
        structuredOutputs: 'auto',
        timeoutMs: 30_000
      };
    }
  },
  {
    id: 'openrouter-free',
    build: (env) => {
      const apiKey = (env.OPENROUTER_API_KEY ?? '').trim();
      if (apiKey.length === 0) return null;
      return {
        label: 'OpenRouter Free',
        endpoint: 'https://openrouter.ai/api/v1',
        apiKey,
        // Strictly pinned to OpenRouter's $0 free-model router by default!
        model: (env.OBSERVER_OPENROUTER_MODEL ?? 'openrouter/free').trim(),
        structuredOutputs: 'prompt_only',
        timeoutMs: 25_000
      };
    }
  },
  {
    id: 'github-models',
    build: (env) => {
      const apiKey = (env.GITHUB_MODELS_TOKEN ?? '').trim();
      if (apiKey.length === 0) return null;
      return {
        label: 'GitHub Models Free',
        endpoint: 'https://models.inference.ai.azure.com',
        apiKey,
        model: (env.OBSERVER_GITHUB_MODEL ?? 'gpt-4o-mini').trim(),
        structuredOutputs: 'auto',
        timeoutMs: 25_000
      };
    }
  },
  {
    id: 'sambanova',
    build: (env) => {
      const apiKey = (env.SAMBANOVA_API_KEY ?? '').trim();
      if (apiKey.length === 0) return null;
      return {
        label: 'SambaNova Free',
        endpoint: 'https://api.sambanova.ai/v1',
        apiKey,
        model: (env.OBSERVER_SAMBANOVA_MODEL ?? 'Meta-Llama-3.3-70B-Instruct').trim(),
        structuredOutputs: 'prompt_only',
        timeoutMs: 25_000
      };
    }
  },
  {
    id: 'mistral',
    build: (env) => {
      const apiKey = (env.MISTRAL_API_KEY ?? '').trim();
      if (apiKey.length === 0) return null;
      return {
        label: 'Mistral Free Tier',
        endpoint: 'https://api.mistral.ai/v1',
        apiKey,
        model: (env.OBSERVER_MISTRAL_MODEL ?? 'mistral-small-latest').trim(),
        structuredOutputs: 'prompt_only',
        timeoutMs: 25_000
      };
    }
  },
  {
    id: 'cloudflare-ai',
    build: (env) => {
      const accountId = (env.CLOUDFLARE_ACCOUNT_ID ?? '').trim();
      const apiKey = (env.CLOUDFLARE_AI_API_TOKEN ?? '').trim();
      if (accountId.length === 0 || apiKey.length === 0) return null;
      return {
        label: 'Cloudflare Workers AI',
        endpoint: `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
        apiKey,
        model: (env.OBSERVER_CLOUDFLARE_MODEL ?? '@cf/meta/llama-3.3-70b-instruct-fp8-fast').trim(),
        structuredOutputs: 'prompt_only',
        timeoutMs: 25_000
      };
    }
  }
];

function parseExplicitFallbacks(raw: string, env: NodeJS.ProcessEnv): ChaperoneSettings[] {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return [];
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed) as Array<{
        label?: string;
        endpoint?: string;
        model?: string;
        apiKey?: string;
        apiKeyEnv?: string;
        structuredOutputs?: StructuredOutputMode;
      }>;
      if (!Array.isArray(arr)) return [];
      const out: ChaperoneSettings[] = [];
      for (const item of arr) {
        const endpoint = (item.endpoint ?? '').trim();
        const model = (item.model ?? '').trim();
        if (endpoint.length === 0 || model.length === 0) continue;
        const apiKey =
          typeof item.apiKey === 'string' && item.apiKey.length > 0
            ? item.apiKey
            : typeof item.apiKeyEnv === 'string'
              ? (env[item.apiKeyEnv] ?? '').trim()
              : '';
        out.push({
          label: item.label ?? inferPrimaryLabel(endpoint),
          endpoint,
          model,
          apiKey,
          structuredOutputs: item.structuredOutputs ?? 'auto',
          skipTransportRetry: isLocalLoopbackEndpoint(endpoint)
        });
      }
      return out;
    } catch {
      return [];
    }
  }
  // Comma-separated preset order (e.g. "huggingface,gemini,groq,ollama")
  const out: ChaperoneSettings[] = [];
  for (const token of trimmed.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) {
    const preset = FREE_BACKUP_PRESETS.find((p) => p.id === token);
    if (preset !== undefined) {
      const built = preset.build(env);
      if (built !== null) out.push(built);
    }
  }
  return out;
}

export interface BuildChaperoneChainOptions extends FailoverChaperoneOptions {
  /** Auto-discover local Ollama & free cloud backup keys from `env` (default false unless enabled by server boot). */
  autoFallback?: boolean;
  /** Environment dictionary (defaults to `process.env`). */
  env?: NodeJS.ProcessEnv;
  /** Additional explicit fallback settings (for programmatic callers & unit tests). */
  fallbacks?: readonly ChaperoneSettings[];
}

export function buildServerChaperoneChain(
  primary: ChaperoneSettings,
  options: BuildChaperoneChainOptions = {}
): FailoverChaperoneProvider {
  const env = options.env ?? process.env;
  const seenKeys = new Set<string>();
  const specs: ChaperoneSlotSpec[] = [];

  const pushSetting = (idPrefix: string, setting: ChaperoneSettings): void => {
    const endpoint = setting.endpoint.trim();
    if (endpoint.length === 0) return;
    const dedupeKey = `${endpoint.replace(/\/+$/, '').toLowerCase()}|${setting.model.trim().toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    const isLocal = isLocalLoopbackEndpoint(endpoint);
    const label = setting.label ?? inferPrimaryLabel(endpoint);
    const effective: ChaperoneSettings = {
      ...setting,
      label,
      skipTransportRetry: setting.skipTransportRetry ?? isLocal,
      structuredOutputs: setting.structuredOutputs ?? (isLocal && endpoint.includes(':1234') ? 'json_schema' : 'auto')
    };
    specs.push({
      id: `${idPrefix}-${specs.length}`,
      label,
      model: effective.model || endpointHostOf(endpoint),
      endpointHost: endpointHostOf(endpoint),
      isLocal,
      provider: new OpenAICompatProvider(effective)
    });
  };

  if (primary.endpoint.trim().length > 0) {
    pushSetting('primary', primary);
  }

  for (const fb of options.fallbacks ?? []) {
    pushSetting('fallback', fb);
  }

  if (options.autoFallback === true) {
    // 1. Explicit single backup env vars (`OBSERVER_CHAPERONE_BACKUP_ENDPOINT`)
    const singleBackupEndpoint = (env.OBSERVER_CHAPERONE_BACKUP_ENDPOINT ?? '').trim();
    if (singleBackupEndpoint.length > 0) {
      pushSetting('backup', {
        label: (env.OBSERVER_CHAPERONE_BACKUP_LABEL ?? '').trim() || inferPrimaryLabel(singleBackupEndpoint),
        endpoint: singleBackupEndpoint,
        model: (env.OBSERVER_CHAPERONE_BACKUP_MODEL ?? '').trim(),
        apiKey: (env.OBSERVER_CHAPERONE_BACKUP_KEY ?? '').trim(),
        structuredOutputs: 'auto'
      });
    }

    // 2. Explicit ordered list (`OBSERVER_CHAPERONE_FALLBACKS`)
    const rawList = (env.OBSERVER_CHAPERONE_FALLBACKS ?? '').trim();
    for (const item of parseExplicitFallbacks(rawList, env)) {
      pushSetting('list', item);
    }

    // 3. Auto-discovered local Ollama + free cloud tiers (unless a strict preset list was specified)
    const strictListOnly = rawList.length > 0 && !rawList.startsWith('[') && env.OBSERVER_CHAPERONE_STRICT_FALLBACKS === '1';
    if (!strictListOnly) {
      for (const preset of FREE_BACKUP_PRESETS) {
        const built = preset.build(env);
        if (built !== null) pushSetting(preset.id, built);
      }
    }
  }

  return new FailoverChaperoneProvider(specs, options);
}
