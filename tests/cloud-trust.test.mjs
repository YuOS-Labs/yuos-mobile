// F-2: which computer key the phone trusts in cloud mode.
// The key printed in the QR code is the only one the user has checked. The cloud
// server must not be able to replace it, or to add a computer the user never scanned.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, repo, b64, random, settled } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

const pcKey = random(32);                      // the user's computer; its public key is in the QR code
const attackerKey = random(32);                // held by whoever controls the cloud server
const PC = b64(publicKey(pcKey));
const ATTACKER = b64(publicKey(attackerKey));
const pc = computer(pcKey);
const attacker = computer(attackerKey);

// What the server claims about each device, and who answers its relay sockets.
const world = { devices: [], relay: pc };
const device = (id, key) => ({ id, name: 'My PC', online: true, pc_public_key: b64(publicKey(key)) });
const server = await startCloud({
  api: ({ path }) => {
    if (path === '/v1/sessions') return { json: ACCOUNT };
    if (path.endsWith('/claim')) return { json: world.devices[0] };
    if (path === '/v1/devices') return { json: { devices: world.devices } };
    return { json: {} };
  },
  relay: (socket) => world.relay.accept(socket),
});
const cloud = await repo('services/cloud.ts');
const api = await repo('services/api.ts');
const { RelayError } = await repo('services/relay/transport.ts');
after(() => { cloud.closeRelay(); server.close(); });

const qr = (key, secret) => `yuos://bind?p=pair-1&k=${b64(publicKey(key))}&t=${secret}`;
const stored = async (id) => (await cloud.getComputers()).find((c) => c.id === id);
const reset = (seen) => Object.assign(seen, { handshakes: 0, failedHandshakes: 0, payloads: [], phoneKeys: [], requests: [] });
const WAIT = 8000;
let account;

/** Scans the computer's code and connects once, as a user does when adding a computer. */
async function addComputer() {
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  await cloud.connectComputer('dev-1');
  return secret;
}
/**
 * Leaves in the keychain only what an earlier version of the app stored: the account and
 * this list of computers, as that version wrote them. Nothing the current version wrote
 * stays. (The phone key is made when it is first needed.)
 */
async function earlierVersion(computers) {
  const { options } = keychain.find('account');
  keychain.reset();
  await keychain.setItemAsync('account', JSON.stringify({ token: ACCOUNT.token, accountId: ACCOUNT.account_id, email: ACCOUNT.email }), options);
  await keychain.setItemAsync('computers', JSON.stringify(computers), options);
}
/** A computer that no longer knows this phone: it ends every handshake with "scan my code". */
const forgetful = { accept: (socket) => socket.close(4403, 'phone_authorization_required') };
/** The server starts listing its own key for dev-1 and answers the relay itself. */
async function swapKey() {
  world.devices = [device('dev-1', attackerKey)];
  world.relay = attacker;
  return cloud.refreshComputers(account);
}
/** Nothing of value reached the holder of the swapped-in key. */
function assertNothingLeaked(secret) {
  assert.equal(attacker.seen.handshakes, 0, 'the swapped-in key completed a handshake');
  assert.equal(attacker.seen.requests.length, 0, 'a request reached the swapped-in key');
  if (secret) assert.ok(!attacker.seen.payloads.join().includes(secret), 'the bind secret reached the swapped-in key');
}
/**
 * Whether the keychain holds these key bytes in one of the usual spellings (base64url,
 * base64, hex, a list of numbers). How the app writes down the key it trusts is its own
 * business; this is for a key that must not be there in any form.
 */
function keychainHolds(bytes) {
  const everything = keychain.dump().replace(/\s/g, '');
  const buffer = Buffer.from(bytes);
  const spellings = [
    buffer.toString('base64url'),
    buffer.toString('base64'),
    buffer.toString('base64').replace(/=+$/, ''),
    buffer.toString('hex'),
    buffer.toString('hex').toUpperCase(),
    [...buffer].join(','),
  ];
  return spellings.some((spelling) => everything.includes(spelling));
}
const ATTACKER_BYTES = publicKey(attackerKey);
function assertKeyChanged([state, error]) {
  assert.equal(state, 'rejected', 'the connection must be refused');
  assert.ok(error instanceof RelayError, `the refusal is a RelayError, got ${error}`);
  assert.equal(error.code, 'computer_key_changed');
}

