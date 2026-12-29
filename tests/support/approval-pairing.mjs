// How the app is paired in the approval and LAN suites.
//
// A phone reaches its computer over the encrypted direct channel and keeps no token. The computer
// here is a stand-in that speaks that protocol on this machine; the app's own pairing, transport and
// stores run unchanged. The browser still pairs with an address and a code: `browserBuild()`.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { registerHooks } from 'node:module';
import { after, afterEach } from 'node:test';
import { startLan } from './fake-cloud.mjs';
import { ikResponder, cipher, publicKey } from './noise-ref.mjs';
import { b64, random, until } from './harness.mjs';

/**
 * Resolves the modules that have a browser version to it, as Metro does for the web build.
 * Call before the first `repo()` import of the app.
 */
export function browserBuild() {
  globalThis.__yuTest.os = 'web';
  registerHooks({
    resolve(spec, ctx, next) {
      const found = next(spec, ctx);
      return { ...found, url: found.url.replace(/\/services\/(webPairing|tokenStorage)\.ts(?=\?|$)/, '/services/$1.web.ts') };
    },
  });
}

// The phone only pairs with addresses of a local network. This one leads to this machine.
const LAN = '192.168.77.1';
const Socket = globalThis.WebSocket;
globalThis.WebSocket = class extends Socket {
  constructor(url, ...rest) {
    super(url.replace(`ws://${LAN}:`, 'ws://127.0.0.1:'), ...rest);
  }
};

/** The event streams the app has open, as tests/stubs/xml-http-request.mjs shows them for a browser. */
export const streams = [];

const encoder = new TextEncoder();
const servers = [];

// What went wrong while a computer answered. Thrown there, it would only look like a lost connection
// to the app, so it is kept and fails the test that is running.
const failures = [];
function report() {
  if (failures.length) throw new AggregateError(failures.splice(0), 'a computer of this test could not answer');
}
afterEach(report);
after(report);

/**
 * A computer on the local network. `answer(method, path, body)` gives `[status, json]` for each
 * request of the app; status 0 cuts the connection, with every request and event stream on it, and
 * status null ends that one request without an answer. These are the only ways to fail on purpose:
 * an error thrown by `answer` fails the test. What the phone asks while it connects, to check its
 * authorization, is answered here and not passed on.
 */
export async function startDirectComputer(answer) {
  const key = random(32);
  const pcPublicKey = b64(publicKey(key));
  const accept = (socket) => {
    let channel = null;
    const requests = new Map();
    const open = new Map();
    const close = (id) => {
      const stream = open.get(id);
      open.delete(id);
      if (streams.includes(stream)) streams.splice(streams.indexOf(stream), 1);
    };
    const send = (plain) => socket.send(channel.send.encrypt(plain));
    const head = (id, status) => send(Uint8Array.from([4, ...encoder.encode(JSON.stringify({ id, status }))]));
    const frame = (kind, id, data = []) => {
      const out = new Uint8Array(5 + data.length);
      out[0] = kind;
      new DataView(out.buffer).setUint32(1, id);
      out.set(data, 5);
      send(out);
    };
    const respond = async ({ id, method, path, headers }, body) => {
      if (headers.Accept === 'text/event-stream' && method === 'POST' && /^\/api\/external-agents\/sessions\/[^/]+\/events$/.test(path)) {
        const stream = {
          url: `http://${LAN}${path}`,
          emit: (...events) => frame(5, id, encoder.encode(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''))),
        };
        head(id, 200);
        open.set(id, stream);
        streams.push(stream);
        return;
      }
      let status, json;
      // Only the check while connecting comes without headers.
      if (!Object.keys(headers).length && path === '/api/phone-binding') [status, json] = [200, { via: ['direct'] }];
      else if (!Object.keys(headers).length && path === '/api/meta') [status, json] = [200, { hostname: 'PC' }];
      else {
        try {
          [status, json] = await answer(method, path, body);
          assert.ok(status === null || Number.isInteger(status), `no status for ${method} ${path}`);
        } catch (error) {
          failures.push(error);
          status = 0;
        }
      }
      if (status === 0) return socket.terminate();
      if (socket.readyState !== socket.OPEN) return;
      if (status === null) return frame(6, id);
      head(id, status);
      frame(5, id, encoder.encode(JSON.stringify(json)));
      frame(6, id);
    };
    socket.on('close', () => { for (const id of [...open.keys()]) close(id); });
    socket.on('message', (data) => {
      const bytes = new Uint8Array(data);
      if (!channel) {
        const responder = ikResponder({ s: key, e: new Uint8Array(crypto.randomBytes(32)) });
        responder.read(bytes);
        const message = responder.write(encoder.encode('{}'));
        const [fromPhone, toPhone] = responder.split();
        channel = { receive: cipher(fromPhone), send: cipher(toPhone) };
        return socket.send(message);
      }
      const plain = channel.receive.decrypt(bytes);
      if (plain[0] === 1) {
        const request = JSON.parse(new TextDecoder().decode(plain.subarray(1)));
        return requests.set(request.id, { request, chunks: [] });
      }
      const id = new DataView(plain.buffer, plain.byteOffset).getUint32(1);
      if (plain[0] === 7) return close(id);
      const pending = requests.get(id);
      if (plain[0] === 2) pending.chunks.push(plain.slice(5));
      if (plain[0] === 3) {
        requests.delete(id);
        respond(pending.request, Buffer.concat(pending.chunks).toString('utf8'));
      }
    });
  };
  const lan = await startLan({ accept });
  servers.push(lan);
  const id = `pc:${crypto.createHash('sha256').update(Buffer.from(pcPublicKey, 'base64url')).digest('hex').slice(0, 32)}`;
  return { id, pcPublicKey, address: lan.address.replace('127.0.0.1', LAN) };
}

export function closeDirectComputers() {
  for (const server of servers) server.close();
}

/** The modules of one run of the app that pairing needs; `load` is what `restart()` returned. */
export async function nativeApp(load) {
  const app = {
    auth: (await load('stores/authStore.ts')).useAuthStore,
    cloud: await load('services/cloud.ts'),
    direct: await load('services/relay/direct.ts'),
  };
  // What app/_layout.tsx does at startup.
  app.cloud.registerDirectOpener(app.direct.openDirect);
  return app;
}

/**
 * Makes `pc` the current computer of an app from `nativeApp()`: the phone pairs with it the first
 * time and selects it afterwards. For the computer already in use it connects again. Resolves once
 * the app has read what the computer reports about itself.
 */
export async function connectPhone(app, pc) {
  const auth = () => app.auth.getState();
  if (!auth().computers.some((c) => c.id === pc.id)) {
    const { connection, addresses } = await app.direct.openDirect(
      { pcPublicKey: pc.pcPublicKey, addresses: [pc.address], server: null, bindSecret: b64(random(32)) },
      await app.cloud.getPhoneKey(),
    );
    await auth().addDirectComputer({ pc_public_key: pc.pcPublicKey, name: 'PC', addresses, server: null }, connection);
  } else if (auth().computer?.id === pc.id) {
    await auth().disconnect();
  }
  await auth().selectComputer(pc.id);
  await until(() => auth().computer?.id === pc.id && auth().computer.version !== '');
}
