// A stand-in for the Yu cloud server (HTTP API and relay socket) and for the
// computer at the far end of the relay. Tests decide how each one behaves.
import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { ikResponder, cipher } from './noise-ref.mjs';

// The app opens sockets with React Native's `new WebSocket(url, protocols, { headers })`; `ws` takes the same arguments.
// On a phone a socket error with no `onerror` handler is dropped and `onclose` follows. `ws` would
// throw it as an uncaught exception instead, so the stand-in listens for it.
globalThis.WebSocket = class extends WebSocket {
  constructor(...args) {
    super(...args);
    this.on('error', () => {});
  }
};

/**
 * Starts the server and points the app at it. Call before importing services/cloud.ts.
 * `api(request)` answers HTTP: return `{ status?, json? , body?, type? }`; request is
 * `{ method, path, auth, body }`. `relay(socket, request)` gets each relay socket.
 */
export async function startCloud({ api = () => ({ json: {} }), relay = (socket) => socket.close(4404, 'device_offline') } = {}) {
  const log = [];
  const handlers = { api, relay };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const request = { method: req.method, path: req.url, auth: req.headers.authorization ?? null, body };
    log.push(request);
    const answer = (await handlers.api(request)) ?? { json: {} };
    const payload = answer.body ?? JSON.stringify(answer.json ?? {});
    res.writeHead(answer.status ?? 200, { 'Content-Type': answer.type ?? 'application/json' }).end(payload);
  });
  const sockets = new WebSocketServer({ server });
  const relayLog = [];
  sockets.on('connection', (socket, req) => {
    relayLog.push({ path: req.url, auth: req.headers.authorization ?? null });
    handlers.relay(socket, req);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  process.env.YU_TEST_CLOUD = url;
  return {
    url,
    /** HTTP requests received. */
    log,
    /** Relay sockets opened. */
    relayLog,
    /** Change behaviour mid-test. */
    handlers,
    close() {
      for (const socket of sockets.clients) socket.terminate();
      server.closeAllConnections();
      server.close();
    },
  };
}

/**
 * The computer's end of a relay socket: answers the Noise IK handshake with
 * `staticKey`, then answers each request with `respond(request)` ->
 * `{ status, body }` (default 200, '{}'). Returns what it saw.
 */
export function computer(staticKey, { reply = '{}', respond = () => ({ status: 200, body: '{}' }) } = {}) {
  const seen = { handshakes: 0, failedHandshakes: 0, payloads: [], phoneKeys: [], requests: [] };
  const encoder = new TextEncoder();
  const accept = (socket) => {
    let channel = null;
    socket.on('message', (data) => {
      const bytes = new Uint8Array(data);
      if (!channel) {
        const responder = ikResponder({ s: staticKey, e: new Uint8Array(crypto.randomBytes(32)) });
        let first;
        try {
          first = responder.read(bytes);
        } catch {
          // Not sealed to this key: whoever holds `staticKey` learns nothing.
          seen.failedHandshakes++;
          return socket.close(4403, 'handshake_failed');
        }
        seen.handshakes++;
        seen.payloads.push(new TextDecoder().decode(first.payload));
        seen.phoneKeys.push(Buffer.from(first.initiatorStatic).toString('base64url'));
        const message = responder.write(encoder.encode(reply));
        const [fromPhone, toPhone] = responder.split();
        channel = { receive: cipher(fromPhone), send: cipher(toPhone) };
        return socket.send(message);
      }
      const plain = channel.receive.decrypt(bytes);
      if (plain[0] !== 1) return; // only request heads are answered
      const request = JSON.parse(new TextDecoder().decode(plain.subarray(1)));
      seen.requests.push(request);
      const answer = respond(request);
      if (!answer) return; // stay silent
      const id = new Uint8Array(4);
      new DataView(id.buffer).setUint32(0, request.id);
      const frame = (kind, extra = []) => Uint8Array.from([kind, ...id, ...extra]);
      socket.send(channel.send.encrypt(Uint8Array.from([4, ...encoder.encode(JSON.stringify({ id: request.id, status: answer.status ?? 200 }))])));
      socket.send(channel.send.encrypt(frame(5, encoder.encode(answer.body ?? '{}'))));
      socket.send(channel.send.encrypt(frame(6)));
    });
  };
  return { accept, seen };
}

/** A relay socket handler that takes the socket and never answers; counts sockets opened and closed. */
export function silentComputer() {
  const seen = { opened: 0, closed: 0, messages: 0 };
  return {
    seen,
    accept(socket) {
      seen.opened++;
      socket.on('message', () => { seen.messages++; });
      socket.on('close', () => { seen.closed++; });
    },
  };
}

/** The account the fake server signs in. */
export const ACCOUNT = { token: 'account-token', account_id: 'acc-1', email: 'user@example.test' };