beforeEach(async () => {
  cloud.closeRelay();
  keychain.reset();
  account = await cloud.signIn('user@example.test', 'pw');
  reset(pc.seen);
  reset(attacker.seen);
  world.devices = [device('dev-1', pcKey)];
  world.relay = pc;
});

test('a scanned computer connects, and the bind secret goes to the key in the QR code', async () => {
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  const before = await stored('dev-1');
  assert.equal(before.pcPublicKey, PC);
  assert.equal(before.authorized, false);
  assert.equal(before.bindSecret, secret);

  await cloud.connectComputer('dev-1');
  assert.equal(pc.seen.handshakes, 1);
  assert.equal(JSON.parse(pc.seen.payloads[0]).bind_secret, secret);
  assert.equal(pc.seen.phoneKeys[0], await cloud.getPhonePublicKey());
  const after = await stored('dev-1');
  assert.equal(after.pcPublicKey, PC);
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
  await addComputer();
  cloud.closeRelay();
  world.devices = [{ ...device('dev-1', pcKey), name: 'Renamed', online: false }];
  const [listed] = await cloud.refreshComputers(account);
  assert.equal(listed.name, 'Renamed');
  assert.equal(listed.online, false);
  assert.equal(listed.authorized, true);
  assert.equal(listed.pcPublicKey, PC);
});

test('scanning a new code for the same computer replaces the trusted key', async () => {
  await addComputer();
  cloud.closeRelay();
  // The user reinstalled the computer: new key, new QR code, scanned again.
  const newKey = random(32);
  const reinstalled = computer(newKey);
  world.devices = [device('dev-1', newKey)];
  world.relay = reinstalled;
  await cloud.refreshComputers(account);
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(newKey, secret));
  await cloud.connectComputer('dev-1');
  assert.equal(reinstalled.seen.handshakes, 1);
  assert.equal(JSON.parse(reinstalled.seen.payloads[0]).bind_secret, secret);
  assert.equal((await stored('dev-1')).pcPublicKey, b64(publicKey(newKey)));
  assert.equal((await stored('dev-1')).authorized, true);
});

test('when the server goes back to the scanned key the computer works again', async () => {
  await addComputer();
  cloud.closeRelay();
  world.devices = [device('dev-1', attackerKey)];
  await cloud.refreshComputers(account);
  world.devices = [device('dev-1', pcKey)];
  await cloud.refreshComputers(account);
  reset(pc.seen);
  assert.equal((await settled(cloud.connectComputer('dev-1'), WAIT))[0], 'resolved');
  assert.equal(pc.seen.handshakes, 1, 'the phone still holds the scanned key');
  assert.equal((await stored('dev-1')).pcPublicKey, PC);
});

test('a scanned computer that turns the phone away is tried again with the scanned key', async () => {
  await addComputer();
  cloud.closeRelay();
  world.relay = forgetful;
  const [state, error] = await settled(cloud.connectComputer('dev-1'), WAIT);
  assert.equal(state, 'rejected');
  assert.equal(error.code, 'phone_authorization_required');
  assert.equal((await stored('dev-1')).authorized, false);
  await cloud.refreshComputers(account);

  // It is still the computer the user scanned. Once it knows the phone again, the phone connects with the same key.
  world.relay = pc;
  reset(pc.seen);
  assert.equal((await settled(cloud.connectComputer('dev-1'), WAIT))[0], 'resolved');
  assert.equal(pc.seen.handshakes, 1);
  assert.equal((await stored('dev-1')).pcPublicKey, PC);
});

