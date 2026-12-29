// F-12, the request half: a request on a relay connection that is up, to a computer that
// stops answering. (relay-timeouts.test.mjs has the handshake half.) The app, the socket
// and the encryption are real; only the clock is moved by the test.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { repo, finding, b64, random, text, utf8 } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey, ikResponder, cipher } from './support/noise-ref.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { stableId } from './support/relay-binding.mjs';

const REQUEST_LIMIT_MS = 60_000;

const pcKey = random(32);
/** The computer's id in the app; 'dev-1' is only what the cloud calls it. */
const PC = await stableId(pcKey);
const device = { id: 'dev-1', name: 'My PC', online: true, pc_public_key: b64(publicKey(pcKey)) };
const world = { relay: null };
/** Both ends of every relay connection, to see that they are really gone. */
const sockets = [];
const server = await startCloud({
  api: ({ path }) => (path === '/v1/sessions' ? { json: ACCOUNT } : path.endsWith('/claim') ? { json: device } : { json: { devices: [device] } }),
  relay: (socket) => { sockets.push(socket); world.relay.accept(socket); },
});
globalThis.WebSocket = class extends globalThis.WebSocket {
  constructor(...args) {
    super(...args);
    sockets.push(this);
  }
};
const cloud = await repo('services/cloud.ts');
const { RelayError } = await repo('services/relay/transport.ts');
after(() => { cloud.closeRelay(); server.close(); });

/** Answers every request except those for /silent, which it receives and leaves unanswered. */
const answering = () => computer(pcKey, { respond: ({ path }) => (path === '/silent' ? null : { status: 200, body: 'hello' }) });

// A computer the user added the normal way and has connected to before.
beforeEach(async () => {
  cloud.closeRelay();
  keychain.reset();
  world.relay = answering();
  const account = await cloud.signIn('user@example.test', 'pw');
  await cloud.claimComputer(account, `yuos://bind?p=pair-1&k=${device.pc_public_key}&t=${b64(random(32))}`);
  await cloud.connectComputer(PC);
  await disconnect();
});

/**
 * Closes the connection and waits until both ends are gone. A socket that is closing has a
 * timer, which must be cleared on the clock it was set on, or it keeps the process alive.
 */
async function disconnect() {
  cloud.closeRelay();
  assert.ok(await holds(() => sockets.every((socket) => socket.readyState === socket.CLOSED)), 'a socket did not close');
  sockets.length = 0;
}

const turn = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Lets the local sockets work until `check` holds; the app's clock stands still meanwhile.
 * Returns whether it held within `ms` of real time.
 */
async function holds(check, ms = 5000) {
  const deadline = process.hrtime.bigint() + BigInt(ms) * 1_000_000n;
  while (!check()) {
    if (process.hrtime.bigint() > deadline) return false;
    await turn();
  }
  return true;
}

/** Follows a promise without waiting for it; its rejection never goes unhandled. */
function follow(promise) {
  const seen = { state: 'pending', value: undefined };
  promise.then(
    (value) => Object.assign(seen, { state: 'resolved', value }),
    (error) => Object.assign(seen, { state: 'rejected', value: error }),
  );
  return seen;
}

/** Takes over the app's clock, then connects, so that every timer of the connection is on it. */
async function connected(t, relay) {
  world.relay = relay;
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  t.after(disconnect);
  const connecting = follow(cloud.connectComputer(PC));
  assert.ok(await holds(() => connecting.state !== 'pending'), 'setup: the connection did not come up');
  assert.equal(connecting.state, 'resolved', `setup: ${connecting.value}`);
  assert.equal(relay.seen.handshakes, 1);
  /** Moves the app's clock on, a second at a time, until `stop` holds. */
  return async function pass(ms, stop = () => false) {
    for (let gone = 0; gone < ms && !stop(); gone += 1000) {
      t.mock.timers.tick(1000);
      await turn();
    }
  };
}

