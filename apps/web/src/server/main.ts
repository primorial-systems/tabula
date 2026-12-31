#!/usr/bin/env node
/**
 * OBSERVER SERVER — the observer lives on the server, not in the browser.
 *
 * A long-lived process running the full ObserverSession + TeacherAgent:
 * it keeps ticking while no page is connected, saves its learning record to
 * disk on a timer and on shutdown, and restores the trained model on boot —
 * reloading the page (or restarting the server) reloads the model that has
 * been training, never a fresh one.
 *
 * The browser connects to the JSON + SSE API (see server/http.ts) instead of
 * running its own observer.
 *
 * Usage:
 *   npm run server --workspace @primorial/tabula-web
 *   npm run server -- --port 8787 --data ./data --bootstrap public/bootstrap.json
 *
 * Flags / env:
 *   --host HOST           interface to bind (default 127.0.0.1 — the server
 *                         holds the model and can spend LLM budget; env
 *                         OBSERVER_HOST)
 *   --port N              HTTP port (default 8787, env OBSERVER_PORT)
 *   --data DIR            data directory (default ./data, env OBSERVER_DATA)
 *   --bootstrap PATH      bootstrap record to import when the disk is empty
 *                         (default public/bootstrap.json when it exists)
 *   --words N             fresh-train fallback: deck words (default 200; 0 = none)
 *   --no-conversation     skip the conversation deck in the fresh fallback
 *   --autosave-ms N       save period (default 30000)
 *   --seed N              composition PRNG seed (default 0 = Math.random)
 *   --chaperone-endpoint URL  LLM endpoint for the chaperone (training's
 *                         LLM steps + grading; env OBSERVER_CHAPERONE_ENDPOINT)
 *   --chaperone-key KEY   LLM API key (env OBSERVER_CHAPERONE_KEY)
 *   --chaperone-model M   model name (env OBSERVER_CHAPERONE_MODEL)
 *   --research-topics     each cycle also researches the subjects of the
 *                         observer's unanswered gaps through the chaperone
 *                         (env OBSERVER_RESEARCH_TOPICS=1)
 *   --no-train            boot with the training loop stopped
 *   --store sqlite|json   working store (default sqlite; sqlite migrates the
 *                         legacy JSON files once — recommended)
 *   --corpus DIR          corpus directory of JSONL sources the classroom
 *                         ingests under its budget (src/curriculum; env
 *                         OBSERVER_CORPUS; default ./corpus when it exists)
 *
 * Readout / gate switches (docs/NULL_ARMS.md, TASKS.md #10–12; env only,
 * deliberate operator actions, never defaults):
 *   OBSERVER_SMF_WEIGHT=0   score memories by prime-signature overlap alone
 *                           (index-only readout; stored traces untouched)
 *   OBSERVER_COUPLING=0     Kuramoto coupling off
 *   OBSERVER_GATES_FILE=p   apply the calibrated gates artifact written by
 *                           `npm run refit-gates` (bench/calibration/*.json)
 *                           at boot — the fitted recall floor and
 *                           high-confidence bar for the selected readout arm
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ServerSession } from './ServerSession';
import { loadEnvFile } from '../env';
import { startHttpServer } from './http';
import { applyCalibratedGates, CALIBRATED_GATE_SCORES, type CalibratedGatesArtifact } from '../teacher/calibration';
import type { TemperatureLaw } from '../teacher/drives';

/**
 * Minimal .env loader (zero dependencies): KEY=VALUE lines, `#` comments.
 * Explicit shell env vars and CLI flags always win over the file. The file
 * holds the server's chaperone configuration (see .env.example) — the
 * endpoint and model of the LLM the observer trains through.
 */loadEnvFile();

const arg = (name: string, fallback: string): string => {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  // A flag followed by another flag has no value. Returning `--port` as a
  // data directory silently misconfigures the server; fall back instead,
  // the same rule the shared cli/lib/args parser applies.
  return value === undefined || value.startsWith('--') ? fallback : value;
};

/** A numeric flag/env that refuses NaN loudly. An unvalidated NaN used to
 *  make `setInterval(..., NaN)` fire every millisecond (save-spam) and a
 *  deck slice silently empty. */
const numeric = (raw: string, name: string): number => {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) throw new Error(`${name} must be a finite number, got "${raw}"`);
  return parsed;
};

