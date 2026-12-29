// What the tests of paired computers share since a computer is known by its key (M6 protocol,
// sections 4.3 to 4.6): the stable id of a computer, and a computer that is paired directly, on
// the local network, with a one-time code. The app's own code does the pairing and every
// connection; this file is the computer, its code, and the wires between the two.
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
// Also for its side effect: the phone's WebSocket, which the wires below build on.
import './fake-cloud.mjs';
import { ikResponder, cipher, publicKey } from './noise-ref.mjs';
import { REPO, b64 } from './harness.mjs';

/** The id the app has for the computer with this private key: `pc:` and 32 hex digits of the SHA-256 of its public key. */
export const stableId = (key) => `pc:${crypto.createHash('sha256').update(publicKey(key)).digest('hex').slice(0, 32)}`;

// ── The local network ────────────────────────────────────────────────────────
// A computer tells the phone a private address, and the app accepts no other kind. The
// computers here listen on this machine, so a socket to one of their addresses is led there.
const wires = new Map(); // 'ws://10.77.0.1:47913' -> 'ws://127.0.0.1:<port>'
const PhoneSocket = globalThis.WebSocket;
globalThis.WebSocket = class extends PhoneSocket {
  constructor(url, ...rest) {
    super(wires.get(url) ?? url, ...rest);
  }
};
let hosts = 0;

const REQ_HEAD = 1, REQ_BODY = 2, REQ_END = 3, RES_HEAD = 4, RES_BODY = 5, RES_END = 6;
const PIECE = 32 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * A computer on the local network that phones pair with directly. `respond(request)` answers
 * each request, `{ method, path, headers, body }`, with `{ status, body }` (the body a string or
 * bytes), with 'drop' to cut the connection, with nothing to stay silent, or with a promise of
 * one of these. `/api/meta` has to name a `hostname`: the app reads it when it pairs and when it
 * connects. `/api/phone-binding` is answered here.
 *
 * The computer lets a phone in only if it showed a code of the computer once: `code()` is what
 * the computer displays, good for one phone. `seen` is what it saw.
 */