// Records written before the app told scanned keys from listed ones. Those versions replaced
// the stored key with the one the server listed, so such a record cannot prove where its key
// came from. The owner's decision (2026-12-27): a computer the phone had connected to
// (authorized), or had scanned and not connected to yet (it still holds the bind secret),
// keeps the key it has and the user is not made to scan it again. The known price: a key the
// server swapped in before the update, and whose holder completed a handshake, stays trusted.
// Every other old record needs a scan.
test('a computer saved by an earlier version of the app that was authorized keeps working', async () => {
  await earlierVersion([{ id: 'dev-1', name: 'My PC', pcPublicKey: PC, online: true, authorized: true }]);
  // The app uses the saved list before it has refreshed it.
  assert.equal((await settled(cloud.connectComputer('dev-1'), WAIT))[0], 'resolved', 'before the list is refreshed');
  assert.equal(pc.seen.handshakes, 1);
  cloud.closeRelay();
  const [listed] = await cloud.refreshComputers(account);
  assert.equal(listed.authorized, true);
  assert.equal((await settled(cloud.connectComputer('dev-1'), WAIT))[0], 'resolved', 'after the list is refreshed');
  assert.equal(pc.seen.handshakes, 2);
  assert.equal((await stored('dev-1')).pcPublicKey, PC);
});

test('a computer scanned with an earlier version of the app and not connected yet connects with its bind secret', async () => {
  const secret = b64(random(32));
  await earlierVersion([{ id: 'dev-1', name: 'My PC', pcPublicKey: PC, online: true, authorized: false, bindSecret: secret }]);
  await cloud.refreshComputers(account);
  assert.equal((await settled(cloud.connectComputer('dev-1'), WAIT))[0], 'resolved');
  assert.equal(pc.seen.handshakes, 1);
  assert.equal(JSON.parse(pc.seen.payloads[0]).bind_secret, secret);
  assert.equal((await stored('dev-1')).authorized, true);
});

test('a computer saved by an earlier version of the app stays known when it turns the phone away', async () => {
  await earlierVersion([{ id: 'dev-1', name: 'My PC', pcPublicKey: PC, online: true, authorized: true }]);
  world.relay = forgetful;
  assert.equal((await settled(cloud.connectComputer('dev-1'), WAIT))[1]?.code, 'phone_authorization_required');
  await cloud.refreshComputers(account);

  world.relay = pc;
  assert.equal((await settled(cloud.connectComputer('dev-1'), WAIT))[0], 'resolved');
  assert.equal(pc.seen.handshakes, 1);
  assert.equal((await stored('dev-1')).pcPublicKey, PC);
});

finding('F-2', 'the key the server lists never replaces the scanned key on the phone', async () => {
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  const [listed] = await swapKey();
  assert.notEqual(listed.pcPublicKey, ATTACKER, 'refreshComputers returned the server key as the computer key');
  assert.equal((await stored('dev-1')).pcPublicKey, PC, 'the stored key is no longer the scanned one');
  assertOnlyScannedKeyKept();
  assert.ok(!keychain.dump().includes(secret), 'the bind secret is kept although the key no longer matches');

  await addOrIgnore();
  cloud.closeRelay();
  await swapKey();
  assert.equal((await stored('dev-1')).pcPublicKey, PC, 'the stored key of an authorized computer is no longer the scanned one');
  assertOnlyScannedKeyKept();

  // Everything the phone keeps, not only the field the app reads back. That the scanned key
  // is still there is shown by reading it back (above) and by the connections in the other tests.
  function assertOnlyScannedKeyKept() {
    assert.ok(!keychainHolds(ATTACKER_BYTES), 'the key the server listed was written to the keychain');
  }
  async function addOrIgnore() {
    // Back to the honest server, scan again and connect: an authorized computer.
    world.devices = [device('dev-1', pcKey)];
    world.relay = pc;
    await addComputer();
  }
});

finding('F-2', 'a key the server swaps in before the first connection gets no handshake and no bind secret', async () => {
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  await swapKey();

  assertKeyChanged(await settled(cloud.connectComputer('dev-1'), WAIT));
  assertNothingLeaked(secret);
  assert.notEqual((await stored('dev-1'))?.authorized, true, 'the computer must not be marked authorized');
});