const get = (path, onChunk = () => {}, signal) => cloud.relayRequest(PC, { method: 'GET', path }, onChunk, signal);

async function answered(path = '/api/meta') {
  let body = '';
  const request = follow(get(path, (chunk) => { body += chunk; }));
  assert.ok(await holds(() => request.state !== 'pending'), `${path} got no answer`);
  assert.equal(request.state, 'resolved', `${path}: ${request.value}`);
  assert.equal(request.value.status, 200);
  assert.equal(body, 'hello');
}

const kinds = {
  'a request': () => get('/silent'),
  'a file transfer request': () => cloud.relayRequestBytes(PC, { method: 'GET', path: '/silent' }),
};
for (const [name, send] of Object.entries(kinds)) {
  finding('F-12', `${name} that is never answered ends with a timeout error within 60 s, and the next one reconnects`, async (t) => {
    const pc = answering();
    const pass = await connected(t, pc);
    const request = follow(send());
    assert.ok(await holds(() => pc.seen.requests.length === 1), 'setup: the request did not reach the computer');
    assert.equal(server.relayOpen('dev-1'), 1);

    const ended = () => request.state !== 'pending';
    await pass(REQUEST_LIMIT_MS, ended);
    // The error may be on its way through a closing socket.
    await holds(ended, 500);
    assert.equal(request.state, 'rejected', 'the request is still waiting after 60 s without an answer');
    assert.ok(request.value instanceof RelayError, `got ${request.value}`);
    assert.match(`${request.value.code} ${request.value.message}`, /time[-_ ]?out|timed[-_ ]?out/i, 'the error does not say that the request timed out');

    assert.ok(await holds(() => server.relayOpen('dev-1') === 0), 'the connection that stopped answering was left open');
    await answered();
    assert.equal(pc.seen.handshakes, 2, 'the next request did not open a new connection');
  });
}

test('a request that was answered leaves nothing behind that ends the connection later', async (t) => {
  const pc = answering();
  const pass = await connected(t, pc);
  await answered();
  await pass(2 * REQUEST_LIMIT_MS);
  await answered();
  assert.equal(pc.seen.handshakes, 1, 'the connection was replaced');
});

test('a cancelled request ends at once as cancelled and leaves the connection usable', async (t) => {
  const pc = answering();
  const pass = await connected(t, pc);
  const abort = new AbortController();
  const request = follow(get('/silent', () => {}, abort.signal));
  assert.ok(await holds(() => pc.seen.requests.length === 1), 'setup: the request did not reach the computer');
  await pass(5000);
  assert.equal(request.state, 'pending');

  abort.abort();
  // The clock does not move here: ending must not depend on a timeout.
  assert.ok(await holds(() => request.state !== 'pending'), 'the cancelled request is still waiting');
  assert.equal(request.state, 'rejected');
  assert.equal(request.value.name, 'AbortError');

  await pass(2 * REQUEST_LIMIT_MS);
  await answered();
  assert.equal(pc.seen.handshakes, 1, 'the connection was replaced');
});

/**
 * A computer that answers /stream piece by piece, as the test says, leaves /silent
 * unanswered, and answers anything else at once.
 */
function streamingComputer() {
  const seen = { handshakes: 0, requests: [] };
  let stream = null;
  return {
    seen,
    get streaming() { return stream !== null; },
    piece: (data) => stream.body(data),
    end: () => stream.end(),
    accept(socket) {
      let channel = null;
      socket.on('message', (data) => {
        const bytes = new Uint8Array(data);
        if (!channel) {
          const responder = ikResponder({ s: pcKey, e: random(32) });
          responder.read(bytes);
          const reply = responder.write(utf8('{}'));
          const [fromPhone, toPhone] = responder.split();
          channel = { receive: cipher(fromPhone), send: cipher(toPhone) };
          seen.handshakes++;
          return socket.send(reply);
        }
        const plain = channel.receive.decrypt(bytes);
        if (plain[0] !== 1) return; // request heads only
        const { id, path } = JSON.parse(text(plain.subarray(1)));
        seen.requests.push(path);
        if (path === '/silent') return;
        const number = new Uint8Array(4);
        new DataView(number.buffer).setUint32(0, id);
        const send = (...frame) => socket.send(channel.send.encrypt(Uint8Array.from(frame)));
        const answer = {
          body: (chunk) => send(5, ...number, ...utf8(chunk)),
          end: () => send(6, ...number),
        };
        send(4, ...utf8(JSON.stringify({ id, status: 200 })));
        if (path === '/stream') {
          stream = answer;
        } else {
          answer.body('hello');
          answer.end();
        }
      });
    },
  };
}

