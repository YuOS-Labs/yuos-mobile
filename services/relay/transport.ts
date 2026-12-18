/**
 * Encrypted request channel to one computer through the Yu cloud relay.
 * One WebSocket carries a Noise IK session; requests are multiplexed on it.
 */
import { initiate, type Session } from './noise';

const REQ_HEAD = 1;
const REQ_BODY = 2;
const REQ_END = 3;
const RES_HEAD = 4;
const RES_BODY = 5;
const RES_END = 6;
const CANCEL = 7;
const MAX_CHUNK = 60 * 1024 - 5;

const encoder = new TextEncoder();

/** `code` is `phone_authorization_required`, `device_offline`, `handshake_failed` or `network`. */
export class RelayError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export interface RelayTarget {
  server: string;
  accountToken: string;
  deviceId: string;
  pcPublicKey: Uint8Array;
  phoneKey: Uint8Array;
  ephemeralKey: Uint8Array;
  bindSecret?: string;
}

export interface RelayRequest {
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}

interface Pending {
  onHead(status: number, headers: Record<string, string>): void;
  onChunk(chunk: Uint8Array): void;
  resolve(): void;
  reject(error: Error): void;
}

function withId(kind: number, id: number, data?: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + (data?.length ?? 0));
  out[0] = kind;
  new DataView(out.buffer).setUint32(1, id);
  if (data) out.set(data, 5);
  return out;
}

export class RelayConnection {
  readonly ready: Promise<void>;
  closed = false;
  private ws!: WebSocket;
  private session: Session | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;

  constructor(target: RelayTarget) {
    this.ready = new Promise((resolve, reject) => {
      const url = `${target.server.replace(/^http/, 'ws')}/v1/relay/connect?device=${encodeURIComponent(target.deviceId)}`;
      const Socket = WebSocket as unknown as new (url: string, protocols: undefined, options: object) => WebSocket;
      const ws = new Socket(url, undefined, { headers: { Authorization: `Bearer ${target.accountToken}` } });
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      const payload = target.bindSecret ? encoder.encode(JSON.stringify({ bind_secret: target.bindSecret })) : new Uint8Array(0);
      const handshake = initiate(target.phoneKey, target.pcPublicKey, target.ephemeralKey, payload);

      ws.onopen = () => ws.send(handshake.message);
      ws.onmessage = (event) => {
        const data = new Uint8Array(event.data as ArrayBuffer);
        try {
          if (this.session) {
            this.receive(this.session.recv.decrypt(data));
          } else {
            this.session = handshake.finish(data);
            resolve();
          }
        } catch {
          if (!this.session) reject(new RelayError('handshake_failed'));
          ws.close();
        }
      };
      ws.onclose = (event) => {
        const code = event.code === 4403 && event.reason ? event.reason : event.code === 4404 ? 'device_offline' : 'network';
        const error = new RelayError(code);
        this.closed = true;
        reject(error);
        for (const pending of this.pending.values()) pending.reject(error);
        this.pending.clear();
      };
    });
  }

  private receive(plain: Uint8Array) {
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
    this.ws.send(this.session!.send.encrypt(plain));
  }

  /** Streams one HTTP exchange; resolves with the status once the response has ended. */
  async request(
    req: RelayRequest,
    onChunk: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<{ status: number; headers: Record<string, string> }> {
    await this.ready;
    if (this.closed) throw new RelayError('network');
    const id = this.nextId++;
    const decoder = new TextDecoder();
    let status = 0;
    let headers: Record<string, string> = {};
    await new Promise<void>((resolve, reject) => {
      this.pending.set(id, {
        onHead: (s, h) => { status = s; headers = h; },
        onChunk: (chunk) => onChunk(decoder.decode(chunk, { stream: true })),
        resolve,
        reject,
      });
      if (signal) {
        if (signal.aborted) return reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        signal.addEventListener('abort', () => {
          if (!this.pending.delete(id)) return;
          if (!this.closed) this.send(withId(CANCEL, id));
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        });
      }
      const head = encoder.encode(JSON.stringify({ id, method: req.method, path: req.path, headers: req.headers ?? {} }));
      const message = new Uint8Array(head.length + 1);
      message[0] = REQ_HEAD;
      message.set(head, 1);
      this.send(message);
      const body = req.body ? encoder.encode(req.body) : new Uint8Array(0);
      for (let offset = 0; offset < body.length; offset += MAX_CHUNK) {
        this.send(withId(REQ_BODY, id, body.subarray(offset, offset + MAX_CHUNK)));
      }
      this.send(withId(REQ_END, id));
    });
    const rest = decoder.decode();
    if (rest) onChunk(rest);
    return { status, headers };
  }

  close() {
    this.ws.close();
  }
}