export async function directComputer(respond, { key = new Uint8Array(crypto.randomBytes(32)) } = {}) {
  const seen = { handshakes: 0, refused: 0, payloads: [], phoneKeys: [], requests: [] };
  const secrets = new Set();
  const phones = new Set();
  const sockets = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((resolve) => sockets.once('listening', resolve));
  const address = `10.77.0.${++hosts}:47913`;
  wires.set(`ws://${address}`, `ws://127.0.0.1:${sockets.address().port}`);

  sockets.on('connection', (socket) => {
    let channel = null;
    const bodies = new Map();
    const send = (plain) => socket.send(channel.send.encrypt(plain));
    const frame = (kind, id, data = new Uint8Array(0)) => {
      const out = new Uint8Array(5 + data.length);
      out[0] = kind;
      new DataView(out.buffer).setUint32(1, id);
      out.set(data, 5);
      return out;
    };
    async function answer(request) {
      seen.requests.push(request);
      const reply = request.path === '/api/phone-binding'
        ? { status: 200, body: JSON.stringify({ via: ['direct'] }) }
        : await respond(request);
      if (reply === 'drop') return socket.terminate();
      if (!reply || socket.readyState !== WebSocket.OPEN) return;
      const body = typeof reply.body === 'string' ? encoder.encode(reply.body) : reply.body ?? encoder.encode('{}');
      send(Uint8Array.from([RES_HEAD, ...encoder.encode(JSON.stringify({ id: request.id, status: reply.status ?? 200 }))]));
      for (let at = 0; at < body.length; at += PIECE) send(frame(RES_BODY, request.id, body.subarray(at, at + PIECE)));
      send(frame(RES_END, request.id));
    }
    socket.on('message', (data) => {
      const bytes = new Uint8Array(data);
      if (!channel) {
        const responder = ikResponder({ s: key, e: new Uint8Array(crypto.randomBytes(32)) });
        let first;
        try {
          first = responder.read(bytes);
        } catch {
          seen.refused++;
          return socket.close(4403, 'handshake_failed');
        }
        const payload = decoder.decode(first.payload);
        const phone = b64(first.initiatorStatic);
        let secret;
        try { secret = JSON.parse(payload).bind_secret; } catch { /* a phone that is paired sends nothing */ }
        if (secrets.delete(secret)) phones.add(phone);
        if (!phones.has(phone)) {
          seen.refused++;
          return socket.close(4403, 'phone_authorization_required');
        }
        seen.handshakes++;
        seen.payloads.push(payload);
        seen.phoneKeys.push(phone);
        const message = responder.write(encoder.encode('{}'));
        const [fromPhone, toPhone] = responder.split();
        channel = { receive: cipher(fromPhone), send: cipher(toPhone) };
        return socket.send(message);
      }
      const plain = channel.receive.decrypt(bytes);
      if (plain[0] === REQ_HEAD) {
        const request = JSON.parse(decoder.decode(plain.subarray(1)));
        return void bodies.set(request.id, { request, parts: [] });
      }
      const id = new DataView(plain.buffer, plain.byteOffset).getUint32(1);
      const pending = bodies.get(id);
      if (!pending) return;
      if (plain[0] === REQ_BODY) pending.parts.push(plain.slice(5));
      if (plain[0] !== REQ_END) return;
      bodies.delete(id);
      answer({ ...pending.request, body: decoder.decode(Buffer.concat(pending.parts)) }).catch(() => socket.terminate());
    });
  });

  return {
    key,
    /** The id the app has for this computer. */
    id: stableId(key),
    publicKey: b64(publicKey(key)),
    /** Where it tells phones to find it. */
    address,
    seen,
    /** The code the computer shows to pair one phone: `yuos://lan?v=1&k=&t=&a=`. */
    code() {
      const secret = b64(crypto.randomBytes(32));
      secrets.add(secret);
      return `yuos://lan?v=1&k=${b64(publicKey(key))}&t=${secret}&a=${address}`;
    },
    /** How many sockets are open right now. */
    open: () => [...sockets.clients].filter((socket) => socket.readyState === WebSocket.OPEN).length,
    close() {
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
    },
  };
}

/**
 * The parts of the app that pair with a computer on the local network, for the app that
 * `load` (of `restart()`) started. The direct transport is installed as app/_layout.tsx does it.
 * Returns `pair(computer)`: the phone scans the computer's code, as components/pairing does:
 * the code is read, the computer is reached and checked on a connection of its own, and then
 * saved through stores/authStore.ts. Resolves with the computer's id. It is not opened yet.
 */
export async function directPairing(load) {
  const { openDirect } = await load('services/relay/direct.ts');
  const { parsePairingScan } = await load('lib/pairingScan.ts');
  const cloud = await load('services/cloud.ts');
  const { useAuthStore } = await load('stores/authStore.ts');
  cloud.registerDirectOpener(openDirect);
  return async function pair(computer) {
    const scan = parsePairingScan(computer.code());
    if (scan?.kind !== 'direct') throw new Error('the app does not read the code of the computer');
    const { pcPublicKey, secret, addresses } = scan;
    const checked = await openDirect({ pcPublicKey, addresses, server: null, bindSecret: secret }, await cloud.getPhoneKey());
    checked.connection.close();
    const added = await useAuthStore.getState().addDirectComputer({
      pc_public_key: pcPublicKey, name: checked.hostname, addresses: checked.addresses, server: null,
    });
    return added.id;
  };
}

/**
 * The browser build pairs with one computer by its address and keeps the pairing in the page.
 * Its bundler takes `services/webPairing.web.ts` for `services/webPairing`; so do the modules
 * loaded after this call. For the tests whose computer is the browser's.
 */
export function browserPairing() {
  globalThis.__yuTest.local.set('services/webPairing', pathToFileURL(path.join(REPO, 'services', 'webPairing.web.ts')).href);
}
