// F-2: which computer key the phone trusts in cloud mode.
// The key printed in the QR code is the only one the user has checked. The cloud
// server must not be able to replace it, or to add a computer the user never scanned.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, repo, b64, random, settled } from './support/harness.mjs';
import { startCloud, computer } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

const pcKey = random(32);                      // the user's computer; its public key is in the QR code
const attackerKey = random(32);                // held by whoever controls the cloud server
const pc = computer(pcKey);
const attacker = computer(attackerKey);
const account = { token: 'account-token', accountId: 'acc-1', email: 'user@example.test' };

// What the server claims about each device, and who answers its relay sockets.
const world = { devices: [], relay: pc };
const device = (id, key) => ({ id, name: 'My PC', online: true, pc_public_key: b64(publicKey(key)) });
const server = await startCloud({
  api: ({ path }) => (path.endsWith('/claim') ? { json: world.devices[0] } : path === '/v1/devices' ? { json: { devices: world.devices } } : { json: {} }),
  relay: (socket) => world.relay.accept(socket),
});
const cloud = await repo('services/cloud.ts');
const { RelayError } = await repo('services/relay/transport.ts');
after(() => { cloud.closeRelay(); server.close(); });

const qr = (key, secret) => `yuos://bind?p=pair-1&k=${b64(publicKey(key))}&t=${secret}`;
const stored = async (id) => (await cloud.getComputers()).find((c) => c.id === id);
const reset = (seen) => Object.assign(seen, { handshakes: 0, failedHandshakes: 0, payloads: [], phoneKeys: [], requests: [] });

beforeEach(async () => {
  cloud.closeRelay();
  keychain.reset();
  await keychain.setItemAsync('account', JSON.stringify(account));
  reset(pc.seen);
  reset(attacker.seen);
  world.devices = [device('dev-1', pcKey)];
  world.relay = pc;
});

test('a scanned computer connects, and the bind secret goes to the key in the QR code', async () => {
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  assert.deepEqual(await stored('dev-1'), { id: 'dev-1', name: 'My PC', pcPublicKey: b64(publicKey(pcKey)), online: true, authorized: false, bindSecret: secret });

  await cloud.connectComputer('dev-1');
  assert.equal(pc.seen.handshakes, 1);
  assert.equal(JSON.parse(pc.seen.payloads[0]).bind_secret, secret);
  assert.equal(pc.seen.phoneKeys[0], await cloud.getPhonePublicKey());
  const after = await stored('dev-1');
  assert.equal(after.authorized, true);
  assert.equal(after.bindSecret, undefined);

  let body = '';
  const reply = await cloud.relayRequest('dev-1', { method: 'GET', path: '/api/meta' }, (chunk) => { body += chunk; });
  assert.equal(reply.status, 200);
  assert.equal(body, '{}');
  assert.equal(pc.seen.requests[0].path, '/api/meta');
});

test('a claim whose server answer names another key is refused and nothing is stored', async () => {
  world.devices = [device('dev-1', attackerKey)];
  await assert.rejects(cloud.claimComputer(account, qr(pcKey, b64(random(32)))));
  assert.deepEqual(await cloud.getComputers(), []);
});

test('refreshing the list keeps the name and online state up to date', async () => {
  await cloud.claimComputer(account, qr(pcKey, b64(random(32))));
  await cloud.connectComputer('dev-1');
  cloud.closeRelay();
  world.devices = [{ ...device('dev-1', pcKey), name: 'Renamed', online: false }];
  const [listed] = await cloud.refreshComputers(account);
  assert.equal(listed.name, 'Renamed');
  assert.equal(listed.online, false);
  assert.equal(listed.authorized, true);
  assert.equal(listed.pcPublicKey, b64(publicKey(pcKey)));
});

