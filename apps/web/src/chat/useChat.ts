import { useCallback, useEffect, useRef, useState } from 'react';
import type { EdgeRef } from '../teacher/TeacherAgent';
import { type ChatTeacher } from '../server/client';
import {
  loadConversations,
  loadActiveConversationId,
  saveActiveConversationId,
  createConversation,
  appendMessage,
  deleteConversation,
  type Conversation,
  type ConversationMessage
} from '../teacher/conversations';

export interface ChatController {
  conversations: Conversation[];
  activeId: string | null;
  messages: ConversationMessage[];
  /** Transient one-line status under the transcript ("the observer is asking…"). */
  status: string;
  /** True while an LLM escalation or grading round-trip is in flight. */
  pending: boolean;
  send: (text: string) => void;
  compose: (text: string) => void;
  /** Append an observer message (the teacher-answer affordance writes the
   *  learned answer directly into the transcript). */
  appendAssistant: (text: string) => void;
  selectConversation: (id: string) => void;
  newConversation: () => void;
  removeConversation: (id: string) => void;
}

/**
 * Chat with the observer.
 *
 * Owned by the app shell rather than the chat view, so an in-flight LLM
 * escalation survives navigating to the training stream and back.
 *
 * `teacher` is the remote teacher backed by the observer server
 * (server/client.ts); the hook awaits its round-trips.
 */
