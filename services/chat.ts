/**
 * Streams agent turns from the computer (Server-Sent Events).
 * Uses XMLHttpRequest because fetch streaming is unavailable in React Native.
 */
import { getAccess, getCloudComputer, relayErrorMessage } from './api';
import { relayRequest } from './cloud';
import { RelayError } from './relay/transport';

export interface ChatAttachment {
  name: string;
  media_type: string;
  data: string;
}

export interface ChatRequest {
  /** Phone-chosen UUID; resending it follows the same task instead of creating another. */
  task_id: string;
  prompt: string;
  attachments?: ChatAttachment[];
  session_id?: string | null;
}

export interface ChatEvent {
  type: string;
  data: any;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** The computer could not be reached; a started task keeps running there. */
export class NetworkError extends Error {
  constructor() {
    super('Could not reach your computer');
  }
}

export function streamChat(
  req: ChatRequest,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return withAuth('/api/chat', { ...req, use_memory: true }, onEvent, signal);
}

/** Follows a task on the computer from the given event sequence. */
export function attachTask(
  taskId: string,
  cursor: number,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return withAuth(`/api/tasks/${encodeURIComponent(taskId)}/stream`, { cursor }, onEvent, signal);
}

/** The whole conversation of a coding agent's session, then what happens next. */
export function streamAgent(
  session: string,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return withAuth(`/api/external-agents/sessions/${encodeURIComponent(session)}/events`, {}, onEvent, signal);
}

async function withAuth(
  path: string,
  body: unknown,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const deviceId = getCloudComputer();
  if (deviceId) return relayStream(deviceId, path, body, onEvent, signal);
  try {
    await doStream(await getAccess(), path, body, onEvent, signal);
  } catch (err) {
    if (!(err instanceof HttpError) || err.status !== 401) throw err;
    await doStream(await getAccess(true), path, body, onEvent, signal);
  }
}

function parseFrames(buffer: string, onEvent: (event: ChatEvent) => void): string {
  const frames = buffer.split('\n\n');
  const remaining = frames.pop() ?? '';
  for (const frame of frames) {
    let type = 'message';
    let data = '';
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) type = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (!data) continue;
    try {
      onEvent({ type, data: JSON.parse(data) });
    } catch {
      // Ignore malformed frames.
    }
  }
  return remaining;
}

async function relayStream(
  deviceId: string,
  path: string,
  body: unknown,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  let buffer = '';
  let raw = '';
  let status: number;
  try {
    ({ status } = await relayRequest(
      deviceId,
      {
        method: 'POST',
        path,
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(body),
      },
      (text) => {
        if (raw.length < 4096) raw += text;
        buffer = parseFrames(buffer + text, onEvent);
      },
      signal,
    ));
  } catch (err) {
    if (err instanceof RelayError && (err.code === 'phone_authorization_required' || err.code === 'computer_key_changed')) {
      throw new HttpError(403, relayErrorMessage(err));
    }
    throw err instanceof RelayError ? new NetworkError() : err;
  }
  if (status < 200 || status >= 300) {
    let message = raw || `Chat failed (${status})`;
    try {
      message = JSON.parse(raw).error || message;
    } catch { /* not JSON */ }
    throw new HttpError(status, message);
  }
  parseFrames(buffer + '\n\n', onEvent);
}

function doStream(
  access: { baseUrl: string; token: string },
  path: string,
  body: unknown,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${access.baseUrl}${path}`);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('Accept', 'text/event-stream');
    xhr.setRequestHeader('Authorization', `Bearer ${access.token}`);

    let processed = 0;
    let buffer = '';
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      err ? reject(err) : resolve();
    };

    if (signal) {
      const abortError = () => Object.assign(new Error('Aborted'), { name: 'AbortError' });
      if (signal.aborted) return finish(abortError());
      signal.addEventListener('abort', () => {
        xhr.abort();
        finish(abortError());
      });
    }

    const consume = () => {
      if (xhr.status < 200 || xhr.status >= 300) return;
      buffer += xhr.responseText.slice(processed);
      processed = xhr.responseText.length;
      buffer = parseFrames(buffer, onEvent);
    };

    xhr.onprogress = consume;
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        let message = xhr.responseText || `Chat failed (${xhr.status})`;
        try {
          message = JSON.parse(xhr.responseText).error || message;
        } catch { /* not JSON */ }
        return finish(new HttpError(xhr.status, message));
      }
      consume();
      parseFrames(buffer + '\n\n', onEvent);
      finish();
    };
    xhr.onerror = () => finish(new NetworkError());
    xhr.send(JSON.stringify(body));
  });
}
