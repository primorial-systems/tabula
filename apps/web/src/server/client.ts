import type { ObserverSignal, SemanticObserverState } from '@primorial/tabula-core';
import type { ChatAnswerWithMemory, CreativeReply } from '../teacher/TeacherAgent';
import type { ChaperoneProgressState } from '../learning/definitionsProgress';
import type { PaperReviewOptions, PaperReviewReport } from '../learning/paperReviewTypes';
import type { ServerEvent, ServerState, ServerWordEntry } from './ServerSession';

/**
 * Browser client for the observer server (server/main.ts).
 *
 * The observer and teacher live on the server; this module is the thin
 * remote surface the web app drives them through: JSON POST for actions,
 * an SSE stream for live metrics/signals, and snapshot downloads for the
 * trained model.
 *
 * The wire shapes are the SERVER's own types, imported type-only (erased at
 * build time): a client-side copy of `ServerState` drifted from the server
 * every time a field was added.
 */

export type RemoteServerState = ServerState;
export type RemoteWordEntry = ServerWordEntry;
/** Server events plus the SSE bootstrap line (the full state, tagged
 *  `kind: 'state'`). */
export type RemoteEvent = ServerEvent | ({ kind: 'state' } & Partial<ServerState>);

/** A composed answer plus the ONE-SHOT token the server grades it against:
 *  the server holds the provenance, so nothing the client echoes back can
 *  redirect reinforcement. */
export type ServerChatAnswer = ChatAnswerWithMemory & { gradeToken?: string };
export type ServerCreativeReply = CreativeReply & { gradeToken?: string };

export interface ServerGradeOutcome {
  score: number | null;
  feedback: string | null;
  graded: GradeResult | null;
}

type GradeResult = ReturnType<import('../teacher/TeacherAgent').TeacherAgent['gradeCreativeWithReliability']>;

export interface ImportSummary {
  restored: number;
  conversations: number;
  definitions: number;
  droppedWords: number;
  stale: number;
}

export interface DefinitionsState {
  running: boolean;
  progress: ChaperoneProgressState | null;
  result: string | null;
}

const REQUEST_TIMEOUT_MS = 120_000;
/** Grading calls an LLM; saving exports a ~150 MB model. */
const GRADING_TIMEOUT_MS = 180_000;
const SAVE_TIMEOUT_MS = 300_000;

export class RemoteClient {
  private readonly base: string;
  private eventSource: EventSource | null = null;

  constructor(base: string) {
    this.base = base.replace(/\/$/, '');
  }

  /**
   * A reachability probe: resolves the server state, rejects when the
   * server is not there.
   *
   * THE TIMEOUT IS ABOUT PATIENCE, NOT SPEED. It was 1.5 s, which is far
   * less than the server needs while it is writing a snapshot — hundreds of
   * megabytes of JSON at deck scale, during which it answers nothing (see
   * docs/TASKS.md #85). Every autosave therefore looked like the server
   * going away, and the app declared it offline several times a minute
   * while it was in fact healthy. A server that answers in three seconds is
   * busy, not absent.
   */
  static async probe(base: string, timeoutMs = 10_000): Promise<RemoteServerState> {
    const client = new RemoteClient(base);
    return client.request<RemoteServerState>('/api/state', {}, timeoutMs);
  }

