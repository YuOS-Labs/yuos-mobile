import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { Redirect, useRouter } from "expo-router";
import {
  ArrowUp,
  X,
  AlertTriangle,
  Square,
  ArrowDown,
  RefreshCw,
  Paperclip,
  Alarm,
  Calendar,
  CheckSquare,
  Checklist,
} from '../../components/ui/symbols';

const YU_ICON_SRC = (require('../../assets/icon.png') as { uri: string }).uri;
import { useAuthStore } from "../../stores/authStore";
import { useChat } from "../../hooks/useChat";
import { MarkdownRenderer } from "../../components/chat/MarkdownRenderer";
import { INPUT_MAX_LENGTH, CHAR_COUNT_VISIBLE_THRESHOLD } from "../../constants/chat";
import type { Message, ToolCallStatus, WaitingState } from "../../types";
import type { ImageAttachment } from "../../hooks/useImagePicker";
import { ChatSkeleton } from "../../components/chat/ChatSkeleton";
import { useShortcutEvent } from "../../hooks/useShortcutEvent";
import { SHORTCUT_EVENTS } from "../../hooks/useKeyboardShortcuts";

/** Distance from bottom (px) at which auto-scroll stays active */
const SCROLL_NEAR_BOTTOM_PX = 150;
/** Distance from bottom (px) at which the scroll-to-bottom button appears */
const SCROLL_BUTTON_VISIBLE_PX = 200;

