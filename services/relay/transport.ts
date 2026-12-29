/**
 * Encrypted request channel to one computer, through the Yu cloud relay or
 * directly on the local network. One WebSocket carries a Noise IK session;
 * requests are multiplexed on it.
 */
import { isLanAddress } from '../../lib/pairingScan';
import { needsNativeSocket, openNativeSocket, type RelaySocket } from './directSocket';
import { initiate, type Session } from './noise';

const REQ_HEAD = 1;
const REQ_BODY = 2;
const REQ_END = 3;
const RES_HEAD = 4;
const RES_BODY = 5;
const RES_END = 6;
const CANCEL = 7;
const MAX_CHUNK = 60 * 1024 - 5;
const RESPONSE_IDLE_MS = 60_000;
const HEARTBEAT_IDLE_MS = 60_000;
const HEARTBEAT: RelayRequest = { method: 'GET', path: '/api/meta' };

const encoder = new TextEncoder();

/** `code` is `phone_authorization_required`, `computer_key_changed`, `device_offline`, `handshake_failed`, `request_timeout` or `network`. */
export class RelayError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export interface RelayTarget {
  /** The relay's `/v1/relay/connect?device=` URL, or `ws://ip:port` on the local network. */
  url: string;
  headers?: Record<string, string>;
  pcPublicKey: Uint8Array;
  phoneKey: Uint8Array;
  ephemeralKey: Uint8Array;
  bindSecret?: string;
  /** Opens the socket in place of the default choice. */
  openSocket?: (url: string) => RelaySocket;
}

export interface RelayRequest {
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
}

interface Pending {
  onHead(status: number, headers: Record<string, string>): void;
  onChunk(chunk: Uint8Array): void;
  resolve(): void;
  reject(error: Error): void;
}

function lanAddresses(payload: Uint8Array): string[] {
  try {
    const lan = JSON.parse(new TextDecoder().decode(payload))?.lan;
    return Array.isArray(lan) ? lan.filter((address) => typeof address === 'string') : [];
  } catch {
    return [];
  }
}

function withId(kind: number, id: number, data?: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + (data?.length ?? 0));
  out[0] = kind;
  new DataView(out.buffer).setUint32(1, id);
  if (data) out.set(data, 5);
  return out;
}

/** React Native's WebSocket, except for a local address on Android, which it refuses in release builds. */
function openSocket({ url, headers = {} }: RelayTarget): RelaySocket {
  const local = url.startsWith('ws://') && isLanAddress(url.slice('ws://'.length));
  if (local && !Object.keys(headers).length && needsNativeSocket()) {
    const native = openNativeSocket(url);
    if (native) return native;
  }
  const Socket = WebSocket as unknown as new (url: string, protocols: undefined, options: object) => RelaySocket;
  return new Socket(url, undefined, { headers });
}

export class RelayConnection {
  readonly ready: Promise<void>;
  closed = false;
  private closing = false;
  get disconnected() {
    return this.closing || this.closed;
  }
  /** Where the computer can be reached directly on the local network, from its handshake reply. */
  lan: string[] = [];
  /** The WebSocket opened, so a later failure is not about reaching the address. */
  opened = false;
  /** The server answered, but not with a WebSocket. */
  upgradeFailed = false;
  private ws?: RelaySocket;
  private session: Session | null = null;
  private pending = new Map<number, Pending>();
  private heartbeatTimer?: ReturnType<typeof setTimeout>;
  private lastReceivedAt = -Infinity;
  private nextId = 1;

