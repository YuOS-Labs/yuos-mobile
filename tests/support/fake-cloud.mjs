// A stand-in for the Yu cloud server (HTTP API and relay socket) and for the
// computer at the far end of the relay. Tests decide how each one behaves.
import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { ikResponder, cipher } from './noise-ref.mjs';

// The app opens sockets with React Native's `new WebSocket(url, protocols, { headers })`; `ws` takes the same arguments.
// On a phone a socket error with no `onerror` handler is dropped and `onclose` follows. `ws` would
// throw it as an uncaught exception instead, so the stand-in listens for it.
/**
 * How the phone's sockets behave when `close()` is called on one that is still connecting:
 * 'abort' ends the attempt (iOS, browsers). 'ignore' does nothing and the socket opens all
 * the same: React Native on Android only hands a socket to its native module once it is
 * open, so an earlier `close()` finds nothing to close.
 *
 * And when `close()` is called on an open one: 'prompt' closes it. 'stuck' starts the
 * closing handshake and the other end does not complete it, so the socket's close event
 * does not come until the connection is cut (`dropRelays()`). A phone on a bad network
 * waits a minute or so for that.
 */
export const phone = { closeWhileConnecting: 'abort', closing: 'prompt' };
globalThis.WebSocket = class extends WebSocket {
  constructor(...args) {
    super(...args);
    this.on('error', () => {});
  }
  close(...args) {
    if (this.readyState === WebSocket.CONNECTING && phone.closeWhileConnecting === 'ignore') return;
    if (this.readyState === WebSocket.OPEN && phone.closing === 'stuck') return;
    super.close(...args);
  }
};

/**
 * Starts the server and points the app at it. Call before importing services/cloud.ts.
 * `api(request)` answers HTTP: return `{ status?, json? , body?, type? }`; request is
 * `{ method, path, auth, body }`; a promise holds the answer back. `relay(socket, request)`
 * gets each relay socket. `upgrade(request)`, when set, is awaited before a relay socket is
 * let in: until then the phone's socket is still connecting.
 */
export async function startCloud({ api = () => ({ json: {} }), relay = (socket) => socket.close(4404, 'device_offline'), upgrade } = {}) {
  const log = [];
  const handlers = { api, relay, upgrade };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const request = { method: req.method, path: req.url, auth: req.headers.authorization ?? null, body };
    log.push(request);
    const answer = (await handlers.api(request)) ?? { json: {} };
    const payload = answer.body ?? JSON.stringify(answer.json ?? {});
    res.writeHead(answer.status ?? 200, { 'Content-Type': answer.type ?? 'application/json' }).end(payload);
  });
  const sockets = new WebSocketServer({ noServer: true });
  const relayLog = [];
  const knocks = [];
  server.on('upgrade', async (req, socket, head) => {
    knocks.push(req.url);
    await handlers.upgrade?.(req);
    sockets.handleUpgrade(req, socket, head, (accepted) => sockets.emit('connection', accepted, req));
  });
  sockets.on('connection', (socket, req) => {
    relayLog.push({ path: req.url, auth: req.headers.authorization ?? null });
    socket.path = req.url;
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
    /** Relay sockets asked for, also those `upgrade` has not let in yet. */
    knocks,
    /** How many relay sockets are open right now, to any computer or to the one with this id. */
    relayOpen: (device) => [...sockets.clients]
      .filter((socket) => socket.readyState === WebSocket.OPEN && (!device || socket.path.includes(`device=${device}`))).length,
    /** Cuts every relay socket, as when the computer or the network goes away. */
    dropRelays() {
      for (const socket of sockets.clients) socket.terminate();
    },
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
 * `{ status, body }` (default 200, '{}'); nothing, to stay silent; or a promise of either,
 * to answer later. Returns what it saw.
 */
export function computer(staticKey, { reply = '{}', respond = () => ({ status: 200, body: '{}' }) } = {}) {
  const seen = { handshakes: 0, failedHandshakes: 0, payloads: [], phoneKeys: [], requests: [] };
  const encoder = new TextEncoder();
  const accept = (socket) => {
    let channel = null;
    socket.on('message', async (data) => {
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
      const answer = await respond(request);
      if (!answer || socket.readyState !== WebSocket.OPEN) return; // stay silent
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

/**
 * Keeps sockets and what arrives on them back until `release()`: then `target` (or the
 * handler given to `release`) gets each socket and its messages. Sockets that come later
 * go straight through. `sent` is how many of the held sockets have had a message.
 */
export function holding(target) {
  const waiting = [];
  let through = null;
  return {
    get sent() { return waiting.filter((entry) => entry.messages.length > 0).length; },
    accept(socket, req) {
      if (through) return through.accept(socket, req);
      const entry = { socket, req, messages: [] };
      entry.keep = (data, isBinary) => entry.messages.push([data, isBinary]);
      socket.on('message', entry.keep);
      waiting.push(entry);
    },
    release(to = target) {
      through = to;
      for (const { socket, req, messages, keep } of waiting.splice(0)) {
        socket.off('message', keep);
        to.accept(socket, req);
        for (const [data, isBinary] of messages) socket.emit('message', data, isBinary);
      }
    },
  };
}

/**
 * The computer as it is reached directly on the local network: a socket server whose
 * sockets go to `handler.accept`. Its `address` is what the computer tells the phone.
 */
export async function startLan(handler) {
  const sockets = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((resolve) => sockets.once('listening', resolve));
  let opened = 0;
  sockets.on('connection', (socket, req) => {
    opened++;
    handler.accept(socket, req);
  });
  return {
    address: `127.0.0.1:${sockets.address().port}`,
    /** Sockets opened so far. */
    get opened() { return opened; },
    /** How many sockets are open right now. */
    open: () => [...sockets.clients].filter((socket) => socket.readyState === WebSocket.OPEN).length,
    drop() {
      for (const socket of sockets.clients) socket.terminate();
    },
    close() {
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
    },
  };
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