  /**
   * The ONE request path. Checks the HTTP status before parsing (a 502 from
   * a proxy used to surface as a JSON `SyntaxError`), reports an unreachable
   * server as such, and bounds every request with a timeout so a stalled
   * server cannot block the UI forever.
   */
  private async request<T>(path: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(`${this.base}${path}`, { ...init, signal: controller.signal });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`observer server timed out after ${Math.round(timeoutMs / 1000)}s — it is probably busy saving`);
      }
      throw new Error(`observer server unreachable at ${this.base} — is \`npm run server\` running?`);
    } finally {
      clearTimeout(timer);
    }
    const text = await response.text().catch(() => '');
    if (!response.ok) {
      let message = `server error ${response.status}`;
      try {
        const payload = JSON.parse(text) as { error?: unknown };
        if (typeof payload.error === 'string' && payload.error.length > 0) message = payload.error;
      } catch {
        // A non-JSON error body (a proxy's HTML 502, say) — keep the status.
      }
      throw new Error(message);
    }
    if (text.length === 0) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`observer server sent invalid JSON for ${path}`);
    }
  }

  private post<T>(path: string, body: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
    return this.request<T>(
      path,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      },
      timeoutMs
    );
  }

  state(): Promise<RemoteServerState> {
    return this.request<RemoteServerState>('/api/state');
  }

  async words(): Promise<RemoteWordEntry[]> {
    const payload = await this.request<{ words: RemoteWordEntry[] }>('/api/words');
    return payload.words;
  }

  chat(utterance: string): Promise<ServerChatAnswer> {
    return this.post<{ answer: ServerChatAnswer }>('/api/chat', { utterance }).then((p) => p.answer);
  }

  compose(utterance: string): Promise<ServerCreativeReply> {
    return this.post<{ reply: ServerCreativeReply }>('/api/compose', { utterance }).then((p) => p.reply);
  }

  /** The reply-teaching surface: the utterance may BE the answer to a
   *  question the observer is waiting on (rule or gap). */
  tryTeachReply(utterance: string): Promise<{ handled: boolean; message: string } | null> {
    return this.post<{ handled: boolean; message: string } | null>('/api/teach-reply', { utterance }).then(
      (reply) => (reply !== null && reply.handled === true ? reply : null)
    );
  }

  /** Ask the server's chaperone to answer an outstanding gap, which the
   *  observer then learns (validated, never guessed). */
  answerGap(cue: string): Promise<{ answered: boolean; cue: string; response: string | null; error: string | null }> {
    return this.post<{ answered: boolean; cue: string; response: string | null; error: string | null }>(
      '/api/answer-gap',
      { cue },
      GRADING_TIMEOUT_MS
    );
  }

  /** Grade a creative answer SERVER-SIDE (the browser never grades). The
   *  token identifies the provenance the server composed from; the client
   *  supplies no ids of its own. */
  gradeServerSide(gradeToken: string, utterance: string, answer: string): Promise<ServerGradeOutcome> {
    return this.post<ServerGradeOutcome>('/api/grade', { gradeToken, utterance, answer }, GRADING_TIMEOUT_MS);
  }

  teachWord(word: string): Promise<{ traceId: string | null }> {
    return this.post<{ taught: { traceId: string | null } }>('/api/teach', { word }).then((p) => p.taught);
  }

  wake(): Promise<void> {
    return this.post('/api/wake', {}).then(() => undefined);
  }

  sleep(): Promise<void> {
    return this.post('/api/sleep', {}).then(() => undefined);
  }

  save(): Promise<void> {
    return this.post('/api/save', {}, SAVE_TIMEOUT_MS).then(() => undefined);
  }

  train(run: boolean): Promise<void> {
    return this.post('/api/train', { run }).then(() => undefined);
  }

  importRecord(record: unknown): Promise<ImportSummary> {
    return this.post<{ imported: ImportSummary }>('/api/record/import', { record }, SAVE_TIMEOUT_MS).then(
      (p) => p.imported
    );
  }

  loadBootstrap(): Promise<{ ok: boolean; error?: string; summary?: ImportSummary }> {
    return this.post<{ ok: boolean; error?: string; summary?: ImportSummary }>(
      '/api/bootstrap/load',
      {},
      SAVE_TIMEOUT_MS
    );
  }

  startDefinitions(): Promise<{ started: boolean }> {
    return this.post<{ started: boolean }>('/api/definitions/start', {});
  }

  cancelDefinitions(): Promise<void> {
    return this.post('/api/definitions/cancel', {}).then(() => undefined);
  }

  /** Clear teacher-LLM circuit-breaker cooldowns so newly started local servers are re-probed immediately. */
  resetChaperoneCooldowns(): Promise<void> {
    return this.post('/api/chaperone/reset', {}).then(() => undefined);
  }

  /** Run the server's 7-layer sandboxed scientific paper referee on a manuscript (.tex, .md, or plain text). */
  reviewPaper(manuscript: string, options: PaperReviewOptions = {}): Promise<PaperReviewReport> {
    return this.post<{ report: PaperReviewReport }>('/api/review-paper', { manuscript, options }).then(
      (p) => p.report
    );
  }

  /** The observer's self-report: objectives, drives, curiosity, beliefs,
   *  memory health, the measured handover, and training stats. */
  async introspection(): Promise<Record<string, unknown>> {
    const payload = await this.request<{ snapshot: Record<string, unknown> }>('/api/introspection');
    return payload.snapshot;
  }

  async rules(): Promise<unknown> {
    const payload = await this.request<{ snapshot: unknown }>('/api/rules');
    return payload.snapshot;
  }

  definitions(): Promise<DefinitionsState> {
    return this.request<DefinitionsState>('/api/definitions');
  }

  /** The trained model as a browser download (bootstrap record). */
  downloadSnapshot(): void {
    const link = document.createElement('a');
    link.href = `${this.base}/api/snapshot`;
    link.download = 'observer-model.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  /** Subscribe to the live event stream (metrics, signals, saves). */
  connect(onEvent: (event: RemoteEvent) => void, onClose?: () => void): () => void {
    const source = new EventSource(`${this.base}/api/events`);
    const kinds = ['metrics', 'signal', 'snapshot', 'lifecycle', 'learning', 'state'] as const;
    for (const kind of kinds) {
      source.addEventListener(kind, (message) => {
        try {
          onEvent({ ...(JSON.parse((message as MessageEvent<string>).data) as object), kind } as RemoteEvent);
        } catch {
          // A malformed event is skipped, never thrown into the UI.
        }
      });
    }
    source.onerror = () => {
      // The browser retries automatically; surface the state for the UI.
      onClose?.();
    };
    this.eventSource = source;
    return () => {
      source.close();
      if (this.eventSource === source) this.eventSource = null;
    };
  }

  disconnect(): void {
    this.eventSource?.close();
    this.eventSource = null;
  }
}

/** Structural subset of the server's teacher the chat hook needs. Every
 *  method is async: the observer lives on the server. */
export interface ChatTeacher {
  chatAnswer(utterance: string): Promise<ServerChatAnswer>;
  creativeReply(utterance: string): Promise<ServerCreativeReply>;
  /** The utterance may BE the answer to a question the observer is waiting
   *  on (rule or gap). */
  tryTeachReply(utterance: string): Promise<{ handled: boolean; message: string } | null>;
  /** Server-side grading: the SERVER computes the score with its own
   *  chaperone and holds the provenance the token refers to. */
  gradeServerSide(gradeToken: string, utterance: string, answer: string): Promise<ServerGradeOutcome>;
}

/** The remote chat teacher: answers come from the server's live observer. */
export function remoteChatTeacher(client: RemoteClient): ChatTeacher {
  return {
    chatAnswer: (utterance) => client.chat(utterance),
    creativeReply: (utterance) => client.compose(utterance),
    tryTeachReply: (utterance) => client.tryTeachReply(utterance),
    gradeServerSide: (gradeToken, utterance, answer) => client.gradeServerSide(gradeToken, utterance, answer)
  };
}
