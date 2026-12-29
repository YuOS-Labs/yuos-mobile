// F-12: a relay connection that stops answering.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { repo, b64, random, settled, until } from './support/harness.mjs';
import { startCloud, computer, silentComputer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { stableId } from './support/relay-binding.mjs';

const pcKey = random(32);
/** The computer's id in the app; 'dev-1' is only what the cloud calls it. */
const PC = await stableId(pcKey);
const pc = computer(pcKey);
const device = { id: 'dev-1', name: 'My PC', online: true, pc_public_key: b64(publicKey(pcKey)) };
const world = { relay: pc };
const server = await startCloud({
  api: ({ path }) => (path === '/v1/sessions' ? { json: ACCOUNT } : path.endsWith('/claim') ? { json: device } : { json: { devices: [device] } }),
  relay: (socket) => world.relay.accept(socket),
});
const cloud = await repo('services/cloud.ts');
const { RelayError } = await repo('services/relay/transport.ts');
after(() => { cloud.closeRelay(); server.close(); });

// A computer the user added the normal way: scanned, connected once, then the connection was closed.
beforeEach(async () => {
  cloud.closeRelay();
  keychain.reset();
  world.relay = pc;
  const account = await cloud.signIn('user@example.test', 'pw');
  await cloud.claimComputer(account, `yuos://bind?p=pair-1&k=${device.pc_public_key}&t=${b64(random(32))}`);
  await cloud.connectComputer(PC);
  cloud.closeRelay();
});

test('a computer that answers is connected at once', async () => {
  assert.equal((await settled(cloud.connectComputer(PC), 5000))[0], 'resolved');
});

// The bound: connecting to a computer that never answers the handshake fails within 25
// seconds. How the app divides that time is its own choice. A request that was waiting for
// the connection may try to connect once more, so it gets 25 seconds more.
// (This half of F-12 is fixed. The other half, a request that gets no answer on a
// connection that is up, is not, and has no test yet.)
test('a handshake that gets no answer fails in bounded time, closes its socket, and the next attempt starts over', async () => {
  const silent = silentComputer();
  world.relay = silent;
  const waiting = cloud.connectComputer(PC);
  const request = cloud.relayRequest(PC, { method: 'GET', path: '/api/meta' }, () => {});
  // If this test stops early, what is still waiting must not outlive it.
  waiting.catch(() => {});
  request.catch(() => {});
  const [state, error] = await settled(waiting, 25_000);
  assert.equal(state, 'rejected', 'connectComputer is still waiting after 25 s');
  assert.ok(error instanceof RelayError, `got ${error}`);
  assert.equal(error.code, 'network');

  // A request made meanwhile ends too. It may have tried one more handshake of its own.
  const [requestState, requestError] = await settled(request, 25_000);
  assert.equal(requestState, 'rejected', 'the request is still waiting');
  assert.ok(requestError instanceof RelayError, `got ${requestError}`);
  assert.equal(requestError.code, 'network');

  // No socket is left open to a computer that never answered.
  assert.ok(silent.seen.opened >= 1);
  await until(() => silent.seen.closed === silent.seen.opened, 5000).catch(() => {});
  assert.equal(silent.seen.closed, silent.seen.opened, 'a socket that got no handshake answer was left open');

  // The computer is reachable again: the phone opens a new socket instead of waiting on a dead one.
  world.relay = pc;
  assert.equal((await settled(cloud.connectComputer(PC), 5000))[0], 'resolved');
  assert.equal((await cloud.relayRequest(PC, { method: 'GET', path: '/api/meta' }, () => {})).status, 200);
});