test('a stream that keeps receiving data is not cut off, however long it takes', async (t) => {
  const pc = streamingComputer();
  const pass = await connected(t, pc);
  let received = '';
  const request = follow(get('/stream', (chunk) => { received += chunk; }));
  assert.ok(await holds(() => pc.streaming), 'setup: the request did not reach the computer');

  // Five minutes in all, never more than ten seconds without data.
  let sent = '';
  for (let i = 1; i <= 30; i++) {
    await pass(10_000);
    assert.equal(request.state, 'pending', `the stream ended after ${i * 10} s: ${request.value}`);
    pc.piece(`${i};`);
    sent += `${i};`;
    assert.ok(await holds(() => received === sent), `the data sent after ${i * 10} s did not arrive`);
  }
  pc.end();
  assert.ok(await holds(() => request.state !== 'pending'), 'the stream did not end');
  assert.equal(request.state, 'resolved', `${request.value}`);
  assert.equal(request.value.status, 200);
  assert.equal(received, sent);

  await answered();
  assert.equal(pc.seen.handshakes, 1, 'the connection was replaced');
});

finding('F-12', 'a request that is never answered times out within 60 s next to an active stream, which goes on', async (t) => {
  const pc = streamingComputer();
  const pass = await connected(t, pc);
  let received = '';
  let sent = '';
  const stream = follow(get('/stream', (chunk) => { received += chunk; }));
  assert.ok(await holds(() => pc.streaming), 'setup: the stream request did not reach the computer');
  const piece = async (when) => {
    const data = `${when};`;
    sent += data;
    pc.piece(data);
    assert.ok(await holds(() => received === sent || stream.state !== 'pending'), `the data sent ${when} did not arrive`);
    assert.equal(stream.state, 'pending', `the stream ended ${when}: ${stream.value}`);
    assert.equal(received, sent, `the data sent ${when} did not arrive`);
  };
  await piece('at the start');

  const silent = follow(get('/silent'));
  assert.ok(await holds(() => pc.seen.requests.includes('/silent')), 'setup: the silent request did not reach the computer');
  const ended = () => silent.state !== 'pending';
  // Data for the stream every five seconds: it must not count as an answer to the other request.
  for (let gone = 5000; gone <= REQUEST_LIMIT_MS && !ended(); gone += 5000) {
    await pass(5000, ended);
    if (!ended()) await piece(`within ${gone / 1000} s`);
  }
  await holds(ended, 500);
  assert.equal(silent.state, 'rejected', 'the silent request is still waiting after 60 s without an answer');
  assert.ok(silent.value instanceof RelayError, `got ${silent.value}`);
  assert.match(`${silent.value.code} ${silent.value.message}`, /time[-_ ]?out|timed[-_ ]?out/i, 'the error does not say that the request timed out');

  await piece('right after the timeout');
  for (let i = 1; i <= 3; i++) {
    await pass(5000);
    await piece(`${i * 5} s after the timeout`);
  }
  pc.end();
  assert.ok(await holds(() => stream.state !== 'pending'), 'the stream did not end');
  assert.equal(stream.state, 'resolved', `${stream.value}`);
  assert.equal(stream.value.status, 200);
  assert.equal(received, sent);

  await answered();
  assert.equal(pc.seen.handshakes, 1, 'the connection was replaced');
});