const PORT = Number(process.env.OBSERVER_PORT ?? arg('--port', '8787'));
const HOST = process.env.OBSERVER_HOST ?? arg('--host', '127.0.0.1');
const DATA_DIR = resolve(process.env.OBSERVER_DATA ?? arg('--data', './data'));
const SHIPPED_BOOTSTRAP = new URL('../../public/bootstrap.json', import.meta.url).pathname;
const BOOTSTRAP_FLAG = process.env.OBSERVER_BOOTSTRAP ?? arg('--bootstrap', '');
const BOOTSTRAP = BOOTSTRAP_FLAG.length > 0 ? resolve(BOOTSTRAP_FLAG) : SHIPPED_BOOTSTRAP;
const WORDS = Math.max(0, Math.floor(numeric(process.env.OBSERVER_WORDS ?? arg('--words', '200'), '--words')));
const CONVERSATION = !process.argv.includes('--no-conversation');
// 30 s was the default until 2026-09-10, when the record reached 400 MB and
// a single save measured 60 s of blocked event loop: the process spent more
// time writing itself out than learning. The duty-cycle budget in
// ServerSession is the real guard; this is just a sane floor.
const AUTOSAVE_MS = Math.max(1000, Math.floor(numeric(process.env.OBSERVER_AUTOSAVE_MS ?? arg('--autosave-ms', '120000'), '--autosave-ms')));
const SEED = Math.floor(numeric(process.env.OBSERVER_SEED ?? arg('--seed', '0'), '--seed'));
const CHAPERONE_ENDPOINT = process.env.OBSERVER_CHAPERONE_ENDPOINT ?? arg('--chaperone-endpoint', '');
const CHAPERONE_KEY = process.env.OBSERVER_CHAPERONE_KEY ?? arg('--chaperone-key', '');
const CHAPERONE_MODEL = process.env.OBSERVER_CHAPERONE_MODEL ?? arg('--chaperone-model', '');
const CHAPERONE_FAST_MODEL = process.env.OBSERVER_CHAPERONE_FAST_MODEL ?? arg('--chaperone-fast-model', '');
const CHAPERONE_AUTO_FALLBACK =
  process.env.OBSERVER_CHAPERONE_AUTO_FALLBACK !== '0' && !process.argv.includes('--no-chaperone-fallback');
const RESEARCH_TOPICS = process.env.OBSERVER_RESEARCH_TOPICS === '1' || process.argv.includes('--research-topics');
const TRAIN = !process.argv.includes('--no-train');
// SQLITE IS THE DEFAULT since 2026-09-10 (it was written, tested, and then
// never switched on: the default stayed 'json' and no script asked for
// anything else). `--store json` still selects the legacy files.
const STORE = process.env.OBSERVER_STORE ?? arg('--store', 'sqlite');
const RAW_TEMP_LAW = (process.env.OBSERVER_TEMPERATURE_LAW ?? arg('--temperature-law', 'valence-plenum')).trim();
const TEMPERATURE_LAW: TemperatureLaw =
  RAW_TEMP_LAW === 'linear' || RAW_TEMP_LAW === 'dark-trap' || RAW_TEMP_LAW === 'valence-plenum'
    ? RAW_TEMP_LAW
    : 'valence-plenum';
const CORPUS_FLAG = process.env.OBSERVER_CORPUS ?? arg('--corpus', '');
const CORPUS = CORPUS_FLAG.length > 0 ? resolve(CORPUS_FLAG) : existsSync(resolve('./corpus')) ? resolve('./corpus') : '';

/** Corpus feed cadence and slice. The measured defaults live in
 *  trainingLoop.ts; these let an operator slow the feed down (a busy
 *  machine) or speed it up (a fresh corpus to get through) without editing
 *  code. A non-numeric or non-positive value is ignored. */
const positive = (value: string | undefined): number | undefined => {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
};
const CURRICULUM_EVERY = positive(process.env.OBSERVER_CURRICULUM_EVERY);
const CURRICULUM_BUDGET = positive(process.env.OBSERVER_CURRICULUM_BUDGET);
const CLOUD_BACKUP_INTERVAL_MS = positive(process.env.OBSERVER_CLOUD_BACKUP_INTERVAL_MS);

const SHIPPED_SMF_OFF_GATES = new URL('../../../../bench/calibration/conversation-gates-smf-off.json', import.meta.url).pathname;
// Phase 10A: Default the standalone observer server to the verified `smf-off`
// fast-path readout (`ROC AUC = 1.000`, `0/240` FP) unless `--legacy-smf` or
// an explicit `OBSERVER_SMF_WEIGHT` env override is passed.
if (process.env.OBSERVER_SMF_WEIGHT === undefined && !process.argv.includes('--legacy-smf')) {
  process.env.OBSERVER_SMF_WEIGHT = '0';
}
const SMF_OFF_ACTIVE = process.env.OBSERVER_SMF_WEIGHT !== undefined && Number(process.env.OBSERVER_SMF_WEIGHT) === 0;
const GATES_FILE =
  process.env.OBSERVER_GATES_FILE !== undefined
    ? process.env.OBSERVER_GATES_FILE
    : SMF_OFF_ACTIVE && existsSync(SHIPPED_SMF_OFF_GATES)
      ? SHIPPED_SMF_OFF_GATES
      : '';