export default function ChatPage() {
  const router = useRouter();
  const { computer: user, isLoading: authLoading } = useAuthStore();

  const {
    messages,
    isStreaming,
    error,
    sendMessage,
    stopStreaming,
    dismissError,
    loadHistory,
    loadMore,
    hasMore,
    isLoadingMore,
  } = useChat();

  const [lastFailedText, setLastFailedText] = useState<string | null>(null);

  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesContainerRef = useRef<HTMLElement>(null);
  const isNearBottomRef = useRef(true);

  // Load chat history on mount
  useEffect(() => {
    if (user && !authLoading) {
      loadHistory();
    }
  }, [user, authLoading]);

  // Auto-focus textarea on mount
  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  // Listen for prompt insertion events from WebSidebar
  useEffect(() => {
    const handler = (e: Event) => {
      const prompt = (e as CustomEvent<string>).detail;
      if (prompt) {
        setInput(prompt);
        textareaRef.current?.focus();
      }
    };
    window.addEventListener('yu:insert-prompt', handler);
    return () => window.removeEventListener('yu:insert-prompt', handler);
  }, []);

  // Keyboard shortcut: Cmd/Ctrl+K → focus input
  const handleFocusInput = useCallback(() => {
    textareaRef.current?.focus();
  }, []);
  useShortcutEvent(SHORTCUT_EVENTS.FOCUS_INPUT, handleFocusInput);

  // ─── Image attachment handling ─────────────────────────────────
  const MAX_IMAGES = 4;

  const handleFilesSelected = useCallback((files: FileList | null) => {
    if (!files) return;
    const remaining = MAX_IMAGES - attachments.length;
    const newFiles = Array.from(files).slice(0, remaining);

    for (const file of newFiles) {
      if (!file.type.startsWith('image/')) continue;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const attachment: ImageAttachment = {
            uri: reader.result as string,
            width: img.naturalWidth,
            height: img.naturalHeight,
            type: 'image',
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type,
          };
          setAttachments(prev => {
            if (prev.length >= MAX_IMAGES) return prev;
            return [...prev, attachment];
          });
        };
        img.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    }
  }, [attachments.length]);

  const removeAttachment = useCallback((uri: string) => {
    setAttachments(prev => prev.filter(a => a.uri !== uri));
  }, []);

  const handleAttachClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    handleFilesSelected(e.target.files);
    // Reset so the same file can be re-selected
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [handleFilesSelected]);

  // Drag-and-drop support
  const [isDragging, setIsDragging] = useState(false);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    handleFilesSelected(e.dataTransfer.files);
  }, [handleFilesSelected]);

  // Track scroll position to decide whether to auto-scroll + load more
  const handleMessagesScroll = useCallback(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    isNearBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_NEAR_BOTTOM_PX;

    // Load older messages when scrolled near the top
    if (el.scrollTop < 100 && hasMore && !isLoadingMore) {
      const prevHeight = el.scrollHeight;
      loadMore().then(() => {
        // Preserve scroll position after prepending messages
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight - prevHeight;
        });
      });
    }
  }, [hasMore, isLoadingMore, loadMore]);

  // Auto-scroll to bottom when near bottom and new content arrives
  const lastMessageId = messages[messages.length - 1]?.id;
  const lastContentLen = messages[messages.length - 1]?.content?.length ?? 0;
  useEffect(() => {
    if (isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [lastMessageId, lastContentLen, messages.length]);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    isNearBottomRef.current = true;
  }, []);

  // Focus textarea on mount
  useEffect(() => {
    if (user && !authLoading) {
      textareaRef.current?.focus();
    }
  }, [user, authLoading]);

  // Auto-resize textarea
  const resizeTextarea = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const maxHeight = 200; // ~6 lines then scroll
    el.style.height = Math.min(el.scrollHeight, maxHeight) + "px";
    el.style.overflowY = el.scrollHeight > maxHeight ? "auto" : "hidden";
  }, []);

  useEffect(() => {
    resizeTextarea();
  }, [input, resizeTextarea]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() && attachments.length === 0) return;
    const text = input;
    const images = attachments.length > 0 ? [...attachments] : undefined;
    setInput("");
    setAttachments([]);
    setLastFailedText(text);
    // Reset textarea height after clearing
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    const ok = await sendMessage(text, images);
    if (ok) setLastFailedText(null);
  };

  const handleRetry = async () => {
    if (!lastFailedText) return;
    dismissError();
    const text = lastFailedText;
    const ok = await sendMessage(text);
    if (ok) setLastFailedText(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  // Loading auth state
  if (authLoading) {
    return (
      <div className="flex-1 bg-surface-page dark:bg-dark-surface-page flex items-center justify-center">
        <ChatSkeleton />
      </div>
    );
  }

  // Not logged in — redirect
  if (!user) {
    return <Redirect href="/(auth)/login" />;
  }

  return (
    <div
      className="flex-1 min-h-0 bg-surface-page dark:bg-dark-surface-page flex flex-col"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >

      {/* Error Banner — sticky */}
      {error && (
        <div className="sticky top-0 z-10 max-w-3xl mx-auto w-full px-6 pt-3">
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-status-error-light dark:bg-dark-status-error-light border border-status-error-border dark:border-dark-status-error-border rounded-xl text-sm text-status-error-text dark:text-dark-status-error-text">
            <div className="flex items-center gap-2">
              <AlertTriangle size={14} className="flex-shrink-0" />
              <span>{error}</span>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              {lastFailedText && (
                <button
                  onClick={handleRetry}
                  disabled={isStreaming}
                  className="flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-md border border-status-error-border dark:border-dark-status-error-border hover:bg-status-error-light dark:hover:bg-dark-status-error-light transition-colors disabled:opacity-50"
                >
                  <RefreshCw size={12} />
                  Retry
                </button>
              )}
              <button
                onClick={dismissError}
                className="p-1 hover:bg-status-error-light dark:hover:bg-dark-status-error-light rounded-md transition-colors"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <main
        ref={messagesContainerRef}
        onScroll={handleMessagesScroll}
        className="flex-1 min-h-0 overflow-y-auto relative flex flex-col"
      >
        <div className="max-w-3xl mx-auto w-full px-6 py-6 pb-[120px] animate-content-fade-in flex-1 flex flex-col">
          {/* Loading more indicator */}
          {isLoadingMore && (
            <div className="flex justify-center py-3">
              <div className="h-5 w-5 rounded-full border-2 border-primary-300 border-t-primary-600 animate-spin" />
            </div>
          )}
          {messages.length === 0 && !isStreaming ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center">
              <img src={YU_ICON_SRC} alt="Yu" className="w-14 h-14 rounded-2xl mb-4 border border-border-subtle dark:border-dark-border-subtle" />
              <p className="text-xl font-medium text-ink-primary dark:text-dark-ink-primary mb-6">What can I help you with?</p>
              <div className="grid grid-cols-2 gap-3 max-w-[400px] w-full">
                {[
                  { icon: Calendar, label: "What's on my calendar today?" },
                  { icon: CheckSquare, label: 'What are my pending to-dos?' },
                  { icon: Alarm, label: 'Remind me to stretch in an hour' },
                  { icon: Checklist, label: 'Plan my day' },
                ].map((pill) => (
                  <button
                    key={pill.label}
                    type="button"
                    onClick={() => { setInput(pill.label); textareaRef.current?.focus(); }}
                    className="min-h-14 flex items-center gap-3 px-4 py-3 text-left bg-surface-raised dark:bg-dark-surface-raised border border-border-subtle dark:border-dark-border-subtle rounded-xl hover:bg-surface-sunken dark:hover:bg-dark-surface-sunken transition-colors cursor-pointer"
                  >
                    <pill.icon size={20} className="text-primary-500 shrink-0" />
                    <span className="text-sm font-medium text-ink-secondary dark:text-dark-ink-secondary">{pill.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <MessageList messages={messages} />
          )}
          <div ref={messagesEndRef} />
        </div>
      </main>

      {/* Scroll to bottom button */}
      <ScrollToBottomButton
        messagesContainer={messagesContainerRef}
        onClick={scrollToBottom}
      />

      {/* Input Area — ChatGPT-style: flex container with button as sibling */}
      <div className="sticky bottom-0 bg-gradient-to-t from-surface-page via-surface-page to-transparent dark:from-dark-surface-page dark:via-dark-surface-page">
        <div className="max-w-3xl mx-auto w-full px-6 pb-6 pt-2">
          {/* Hidden file input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFileChange}
            className="hidden"
            aria-hidden="true"
          />

          {/* Drag overlay */}
          {isDragging && (
            <div className="mb-2 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary-400 dark:border-dark-primary-400 bg-primary-50/50 dark:bg-dark-primary-50/50 py-6">
              <span className="text-sm font-medium text-primary-600 dark:text-dark-primary-600">Drop images here</span>
            </div>
          )}

          {/* Image preview strip */}
          {attachments.length > 0 && (
            <div className="flex items-center gap-2 mb-2 px-2">
              {attachments.map((att) => (
                <div key={att.uri} className="relative group/thumb flex-shrink-0">
                  <img
                    src={att.uri}
                    alt={att.fileName || "Attached image"}
                    className="h-16 w-16 rounded-lg object-cover border border-border-subtle dark:border-dark-border-subtle"
                  />
                  <button
                    type="button"
                    onClick={() => removeAttachment(att.uri)}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 flex items-center justify-center rounded-full bg-ink-primary dark:bg-dark-ink-primary text-surface-page dark:text-dark-surface-page opacity-0 group-hover/thumb:opacity-100 transition-opacity"
                    aria-label="Remove image"
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
              {attachments.length < MAX_IMAGES && (
                <button
                  type="button"
                  onClick={handleAttachClick}
                  className="h-16 w-16 flex items-center justify-center rounded-lg border-2 border-dashed border-border dark:border-dark-border text-ink-muted dark:text-dark-ink-muted hover:border-border-strong dark:hover:border-dark-border-strong hover:text-ink-secondary dark:hover:text-dark-ink-secondary transition-colors"
                  aria-label="Add another image"
                >
                  <Paperclip size={16} />
                </button>
              )}
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className="flex items-end gap-0 rounded-3xl border border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised shadow-sm transition-all duration-150"
          >
            {/* Attach button */}
            <div className="flex items-center pl-2 pb-2 flex-shrink-0">
              <button
                type="button"
                onClick={handleAttachClick}
                disabled={attachments.length >= MAX_IMAGES}
                className="w-8 h-8 flex items-center justify-center rounded-full text-ink-muted dark:text-dark-ink-muted hover:text-ink-secondary dark:hover:text-dark-ink-secondary hover:bg-surface-sunken dark:hover:bg-dark-surface-sunken transition-colors disabled:opacity-30 disabled:cursor-default"
                aria-label="Attach image"
              >
                <Paperclip size={18} />
              </button>
            </div>
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => {
                if (e.target.value.length <= INPUT_MAX_LENGTH) setInput(e.target.value);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Message Yu..."
              aria-label="Message input"
              rows={1}
              maxLength={INPUT_MAX_LENGTH}
              className="no-focus-ring flex-1 min-w-0 px-3 py-3.5 bg-transparent text-[15px] placeholder:text-ink-muted dark:placeholder:text-dark-ink-muted text-ink-primary dark:text-dark-ink-primary resize-none focus:outline-none disabled:cursor-default"
            />
            <div className="flex items-center gap-1 p-2 flex-shrink-0">
              {isStreaming && (
                <button
                  type="button"
                  onClick={stopStreaming}
                  className="w-8 h-8 flex items-center justify-center bg-ink-primary dark:bg-dark-ink-primary text-surface-page dark:text-dark-surface-page rounded-full transition-colors"
                  aria-label="Stop generating"
                >
                  <Square size={14} />
                </button>
              )}
              <button
                type="submit"
                disabled={!input.trim() && attachments.length === 0}
                className="w-8 h-8 flex items-center justify-center bg-ink-primary dark:bg-dark-ink-primary text-surface-page dark:text-dark-surface-page rounded-full transition-colors disabled:opacity-10 disabled:cursor-default"
                aria-label="Send message"
              >
                <ArrowUp size={18} />
              </button>
            </div>
          </form>
          {input.length >= CHAR_COUNT_VISIBLE_THRESHOLD && (
            <div className="flex justify-end mt-1 pr-2">
              <span className={`text-[11px] tabular-nums ${input.length >= INPUT_MAX_LENGTH ? 'text-status-error dark:text-dark-status-error' : input.length > 3500 ? 'text-status-warning dark:text-dark-status-warning' : 'text-ink-muted dark:text-dark-ink-muted'}`}>
                {input.length.toLocaleString()}/{INPUT_MAX_LENGTH.toLocaleString()}
              </span>
            </div>
          )}
        </div>
      </div>

    </div>
  );
}

// ─── Sub-components ──────────────────────────────────────────────

function ScrollToBottomButton({
  messagesContainer,
  onClick,
}: {
  messagesContainer: React.RefObject<HTMLElement | null>;
  onClick: () => void;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = messagesContainer.current;
    if (!el) return;
    const check = () => {
      const atBottom =
        el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_BUTTON_VISIBLE_PX;
      setVisible(!atBottom);
    };
    el.addEventListener("scroll", check, { passive: true });
    return () => el.removeEventListener("scroll", check);
  }, [messagesContainer]);

  if (!visible) return null;

  return (
    <div className="sticky bottom-[80px] flex justify-center pointer-events-none z-10">
      <button
        type="button"
        onClick={onClick}
        className="pointer-events-auto flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-surface-raised dark:bg-dark-surface-raised border border-border dark:border-dark-border shadow-md text-[13px] font-medium text-ink-secondary dark:text-dark-ink-secondary hover:bg-surface-sunken dark:hover:bg-dark-surface-sunken transition-colors"
        aria-label="Scroll to latest messages"
      >
        <ArrowDown size={14} />
        <span>New messages</span>
      </button>
    </div>
  );
}

function formatDateLabel(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.floor((today.getTime() - target.getTime()) / 86400000);

  const timeLabel = date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });

  let dayLabel: string;
  if (diffDays === 0) {
    dayLabel = "Today";
  } else if (diffDays === 1) {
    dayLabel = "Yesterday";
  } else if (diffDays < 7) {
    dayLabel = date.toLocaleDateString(undefined, { weekday: "long" });
  } else {
    dayLabel = date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
    });
  }

  return `${dayLabel} ${timeLabel}`;
}

function DateDivider({ date }: { date: string }) {
  return (
    <div className="flex items-center gap-3 my-6">
      <div className="flex-1 h-px bg-surface-active dark:bg-dark-surface-active" />
      <span className="text-xs font-medium text-ink-muted dark:text-dark-ink-muted uppercase tracking-wider">
        {formatDateLabel(date)}
      </span>
      <div className="flex-1 h-px bg-surface-active dark:bg-dark-surface-active" />
    </div>
  );
}

function MessageList({ messages }: { messages: Message[] }) {
  const items = useMemo(() => {
    const result: Array<{ type: "date"; date: string } | { type: "message"; msg: Message }> = [];
    let lastDate = "";

    for (const msg of messages) {
      const msgDate = msg.timestamp
        ? new Date(msg.timestamp).toDateString()
        : "";
      if (msgDate && msgDate !== lastDate) {
        result.push({ type: "date", date: msg.timestamp });
        lastDate = msgDate;
      }
      result.push({ type: "message", msg });
    }
    return result;
  }, [messages]);

  return (
    <>
      {items.map((item, i) => {
        if (item.type === "date") {
          return <DateDivider key={`date-${item.date}-${i}`} date={item.date} />;
        }
        // Uniform spacing between all messages (ChatGPT uses gap-8)
        const gapClass = i === 0 ? '' : 'mt-6';
        return (
          <div key={item.msg.id} className={gapClass}>
            <MessageBubble message={item.msg} />
          </div>
        );
      })}
    </>
  );
}

/** Messages newer than this threshold (ms) get an entry animation */
const ANIMATION_RECENCY_MS = 2000;

function MessageBubble({ message: msg }: { message: Message }) {
  const isRecent = Date.now() - new Date(msg.timestamp).getTime() < ANIMATION_RECENCY_MS;
  const animClass = isRecent ? 'animate-message-in' : '';

  if (msg.role === "user") {
    // ChatGPT-style: right-aligned subtle pill, no heavy bubble
    return (
      <div className={`flex justify-end ${animClass}`}>
        <div
          className="max-w-[85%] bg-black/[0.04] dark:bg-white/[0.06] text-ink-primary dark:text-dark-ink-primary rounded-3xl px-5 py-3"
          style={{ overflowWrap: "break-word", wordBreak: "break-word" }}
        >
          {/* Attached images */}
          {msg.attachments && msg.attachments.length > 0 && (
            <div className={`flex gap-2 ${msg.content ? 'mb-2' : ''}`}>
              {msg.attachments.map((att, idx) => (
                <img
                  key={`${att.uri}-${idx}`}
                  src={att.uri}
                  alt={att.fileName || "Attached image"}
                  className="max-h-48 max-w-[200px] rounded-xl object-cover"
                />
              ))}
            </div>
          )}
          {msg.content && (
            <p className="text-[15px] leading-[1.7] whitespace-pre-wrap break-words">
              {msg.content}
            </p>
          )}
        </div>
      </div>
    );
  }

  // Derive the current active status from tool calls
  const activeStatus = getActiveToolStatus(msg.toolCalls);

  // Assistant message — ChatGPT-style: full-width, icon on left, no bubble
  return (
    <div className={`group ${animClass}`}>
      {/* Waiting State */}
      {msg.waitingState && <WaitingIndicator state={msg.waitingState} />}

      <div className="flex gap-3">
        {/* Message content — no background, no border, just text */}
        <div className="flex-1 min-w-0" style={{ overflowWrap: "break-word", wordBreak: "break-word" }}>
          {msg.content ? (
            <div className="text-[15px] leading-[1.7] text-ink-primary dark:text-dark-ink-primary prose-chat">
              <MarkdownRenderer content={msg.content} />
              {msg.status === "streaming" && (
                <span className="inline-block w-[2px] h-[1em] bg-ink-muted dark:bg-dark-ink-muted ml-0.5 align-middle animate-pulse" />
              )}
            </div>
          ) : msg.status === "streaming" ? (
            <BouncingDots />
          ) : null}

          {/* Tool execution status */}
          {msg.status === "streaming" && activeStatus && (
            <div className="flex items-center gap-2 mt-2">
              <div className="w-3 h-3 border-[1.5px] border-primary-500 dark:border-dark-primary-500 border-t-transparent rounded-full animate-spin flex-shrink-0" />
              <span className="text-[13px] text-ink-tertiary dark:text-dark-ink-tertiary italic">{activeStatus}</span>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}

/**
 * Derives a user-friendly one-liner from the currently running tool calls.
 * Returns null if nothing is actively running.
 */
function getActiveToolStatus(toolCalls?: ToolCallStatus[]): string | null {
  if (!toolCalls || toolCalls.length === 0) return null;

  const running = toolCalls.filter(
    (tc) => tc.status === "running" && tc.toolName !== "__progress__"
  );
  if (running.length === 0) return null;

  if (running.length === 1) return running[0].displayName + "...";

  // Multiple running — show first + count
  return `${running[0].displayName} and ${running.length - 1} more...`;
}

function WaitingIndicator({ state }: { state: WaitingState }) {
  return (
    <div className="flex items-start gap-2 p-3 mb-2 bg-status-warning-light dark:bg-dark-status-warning-light border border-status-warning-border dark:border-dark-status-warning-border rounded-xl">
      <AlertTriangle
        size={14}
        className="text-status-warning flex-shrink-0 mt-0.5"
      />
      <div className="text-xs text-status-warning space-y-1">
        <p className="font-medium">
          {state.type === "approval"
            ? "Waiting for your confirmation"
            : "Need more information"}
        </p>
        {state.actionSummary && <p>{state.actionSummary}</p>}
        {state.details && (
          <p className="text-status-warning">
            {typeof state.details === "string"
              ? state.details
              : JSON.stringify(state.details)}
          </p>
        )}
        {state.options && state.options.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {state.options.map((opt, i) => (
              <span
                key={i}
                className="px-2 py-0.5 bg-status-warning-light dark:bg-dark-status-warning-light rounded text-status-warning font-medium"
              >
                {opt}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function BouncingDots() {
  return (
    <div className="flex items-center gap-1 py-1" aria-hidden="true" role="presentation">
      <div
        className="w-2 h-2 bg-ink-muted dark:bg-dark-ink-muted rounded-full animate-bounce"
        style={{ animationDelay: "0ms" }}
      />
      <div
        className="w-2 h-2 bg-ink-muted dark:bg-dark-ink-muted rounded-full animate-bounce"
        style={{ animationDelay: "150ms" }}
      />
      <div
        className="w-2 h-2 bg-ink-muted dark:bg-dark-ink-muted rounded-full animate-bounce"
        style={{ animationDelay: "300ms" }}
      />
    </div>
  );
}
