/**
 * THE SEND-TIME ROUTING CONTRACT: an exchange belongs to the conversation
 * that was active when it was SENT, even when the user switches
 * conversations while the grade is still in flight.
 *
 * The grade arrives asynchronously because THE SERVER computes it
 * (`gradeServerSide`) — the browser never grades and never calls an LLM, so
 * there is no fetch to mock here and no in-browser teacher internals to
 * stand up. That is the point: this suite used to prove the contract
 * through two browser-side model paths (an LLM grader and the hybrid
 * escalation), and both are gone. The contract is unchanged and still
 * worth pinning; only the thing that makes the answer late has moved to
 * where it belongs.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useChat } from './useChat';
import type { ChatTeacher, ServerChatAnswer } from '../server/client';
import { loadConversations } from '../teacher/conversations';

/** A gate the test opens when it wants the server's grade to come back. */
function deferred(): { promise: Promise<void>; release: () => void } {
  let release: (() => void) | null = null;
  const promise = new Promise<void>((resolve) => {
    release = () => resolve();
  });
  return { promise, release: () => release?.() };
}

const creativeAnswer = (): ServerChatAnswer =>
  ({
    mode: 'creative',
    response: 'the sky remembers the rain.',
    confidence: 0.8,
    seedTraceIds: ['trace-1'],
    seedCount: 1,
    grounded: false,
    provenance: { traceIds: ['trace-1'], edges: [] },
    templateIds: [],
    ruleIds: [],
    gradeToken: 'test-grade-token'
  }) as unknown as ServerChatAnswer;

/**
 * A remote-teacher stand-in: it composes, and its grade comes back only
 * when the test releases the gate — exactly the shape of a server round
 * trip, with no provider and no memory internals.
 */
function serverTeacher(gate?: Promise<void>): ChatTeacher {
  return {
    chatAnswer: async () => creativeAnswer(),
    creativeReply: async () => {
      throw new Error('unused');
    },
    tryTeachReply: async () => null,
    gradeServerSide: async () => {
      await gate;
      return {
        score: 0.9,
        feedback: 'good answer',
        graded: { stored: true, weight: 1, disagreement: false, regradeId: null }
      };
    }
  };
}

describe('useChat async conversation routing', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('routes an answer graded mid-flight to the send-time conversation', async () => {
    const gate = deferred();
    const teacher = serverTeacher(gate.promise);
    const { result } = renderHook(() => useChat(teacher, jest.fn()));

    act(() => {
      result.current.send('hello');
    });
    const originalId = result.current.activeId;
    expect(originalId).not.toBeNull();

    // The user switches conversations while the server's grade is in flight.
    act(() => {
      result.current.newConversation();
    });
    expect(result.current.activeId).not.toBe(originalId);

    await act(async () => {
      gate.release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await waitFor(() => {
      const conversations = loadConversations();
      const original = conversations.find((c) => c.id === originalId);
      const other = conversations.find((c) => c.id !== originalId);
      expect(original?.messages.some((m) => m.role === 'observer' && m.mode === 'creative')).toBe(true);
      expect(other?.messages.length ?? 0).toBe(0);
    });
  });

  it('clears pending and shows the failure when the server grade rejects', async () => {
    const teacher: ChatTeacher = {
      ...serverTeacher(),
      gradeServerSide: async () => {
        throw new Error('the server grade failed');
      }
    };
    const { result } = renderHook(() => useChat(teacher, jest.fn()));

    await act(async () => {
      result.current.send('hello');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await waitFor(() => {
      expect(result.current.pending).toBe(false);
    });
    const conversation = loadConversations().find((c) => c.id === result.current.activeId);
    expect(conversation?.messages.some((m) => m.text.includes('the server grade failed'))).toBe(true);
  });

  it('never grades in the browser: grading goes through the server surface only', async () => {
    const fetchSpy = jest.fn(async () => {
      throw new Error('the browser must not call an LLM');
    });
    global.fetch = fetchSpy as unknown as typeof fetch;
    const teacher = serverTeacher();
    const { result } = renderHook(() => useChat(teacher, jest.fn()));

    await act(async () => {
      result.current.send('hello');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await waitFor(() => {
      const original = loadConversations().find((c) => c.id === result.current.activeId);
      expect(original?.messages.some((m) => m.role === 'observer' && m.mode === 'creative')).toBe(true);
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
