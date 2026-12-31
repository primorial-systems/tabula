import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import type { ServerSession, ServerEvent, ServerWordEntry } from './ServerSession';

/**
 * Zero-dependency HTTP + SSE front for the observer server.
 *
 * JSON endpoints for every mutating interaction (chat, teach, grade,
 * observe, wake/sleep/save), SSE for the live metric/signal stream, and a
 * snapshot download for the trained model. CORS is open for the Vite dev
 * origin so the browser client can talk to the server during development.
 */

/** Body cap: comfortably above the shipped bootstrap record (~55 MB) so a
 *  record round-trip works, and below anything that would let a single
 *  request exhaust the server's memory. */
const MAX_BODY_BYTES = 64 * 1024 * 1024;
/** The record-import route is the one caller that legitimately posts a
 *  whole trained record (the downloaded model is 149 MB+ at deck scale). */
const MAX_IMPORT_BYTES = 256 * 1024 * 1024;

/** Origins allowed to call the local API: the Vite dev and preview servers,
 *  plus any additions in OBSERVER_CORS_ORIGIN (comma-separated). */
const ALLOWED_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  ...(process.env.OBSERVER_CORS_ORIGIN ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0)
]);

/** Hostnames the API answers to. Loopback by default; a non-loopback
 *  deployment must opt in via OBSERVER_ALLOWED_HOSTS (or OBSERVER_HOST when
 *  it is a concrete, non-wildcard host). This is the DNS-rebinding guard: a
 *  page on attacker.com resolving to 127.0.0.1 still sends `Host:
 *  attacker.com`, which this list rejects. */
const ALLOWED_HOSTNAMES = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  ...(process.env.OBSERVER_HOST !== undefined &&
  process.env.OBSERVER_HOST !== '0.0.0.0' &&
  process.env.OBSERVER_HOST !== '::'
    ? [process.env.OBSERVER_HOST]
    : []),
  ...(process.env.OBSERVER_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter((host) => host.length > 0)
]);

function hostnameOf(hostHeader: string | undefined): string {
  if (hostHeader === undefined || hostHeader.length === 0) return '';
  if (hostHeader.startsWith('[')) {
    const end = hostHeader.indexOf(']');
    return end === -1 ? hostHeader : hostHeader.slice(0, end + 1);
  }
  const colon = hostHeader.indexOf(':');
  return colon === -1 ? hostHeader : hostHeader.slice(0, colon);
}

/** The Origin an allowed caller used, stashed on the response so the header
 *  helpers can reflect it (a wildcard would let ANY page read responses). */
const CORS_ORIGIN = Symbol('corsOrigin');
type CorsResponse = ServerResponse & { [CORS_ORIGIN]?: string };

function corsHeaders(res: ServerResponse): Record<string, string> {
  const origin = (res as CorsResponse)[CORS_ORIGIN];
  return origin === undefined ? {} : { 'access-control-allow-origin': origin, vary: 'Origin' };
}

/** An error that carries the HTTP status the route should answer with. */
class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function readJsonBody(req: IncomingMessage, limit = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      // Drain rather than destroy: keep the connection reusable for the 413.
      req.resume();
      reject(new HttpError(413, `request body too large (limit ${limit} bytes)`));
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk: Buffer) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        req.resume();
        reject(new HttpError(413, `request body too large (limit ${limit} bytes)`));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return;
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
      } catch (err) {
        reject(new HttpError(400, `invalid JSON body: ${err instanceof Error ? err.message : String(err)}`));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'cache-control': 'no-store',
    ...corsHeaders(res)
  });
  res.end(body);
}

function sendText(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    ...corsHeaders(res)
  });
  res.end(text);
}

