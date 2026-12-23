import { useCallback, useRef, useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useChatStore } from '../stores/chatStore';
import { useAuthStore } from '../stores/authStore';
import { useTodoStore } from '../stores/todoStore';
import { useCalendarStore } from '../stores/calendarStore';
import { useWorkspaceStore } from '../stores/workspaceStore';
import { streamChat, attachTask, HttpError, type ChatEvent } from '../services/chat';
import { agentSessionId, createSession, getSessionHistory, listAgentSessions, stopTask, type HistoryMessage } from '../services/api';
import { getChatSessionId, saveChatSessionId, getPendingTask, savePendingTask, type PendingTask } from '../services/tokenStorage';
import { closeAgentChat, followAgentChat, inAgentChat, sendToAgent, stopAgent } from '../services/agentChat';
import { useAgentStore } from '../stores/agentStore';
import { makeId, uuid } from '../lib/utils';
import { convertAttachments } from '../lib/imageUtils';
import type { Message, ToolCallStatus, ImageAttachment } from '../types';
import { getActivityLabel } from '../types';

interface QueuedMessage {
  text: string;
  attachments?: ImageAttachment[];
}

function historyToMessage(m: HistoryMessage): Message {
  return {
    id: String(m.id),
    role: m.role,
    content: m.text,
    timestamp: new Date(m.ts_ms).toISOString(),
    status: 'complete',
    toolCalls: m.tool_calls?.length
      ? m.tool_calls.map((tc) => ({
          toolName: tc.name || 'tool',
          callId: tc.id,
          displayName: getActivityLabel(tc.name || 'tool'),
          status: 'completed' as const,
        }))
      : undefined,
  };
}

const RECONNECT_DELAY_MS = 3000;

type SubmitAttachments = { name: string; media_type: string; data: string }[];

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    if (signal.aborted) return abort();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); abort(); });
  });
}

function isConnected(): boolean {
  return useAuthStore.getState().isAuthenticated;
}

/** Ensures that the computer's calendar data shown in Today reflects agent edits. */
function refreshAppData(toolNames: Set<string>) {
  const names = [...toolNames].join(' ');
  if (/calendar|task|todo|remind/i.test(names)) {
    useCalendarStore.getState().fetchEvents();
    useTodoStore.getState().fetchTodos();
  }
}

