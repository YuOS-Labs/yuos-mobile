/**
 * The open chat with a coding agent on the computer. The computer sends the
 * whole conversation on every connection, so each one rebuilds the messages.
 */
import { useAgentStore } from '../stores/agentStore';
import { useChatStore } from '../stores/chatStore';
import type { ImageAttachment, Message } from '../types';
import { convertAttachments } from '../lib/imageUtils';
import { makeId } from '../lib/utils';
import {
  agentChatId,
  cancelAgent,
  createAgentSession,
  promptAgent,
  type AgentPermission,
  type AgentSession,
} from './api';
import { HttpError, streamAgent, type ChatEvent } from './chat';
import { saveChatSessionId } from './tokenStorage';

const RECONNECT_DELAY_MS = 3000;
const FLUSH_MS = 50;
const LOST = 'Connection lost — reconnecting…';

let connection: AbortController | null = null;
/** Sent from here and not yet taken up by the agent. */
let waiting: Message[] = [];
/** The new chat being created on the computer. */
let opening: Promise<AgentSession> | null = null;

export const inAgentChat = () => !!useAgentStore.getState().session || waiting.length > 0;

function summarize(input: any): string {
  const main = input?.command ?? input?.file_path ?? input?.path ?? input?.url;
  if (Array.isArray(main)) return main.join(' ');
  if (typeof main === 'string') return main;
  return input && Object.keys(input).length ? JSON.stringify(input, null, 2) : '';
}

/** Builds the messages of one connection from its events. */
function transcript(session: AgentSession, publish: (messages: Message[]) => void) {
  let timestamp = new Date(session.created_ms).toISOString();
  let messages: Message[] = [];
  let running = false;
  let closed = true;
  let tools = new Map<string, string>();
  let lastTool: any = null;
  let permissions: AgentPermission[] = [];

  const add = (message: Partial<Message> & Pick<Message, 'role'>) => {
    messages.push({
      id: `${session.id}-${messages.length}`,
      content: '',
      timestamp,
      status: 'complete',
      ...message,
    });
    return messages[messages.length - 1];
  };
  const extend = (role: Message['role'], text: string) => {
    let last = messages[messages.length - 1];
    if (closed || last?.role !== role || last.status === 'error') last = add({ role });
    last.content += text;
    closed = false;
  };

  const apply = (e: any) => {
    const tool = lastTool;
    lastTool = null;
    switch (e.type) {
      case 'reset':
        messages = [];
        permissions = [];
        tools = new Map();
        closed = true;
        break;
      case 'status':
        running = e.running;
        if (!running) tools.clear();
        break;
      case 'user_message': {
        const index = waiting.findIndex((m) => m.content === e.text);
        const [sent] = index < 0 ? [] : waiting.splice(index, 1);
        const images = e.images > 0 && !sent?.attachments ? `${e.images} image${e.images > 1 ? 's' : ''}` : '';
        if (sent) timestamp = sent.timestamp;
        add({
          ...(sent && { id: sent.id }),
          role: 'user',
          content: [e.text, images].filter(Boolean).join('\n\n'),
          attachments: sent?.attachments,
        });
        closed = false;
        break;
      }
      case 'user_chunk':
        extend('user', e.text);
        break;
      case 'message_chunk':
        extend('assistant', e.text);
        break;
      case 'thought_chunk':
      case 'plan':
        closed = true;
        break;
      case 'tool_call':
        closed = true;
        lastTool = e;
        if (e.status === 'completed' || e.status === 'failed') tools.delete(e.id);
        else tools.set(e.id, e.title);
        break;
      case 'tool_call_update':
        if (e.status === 'completed' || e.status === 'failed') tools.delete(e.id);
        else if (e.title && tools.has(e.id)) tools.set(e.id, e.title);
        break;
      case 'permission_request':
        permissions = [...permissions, {
          session: session.id,
          id: e.request_id,
          label: e.title,
          target: summarize(tool?.input),
          choices: e.options.some((o: any) => o.kind === 'allow_once') ? ['allow_once'] : [],
        }];
        break;
      case 'permission_resolved':
        permissions = permissions.filter((p) => p.id !== e.request_id);
        break;
      case 'error':
        add({ role: 'assistant', content: e.message, status: 'error' });
        break;
    }
  };

  const flush = () => {
    const shown = messages.map((m) => ({ ...m }));
    if (running) {
      const last = shown[shown.length - 1];
      if (last?.role === 'assistant' && last.status !== 'error') last.status = 'streaming';
      else shown.push({ id: `${session.id}-${shown.length}`, role: 'assistant', content: '', timestamp, status: 'streaming' });
    }
    publish([...shown, ...waiting]);
    useChatStore.getState().setStreaming(running);
    useAgentStore.setState({ activity: running ? [...tools.values()].pop() ?? null : null, permissions });
  };

  return { apply, flush, failed: () => messages[messages.length - 1]?.status === 'error' };
}