finding('F-2', 'a key the server swaps in for an authorized computer is refused with its own error', async () => {
  await addComputer();
  cloud.closeRelay();
  const [listed] = await swapKey();
  assert.equal(listed.authorized, false, 'the list must not show the computer as authorized');

  const refused = await settled(cloud.connectComputer('dev-1'), WAIT);
  assertKeyChanged(refused);
  const request = cloud.relayRequest('dev-1', { method: 'POST', path: '/api/chat', body: '{"message":"hello"}' }, () => {});
  assertKeyChanged(await settled(request, WAIT));
  assertNothingLeaked();

  // The app has words of its own for this error, not the ones for another failure. Whether
  // they tell the user to scan the code again is read in code review, not tested here.
  const message = api.relayErrorMessage(refused[1]);
  assert.equal(typeof message, 'string');
  assert.ok(message.trim().length > 0, 'the error has no message');
  for (const code of ['device_offline', 'phone_authorization_required', 'handshake_failed', 'network', 'cloud_server_not_configured']) {
    assert.notEqual(message, api.relayErrorMessage(new RelayError(code)), `same message as for ${code}`);
  }
});

finding('F-2', 'a key swap is noticed while a connection to the computer is open', async () => {
  await addComputer();
  assert.equal((await cloud.relayRequest('dev-1', { method: 'GET', path: '/api/meta' }, () => {})).status, 200);
  const before = pc.seen.requests.length;
  // No closeRelay() here: the phone still has its session with the real computer.
  await swapKey();
  const request = cloud.relayRequest('dev-1', { method: 'POST', path: '/api/chat', body: '{"message":"hello"}' }, () => {});
  assertKeyChanged(await settled(request, WAIT));
  assertKeyChanged(await settled(cloud.connectComputer('dev-1'), WAIT));
  assertNothingLeaked();
  assert.equal(pc.seen.requests.length, before, 'a request was still sent over the old connection');
});

finding('F-2', 'a computer the server lists but the user never scanned cannot be connected to', async () => {
  world.devices = [device('dev-1', pcKey), device('dev-2', attackerKey)];
  world.relay = attacker;
  const listed = await cloud.refreshComputers(account);
  assert.equal(listed.find((c) => c.id === 'dev-2')?.authorized, false);

  const sockets = server.relayLog.length;
  const [state, error] = await settled(cloud.connectComputer('dev-2'), WAIT);
  assert.equal(state, 'rejected');
  assert.ok(error instanceof RelayError);
  assert.equal(attacker.seen.handshakes, 0, 'a key that was never scanned completed a handshake');
  assert.equal(attacker.seen.failedHandshakes, 0, 'a handshake was sent for a computer that was never scanned');
  assert.equal(server.relayLog.length, sockets, 'a relay socket was opened for a computer that was never scanned');
  assert.notEqual((await stored('dev-2'))?.authorized, true);
  assert.ok(!keychainHolds(ATTACKER_BYTES), 'the key the server listed was written to the keychain');

  // A second refresh, or the server changing the key again, does not make it trusted.
  world.devices = [device('dev-1', pcKey), device('dev-2', pcKey)];
  await cloud.refreshComputers(account);
  world.devices = [device('dev-1', pcKey), device('dev-2', attackerKey)];
  await cloud.refreshComputers(account);
  assert.equal((await settled(cloud.connectComputer('dev-2'), WAIT))[0], 'rejected');
  assert.equal(attacker.seen.handshakes, 0);
  assert.equal(server.relayLog.length, sockets);
});

finding('F-2', 'a computer saved by an earlier version of the app that was never authorized needs a scan', async () => {
  // An earlier version stored every listed computer with the key the server gave.
  await earlierVersion([{ id: 'dev-2', name: 'Other PC', pcPublicKey: ATTACKER, online: true, authorized: false }]);
  world.devices = [device('dev-2', attackerKey)];
  world.relay = attacker;
  assert.equal((await settled(cloud.connectComputer('dev-2'), WAIT))[0], 'rejected');
  await cloud.refreshComputers(account);
  assert.equal((await settled(cloud.connectComputer('dev-2'), WAIT))[0], 'rejected');
  assert.equal(attacker.seen.handshakes, 0, 'a key that was never scanned completed a handshake');
});
