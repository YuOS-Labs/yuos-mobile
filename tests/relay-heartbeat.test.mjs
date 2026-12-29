// F-122: the heartbeat half of audit finding F-12. A relay connection that nobody is using is
// checked now and then with a request the computer already answers, GET /api/meta, so that a dead
// one is noticed before the user needs it. F-12 itself stands for the time limits: of the
// handshake (relay-timeouts.test.mjs) and of a request (relay-request-timeouts.test.mjs).
// The app, the socket and the encryption are real; only the clock is moved by the test.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { repo, finding, b64, random } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { stableId } from './support/relay-binding.mjs';

const MINUTE = 60_000;
const IDLE_MS = 5 * MINUTE;
/** A computer that stopped answering is noticed within this time. */
const DEAD_LIMIT_MS = 3 * MINUTE;
/** At least two regular checks in five minutes means never longer than this without one. */
const LONGEST_PAUSE_MS = IDLE_MS / 2;
/** An outer bound for "not all the time": two checks are never closer together than this. */
const SHORTEST_PAUSE_MS = 10_000;

const pcKey = random(32);
/** The computer's id in the app; 'dev-1' is only what the cloud calls it. */
const PC = await stableId(pcKey);
const device = { id: 'dev-1', name: 'My PC', online: true, pc_public_key: b64(publicKey(pcKey)) };
const world = { relay: null };
/** Each end of every relay connection, with the number of messages it sent and received. */
const phoneEnds = [];
const computerEnds = [];

function track(ends, socket) {
  const end = { socket, sent: 0, received: 0 };
  ends.push(end);
  socket.on('message', () => { end.received++; });
  const send = socket.send;
  socket.send = (...args) => {
    if (socket.readyState === socket.OPEN) end.sent++;
    return send.apply(socket, args);
  };
}

const server = await startCloud({
  api: ({ path }) => (path === '/v1/sessions' ? { json: ACCOUNT } : path.endsWith('/claim') ? { json: device } : { json: { devices: [device] } }),
  relay: (socket) => { track(computerEnds, socket); world.relay.accept(socket); },
});
globalThis.WebSocket = class extends globalThis.WebSocket {
  constructor(...args) {
    super(...args);
    track(phoneEnds, this);
  }
};
const cloud = await repo('services/cloud.ts');
after(() => { cloud.closeRelay(); server.close(); });

/**
 * A computer that answers everything, until `dead` is set: then it reads and says nothing.
 * `times` is when each request arrived, on the app's clock.
 */
function answering() {
  const state = { dead: false, times: [] };
  const pc = computer(pcKey, {
    respond: () => {
      state.times.push(Date.now());
      return state.dead ? null : { status: 200, body: 'hello' };
    },
  });
  return Object.assign(state, pc);
}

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

