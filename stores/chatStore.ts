import { create } from 'zustand';
import type { Message, ToolCallStatus, PlanInfo, ExecutionMeta, WaitingState } from '../types';

interface ChatState {
  messages: Message[];
  isStreaming: boolean;
  activeAgent: string | null;
  error: string | null;
  hasMore: boolean;
  isLoadingMore: boolean;

  // ── Load-state flags (for cold-start flicker fix) ──
  // `cacheLoaded` flips true once the user-scoped SQLite cache read has been
  // attempted, so render can show cached history before remote reconciliation.
  cacheLoaded: boolean;
  // `remoteSyncResolved` flips true after the first server sync attempt
  // completes (success OR failure). EmptyState should only render when this
  // is true (we know the empty state is real, not still-loading).
  remoteSyncResolved: boolean;
  // Timestamp of last successful server sync; used for freshness gating
  // so we don't re-fetch on every mount/resume within a short window.
  lastSyncedAt: number | null;

  addMessage: (msg: Message) => void;
  updateMessage: (id: string, updates: Partial<Message>) => void;
  appendChunk: (id: string, chunk: string) => void;
  setStreaming: (streaming: boolean) => void;
  setActiveAgent: (agent: string | null) => void;
  setError: (error: string | null) => void;
  loadMessages: (messages: Message[]) => void;
  removeMessages: (ids: string[]) => void;
  clear: () => void;
  resetForAuthChange: () => void;
  prependMessages: (msgs: Message[]) => void;
  setHasMore: (hasMore: boolean) => void;
  setLoadingMore: (loading: boolean) => void;
  setCacheLoaded: (loaded: boolean) => void;
  setRemoteSyncResolved: (resolved: boolean) => void;
  setLastSyncedAt: (t: number) => void;

  // Tool call actions
  addToolCall: (messageId: string, toolCall: ToolCallStatus) => void;
  updateToolCall: (
    messageId: string,
    matcher: (tc: ToolCallStatus) => boolean,
    updates: Partial<ToolCallStatus>,
  ) => void;

  // Plan / execution / waiting
  setPlan: (messageId: string, plan: PlanInfo) => void;
  setExecutionMeta: (messageId: string, meta: ExecutionMeta) => void;
  setWaitingState: (messageId: string, state: WaitingState | undefined) => void;
}

export const useChatStore = create<ChatState>((set) => ({
  messages: [],
  isStreaming: false,
  activeAgent: null,
  error: null,
  hasMore: true,
  isLoadingMore: false,
  cacheLoaded: false,
  remoteSyncResolved: false,
  lastSyncedAt: null,

  addMessage: (msg) =>
    set((s) => ({ messages: [...s.messages, msg] })),

  updateMessage: (id, updates) =>
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === id ? { ...m, ...updates } : m,
      ),
    })),

  appendChunk: (id, chunk) =>
    set((s) => {
      // O(1) find via reverse scan — streaming message is always near the end
      const msgs = s.messages;
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].id === id) {
          const updated = [...msgs];
          updated[i] = { ...msgs[i], content: msgs[i].content + chunk };
          return { messages: updated };
        }
      }
      return s; // not found — no-op
    }),

  setStreaming: (streaming) => set({ isStreaming: streaming }),

  setActiveAgent: (agent) => set({ activeAgent: agent }),

  setError: (error) => set({ error }),

  loadMessages: (messages) => set({ messages }),

  removeMessages: (ids) =>
    set((s) => {
      const idSet = new Set(ids);
      return { messages: s.messages.filter((m) => !idSet.has(m.id)) };
    }),

  // User "clear chat history" action: post-clear state is *confirmed empty*,
  // so we keep cacheLoaded/remoteSyncResolved=true and stamp lastSyncedAt
  // (otherwise the render would fall back to <ChatSkeleton/> after clearing).
  clear: () =>
    set({
      messages: [],
      isStreaming: false,
      activeAgent: null,
      error: null,
      hasMore: true,
      isLoadingMore: false,
      cacheLoaded: true,
      remoteSyncResolved: true,
      lastSyncedAt: Date.now(),
    }),

  resetForAuthChange: () =>
    set({
      messages: [],
      isStreaming: false,
      activeAgent: null,
      error: null,
      hasMore: true,
      isLoadingMore: false,
      cacheLoaded: false,
      remoteSyncResolved: false,
      lastSyncedAt: null,
    }),

  prependMessages: (older) =>
    set((s) => {
      const existingIds = new Set(s.messages.map((m) => m.id));
      const unique = older.filter((m) => !existingIds.has(m.id));
      return { messages: [...unique, ...s.messages] };
    }),
  setHasMore: (hasMore) => set({ hasMore }),
  setLoadingMore: (loading) => set({ isLoadingMore: loading }),
  setCacheLoaded: (loaded) => set({ cacheLoaded: loaded }),
  setRemoteSyncResolved: (resolved) => set({ remoteSyncResolved: resolved }),
  setLastSyncedAt: (t) => set({ lastSyncedAt: t }),

  addToolCall: (messageId, toolCall) =>
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId
          ? { ...m, toolCalls: [...(m.toolCalls || []), toolCall] }
          : m,
      ),
    })),

  updateToolCall: (messageId, matcher, updates) =>
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId
          ? {
              ...m,
              toolCalls: (m.toolCalls || []).map((tc) =>
                matcher(tc) ? { ...tc, ...updates } : tc,
              ),
            }
          : m,
      ),
    })),

  setPlan: (messageId, plan) =>
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId ? { ...m, plan } : m,
      ),
    })),

  setExecutionMeta: (messageId, meta) =>
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId ? { ...m, executionMeta: meta } : m,
      ),
    })),

  setWaitingState: (messageId, state) =>
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === messageId ? { ...m, waitingState: state } : m,
      ),
    })),
}));