test('scanning a new code for the same computer replaces the trusted key', async () => {
  await cloud.claimComputer(account, qr(pcKey, b64(random(32))));
  await cloud.connectComputer('dev-1');
  cloud.closeRelay();
  // The user reinstalled the computer: new key, new QR code, scanned again.
  const newKey = random(32);
  const reinstalled = computer(newKey);
  world.devices = [device('dev-1', newKey)];
  world.relay = reinstalled;
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(newKey, secret));
  await cloud.connectComputer('dev-1');
  assert.equal(reinstalled.seen.handshakes, 1);
  assert.equal(JSON.parse(reinstalled.seen.payloads[0]).bind_secret, secret);
  assert.equal((await stored('dev-1')).pcPublicKey, b64(publicKey(newKey)));
});

finding('F-2', 'a key the server swaps in before the first connection gets no handshake and no bind secret', async () => {
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  // The server now lists its own key for the computer and answers the relay socket itself.
  world.devices = [device('dev-1', attackerKey)];
  world.relay = attacker;
  await cloud.refreshComputers(account);

  const [state, error] = await settled(cloud.connectComputer('dev-1'), 8000);
  assert.equal(attacker.seen.handshakes, 0, 'the swapped-in key completed a handshake');
  assert.ok(!attacker.seen.payloads.join().includes(secret), 'the bind secret reached the swapped-in key');
  assert.equal(state, 'rejected', 'the connection must be refused');
  assert.ok(error instanceof RelayError, 'the refusal is a RelayError');
  assert.equal(error.code, 'computer_key_changed');
  assert.notEqual((await stored('dev-1'))?.authorized, true, 'the computer must not be marked authorized');
});

finding('F-2', 'a key the server swaps in for an authorized computer is refused, and the user is told to scan again', async () => {
  await cloud.claimComputer(account, qr(pcKey, b64(random(32))));
  await cloud.connectComputer('dev-1');
  cloud.closeRelay();
  world.devices = [device('dev-1', attackerKey)];
  world.relay = attacker;
  const [listed] = await cloud.refreshComputers(account);
  assert.equal(listed.authorized, false, 'the list must not show the computer as authorized');

  const [state, error] = await settled(cloud.connectComputer('dev-1'), 8000);
  assert.equal(attacker.seen.handshakes, 0, 'the swapped-in key completed a handshake');
  assert.equal(state, 'rejected');
  assert.equal(error.code, 'computer_key_changed');

  const sent = [];
  const [requestState] = await settled(cloud.relayRequest('dev-1', { method: 'POST', path: '/api/chat', body: '{"message":"hello"}' }, (chunk) => sent.push(chunk)), 8000);
  assert.equal(requestState, 'rejected');
  assert.equal(attacker.seen.requests.length, 0, 'a request reached the swapped-in key');

  // The message the app shows for this error asks for a new scan.
  const api = await repo('services/api.ts');
  assert.match(api.relayErrorMessage(error), /scan/i);
});

test('when the server goes back to the scanned key the computer works again', async () => {
  await cloud.claimComputer(account, qr(pcKey, b64(random(32))));
  await cloud.connectComputer('dev-1');
  cloud.closeRelay();
  world.devices = [device('dev-1', attackerKey)];
  await cloud.refreshComputers(account);
  world.devices = [device('dev-1', pcKey)];
  await cloud.refreshComputers(account);
  reset(pc.seen);
  const [state] = await settled(cloud.connectComputer('dev-1'), 8000);
  assert.equal(state, 'resolved');
  assert.equal(pc.seen.handshakes, 1, 'the phone still holds the scanned key');
});

finding('F-2', 'a computer the server lists but the user never scanned cannot be connected to', async () => {
  world.devices = [device('dev-1', pcKey), device('dev-2', attackerKey)];
  world.relay = attacker;
  await cloud.refreshComputers(account);
  const [state] = await settled(cloud.connectComputer('dev-2'), 8000);
  assert.equal(attacker.seen.handshakes, 0, 'a key that was never scanned completed a handshake');
  assert.equal(state, 'rejected');
  assert.notEqual((await stored('dev-2'))?.authorized, true);
});
