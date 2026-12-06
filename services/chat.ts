/**
 * Streams a chat turn from the Yu agent (`POST /api/chat`, Server-Sent Events).
 * Uses XMLHttpRequest because fetch streaming is unavailable in React Native.
 */
import { getAccess } from './api';

export interface ChatAttachment {
  name: string;
  media_type: string;
  data: string;
}

export interface ChatRequest {
  prompt: string;
  attachments?: ChatAttachment[];
  session_id?: string | null;
}

export interface ChatEvent {
  type: string;
  data: any;
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function streamChat(
  req: ChatRequest,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  try {
    await doStream(await getAccess(), req, onEvent, signal);
  } catch (err) {
    if (!(err instanceof HttpError) || err.status !== 401) throw err;
    await doStream(await getAccess(true), req, onEvent, signal);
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

function doStream(
  access: { baseUrl: string; token: string },
  req: ChatRequest,
  onEvent: (event: ChatEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${access.baseUrl}/api/chat`);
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
    xhr.onerror = () => finish(new Error('Could not reach your computer'));
    xhr.send(JSON.stringify({ ...req, use_memory: true }));
  });
}