/** Shows a chat and keeps it current until it is closed. */
export async function followAgentChat(session: AgentSession) {
  connection?.abort();
  const controller = new AbortController();
  connection = controller;
  const { loadMessages, setError } = useChatStore.getState();
  useAgentStore.setState({ session });

  while (connection === controller) {
    const view = transcript(session, loadMessages);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      if (connection === controller) view.flush();
    };
    const onEvent = ({ data }: ChatEvent) => {
      if (connection !== controller) return;
      if (useChatStore.getState().error === LOST) setError(null);
      view.apply(data);
      timer ??= setTimeout(flush, FLUSH_MS);
    };
    try {
      await streamAgent(session.id, onEvent, controller.signal);
    } catch (err) {
      if (connection === controller && err instanceof HttpError) {
        if (timer) clearTimeout(timer);
        setError(err.message);
        useChatStore.getState().setStreaming(false);
        connection = null;
        return;
      }
    }
    if (timer) clearTimeout(timer);
    if (connection !== controller) return;
    // The agent itself stopped; the next message starts it again.
    if (view.failed()) {
      view.flush();
      useChatStore.getState().setStreaming(false);
      connection = null;
      return;
    }
    setError(LOST);
    await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY_MS));
  }
}

export function closeAgentChat() {
  if (connection) useChatStore.getState().setStreaming(false);
  connection?.abort();
  connection = null;
  waiting = [];
  opening = null;
  useAgentStore.getState().closeSession();
}

/** Sends to the open agent chat, or starts one with the chosen agent. */
export async function sendToAgent(text: string, attachments: ImageAttachment[] = []): Promise<boolean> {
  const chat = useChatStore.getState();
  const message: Message = {
    id: makeId(),
    role: 'user',
    content: text,
    timestamp: new Date().toISOString(),
    status: 'complete',
    attachments: attachments.length ? attachments : undefined,
  };
  waiting.push(message);
  chat.setError(null);
  chat.addMessage(message);
  try {
    let { session } = useAgentStore.getState();
    if (!session) {
      opening ??= createAgentSession(useAgentStore.getState().agent!.id, text.split('\n')[0].slice(0, 60));
      session = await opening;
      // Another chat was opened meanwhile.
      if (!waiting.includes(message)) return false;
      await saveChatSessionId(agentChatId(session.id));
    }
    if (!connection) void followAgentChat(session);
    const images = await convertAttachments(attachments);
    await promptAgent(session.id, text, images.map((image, i) => ({
      name: `image-${i + 1}.${image.media_type.split('/')[1] || 'jpg'}`,
      ...image,
    })));
    return true;
  } catch (err) {
    if (waiting.includes(message)) {
      opening = null;
      waiting = waiting.filter((m) => m !== message);
      chat.removeMessages([message.id]);
      chat.setError(err instanceof Error ? err.message : 'Failed to send');
    }
    return false;
  }
}

export function stopAgent() {
  const { session } = useAgentStore.getState();
  if (!session) return;
  // Stopping also drops what is queued.
  const queued = waiting.map((m) => m.id);
  waiting = [];
  useChatStore.getState().removeMessages(queued);
  cancelAgent(session.id).catch((err) => useChatStore.getState().setError(err.message));
}