/** Closes the connection and waits until both ends are gone, with the timers of their closing. */
async function disconnect() {
  cloud.closeRelay();
  const ends = () => [...phoneEnds, ...computerEnds];
  assert.ok(await holds(() => ends().every(({ socket }) => socket.readyState === socket.CLOSED)), 'setup: a socket did not close');
  phoneEnds.length = 0;
  computerEnds.length = 0;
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

/** Whether nothing is on its way: no socket opens or closes, and all that was sent has arrived. */
function quiet() {
  const settled = [...phoneEnds, ...computerEnds].every(({ socket }) => socket.readyState === socket.OPEN || socket.readyState === socket.CLOSED);
  const open = (ends) => ends.filter(({ socket }) => socket.readyState === socket.OPEN);
  const total = (ends, count) => open(ends).reduce((sum, end) => sum + end[count], 0);
  return settled
    && open(phoneEnds).length === open(computerEnds).length
    && total(phoneEnds, 'sent') === total(computerEnds, 'received')
    && total(computerEnds, 'sent') === total(phoneEnds, 'received');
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
async function connected(t) {
  const pc = answering();
  world.relay = pc;
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
  t.after(disconnect);
  const connecting = follow(cloud.connectComputer(PC));
  assert.ok(await holds(() => connecting.state !== 'pending'), 'setup: the connection did not come up');
  assert.equal(connecting.state, 'resolved', `setup: ${connecting.value}`);
  assert.equal(pc.seen.handshakes, 1);
  /**
   * Moves the app's clock on, a second at a time, until `stop` holds. What the app sends on a
   * tick is answered before the next one, so a computer that answers never looks slow.
   */
  async function pass(ms, stop = () => false) {
    for (let gone = 0; gone < ms && !stop(); gone += 1000) {
      t.mock.timers.tick(1000);
      await turn();
      assert.ok(await holds(quiet), 'setup: the local sockets did not come to rest');
    }
  }
  return { pc, pass };
}

/** A request of the user's, which must be answered. */
async function answered() {
  let body = '';
  const request = follow(cloud.relayRequest(PC, { method: 'GET', path: '/api/sessions' }, (chunk) => { body += chunk; }));
  assert.ok(await holds(() => request.state !== 'pending'), 'the request got no answer');
  assert.equal(request.state, 'resolved', `the request failed: ${request.value}`);
  assert.equal(request.value.status, 200);
  assert.equal(body, 'hello');
}

finding('F-122', 'an idle connection is checked with GET /api/meta regularly but not constantly, and stays the same connection', async (t) => {
  const { pc, pass } = await connected(t);
  const start = Date.now();
  await pass(IDLE_MS);
  const end = Date.now();

  const checks = pc.seen.requests.map(({ method, path }) => `${method} ${path}`);
  assert.ok(checks.length >= 2, `an idle connection was checked ${checks.length} times in 5 minutes, expected at least 2`);
  assert.deepEqual([...new Set(checks)], ['GET /api/meta']);

  // The checks go on for as long as the connection is idle, and do not come in bursts.
  const at = pc.times.map((time) => time - start);
  const when = `checks after ${at.map((ms) => `${ms / 1000} s`).join(', ')}`;
  const pauses = [...at, end - start].map((ms, i) => ms - (at[i - 1] ?? 0));
  assert.ok(Math.max(...pauses) <= LONGEST_PAUSE_MS, `an idle connection went unchecked for ${Math.max(...pauses) / 1000} s: ${when}`);
  const between = pauses.slice(1, -1);
  assert.ok(Math.min(...between) >= SHORTEST_PAUSE_MS, `two checks came only ${Math.min(...between) / 1000} s apart: ${when}`);

  await answered();
  assert.equal(pc.seen.handshakes, 1, 'the connection was replaced although the computer answers');
});

// The second one is only noticed by an app that still checks after a long healthy time.
for (const [name, healthyFor] of [['at once', 0], ['after 5 idle minutes', IDLE_MS]]) {
  finding('F-122', `an idle connection to a computer that stops answering ${name} is closed within 3 minutes, and the next request reconnects`, async (t) => {
    const { pc, pass } = await connected(t);
    await answered();
    const [phoneEnd] = phoneEnds;
    const [computerEnd] = computerEnds;
    const closed = () => [phoneEnd, computerEnd].every(({ socket }) => socket.readyState === socket.CLOSED);

    await pass(healthyFor);
    assert.equal(pc.seen.handshakes, 1, 'the connection was replaced although the computer answers');
    pc.dead = true;
    await pass(DEAD_LIMIT_MS, closed);
    assert.ok(closed(), 'the connection is still open 3 minutes after the computer stopped answering');

    pc.dead = false;
    await answered();
    assert.ok(pc.seen.handshakes >= 2, 'the request did not use a new connection');
  });
}

test('an idle connection to a computer that answers is still usable after 5 minutes', async (t) => {
  const { pc, pass } = await connected(t);
  await answered();
  await pass(IDLE_MS);
  await answered();
  assert.equal(pc.seen.handshakes, 1, 'the connection was replaced');
});

test('a request after the connection was lost opens a new one', async (t) => {
  const { pc } = await connected(t);
  await answered();
  server.dropRelays();
  assert.ok(await holds(() => phoneEnds[0].socket.readyState === phoneEnds[0].socket.CLOSED), 'setup: the connection was not cut');
  await answered();
  assert.equal(pc.seen.handshakes, 2);
});

test('a connection the app closed is not opened again in the background', async (t) => {
  const { pc, pass } = await connected(t);
  // Long enough for a heartbeat to be running.
  await pass(DEAD_LIMIT_MS);
  cloud.closeRelay(PC);
  assert.ok(await holds(() => server.relayOpen('dev-1') === 0), 'the connection was not closed');
  const attempts = server.knocks.length;
  const requests = pc.seen.requests.length;

  await pass(IDLE_MS);
  assert.equal(server.knocks.length, attempts, 'the app connected again by itself');
  assert.equal(pc.seen.requests.length, requests);
});