/** Apply the calibrated gates artifact BEFORE the observer boots, so every
 *  gate read during restore and the first turns already sees the fitted
 *  scores. A missing or malformed file is a hard error: an operator who
 *  asked for calibrated gates must not silently run on the hand constants. */
function applyGatesFile(path: string): void {
  const resolved = resolve(path);
  if (!existsSync(resolved)) throw new Error(`OBSERVER_GATES_FILE not found: ${resolved}`);
  const artifact = JSON.parse(readFileSync(resolved, 'utf8')) as CalibratedGatesArtifact;
  if (artifact === null || typeof artifact !== 'object' || typeof artifact.gates !== 'object') {
    throw new Error(`OBSERVER_GATES_FILE is not a calibrated gates artifact: ${resolved}`);
  }
  const armEnv = process.env.OBSERVER_SMF_WEIGHT !== undefined && Number(process.env.OBSERVER_SMF_WEIGHT) === 0 ? 'smf-off' : 'control';
  if (typeof artifact.arm === 'string' && artifact.arm !== armEnv) {
    // The gates were fitted under one readout arm; running them under another
    // is exactly the miscalibration the artifact exists to prevent.
    throw new Error(`OBSERVER_GATES_FILE was fitted under arm "${artifact.arm}" but the readout arm is "${armEnv}" (set OBSERVER_SMF_WEIGHT accordingly, or refit)`);
  }
  const applied = applyCalibratedGates(artifact);
  // eslint-disable-next-line no-console
  console.log(
    `[observer-server] calibrated gates from ${resolved} (arm ${artifact.arm ?? 'unspecified'}, commit ${artifact.commit ?? '?'}): ` +
      applied.map((gate) => `${gate}=${CALIBRATED_GATE_SCORES[gate]?.toFixed(3) ?? 'constant'}`).join(', ')
  );
}