export function useChat(
  teacher: ChatTeacher | null,
  onTeacherChanged: () => void,
  speak?: (text: string) => void
): ChatController {
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
  const [activeId, setActiveId] = useState<string | null>(() => {
    const saved = loadActiveConversationId();
    const list = loadConversations();
    return saved !== null && list.some((c) => c.id === saved) ? saved : (list.slice(-1)[0]?.id ?? null);
  });
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);

  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  const sync = useCallback((preferredId: string | null) => {
    const list = loadConversations();
    setConversations(list);
    const wanted = preferredId ?? activeIdRef.current;
    const conversation = list.find((c) => c.id === wanted) ?? list.slice(-1)[0] ?? null;
    setActiveId(conversation?.id ?? null);
    setMessages(conversation?.messages ?? []);
  }, []);

  useEffect(() => {
    sync(null);
  }, [sync, teacher]);

  const ensureConversation = useCallback((): string => {
    const current = activeIdRef.current;
    if (current !== null && conversationsRef.current.some((c) => c.id === current)) return current;
    const conversation = createConversation();
    setConversations((prev) => [...prev, conversation]);
    setActiveId(conversation.id);
    return conversation.id;
  }, []);

  /**
   * Append the exchange to an EXPLICIT conversation. The id is captured at
   * SEND time by every caller: the creative/hybrid/grade paths resolve after
   * an LLM round-trip, so routing by the then-current active conversation
   * would land the exchange in whatever conversation the user switched to.
   */
  /**
   * The user's message lands in the transcript IMMEDIATELY, before any
   * teacher round-trip — a slow or unreachable server must never leave the
   * content area empty while the sidebar already shows the conversation.
   */
  const pushUser = useCallback(
    (conversationId: string, text: string) => {
      appendMessage(conversationId, { role: 'user', text });
      sync(conversationId);
    },
    [sync]
  );

  /** Append the observer's reply (or an error bubble) to the conversation. */
  const appendObserver = useCallback(
    (
      conversationId: string,
      reply: {
        text: string;
        mode?: ConversationMessage['mode'];
        confidence?: number | null;
        score?: number | null;
        feedback?: string | null;
        derivation?: ConversationMessage['derivation'];
        ruleIds?: string[];
        steps?: number;
        meter?: ConversationMessage['meter'];
      }
    ) => {
      appendMessage(conversationId, {
        role: 'observer',
        text: reply.text,
        mode: reply.mode,
        confidence: reply.confidence ?? null,
        score: reply.score ?? null,
        feedback: reply.feedback ?? null,
        derivation: reply.derivation,
        ruleIds: reply.ruleIds,
        steps: reply.steps,
        meter: reply.meter
      });
      sync(conversationId);
    },
    [sync]
  );

  /** Compose + server-grade + reinforce a creative answer. */
  const gradeCreative = useCallback(
    async (
      utterance: string,
      reply: { sentence: string; confidence: number | null; seedTraceIds: string[]; edges?: EdgeRef[]; templateIds: string[]; ruleIds?: string[]; meter?: ConversationMessage['meter']; gradeToken?: string },
      conversationId: string
    ) => {
      if (teacher === null) return;
      const gradeToken = reply.gradeToken;
      if (gradeToken === undefined || gradeToken.length === 0) {
        // No token means there is nothing the server is willing to grade
        // against — say so rather than sending bare ids.
        appendObserver(conversationId, {
          text: 'grading unavailable — the answer has no server grade token; ask again',
          mode: 'decline'
        });
        setStatus('');
        return;
      }
      setPending(true);
      setStatus('the observer is composing from its own memories…');
      try {
        // THE SERVER GRADES (the browser never computes a score). The token
        // names the provenance the SERVER composed from — the client sends
        // no ids, so a caller cannot redirect reinforcement.
        const full = await teacher.gradeServerSide(gradeToken, utterance, reply.sentence);
        const score = full.score;
        let feedback = full.feedback;
        if (full.graded !== null && full.graded.regradeId !== null) {
          feedback = `${feedback !== null && feedback.length > 0 ? feedback : `graded ${score?.toFixed(2)}`} — the internal check disagrees (re-grade pending)`;
        }
        appendObserver(conversationId, {
          text: reply.sentence,
          mode: 'creative',
          confidence: reply.confidence,
          score,
          feedback,
          meter: reply.meter
        });
        setStatus(
          score !== null && score >= 0.7
            ? 'good answer — the observer reinforced those memories'
            : score !== null && score <= 0.3
              ? 'weak answer — those memories were slightly weakened'
              : ''
        );
        onTeacherChanged();
      } catch (reason) {
        // A grading round-trip failure must not leave the "thinking" state
        // on forever, and it must be visible, not swallowed.
        appendObserver(conversationId, {
          text: reason instanceof Error ? reason.message : String(reason),
          mode: 'decline'
        });
        setStatus('');
      } finally {
        setPending(false);
      }
    },
    [teacher, appendObserver, onTeacherChanged]
  );

  const send = useCallback(
    async (raw: string) => {
      const utterance = raw.trim();
      if (teacher === null || utterance.length === 0) return;
      // The exchange's home is fixed at SEND time — the grade/hybrid paths
      // below resolve after an LLM round-trip, during which the user may
      // switch conversations. Routing by the push-time active conversation
      // would strand the exchange in the wrong thread.
      const conversationId = ensureConversation();
      // The user's message renders IMMEDIATELY — a slow or unreachable
      // teacher must never leave the content area empty.
      pushUser(conversationId, utterance);
      void (async () => {
        try {
          // R11: CLOSE THE ASK → TOLD → OWN LOOP (rule questions AND
          // unanswered gaps — the server carries the teach-reply surface
          // through /api/teach-reply). Guard questions in local browser mode too
          // so background pendingRuleQuestions never hijack normal user questions.
          const isUserQuestion =
            utterance.endsWith('?') ||
            /^(?:how|what|whats|what's|who|whos|who's|where|wheres|where's|when|why|which|can|could|is|are|do|does|did|will|would|should|have|has)\b/i.test(
              utterance
            );
          const taught = isUserQuestion ? null : await teacher.tryTeachReply(utterance);
          if (taught !== null && taught.message.length > 0) {
            speak?.(taught.message);
            appendObserver(conversationId, { text: taught.message });
            setStatus('');
            onTeacherChanged();
            return;
          }
          const answer = await teacher.chatAnswer(utterance);

          if (answer.mode === 'creative') {
            await gradeCreative(utterance, {
              sentence: answer.response,
              confidence: answer.confidence,
              seedTraceIds: answer.seedTraceIds,
              edges: answer.provenance.edges,
              templateIds: answer.templateIds,
              ruleIds: answer.provenance.ruleIds,
              meter: answer.speech?.meter,
              gradeToken: answer.gradeToken
            }, conversationId);
            return;
          }

          const text = answer.mode === 'decline' ? "I haven't learned that yet." : answer.response;
          if (answer.mode !== 'decline') speak?.(text);
          // R8: rewrite derivations travel with the message — the chat can
          // unfold "show your work" (a bounded prefix of the trace: 32 steps
          // keep the stored conversation small; the whole derivation is
          // bounded at 200 by the engine anyway).
          const operator = answer.mode === 'operator' && answer.operator !== null ? answer.operator : null;
          // The stored trace keeps only what the UI renders (rule + result);
          // `before` roughly doubles the payload (measured ~3.8 KB per math
          // exchange at the 32-step cap) and ChatView never shows it.
          const derivation =
            operator !== null && operator.kind === 'rewrite'
              ? operator.trace.slice(0, 32).map((step) => ({ ruleId: step.ruleId, after: step.after }))
              : undefined;
          appendObserver(conversationId, {
            text,
            mode: answer.mode,
            confidence: answer.mode === 'memorized' ? answer.confidence : null,
            derivation,
            ruleIds: operator !== null && operator.kind === 'rewrite' ? operator.ruleIds : undefined,
            steps: operator !== null && operator.kind === 'rewrite' ? operator.steps : undefined,
            meter: answer.speech?.meter
          });
          setStatus('');
          onTeacherChanged();
        } catch (reason) {
          const message = reason instanceof Error ? reason.message : String(reason);
          appendObserver(conversationId, { text: message, mode: 'decline' });
          setStatus('');
        }
      })();
    },
    [teacher, gradeCreative, onTeacherChanged, speak, pushUser, appendObserver]
  );

  /** Force a composed (creative) answer regardless of what recall would do. */
  const compose = useCallback(
    async (raw: string) => {
      if (teacher === null) return;
      const utterance = raw.trim().length > 0 ? raw.trim() : 'tell me something new';
      const conversationId = ensureConversation();
      pushUser(conversationId, utterance);
      try {
        const reply = await teacher.creativeReply(utterance);
        if (reply.sentence.trim().length === 0) {
          setStatus('the observer has no words to compose with yet');
          return;
        }
        await gradeCreative(utterance, reply, conversationId);
      } catch (reason) {
        appendObserver(conversationId, { text: reason instanceof Error ? reason.message : String(reason), mode: 'decline' });
        setStatus('');
      }
    },
    [teacher, gradeCreative, ensureConversation, pushUser, appendObserver]
  );

  const selectConversation = useCallback(
    (id: string) => {
      saveActiveConversationId(id);
      setStatus('');
      sync(id);
    },
    [sync]
  );

  const newConversation = useCallback(() => {
    const conversation = createConversation();
    setConversations((prev) => [...prev, conversation]);
    setActiveId(conversation.id);
    setMessages([]);
    setStatus('');
  }, []);

  const removeConversation = useCallback(
    (id: string) => {
      deleteConversation(id);
      sync(null);
    },
    [sync]
  );

  const appendAssistant = useCallback(
    (text: string) => {
      // Persist through the same conversation store as every other message:
      // a React-state-only append vanished on the next sync (conversation
      // switch or reload).
      const conversationId = ensureConversation();
      appendMessage(conversationId, { role: 'observer', text, mode: 'hybrid', confidence: null });
      sync(conversationId);
    },
    [ensureConversation, sync]
  );

  return {
    conversations,
    activeId,
    messages,
    status,
    pending,
    send,
    compose,
    appendAssistant,
    selectConversation,
    newConversation,
    removeConversation
  };
}
