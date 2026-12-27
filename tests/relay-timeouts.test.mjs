// F-12: a relay connection that stops answering.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, repo, b64, random, settled } from './support/harness.mjs';
import { startCloud, computer } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

const pcKey = random(32);
const pc = computer(pcKey);
const silent = { opened: 0, accept() { this.opened++; } };   // takes the socket and never answers
const world = { relay: pc };
const server = await startCloud({ relay: (socket) => world.relay.accept(socket) });
const cloud = await repo('services/cloud.ts');
const { RelayError } = await repo('services/relay/transport.ts');
after(() => { cloud.closeRelay(); server.close(); });

beforeEach(async () => {
  cloud.closeRelay();
  keychain.reset();
  await keychain.setItemAsync('account', JSON.stringify({ token: 'account-token', accountId: 'acc-1', email: 'user@example.test' }));
  await keychain.setItemAsync('computers', JSON.stringify([{ id: 'dev-1', name: 'My PC', pcPublicKey: b64(publicKey(pcKey)), online: true, authorized: true }]));
  silent.opened = 0;
  world.relay = pc;
});

test('a computer that answers is connected at once', async () => {
  const [state] = await settled(cloud.connectComputer('dev-1'), 5000);
  assert.equal(state, 'resolved');
});

finding('F-12', 'a handshake that gets no answer fails within 20 seconds, and the next attempt starts over', async () => {
  world.relay = silent;
  const waiting = cloud.connectComputer('dev-1');
  // A request made meanwhile waits on the same handshake; it must end too.
  const request = cloud.relayRequest('dev-1', { method: 'GET', path: '/api/meta' }, () => {});
  const [state, error] = await settled(waiting, 20_000);
  assert.equal(state, 'rejected', 'connectComputer is still waiting after 20 s');
  assert.ok(error instanceof RelayError);
  assert.equal((await settled(request, 1000))[0], 'rejected', 'the request is still waiting');
  assert.equal(silent.opened, 1);

  // The computer is reachable again: the phone opens a new socket instead of waiting on the dead one.
  world.relay = pc;
  assert.equal((await settled(cloud.connectComputer('dev-1'), 5000))[0], 'resolved');
});