async function main(): Promise<void> {
  if (!Number.isFinite(PORT) || PORT <= 0) throw new Error(`invalid port: ${process.env.OBSERVER_PORT ?? arg('--port', '8787')}`);
  if (GATES_FILE.length > 0) applyGatesFile(GATES_FILE);

  const server = new ServerSession({
    dataDir: DATA_DIR,
    bootstrapPath: existsSync(BOOTSTRAP) ? BOOTSTRAP : '',
    words: WORDS,
    conversation: CONVERSATION,
    autosaveMs: AUTOSAVE_MS,
    compositionSeed: SEED,
    train: TRAIN,
    store: STORE === 'json' ? 'json' : 'sqlite',
    temperatureLaw: TEMPERATURE_LAW,
    researchTopics: RESEARCH_TOPICS,
    corpusDir: CORPUS.length > 0 ? CORPUS : undefined,
    curriculumEvery: CURRICULUM_EVERY,
    curriculumBudget: CURRICULUM_BUDGET,
    chaperoneAutoFallback: CHAPERONE_AUTO_FALLBACK,
    cloudBackupIntervalMs: CLOUD_BACKUP_INTERVAL_MS,
    chaperone:
      CHAPERONE_ENDPOINT.length > 0
        ? {
            endpoint: CHAPERONE_ENDPOINT,
            apiKey: CHAPERONE_KEY,
            model: CHAPERONE_MODEL,
            ...(CHAPERONE_FAST_MODEL.length > 0 ? { fastModel: CHAPERONE_FAST_MODEL } : {})
          }
        : undefined
  });

  // THE PORT OPENS BEFORE THE MODEL IS READY. Boot reads the whole record
  // back — about a minute at 400 MB — and until this commit nothing was
  // listening while it did, so every request in that window was REFUSED and
  // the browser had no way to tell "still starting" from "not there at
  // all". `state()` is safe with no teacher yet: it answers status
  // 'loading', which is exactly what the app needs to say so.
  const http = startHttpServer(server, PORT, HOST);

  /** How long a shutdown may take before the process gives up and exits.
   *  The portable model export is seconds even at 400 MB; a minute is a
   *  generous ceiling that still guarantees the process can always end. */
  const SHUTDOWN_TIMEOUT_MS = 60_000;

  let bootPromise: ReturnType<ServerSession['boot']> | null = null;
  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) {
      // A second signal is the operator saying "now": stop waiting.
      // eslint-disable-next-line no-console
      console.error(`[observer-server] ${signal} again — exiting now`);
      process.exit(1);
    }
    shuttingDown = true;
    // eslint-disable-next-line no-console
    console.log(`[observer-server] ${signal} — saving the trained model…`);
    // THE DEADLINE IS ARMED FIRST. It used to be set only after shutdown()
    // settled, so a stalled save had no in-process escape. An unref'd timer
    // fires while the process is alive but never keeps it alive on its own.
    const deadline = setTimeout(() => {
      console.error('[observer-server] shutdown timed out — exiting');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    deadline.unref();
    const proceed = async (): Promise<void> => {
      // NEVER CLOSE THE STORE UNDER A RUNNING BOOT. A signal during the
      // minute-long restore used to export a partially restored model over
      // the good one and close SQLite while boot still held it. Wait for
      // boot first (ServerSession skips the model export until it is ready).
      if (bootPromise !== null) await bootPromise.catch(() => undefined);
      await server.shutdown();
    };
    void proceed()
      .catch((err: unknown) => {
        // A failed save must not leave the process half-alive: report it,
        // then force the exit below so the port is released either way.
        console.error('[observer-server] shutdown save failed:', err instanceof Error ? err.stack ?? err.message : err);
      })
      .finally(() => {
        clearTimeout(deadline);
        http.close(() => process.exit(0));
        // Force-exit if sockets refuse to drain.
        setTimeout(() => process.exit(0), 3000).unref();
      });
  };
  // Signals are registered BEFORE boot: a Ctrl-C during the minute-long
  // restore must still reach the save/close path.
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  bootPromise = server.boot();
  const state = await bootPromise;

  // Optional external extension plugin hook (`OBSERVER_ENTERPRISE_PLUGIN` module specifier or path):
  const pluginSpec = (process.env.OBSERVER_ENTERPRISE_PLUGIN ?? '').trim();
  let loadedSuiteName = 'open-core';
  if (pluginSpec.length > 0) {
    try {
      const mod = (await import(pluginSpec)) as {
        createEnterpriseExtensionSuite?: () => import('@primorial/tabula-core').TabulaExtensionSuite;
        default?: { createEnterpriseExtensionSuite?: () => import('@primorial/tabula-core').TabulaExtensionSuite };
      };
      const factory = mod.createEnterpriseExtensionSuite ?? mod.default?.createEnterpriseExtensionSuite;
      if (typeof factory === 'function') {
        const suite = factory();
        server.teacher?.setExtensionSuite(suite);
        loadedSuiteName = suite.suiteName;
      }
    } catch (pluginErr) {
      console.warn('[observer-server] optional extension plugin skipped:', pluginErr instanceof Error ? pluginErr.message : pluginErr);
    }
  }

  // eslint-disable-next-line no-console
  console.log(
    `[observer-server] booted — ${state.learned}/${state.total} words · competency ${(state.competency * 100).toFixed(1)}% · ` +
      `restored ${state.restored} traces${state.freshTrained ? ' (fresh core trained)' : ''} · data ${DATA_DIR} · store ${STORE}` +
      ` · readout ${process.env.OBSERVER_SMF_WEIGHT !== undefined && Number(process.env.OBSERVER_SMF_WEIGHT) === 0 ? 'smf-off (index-only)' : 'control (SMF term on)'}` +
      ` · motivation ${state.temperatureLaw ?? TEMPERATURE_LAW} (${state.valence?.regime ?? 'flow'})` +
      ` · chaperone ${
        state.chaperoneStatus !== undefined && state.chaperoneStatus.providers.length > 0
          ? state.chaperoneStatus.providers.map((p) => `${p.label}[${p.model}]`).join(' -> ')
          : 'none (deterministic only)'
      }` +
      ` · extensions ${loadedSuiteName}` +
      (GATES_FILE.length > 0 ? ' · calibrated gates' : ' · hand-constant gates') +
      (CORPUS.length > 0 ? ` · corpus ${CORPUS}` : ' · no corpus') +
      (CORPUS.length > 0 ? ` (feed ${CURRICULUM_BUDGET ?? 1000} rows every ${CURRICULUM_EVERY ?? 5} cycles)` : '')
  );
}

main().catch((error) => {
  console.error('[observer-server] boot failed', error);
  process.exit(1);
});