function route(req: IncomingMessage, res: ServerResponse, server: ServerSession): void {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;

  // HOST AND ORIGIN ARE CHECKED BEFORE ANY HANDLER RUNS. Wildcard CORS plus
  // a mutating POST surface let any page (or a DNS-rebinding host) drive the
  // observer and read its record; loopback binding alone does not stop a
  // browser from reaching it.
  const hostname = hostnameOf(req.headers.host);
  if (hostname.length > 0 && !ALLOWED_HOSTNAMES.has(hostname)) {
    sendText(res, 403, `host ${hostname} not allowed`);
    return;
  }
  if (origin !== undefined && !ALLOWED_ORIGINS.has(origin)) {
    sendText(res, 403, `origin ${origin} not allowed`);
    return;
  }
  if (origin !== undefined) (res as CorsResponse)[CORS_ORIGIN] = origin;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
      ...corsHeaders(res)
    });
    res.end();
    return;
  }

  // ── GET: read-only ───────────────────────────────────────────────────────
  if (req.method === 'GET' && path === '/api/state') {
    sendJson(res, 200, server.state());
    return;
  }

  if (req.method === 'GET' && path === '/api/words') {
    const teacher = server.teacher;
    if (teacher === null) {
      sendJson(res, 503, { error: 'observer not booted' });
      return;
    }
    sendJson(res, 200, {
      words: teacher.listWords().map((entry): ServerWordEntry => ({
        word: entry.word.word,
        definition: entry.word.definition,
        example: entry.word.example,
        traceId: entry.traceId,
        taughtAt: entry.taughtAt,
        lastAskedAt: entry.lastAskedAt,
        lastGrade: entry.lastGrade,
        successes: entry.successes,
        failures: entry.failures,
        stability: entry.stability,
        difficulty: entry.difficulty,
        dueAt: entry.dueAt,
        lastIntervalDays: entry.lastIntervalDays,
        reviewHistory: entry.reviewHistory,
        strength: entry.strength,
        status: entry.status
      }))
    });
    return;
  }

  if (req.method === 'GET' && path === '/api/snapshot') {
    const modelPath = server.state().modelPath;
    if (modelPath === null || !existsSync(modelPath)) {
      sendText(res, 404, 'no model snapshot saved yet');
      return;
    }
    const body = readFileSync(modelPath);
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': body.length,
      'content-disposition': 'attachment; filename="observer-model.json"',
      'cache-control': 'no-store',
      ...corsHeaders(res)
    });
    res.end(body);
    return;
  }

  if (req.method === 'GET' && path === '/api/definitions') {
    sendJson(res, 200, {
      running: server.definitionsRunnerRunning(),
      progress: server.definitionsProgress(),
      result: server.definitionsResult()
    });
    return;
  }

  if (req.method === 'GET' && path === '/api/record/export') {
    try {
      const record = server.exportRecord();
      sendJson(res, 200, { record });
    } catch (err) {
      sendJson(res, 503, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'GET' && path === '/api/introspection') {
    try {
      sendJson(res, 200, { snapshot: server.introspection() });
    } catch (err) {
      sendJson(res, 503, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'GET' && path === '/api/rules') {
    try {
      sendJson(res, 200, { snapshot: server.rulesSnapshot() });
    } catch (err) {
      sendJson(res, 503, { error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'GET' && path === '/api/events') {
    serveEventStream(req, res, server);
    return;
  }

  // ── POST: actions ────────────────────────────────────────────────────────
  // Method is enforced BEFORE any handler runs: without this, a GET to a
  // mutating route (a browser <img>/link, any cross-site caller) would wake,
  // sleep, save, or spend LLM budget.
  if (req.method === 'GET') {
    sendJson(res, 404, { error: `unknown route ${path}` });
    return;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: `method ${req.method ?? '?'} not allowed for ${path}` });
    return;
  }
  const teacher = server.teacher;
  if (teacher === null) {
    sendJson(res, 503, { error: 'observer not booted' });
    return;
  }

  void (async () => {
    try {
      // The import route is the only one that legitimately carries a whole
      // trained record (149 MB+ at deck scale); everything else keeps the
      // small cap so one request cannot exhaust the heap.
      const body = await readJsonBody(req, path === '/api/record/import' ? MAX_IMPORT_BYTES : MAX_BODY_BYTES);

      if (path === '/api/chat') {
        const utterance = String(body.utterance ?? '').trim();
        if (utterance.length === 0) {
          sendJson(res, 400, { error: 'utterance required' });
          return;
        }
        const answer = server.withInteractivePriority(() => teacher.chatAnswer(utterance));
        // A creative answer is graded against the provenance the SERVER
        // composed from, handed back as a one-shot token.
        if (answer.mode === 'creative') {
          sendJson(res, 200, {
            answer: { ...answer, gradeToken: server.registerComposedProvenance(answer.provenance) }
          });
          return;
        }
        sendJson(res, 200, { answer });
        return;
      }

      if (path === '/api/compose') {
        const utterance = String(body.utterance ?? '').trim();
        const reply = teacher.creativeReply(utterance.length > 0 ? utterance : 'tell me something new');
        sendJson(res, 200, {
          reply: {
            ...reply,
            gradeToken: server.registerComposedProvenance({
              traceIds: reply.seedTraceIds,
              edges: reply.edges,
              templateIds: reply.templateIds
            })
          }
        });
        return;
      }

      if (path === '/api/grade') {
        // THE TOKEN IS THE ONLY PROVENANCE. Client-supplied trace/edge/
        // template/rule ids are ignored outright (reward injection), and a
        // score is never accepted either: the server grades, always.
        const token = typeof body.gradeToken === 'string' ? body.gradeToken : '';
        const provenance = token.length > 0 ? server.takeComposedProvenance(token) : null;
        if (provenance === null) {
          sendJson(res, 400, { error: 'grade token missing, expired, or already used — compose the answer again' });
          return;
        }
        const full = await server.gradeCreative(provenance, String(body.utterance ?? ''), String(body.answer ?? ''));
        sendJson(res, 200, { score: full.score, feedback: full.feedback, graded: full.graded });
        return;
      }

      if (path === '/api/teach') {
        const word = String(body.word ?? '').trim();
        const cue = String(body.cue ?? '').trim();
        const response = String(body.response ?? '').trim();
        if (word.length > 0) {
          const result = teacher.teach(word);
          sendJson(res, 200, { taught: result });
          return;
        }
        if (cue.length > 0 && response.length > 0) {
          const count = teacher.teachConversationDeck([{ cue, response }]);
          sendJson(res, 200, { exchanges: count });
          return;
        }
        sendJson(res, 400, { error: 'word or cue+response required' });
        return;
      }

      if (path === '/api/observe') {
        const text = String(body.text ?? '');
        const result = server.session?.observeText(text);
        sendJson(res, 200, { observed: result !== undefined });
        return;
      }

      if (path === '/api/wake') {
        server.wake();
        sendJson(res, 200, { ok: true });
        return;
      }

      if (path === '/api/sleep') {
        server.sleep();
        sendJson(res, 200, { ok: true });
        return;
      }

      if (path === '/api/teach-reply') {
        const reply = server.withInteractivePriority(() => server.tryTeachReply(String(body.utterance ?? '')));
        sendJson(res, 200, reply === null ? { handled: false } : reply);
        return;
      }

      if (path === '/api/answer-gap') {
        const gap = await server.answerGap(String(body.cue ?? ''));
        sendJson(res, 200, gap);
        return;
      }

      if (path === '/api/train') {
        server.setTraining(body.run === true);
        sendJson(res, 200, { trainingRunning: server.state().trainingRunning, training: server.state().training });
        return;
      }

      if (path === '/api/temperature-law') {
        const rawLaw = String(body.law ?? '').trim();
        if (rawLaw !== 'linear' && rawLaw !== 'dark-trap' && rawLaw !== 'valence-plenum') {
          sendJson(res, 400, { error: 'law must be linear, dark-trap, or valence-plenum' });
          return;
        }
        const applied = server.setTemperatureLaw(rawLaw);
        sendJson(res, 200, { temperatureLaw: applied, valence: server.state().valence });
        return;
      }

      if (path === '/api/record/import') {
        const record = body.record;
        if (typeof record !== 'object' || record === null) {
          sendJson(res, 400, { error: 'record required' });
          return;
        }
        const summary = await server.importRecord(record as never);
        sendJson(res, 200, { imported: summary });
        return;
      }

      if (path === '/api/bootstrap/load') {
        const loaded = await server.loadDeployedBootstrap();
        sendJson(res, loaded.ok ? 200 : 400, loaded);
        return;
      }

      if (path === '/api/definitions/start') {
        const started = server.startDefinitions();
        sendJson(res, 200, { started });
        return;
      }

      if (path === '/api/definitions/cancel') {
        server.cancelDefinitions();
        sendJson(res, 200, { ok: true });
        return;
      }

      if (path === '/api/chaperone/reset') {
        const chaperoneStatus = server.resetChaperoneCooldowns();
        sendJson(res, 200, { ok: true, chaperoneStatus });
        return;
      }

      if (path === '/api/review-paper') {
        const manuscript = typeof body.manuscript === 'string' ? body.manuscript : '';
        if (manuscript.trim().length === 0) {
          throw new HttpError(400, 'manuscript text is required');
        }
        const rawOpts =
          body.options !== null && typeof body.options === 'object'
            ? (body.options as Record<string, unknown>)
            : {};
        const report = await server.reviewPaper(manuscript, {
          verifyCitationsOnline: rawOpts.verifyCitationsOnline === true,
          citationTimeoutMs: typeof rawOpts.citationTimeoutMs === 'number' ? rawOpts.citationTimeoutMs : undefined
        });
        sendJson(res, 200, { report });
        return;
      }

      if (path === '/api/save') {
        const snapshot = await server.saveNow('api');
        sendJson(res, 200, { snapshot });
        return;
      }

      sendJson(res, 404, { error: `unknown route ${path}` });
    } catch (err) {
      // The full stack goes to the server log — a handler bug must be
      // diagnosable from the process output, not just the client bubble.
      const status = err instanceof HttpError ? err.status : 500;
      if (status >= 500) {
        console.error('[observer-server] request failed:', err instanceof Error ? err.stack ?? err.message : err);
      }
      try {
        sendJson(res, status, { error: err instanceof Error ? err.message : String(err) });
      } catch {
        // The socket is already gone; there is no one to answer.
        res.destroy();
      }
    }
  })().catch((err: unknown) => {
    console.error('[observer-server] unhandled request error:', err);
    try {
      res.destroy();
    } catch {
      // already destroyed
    }
  });
}

/** SSE stream: metrics (every tick), signals, snapshots and lifecycle. */
function serveEventStream(req: IncomingMessage, res: ServerResponse, server: ServerSession): void {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    ...corsHeaders(res)
  });
  res.write(`retry: 2000\n\n`);

  const push = (event: ServerEvent): void => {
    if (event.kind === 'metrics') {
      res.write(`event: metrics\ndata: ${JSON.stringify(event)}\n\n`);
      return;
    }
    res.write(`event: ${event.kind}\ndata: ${JSON.stringify(event)}\n\n`);
  };

  const unsubscribe = server.subscribe(push);
  // Bootstrap the stream with the current state so a fresh client never
  // stares at an empty dashboard while waiting for the next tick.
  res.write(`event: state\ndata: ${JSON.stringify({ ...server.state(), kind: 'state' })}\n\n`);

  const keepAlive = setInterval(() => {
    res.write(`: keepalive\n\n`);
  }, 15000);

  const close = (): void => {
    clearInterval(keepAlive);
    unsubscribe();
  };
  req.on('close', close);
  res.on('error', close);
}

export function startHttpServer(
  server: ServerSession,
  port: number,
  host = '127.0.0.1'
): ReturnType<typeof createServer> {
  const http = createServer((req, res) => {
    try {
      route(req, res, server);
    } catch (err) {
      sendText(res, 500, err instanceof Error ? err.message : String(err));
    }
  });
  http.keepAliveTimeout = 65_000;
  http.headersTimeout = 66_000;
  http.listen(port, host, () => {
    // eslint-disable-next-line no-console
    console.log(`[observer-server] listening on http://${host}:${port}`);
  });
  return http;
}