export function useChat() {
  const messages = useChatStore((s) => s.messages);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const activeAgent = useChatStore((s) => s.activeAgent);
  const error = useChatStore((s) => s.error);
  const addMessage = useChatStore((s) => s.addMessage);
  const updateMessage = useChatStore((s) => s.updateMessage);
  const appendChunk = useChatStore((s) => s.appendChunk);
  const setStreaming = useChatStore((s) => s.setStreaming);
  const setActiveAgent = useChatStore((s) => s.setActiveAgent);
  const setError = useChatStore((s) => s.setError);
  const setMessages = useChatStore((s) => s.loadMessages);
  const addToolCall = useChatStore((s) => s.addToolCall);
  const updateToolCall = useChatStore((s) => s.updateToolCall);
  const setExecutionMeta = useChatStore((s) => s.setExecutionMeta);
  const clear = useChatStore((s) => s.clear);
  const hasMore = useChatStore((s) => s.hasMore);
  const isLoadingMore = useChatStore((s) => s.isLoadingMore);
  const setHasMore = useChatStore((s) => s.setHasMore);
  const setCacheLoaded = useChatStore((s) => s.setCacheLoaded);
  const setRemoteSyncResolved = useChatStore((s) => s.setRemoteSyncResolved);
  const setLastSyncedAt = useChatStore((s) => s.setLastSyncedAt);

  const computerId = useAuthStore((s) => s.computer?.id ?? null);
  const abortRef = useRef<AbortController | null>(null);
  const taskRef = useRef<PendingTask | null>(null);
  const queueRef = useRef<QueuedMessage[]>([]);
  const processingRef = useRef(false);
  const processMessageRef = useRef<((text: string, attachments?: ImageAttachment[], skipUserMsg?: boolean) => Promise<boolean>) | undefined>(undefined);
  const loadGenRef = useRef(0);
  const loadHistoryRef = useRef<(() => Promise<void>) | undefined>(undefined);
  // Chunk batching — accumulate chunks and flush every 50ms instead of per-character
  const chunkBufferRef = useRef('');
  const chunkTargetRef = useRef('');
  const chunkFlushRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    queueRef.current = [];
    processingRef.current = false;
    loadGenRef.current++;
  }, [computerId]);

  const flushChunks = useCallback(() => {
    chunkFlushRef.current = null;
    const buf = chunkBufferRef.current;
    const target = chunkTargetRef.current;
    if (buf && target) {
      chunkBufferRef.current = '';
      appendChunk(target, buf);
    }
  }, [appendChunk]);

  // Process queued messages — merges multiple pending messages into one request
  const processQueue = useCallback(() => {
    if (processingRef.current || queueRef.current.length === 0) return;
    const pending = queueRef.current.splice(0);
    const mergedText = pending.map((m) => m.text).join('\n');
    const mergedAttachments = pending.flatMap((m) => m.attachments ?? []);
    processMessageRef.current?.(
      mergedText,
      mergedAttachments.length > 0 ? mergedAttachments : undefined,
      true,
    );
  }, []);

  /**
   * Follows one hand-off until the computer's task store reports it finished.
   * The connection only carries progress: whenever it ends early the phone
   * resubmits the same task ID (idempotent) or resumes from its last cursor.
   */
  const runTurn = useCallback(async (task: PendingTask, attachments: SubmitAttachments = []): Promise<boolean> => {
    processingRef.current = true;
    setError(null);
    taskRef.current = task;
    await savePendingTask(task);

    const assistantId = makeId();
    addMessage({
      id: assistantId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString(),
      status: 'streaming',
      toolCalls: [],
    });
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = Date.now();
    const toolNames = new Set<string>();
    let accepted = false;
    let finished = false;

    const onEvent = (event: ChatEvent) => {
      const d = event.data;
      switch (event.type) {
        case 'task':
          accepted = true;
          if (d.session_id) {
            task.sessionId = d.session_id;
            saveChatSessionId(d.session_id);
          }
          break;

        case 'cursor':
          task.cursor = d.cursor;
          savePendingTask(task);
          break;

        case 'session':
          if (d.session_id) saveChatSessionId(d.session_id);
          break;

        case 'text':
          if (d.delta) {
            chunkTargetRef.current = assistantId;
            chunkBufferRef.current += d.delta;
            if (!chunkFlushRef.current) {
              chunkFlushRef.current = setTimeout(flushChunks, 50);
            }
          }
          break;

        case 'tool_use_start':
        case 'tool_start':
        case 'tool_use': {
          const msg = useChatStore.getState().messages.find((m) => m.id === assistantId);
          if (!d.name || msg?.toolCalls?.some((tc) => tc.callId === d.id)) break;
          toolNames.add(d.name);
          const toolCall: ToolCallStatus = {
            toolName: d.name,
            callId: d.id,
            displayName: getActivityLabel(d.name),
            status: 'running',
          };
          addToolCall(assistantId, toolCall);
          break;
        }

        case 'tool_result':
          updateToolCall(assistantId, (tc) => tc.callId === d.id, {
            status: d.ok === false ? 'failed' : 'completed',
            resultPreview: d.error_preview ?? undefined,
          });
          break;

        case 'warning':
          // The approval card shows these two.
          if (d.message && !/^(Waiting for approval:|Approval granted)/.test(d.message)) setError(d.message);
          break;

        case 'error':
          // Only the task's own final status ends the turn; other errors are the connection's.
          if (d.task_status) {
            finished = true;
            setError(d.error || 'An error occurred');
            updateMessage(assistantId, { status: 'error' });
          }
          break;

        case 'done': {
          finished = true;
          if (chunkFlushRef.current) clearTimeout(chunkFlushRef.current);
          flushChunks();
          const msg = useChatStore.getState().messages.find((m) => m.id === assistantId);
          if (!msg?.content && d.answer) updateMessage(assistantId, { content: d.answer });
          if (d.session_id) saveChatSessionId(d.session_id);
          updateToolCall(assistantId, (tc) => tc.status === 'running', { status: 'completed' });
          setExecutionMeta(assistantId, {
            durationMs: Date.now() - startedAt,
            turns: d.turns,
            toolCallsCount: toolNames.size,
          });
          break;
        }
      }
    };

    const resetReply = () => {
      if (chunkFlushRef.current) clearTimeout(chunkFlushRef.current);
      chunkFlushRef.current = null;
      chunkBufferRef.current = '';
      task.cursor = 0;
      updateMessage(assistantId, { content: '', toolCalls: [], status: 'streaming' });
    };

    const submit = () => {
      resetReply();
      return streamChat(
        { task_id: task.taskId, prompt: task.prompt, session_id: task.sessionId, attachments },
        onEvent,
        controller.signal,
      );
    };

    try {
      for (let attempt = 0; ; attempt++) {
        try {
          if (attempt > 0) await sleep(RECONNECT_DELAY_MS, controller.signal);
          if (accepted) {
            // Replaying the durable log from zero avoids gaps or duplicate text
            // if the connection drops between a progress event and its cursor.
            resetReply();
            await attachTask(task.taskId, 0, onEvent, controller.signal);
          } else {
            await submit();
          }
        } catch (err) {
          if (err instanceof HttpError || (err instanceof Error && err.name === 'AbortError')) throw err;
        }
        if (finished) break;
        setError('Connection lost. Your computer is still working — reconnecting…');
      }
      if (useChatStore.getState().error?.startsWith('Connection lost')) setError(null);
      await savePendingTask(null);

      const finalMsg = useChatStore.getState().messages.find((m) => m.id === assistantId);
      if (finalMsg?.status === 'streaming') updateMessage(assistantId, { status: 'complete' });
      refreshAppData(toolNames);
      return true;
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return false;
      await savePendingTask(null);
      setError(err instanceof Error ? err.message : 'Failed to get response');
      updateMessage(assistantId, {
        status: 'error',
        content:
          useChatStore.getState().messages.find((m) => m.id === assistantId)?.content
          || 'Sorry, something went wrong. Please try again.',
      });
      return false;
    } finally {
      if (chunkFlushRef.current) clearTimeout(chunkFlushRef.current);
      flushChunks();
      setStreaming(false);
      setActiveAgent(null);
      if (abortRef.current === controller) abortRef.current = null;
      if (taskRef.current === task) taskRef.current = null;
      processingRef.current = false;
      setTimeout(() => processQueue(), 0);
    }
  }, []);

  const processMessage = useCallback(
    async (text: string, attachments?: ImageAttachment[], skipUserMsg = false): Promise<boolean> => {
      if (!isConnected()) return false;

      if (!skipUserMsg) {
        addMessage({
          id: makeId(),
          role: 'user',
          content: text.trim(),
          timestamp: new Date().toISOString(),
          status: 'complete',
          attachments: attachments && attachments.length > 0 ? attachments : undefined,
        });
      }

      let sessionId = await getChatSessionId();
      const { workspaceId } = useWorkspaceStore.getState();
      if (!sessionId && workspaceId) {
        processingRef.current = true;
        try {
          sessionId = await createSession(workspaceId);
          await saveChatSessionId(sessionId);
        } catch (err) {
          processingRef.current = false;
          setError(err instanceof Error ? err.message : 'Failed to start the chat');
          return false;
        }
      }

      const images = attachments && attachments.length > 0 ? await convertAttachments(attachments) : [];
      return runTurn(
        { taskId: uuid(), prompt: text.trim(), sessionId, cursor: 0 },
        images.map((img, i) => ({
          name: `image-${i + 1}.${img.media_type.split('/')[1] || 'jpg'}`,
          media_type: img.media_type,
          data: img.data,
        })),
      );
    },
    [runTurn],
  );

  processMessageRef.current = processMessage;

  // Public send: accepts messages anytime, queues if busy
  const sendMessage = useCallback(
    async (text: string, attachments?: ImageAttachment[]): Promise<boolean> => {
      if (!text.trim() && (!attachments || attachments.length === 0)) return false;

      if (!inAgentChat()) {
        // The computer could not be asked about this agent chat when it was opened.
        const chatId = await getChatSessionId();
        if (chatId && agentSessionId(chatId)) await loadHistoryRef.current?.();
        if (!inAgentChat() && chatId && chatId === await getChatSessionId() && agentSessionId(chatId)) return false;
      }
      const { agent } = useAgentStore.getState();
      const starting = !useChatStore.getState().messages.length && !useWorkspaceStore.getState().workspaceId;
      if (inAgentChat() || (agent && starting)) return sendToAgent(text.trim(), attachments);

      if (processingRef.current) {
        addMessage({
          id: makeId(),
          role: 'user',
          content: text.trim(),
          timestamp: new Date().toISOString(),
          status: 'complete',
          attachments: attachments && attachments.length > 0 ? attachments : undefined,
        });
        queueRef.current.push({ text: text.trim(), attachments });
        return true;
      }

      return processMessage(text, attachments);
    },
    [processMessage, addMessage],
  );

  const stopStreaming = useCallback(() => {
    if (useAgentStore.getState().session) return stopAgent();
    const task = taskRef.current;
    if (task) {
      stopTask(task.taskId).catch((err) => console.warn('[Chat] Stop failed:', err));
      savePendingTask(null);
    }
    abortRef.current?.abort();
    abortRef.current = null;
    const streamingMsg = useChatStore.getState().messages.find((m) => m.status === 'streaming');
    if (streamingMsg) updateMessage(streamingMsg.id, { status: 'complete' });
    setStreaming(false);
    setActiveAgent(null);
    processingRef.current = false;
    setTimeout(() => processQueue(), 0);
  }, [processQueue]);

  /** Starts a new conversation, optionally in a workspace; the old one stays on the computer. */
  const clearHistory = useCallback(async (workspaceId: string | null = null) => {
    abortRef.current?.abort();
    abortRef.current = null;
    queueRef.current = [];
    processingRef.current = false;
    closeAgentChat();
    await savePendingTask(null);
    await saveChatSessionId(null);
    clear();
    useWorkspaceStore.setState({ workspaceId });
    setHasMore(false);
  }, []);

  const openSession = useCallback(async (sessionId: string) => {
    const session = useWorkspaceStore.getState().sessions?.find((s) => s.id === sessionId);
    await clearHistory(session?.workspace_id);
    setRemoteSyncResolved(false);
    await saveChatSessionId(sessionId);
    await loadHistory();
  }, [clearHistory]);

  const dismissError = useCallback(() => setError(null), []);

  const loadHistory = useCallback(async (_opts: { force?: boolean } = {}) => {
    const myGen = ++loadGenRef.current;
    setHasMore(false);
    try {
      const sessionId = isConnected() ? await getChatSessionId() : null;
      if (!sessionId) return;
      const agentSession = agentSessionId(sessionId);
      if (agentSession) {
        const sessions = await listAgentSessions().catch((err) => {
          if (loadGenRef.current === myGen) setError(err.message);
          throw err;
        });
        const session = sessions.find((s) => s.id === agentSession);
        if (loadGenRef.current !== myGen || await getChatSessionId() !== sessionId) return;
        if (session) void followAgentChat(session);
        else await saveChatSessionId(null);
        return;
      }
      const resp = await getSessionHistory(sessionId);
      if (loadGenRef.current !== myGen || processingRef.current) return;
      setMessages(resp.messages.filter((m) => m.text).map(historyToMessage));
      setLastSyncedAt(Date.now());
      const pending = await getPendingTask();
      if (pending && loadGenRef.current === myGen && !processingRef.current) {
        if (resp.messages.some((m) => m.role === 'assistant' && m.task_id === pending.taskId)) savePendingTask(null);
        else runTurn(pending);
      }
    } catch (err) {
      console.warn('[Chat] History load failed:', err);
    } finally {
      if (loadGenRef.current === myGen) {
        setCacheLoaded(true);
        setRemoteSyncResolved(true);
      }
    }
  }, []);

  loadHistoryRef.current = loadHistory;

  // History is loaded in full, so there is nothing older to page in.
  const loadMore = useCallback(async () => {}, []);

  const loadUntilMessage = useCallback(
    async (messageId: string) => useChatStore.getState().messages.some((m) => m.id === messageId),
    [],
  );

  // Reload when returning to the foreground: the computer keeps working while the phone sleeps.
  useEffect(() => {
    let prev = AppState.currentState;
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      const wasBackground = /inactive|background/.test(prev);
      prev = next;
      if (wasBackground && next === 'active' && !processingRef.current) loadHistory();
    });
    return () => sub.remove();
  }, [loadHistory]);

  return {
    messages,
    isStreaming,
    activeAgent,
    error,
    sendMessage,
    stopStreaming,
    clearHistory,
    openSession,
    dismissError,
    loadHistory,
    loadMore,
    loadUntilMessage,
    hasMore,
    isLoadingMore,
  };
}