  constructor(target: RelayTarget) {
    this.ready = new Promise((resolve, reject) => {
      const ws = target.openSocket ? target.openSocket(target.url) : openSocket(target);
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      const payload = target.bindSecret ? encoder.encode(JSON.stringify({ bind_secret: target.bindSecret })) : new Uint8Array(0);
      const handshake = initiate(target.phoneKey, target.pcPublicKey, target.ephemeralKey, payload);

      ws.onopen = () => {
        this.opened = true;
        if (this.closing) ws.close();
        else ws.send(handshake.message);
      };
      ws.onmessage = (event) => {
        if (this.disconnected) return;
        const data = new Uint8Array(event.data as ArrayBuffer);
        try {
          if (this.session) {
            this.receive(this.session.recv.decrypt(data));
          } else {
            this.session = handshake.finish(data);
            this.lan = lanAddresses(this.session.payload);
            this.scheduleHeartbeat();
            resolve();
          }
        } catch {
          if (!this.session) reject(new RelayError('handshake_failed'));
          this.close();
        }
      };
      ws.onclose = (event) => {
        const code = event.code === 4403 && event.reason ? event.reason : event.code === 4404 ? 'device_offline' : 'network';
        const error = new RelayError(code);
        // The messages of OkHttp, Java-WebSocket and SocketRocket when the reply is not a 101 upgrade.
        this.upgradeFailed = !this.opened
          && /^Expected (HTTP 101|')|bad response code|Sec-WebSocket-Accept|invalid status code|refuses handshake/i.test(event.reason ?? '');
        this.closed = true;
        clearTimeout(this.heartbeatTimer);
        reject(error);
        this.rejectPending(error);
      };
    });
  }

  private scheduleHeartbeat() {
    clearTimeout(this.heartbeatTimer);
    if (this.disconnected || this.pending.size) return;
    this.heartbeatTimer = setTimeout(() => {
      if (this.disconnected || this.pending.size) return;
      // Stay on this socket. Only a subsequent business request may reconnect.
      this.request(HEARTBEAT, () => {}).catch((error) => {
        // The request timeout already handled a silent peer or concurrent traffic.
        if (!this.disconnected && !(error instanceof RelayError && error.code === 'request_timeout')) {
          this.close();
        }
      });
    }, HEARTBEAT_IDLE_MS);
  }

  private receive(plain: Uint8Array) {
    this.lastReceivedAt = Date.now();
    if (plain[0] === RES_HEAD) {
      const head = JSON.parse(new TextDecoder().decode(plain.subarray(1)));
      this.pending.get(head.id)?.onHead(head.status, head.headers ?? {});
      return;
    }
    const id = new DataView(plain.buffer, plain.byteOffset).getUint32(1);
    const pending = this.pending.get(id);
    if (!pending) return;
    if (plain[0] === RES_BODY) pending.onChunk(plain.subarray(5));
    else if (plain[0] === RES_END) {
      this.pending.delete(id);
      pending.resolve();
    }
  }

  private send(plain: Uint8Array) {
    this.ws!.send(this.session!.send.encrypt(plain));
  }

  /** Streams one HTTP exchange; resolves with the status once the response has ended. */
  async request(
    req: RelayRequest,
    onData: (chunk: Uint8Array) => void,
    signal?: AbortSignal,
  ): Promise<{ status: number; headers: Record<string, string> }> {
    await this.ready;
    if (this.disconnected) throw new RelayError('network');
    const id = this.nextId++;
    let status = 0;
    let headers: Record<string, string> = {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = () => {
      const request = this.pending.get(id);
      if (!request) return;
      this.pending.delete(id);
      request.reject(new RelayError('request_timeout'));
      // Another response proves the shared socket is still carrying traffic.
      // A newer business request must get its own full timeout window.
      const yieldToBusiness = req === HEARTBEAT && this.pending.size > 0;
      if (!yieldToBusiness && Date.now() - this.lastReceivedAt >= RESPONSE_IDLE_MS) {
        this.close();
      } else {
        try {
          this.send(withId(CANCEL, id));
        } catch {
          this.close();
        }
      }
    };
    const progress = () => {
      clearTimeout(timer);
      timer = setTimeout(timeout, RESPONSE_IDLE_MS);
    };
    const abort = () => {
      const request = this.pending.get(id);
      if (!request) return;
      this.pending.delete(id);
      request.reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      if (!this.disconnected) this.send(withId(CANCEL, id));
    };
    await new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      clearTimeout(this.heartbeatTimer);
      this.pending.set(id, {
        onHead: (s, h) => { progress(); status = s; headers = h; },
        onChunk: (chunk) => { progress(); onData(chunk); },
        resolve,
        reject,
      });
      signal?.addEventListener('abort', abort);
      const head = encoder.encode(JSON.stringify({ id, method: req.method, path: req.path, headers: req.headers ?? {} }));
      const message = new Uint8Array(head.length + 1);
      message[0] = REQ_HEAD;
      message.set(head, 1);
      this.send(message);
      const body = typeof req.body === 'string' ? encoder.encode(req.body) : req.body ?? new Uint8Array(0);
      for (let offset = 0; offset < body.length; offset += MAX_CHUNK) {
        this.send(withId(REQ_BODY, id, body.subarray(offset, offset + MAX_CHUNK)));
      }
      this.send(withId(REQ_END, id));
      progress();
    }).finally(() => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      this.pending.delete(id);
      this.scheduleHeartbeat();
    });
    return { status, headers };
  }

  private rejectPending(error: RelayError) {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  close(error = new RelayError('network')) {
    // The peer may never finish closing the socket.
    this.closing = true;
    clearTimeout(this.heartbeatTimer);
    this.rejectPending(error);
    this.ws?.close();
  }
}
