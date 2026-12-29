// F-2: which computer key the phone trusts in cloud mode.
// The key printed in the QR code is the only one the user has checked. The cloud
// server must not be able to replace it, or to add a computer the user never scanned.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, repo, restart, b64, random, settled, sleep, until, gate } from './support/harness.mjs';
import { startCloud, startLan, computer, holding, phone, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { pcIdOf } from './support/claim-fixture.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

const pcKey = random(32);                      // the user's computer; its public key is in the QR code
const attackerKey = random(32);                // held by whoever controls the cloud server
const PC = b64(publicKey(pcKey));
const ATTACKER = b64(publicKey(attackerKey));
const pc = computer(pcKey);
const attacker = computer(attackerKey);
const pc2Key = random(32);                     // a second computer of the same user
const pc2 = computer(pc2Key);
// The phone names a computer by its key; 'dev-1' and 'dev-2' are the cloud's names for them.
const DEV1 = pcIdOf(PC);
const DEV2 = pcIdOf(b64(publicKey(pc2Key)));

// The same computer as it is reached directly on the local network, and as it answers on
// the relay when it tells the phone that address.
const lanPc = computer(pcKey);
const lanWorld = { answer: lanPc };
const lan = await startLan({ accept: (socket, req) => lanWorld.answer.accept(socket, req) });
const pcOnLan = computer(pcKey, { reply: JSON.stringify({ lan: [lan.address] }) });

// What the server claims about each device, and who answers its relay sockets.
// `list`, when set, answers the next requests for the list instead of `devices`.
// `session`, when set, is the account the next sign-in gets. `claim`, when set, is a gate
// that holds the answer to a scan back.
const world = { devices: [], relay: pc, list: null, session: null, claim: null };
const OTHER_ACCOUNT = { token: 'account-token-2', account_id: 'acc-2', email: 'other@example.test' };
const device = (id, key) => ({ id, name: 'My PC', online: true, pc_public_key: b64(publicKey(key)) });
const PAIRINGS = { 'pair-1': 'dev-1', 'pair-2': 'dev-2' };
const server = await startCloud({
  api: ({ path }) => {
    if (path === '/v1/sessions') return { json: world.session ?? ACCOUNT };
    const claim = /^\/v1\/pairings\/([^/]+)\/claim$/.exec(path);
    if (claim) {
      const answer = { json: world.devices.find((d) => d.id === PAIRINGS[claim[1]]) ?? world.devices[0] };
      return world.claim ? world.claim.passed.then(() => answer) : answer;
    }
    if (path === '/v1/devices') return world.list ? world.list() : { json: { devices: world.devices } };
    return { json: {} };
  },
  relay: (socket, req) => world.relay.accept(socket, req),
});
const cloud = await repo('services/cloud.ts');
const api = await repo('services/api.ts');
const chat = await repo('services/chat.ts');
const { RelayError } = await repo('services/relay/transport.ts');
after(() => { cloud.closeRelay(); server.close(); lan.close(); });

const qr = (key, secret, pairing = 'pair-1') => `yuos://bind?p=${pairing}&k=${b64(publicKey(key))}&t=${secret}`;
const stored = async (id) => (await cloud.getComputers()).find((c) => c.id === id);
const reset = (seen) => Object.assign(seen, { handshakes: 0, failedHandshakes: 0, payloads: [], phoneKeys: [], requests: [] });
const WAIT = 8000;
let account;

/** Scans the computer's code and connects once, as a user does when adding a computer. */
async function addComputer() {
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  await cloud.connectComputer(DEV1);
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
/** The relay when the computer is not connected to it. */
const offline = { accept: (socket) => socket.close(4404, 'device_offline') };
const meta = (id = DEV1) => cloud.relayRequest(id, { method: 'GET', path: '/api/meta' }, () => {});
/** The server starts listing its own key for dev-1. Its relay still reaches the real computer. */
function listAttackerKey() {
  world.devices = world.devices.map((d) => (d.id === 'dev-1' ? device('dev-1', attackerKey) : d));
  return cloud.refreshComputers(account);
}
/** The app's own list of computers, as written in the keychain (not the extension's). */
const records = () => JSON.parse(keychain.all().find((item) => item.key === 'computers' && item.service === 'yu.cloud.private').value);
async function assertNoRelayLeftOpen(count = 0, device = undefined) {
  await until(() => server.relayOpen(device) === count)
    .catch(() => assert.fail(`${server.relayOpen(device)} relay connections${device ? ` to ${device}` : ''} are open, expected ${count}`));
}
/** The record of a computer whose key changed: known, not trusted, nothing left to hand over. */
async function assertUntrusted() {
  const saved = await stored(DEV1);
  assert.equal(saved.keyChanged, true, 'the record does not say that the key changed');
  assert.notEqual(saved.authorized, true, 'the computer is marked authorized');
  assert.equal(saved.bindSecret, undefined, 'the bind secret is still kept');
  assert.equal(saved.pcPublicKey, PC);
}
/** Adds the computer and waits until the phone talks to it over the local network. */
async function addComputerOnLan() {
  world.relay = pcOnLan;
  await addComputer();
  await until(async () => {
    await meta();
    return lanPc.seen.requests.length > 0;
  }).catch(() => assert.fail('the phone never used the direct connection'));
}
/**
 * Starts a connection on an Android phone and stops it at the door: the socket is still
 * connecting, and `close()` on it does nothing. `open()` lets it in.
 */
async function connectingOnAndroid() {
  phone.closeWhileConnecting = 'ignore';
  const door = gate();
  server.handlers.upgrade = () => door.passed;
  const knocks = server.knocks.length;
  const connecting = settled(cloud.connectComputer(DEV1), WAIT);
  await until(() => server.knocks.length > knocks);
  return { connecting, open: door.open };
}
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
  phone.closeWhileConnecting = 'abort';
  phone.closing = 'prompt';
  server.handlers.upgrade = undefined;
  server.dropRelays();
  lan.drop();
  keychain.latency.ms = 0;
  keychain.failing.writes = 0;
  world.list = null;
  world.claim = null;
  // Each test starts as a phone nobody is signed in on: whatever the app still has in
  // mind about the last account's computers ends with that account.
  if (account) await cloud.signOut(account).catch(() => {});
  keychain.reset();
  api.setCloudComputer(null);
  account = await cloud.signIn('user@example.test', 'pw');
  for (const each of [pc, attacker, pc2, lanPc, pcOnLan]) reset(each.seen);
  world.devices = [device('dev-1', pcKey)];
  world.relay = pc;
  world.list = null;
  world.session = null;
  world.claim = null;
  lanWorld.answer = lanPc;
});

test('a scanned computer connects, and the bind secret goes to the key in the QR code', async () => {
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  const before = await stored(DEV1);
  assert.equal(before.pcPublicKey, PC);
  assert.equal(before.cloud.device_id, 'dev-1');
  assert.equal(before.authorized, false);
  assert.equal(before.bindSecret, secret);

  await cloud.connectComputer(DEV1);
  assert.equal(pc.seen.handshakes, 1);
  assert.equal(JSON.parse(pc.seen.payloads[0]).bind_secret, secret);
  assert.equal(pc.seen.phoneKeys[0], await cloud.getPhonePublicKey());
  const after = await stored(DEV1);
  assert.equal(after.pcPublicKey, PC);
  assert.equal(after.authorized, true);
  assert.equal(after.bindSecret, undefined);

  let body = '';
  const reply = await cloud.relayRequest(DEV1, { method: 'GET', path: '/api/meta' }, (chunk) => { body += chunk; });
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
  const id = pcIdOf(b64(publicKey(newKey)));
  await cloud.connectComputer(id);
  assert.equal(reinstalled.seen.handshakes, 1);
  assert.equal(JSON.parse(reinstalled.seen.payloads[0]).bind_secret, secret);
  assert.equal((await stored(id)).pcPublicKey, b64(publicKey(newKey)));
  assert.equal((await stored(id)).authorized, true);
  assert.equal((await stored(id)).cloud.device_id, 'dev-1');
  assert.equal(await stored(DEV1), undefined, 'the old key is still trusted');
});

// A decision of the project owner: a server that listed another key once has shown that it
// cannot be relied on for this computer. Listing the scanned key again does not undo that;
// only the user can, by scanning the computer's code again.
finding('F-2', 'once its key was seen changed, a computer stays refused until its code is scanned again', async () => {
  await addComputer();
  cloud.closeRelay();
  world.devices = [device('dev-1', attackerKey)];
  await cloud.refreshComputers(account);
  world.devices = [device('dev-1', pcKey)];
  const listed = await cloud.refreshComputers(account);
  assert.equal(listed.find((c) => c.id === DEV1).keyChanged, true, 'the list no longer says that the key changed');
  await assertUntrusted();
  reset(pc.seen);
  assertKeyChanged(await settled(cloud.connectComputer(DEV1), WAIT));
  assertKeyChanged(await settled(meta(), WAIT));
  assert.equal(pc.seen.handshakes, 0, 'the phone connected without a new scan');
  await cloud.refreshComputers(account);
  await assertUntrusted();
  // Closing the app does not undo it either.
  const restarted = await restart()('services/cloud.ts');
  assert.equal((await restarted.getComputers()).find((c) => c.id === DEV1).keyChanged, true, 'the mark did not survive a restart of the app');
  const [state, error] = await settled(restarted.connectComputer(DEV1), WAIT);
  restarted.closeRelay();
  assert.equal(state, 'rejected', 'the restarted app connected without a new scan');
  assert.equal(error.code, 'computer_key_changed');
  assert.equal(pc.seen.handshakes, 0, 'the phone connected without a new scan');

  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  assert.ok(!(await stored(DEV1)).keyChanged, 'a new scan did not clear the mark');
  assert.equal((await settled(cloud.connectComputer(DEV1), WAIT))[0], 'resolved');
  assert.equal(pc.seen.handshakes, 1);
  const again = await cloud.refreshComputers(account);
  assert.ok(!again.find((c) => c.id === DEV1).keyChanged, 'the mark came back after the new scan');
  assert.equal((await settled(meta(), WAIT))[0], 'resolved');
});

finding('F-2', 'a request that waits for its answer ends when the key changes, however slowly the socket closes', async () => {
  const answer = gate();
  const slow = computer(pcKey, { respond: () => answer.passed.then(() => ({ status: 200, body: 'too late' })) });
  world.relay = slow;
  await addComputer();
  const received = [];
  const request = cloud.relayRequest(DEV1, { method: 'GET', path: '/api/meta' }, (text) => received.push(text));
  request.catch(() => {});
  await until(() => slow.seen.requests.length === 1);
  phone.closing = 'stuck';
  await listAttackerKey();
  assertKeyChanged(await settled(request, 2000));
  // The session that was cut off is not used for anything else.
  assertKeyChanged(await settled(meta(), WAIT));
  assert.equal(slow.seen.requests.length, 1);
  // The socket is still closing. What comes in on it now is for nobody.
  answer.open();
  await sleep(300);
  assert.deepEqual(received, [], 'the caller was handed data after it was told that the key changed');
});

finding('F-2', 'a request that waits for its answer ends when its computer is removed, however slowly the socket closes', async () => {
  const quiet = computer(pcKey, { respond: () => null });
  world.relay = quiet;
  await addComputer();
  const request = meta();
  request.catch(() => {});
  await until(() => quiet.seen.requests.length === 1);
  phone.closing = 'stuck';
  await cloud.removeComputer(account, DEV1);
  const [state, error] = await settled(request, 2000);
  assert.equal(state, 'rejected', 'the request is still waiting for a computer that was removed');
  assert.ok(error instanceof RelayError, `got ${error}`);
});

finding('F-2', 'a key change is acted on even when the list cannot be saved', async () => {
  const quiet = computer(pcKey, { respond: () => null });
  world.relay = quiet;
  await addComputer();
  const request = meta();
  request.catch(() => {});
  await until(() => quiet.seen.requests.length === 1);
  world.devices = [device('dev-1', attackerKey)];
  keychain.failing.writes = Infinity;
  const [state] = await settled(cloud.refreshComputers(account), WAIT);
  assert.equal(state, 'rejected', 'the caller is not told that the list could not be saved');
  assertKeyChanged(await settled(request, 2000));
  await assertNoRelayLeftOpen(0, 'dev-1');
  // What the app saw is not forgotten for want of a place to write it: for as long as it
  // runs, the computer is refused and shown as changed.
  reset(quiet.seen);
  assertKeyChanged(await settled(cloud.connectComputer(DEV1), WAIT));
  assertKeyChanged(await settled(meta(), WAIT));
  assert.equal(quiet.seen.handshakes, 0, 'the phone connected again after it had seen the key change');
  assert.equal((await stored(DEV1)).keyChanged, true, 'the list no longer says that the key changed');
  assert.equal((await stored(DEV1)).pcPublicKey, PC);
  assert.ok(!keychainHolds(ATTACKER_BYTES));

  // It is written down the next time the list can be saved, whatever the server lists by then.
  keychain.failing.writes = 0;
  world.devices = [device('dev-1', pcKey)];
  const listed = await cloud.refreshComputers(account);
  assert.equal(listed.find((c) => c.id === DEV1).keyChanged, true);
  const restarted = await restart()('services/cloud.ts');
  assert.equal((await restarted.getComputers()).find((c) => c.id === DEV1).keyChanged, true, 'the mark was not written down once the keychain took it');
  assert.ok(!keychainHolds(ATTACKER_BYTES));

  // A new scan ends it, as it ends a change that was written down.
  await cloud.claimComputer(account, qr(pcKey, b64(random(32))));
  assert.ok(!(await stored(DEV1)).keyChanged, 'a new scan did not clear the mark');
});

finding('F-2', 'what the app remembers of a key change ends with the account', async () => {
  await addComputer();
  cloud.closeRelay();
  world.devices = [device('dev-1', attackerKey)];
  keychain.failing.writes = Infinity;
  await settled(cloud.refreshComputers(account), WAIT);
  keychain.failing.writes = 0;
  await cloud.signOut(account);
  // The next account on this phone has the same computer. It is told nothing of what the
  // account before it saw, and adds the computer the usual way.
  world.session = OTHER_ACCOUNT;
  world.devices = [device('dev-1', pcKey)];
  const next = await cloud.signIn('other@example.test', 'pw');
  // Until it scans the code the computer is only a listed binding to the next account.
  assert.deepEqual(await cloud.refreshComputers(next), [], 'the next account was given a computer it never scanned');
  assert.deepEqual(cloud.getOtherBindings().map((d) => d.id), ['dev-1']);
  assert.equal(await stored(DEV1), undefined, 'the next account was shown the record of the account before');
  await cloud.claimComputer(next, qr(pcKey, b64(random(32))));
  assert.ok(!(await stored(DEV1)).keyChanged, 'the next account was shown a key change it never saw');
  assert.equal((await settled(cloud.connectComputer(DEV1), WAIT))[0], 'resolved');
  await cloud.signOut(next);
});

/** Starts asking for the list and holds the server's answer back; `arrive()` lets it through. */
async function listOnItsWay() {
  const held = gate();
  world.list = () => held.passed.then(() => ({ json: { devices: world.devices } }));
  const asked = server.log.length;
  const refreshing = settled(cloud.refreshComputers(account), WAIT);
  await until(() => server.log.slice(asked).some((request) => request.path === '/v1/devices'));
  return { arrive: () => { held.open(); return refreshing; } };
}

finding('F-2', 'a list that arrives after signing out is not written down', async () => {
  await addComputer();
  const list = await listOnItsWay();
  await cloud.signOut(account);
  assert.deepEqual(await cloud.getComputers(), []);
  // Whoever asked for it is not handed the computers of an account that is gone.
  assert.equal((await list.arrive())[0], 'rejected', 'the list of the account that signed out was returned as if nothing had happened');
  assert.deepEqual(await cloud.getComputers(), [], 'the computers of the account that signed out are back');
  assert.equal(await cloud.getAccount(), null);
});

finding('F-2', 'signing out while a list is being written down leaves no computers behind', async () => {
  await addComputer();
  // The keychain is slow to hand over the old list, so the sign-out overtakes the write.
  keychain.latency.ms = 300;
  const asked = server.log.length;
  const refreshing = settled(cloud.refreshComputers(account), WAIT);
  await until(() => server.log.slice(asked).some((request) => request.path === '/v1/devices'));
  await sleep(50);
  keychain.latency.ms = 0;
  await cloud.signOut(account);
  await refreshing;
  assert.deepEqual(await cloud.getComputers(), [], 'the computers of the account that signed out are back');
});

finding('F-2', 'a list for the account that signed out does not reach the next account', async () => {
  await addComputer();
  const list = await listOnItsWay();
  await cloud.signOut(account);
  world.session = OTHER_ACCOUNT;
  const next = await cloud.signIn('other@example.test', 'pw');
  assert.equal(next.token, OTHER_ACCOUNT.token);
  assert.equal((await list.arrive())[0], 'rejected', 'the list of the account that signed out was returned as if nothing had happened');
  assert.deepEqual(await cloud.getComputers(), [], 'the next account was given the computers of the one before');
  assert.equal((await cloud.getAccount()).token, OTHER_ACCOUNT.token);
});

finding('F-2', 'a scan that the server answers after signing out adds no computer', async () => {
  world.claim = gate();
  const asked = server.log.length;
  const scanning = settled(cloud.claimComputer(account, qr(pcKey, b64(random(32)))), WAIT);
  await until(() => server.log.slice(asked).some((request) => request.path.endsWith('/claim')));
  await cloud.signOut(account);
  world.claim.open();
  assert.equal((await scanning)[0], 'rejected', 'the scan was reported as done for an account that had signed out');
  assert.deepEqual(await cloud.getComputers(), [], 'a computer was added for an account that had signed out');
});

test('a scanned computer that turns the phone away is tried again with the scanned key', async () => {
  await addComputer();
  cloud.closeRelay();
  world.relay = forgetful;
  const [state, error] = await settled(cloud.connectComputer(DEV1), WAIT);
  assert.equal(state, 'rejected');
  assert.equal(error.code, 'phone_authorization_required');
  assert.equal((await stored(DEV1)).authorized, false);
  await cloud.refreshComputers(account);

  // It is still the computer the user scanned. Once it knows the phone again, the phone connects with the same key.
  world.relay = pc;
  reset(pc.seen);
  assert.equal((await settled(cloud.connectComputer(DEV1), WAIT))[0], 'resolved');
  assert.equal(pc.seen.handshakes, 1);
  assert.equal((await stored(DEV1)).pcPublicKey, PC);
});

test('right after a scan the phone waits for the computer to come online', async () => {
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  // The computer starts its connector when its code is scanned: the first try finds it offline.
  let tries = 0;
  world.relay = { accept: (socket) => (++tries === 1 ? offline : pc).accept(socket) };
  assert.equal((await settled(cloud.connectComputer(DEV1), WAIT))[0], 'resolved');
  assert.ok(tries >= 2);
  assert.equal(JSON.parse(pc.seen.payloads[0]).bind_secret, secret);
  assert.equal((await stored(DEV1)).authorized, true);
});

test('a computer that is offline later on is reported as offline', async () => {
  await addComputer();
  cloud.closeRelay();
  world.relay = offline;
  const [state, error] = await settled(cloud.connectComputer(DEV1), WAIT);
  assert.equal(state, 'rejected');
  assert.equal(error.code, 'device_offline');
  assert.equal((await stored(DEV1)).authorized, true);
});

test('removing a computer ends the connection to it', async () => {
  await addComputer();
  await assertNoRelayLeftOpen(1);
  await cloud.removeComputer(account, DEV1);
  await assertNoRelayLeftOpen();
  assert.equal(await stored(DEV1), undefined);
});

test("on the computer's own network the phone talks to it directly", async () => {
  await addComputerOnLan();
  const overRelay = pcOnLan.seen.requests.length;
  await cloud.relayRequest(DEV1, { method: 'GET', path: '/api/notes' }, () => {});
  assert.equal(lanPc.seen.requests.at(-1).path, '/api/notes');
  assert.equal(pcOnLan.seen.requests.length, overRelay, 'the request went over the relay as well');
  assert.ok(!lanPc.seen.payloads.join().includes('bind_secret'), 'a bind secret was sent over the local network');
});

test('closing a connection that has not opened yet still ends it (Android)', async () => {
  await addComputer();
  cloud.closeRelay();
  await assertNoRelayLeftOpen();
  const sockets = server.relayLog.length;
  const { connecting, open } = await connectingOnAndroid();
  cloud.closeRelay();                     // the user signs out or leaves the computer
  open();
  await connecting;
  await until(() => server.relayLog.length > sockets);   // the socket opened all the same
  await assertNoRelayLeftOpen();
});

test('a chat with a computer that turns the phone away fails as "not authorized"', async () => {
  await addComputer();
  cloud.closeRelay();
  world.relay = forgetful;
  api.setCloudComputer(DEV1);
  const [state, error] = await settled(chat.streamChat({ task_id: 'task-1', prompt: 'hello' }, () => {}), WAIT);
  assert.equal(state, 'rejected');
  assert.ok(error instanceof chat.HttpError, `expected an HttpError, got ${error}`);
  assert.equal(error.status, 403);
  assert.equal(error.message, api.relayErrorMessage(new RelayError('phone_authorization_required')));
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
  assert.equal((await settled(cloud.connectComputer(DEV1), WAIT))[0], 'resolved', 'before the list is refreshed');
  assert.equal(pc.seen.handshakes, 1);
  cloud.closeRelay();
  const [listed] = await cloud.refreshComputers(account);
  assert.equal(listed.authorized, true);
  assert.equal((await settled(cloud.connectComputer(DEV1), WAIT))[0], 'resolved', 'after the list is refreshed');
  assert.equal(pc.seen.handshakes, 2);
  assert.equal((await stored(DEV1)).pcPublicKey, PC);
});

test('a computer scanned with an earlier version of the app and not connected yet connects with its bind secret', async () => {
  const secret = b64(random(32));
  await earlierVersion([{ id: 'dev-1', name: 'My PC', pcPublicKey: PC, online: true, authorized: false, bindSecret: secret }]);
  await cloud.refreshComputers(account);
  assert.equal((await settled(cloud.connectComputer(DEV1), WAIT))[0], 'resolved');
  assert.equal(pc.seen.handshakes, 1);
  assert.equal(JSON.parse(pc.seen.payloads[0]).bind_secret, secret);
  assert.equal((await stored(DEV1)).authorized, true);
});

test('a computer saved by an earlier version of the app stays known when it turns the phone away', async () => {
  await earlierVersion([{ id: 'dev-1', name: 'My PC', pcPublicKey: PC, online: true, authorized: true }]);
  world.relay = forgetful;
  assert.equal((await settled(cloud.connectComputer(DEV1), WAIT))[1]?.code, 'phone_authorization_required');
  await cloud.refreshComputers(account);

  world.relay = pc;
  assert.equal((await settled(cloud.connectComputer(DEV1), WAIT))[0], 'resolved');
  assert.equal(pc.seen.handshakes, 1);
  assert.equal((await stored(DEV1)).pcPublicKey, PC);
});

finding('F-2', 'the key the server lists never replaces the scanned key on the phone', async () => {
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  const [listed] = await swapKey();
  assert.notEqual(listed.pcPublicKey, ATTACKER, 'refreshComputers returned the server key as the computer key');
  assert.equal((await stored(DEV1)).pcPublicKey, PC, 'the stored key is no longer the scanned one');
  assertOnlyScannedKeyKept();
  assert.ok(!keychain.dump().includes(secret), 'the bind secret is kept although the key no longer matches');

  await addOrIgnore();
  cloud.closeRelay();
  await swapKey();
  assert.equal((await stored(DEV1)).pcPublicKey, PC, 'the stored key of an authorized computer is no longer the scanned one');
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

  assertKeyChanged(await settled(cloud.connectComputer(DEV1), WAIT));
  assertNothingLeaked(secret);
  assert.notEqual((await stored(DEV1))?.authorized, true, 'the computer must not be marked authorized');
});

finding('F-2', 'a key the server swaps in for an authorized computer is refused with its own error', async () => {
  await addComputer();
  cloud.closeRelay();
  const [listed] = await swapKey();
  assert.equal(listed.authorized, false, 'the list must not show the computer as authorized');

  const refused = await settled(cloud.connectComputer(DEV1), WAIT);
  assertKeyChanged(refused);
  const request = cloud.relayRequest(DEV1, { method: 'POST', path: '/api/chat', body: '{"message":"hello"}' }, () => {});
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
  assert.equal((await cloud.relayRequest(DEV1, { method: 'GET', path: '/api/meta' }, () => {})).status, 200);
  const before = pc.seen.requests.length;
  // No closeRelay() here: the phone still has its session with the real computer.
  await swapKey();
  const request = cloud.relayRequest(DEV1, { method: 'POST', path: '/api/chat', body: '{"message":"hello"}' }, () => {});
  assertKeyChanged(await settled(request, WAIT));
  assertKeyChanged(await settled(cloud.connectComputer(DEV1), WAIT));
  assertNothingLeaked();
  assert.equal(pc.seen.requests.length, before, 'a request was still sent over the old connection');
});

finding('F-2', 'a computer the server lists but the user never scanned cannot be connected to', async () => {
  world.devices = [device('dev-1', pcKey), device('dev-2', attackerKey)];
  world.relay = attacker;
  const listed = await cloud.refreshComputers(account);
  assert.deepEqual(listed, [], 'a computer that was only listed became a computer of the phone');
  assert.deepEqual(cloud.getOtherBindings().map((d) => d.id).sort(), ['dev-1', 'dev-2']);

  const sockets = server.relayLog.length;
  // Neither the id its key would have nor the cloud's name for it reaches it.
  for (const id of [pcIdOf(ATTACKER), 'dev-2']) {
    const [state, error] = await settled(cloud.connectComputer(id), WAIT);
    assert.equal(state, 'rejected');
    assert.ok(error instanceof RelayError);
    assert.equal(error.code, 'phone_authorization_required', 'the user is to be told to scan the code');
  }
  assert.equal(attacker.seen.handshakes, 0, 'a key that was never scanned completed a handshake');
  assert.equal(attacker.seen.failedHandshakes, 0, 'a handshake was sent for a computer that was never scanned');
  assert.equal(server.relayLog.length, sockets, 'a relay socket was opened for a computer that was never scanned');
  assert.deepEqual(await cloud.getComputers(), []);
  assert.ok(!keychainHolds(ATTACKER_BYTES), 'the key the server listed was written to the keychain');

  // A second refresh, or the server changing the key again, does not make it trusted.
  world.devices = [device('dev-1', pcKey), device('dev-2', pcKey)];
  await cloud.refreshComputers(account);
  world.devices = [device('dev-1', pcKey), device('dev-2', attackerKey)];
  await cloud.refreshComputers(account);
  assert.equal((await settled(cloud.connectComputer(pcIdOf(ATTACKER)), WAIT))[0], 'rejected');
  assert.equal((await settled(cloud.connectComputer(DEV1), WAIT))[0], 'rejected');
  assert.equal(attacker.seen.handshakes, 0);
  assert.equal(server.relayLog.length, sockets);
});

finding('F-2', 'a computer saved by an earlier version of the app that was never authorized needs a scan', async () => {
  // An earlier version stored every listed computer with the key the server gave.
  await earlierVersion([{ id: 'dev-2', name: 'Other PC', pcPublicKey: ATTACKER, online: true, authorized: false }]);
  world.devices = [device('dev-2', attackerKey)];
  world.relay = attacker;
  for (const id of [pcIdOf(ATTACKER), 'dev-2']) assert.equal((await settled(cloud.connectComputer(id), WAIT))[0], 'rejected');
  await cloud.refreshComputers(account);
  for (const id of [pcIdOf(ATTACKER), 'dev-2']) assert.equal((await settled(cloud.connectComputer(id), WAIT))[0], 'rejected');
  assert.deepEqual(await cloud.getComputers(), []);
  assert.equal(attacker.seen.handshakes, 0, 'a key that was never scanned completed a handshake');
});

finding('F-2', 'the stored list tells scanned computers from listed ones', async () => {
  world.devices = [device('dev-1', pcKey), device('dev-2', attackerKey)];
  await cloud.claimComputer(account, qr(pcKey, b64(random(32))));
  assert.equal((await stored(DEV1)).scanned, true, 'a scanned computer is not written down as scanned');
  assert.ok(!(await stored(DEV1)).keyChanged);
  await cloud.refreshComputers(account);
  assert.equal((await stored(DEV1)).scanned, true);
  // M6 writes down no record for a computer that was only listed; it is offered for display alone.
  assert.equal(await stored(pcIdOf(ATTACKER)), undefined, 'a computer that was only listed was written down');
  assert.deepEqual(cloud.getOtherBindings().map((d) => d.id), ['dev-2']);
  // How the app writes the list down is its own business, except that the server's key for
  // a computer nobody scanned has no place in it.
  assert.deepEqual(records().map((c) => [c.id, c.name, c.cloud.device_id]), [[DEV1, 'My PC', 'dev-1']]);
  assert.ok(!keychainHolds(ATTACKER_BYTES), 'the key the server listed was written to the keychain');
});

finding('F-2', 'a chat with a computer whose key changed tells the user so', async () => {
  await addComputer();
  await swapKey();
  api.setCloudComputer(DEV1);
  const [state, error] = await settled(chat.streamChat({ task_id: 'task-1', prompt: 'hello' }, () => {}), WAIT);
  assert.equal(state, 'rejected');
  assert.ok(error instanceof chat.HttpError, `expected an HttpError, got ${error}`);
  assert.equal(error.status, 403);
  assert.equal(error.message, api.relayErrorMessage(new RelayError('computer_key_changed')));
  assertNothingLeaked();
});

finding('F-2', 'a key swap ends the direct connection on the local network too', async () => {
  await addComputerOnLan();
  const before = lanPc.seen.requests.length;
  await swapKey();
  assertKeyChanged(await settled(meta(), WAIT));
  assertKeyChanged(await settled(cloud.connectComputer(DEV1), WAIT));
  assert.equal(lanPc.seen.requests.length, before, 'a request was still sent over the direct connection');
  await until(() => lan.open() === 0).catch(() => assert.fail('the direct connection was left open'));
  assertNothingLeaked();
});

finding('F-2', 'a direct connection still being set up when the key changes is not used', async () => {
  const slowLan = holding(lanPc);
  lanWorld.answer = slowLan;
  world.relay = pcOnLan;
  await addComputer();                    // the relay connection is up, the one on the local network is under way
  await until(() => slowLan.sent === 1);
  await swapKey();
  slowLan.release();
  await sleep(300);
  assertKeyChanged(await settled(meta(), WAIT));
  assert.equal(lanPc.seen.requests.length, 0, 'a request was sent over the direct connection');
  await until(() => lan.open() === 0).catch(() => assert.fail('the direct connection was left open'));
  assertNothingLeaked();
});

finding('F-2', 'a handshake that ends after the key changed leaves the computer untrusted', async () => {
  await cloud.claimComputer(account, qr(pcKey, b64(random(32))));
  const slow = holding(pc);
  world.relay = slow;
  const connecting = settled(cloud.connectComputer(DEV1), WAIT);
  await until(() => slow.sent === 1);
  await listAttackerKey();                // the handshake under way is with the real computer
  slow.release();
  assertKeyChanged(await connecting);
  await sleep(200);
  await assertUntrusted();
  assert.equal(pc.seen.requests.length, 0);
  await assertNoRelayLeftOpen();
});

for (const first of ['the handshake', 'the list']) {
  finding('F-2', `a key change and the end of a handshake at the same moment leave the computer untrusted (${first} first)`, async () => {
    await cloud.claimComputer(account, qr(pcKey, b64(random(32))));
    const slow = holding(pc);
    world.relay = slow;
    const connecting = settled(cloud.connectComputer(DEV1), WAIT);
    await until(() => slow.sent === 1);
    const late = gate();
    world.list = async () => {
      await late.passed;
      return { json: { devices: [device('dev-1', attackerKey)] } };
    };
    const requests = server.log.length;
    const refreshing = cloud.refreshComputers(account);
    await until(() => server.log.slice(requests).some((request) => request.path === '/v1/devices'));
    // Both now write the list of computers, and the keychain takes its time over each step.
    keychain.latency.ms = 25;
    const steps = [() => slow.release(), () => late.open()];
    if (first === 'the list') steps.reverse();
    steps[0]();
    await sleep(5);
    steps[1]();
    await refreshing;
    await connecting;
    await sleep(300);
    keychain.latency.ms = 0;
    await assertUntrusted();
    assertKeyChanged(await settled(cloud.connectComputer(DEV1), WAIT));
    assert.equal(pc.seen.requests.length, 0);
    await assertNoRelayLeftOpen();
  });
}

finding('F-2', 'the answer to an earlier handshake does not use up a newly scanned code', async () => {
  await addComputer();
  cloud.closeRelay();
  const slow = holding(forgetful);        // the computer will turn this handshake away, but not yet
  world.relay = slow;
  const connecting = settled(cloud.connectComputer(DEV1), WAIT);
  await until(() => slow.sent === 1);
  // Meanwhile the user scans the computer's code again.
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  slow.release();
  await connecting;
  await sleep(200);
  assert.equal((await stored(DEV1)).bindSecret, secret, 'the newly scanned bind secret is gone');

  world.relay = pc;
  reset(pc.seen);
  assert.equal((await settled(cloud.connectComputer(DEV1), WAIT))[0], 'resolved');
  assert.equal(JSON.parse(pc.seen.payloads[0]).bind_secret, secret);
});

finding('F-2', 'after a code is scanned the next connection is made with what was scanned', async () => {
  await addComputer();                    // a session with the computer is open
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  reset(pc.seen);
  assert.equal((await settled(cloud.connectComputer(DEV1), WAIT))[0], 'resolved');
  assert.equal(pc.seen.handshakes, 1, 'the session from before the scan was used again');
  assert.equal(JSON.parse(pc.seen.payloads[0]).bind_secret, secret);
  await assertNoRelayLeftOpen(1);
});

finding('F-2', 'the phone stops trying to reach a computer once its key has changed', async () => {
  const secret = b64(random(32));
  await cloud.claimComputer(account, qr(pcKey, secret));
  world.relay = offline;                  // right after a scan the phone keeps trying for a while
  const tried = server.relayLog.length;
  const connecting = settled(cloud.connectComputer(DEV1), 4000);
  await until(() => server.relayLog.length > tried);
  await swapKey();
  const sockets = server.relayLog.length;
  assertKeyChanged(await connecting);
  await sleep(2500);                      // longer than the pause between two tries
  assert.equal(server.relayLog.length, sockets, 'the phone went on opening relay sockets');
  assertNothingLeaked(secret);
  assert.equal(attacker.seen.failedHandshakes, 0, 'a handshake was sent after the key changed');
});

finding('F-2', 'a key change while a connection is opening is not outrun by the connection (Android)', async () => {
  await addComputer();
  cloud.closeRelay();
  await assertNoRelayLeftOpen();
  reset(pc.seen);
  const sockets = server.relayLog.length;
  const { connecting, open } = await connectingOnAndroid();
  await listAttackerKey();
  open();
  assertKeyChanged(await connecting);
  await until(() => server.relayLog.length > sockets);   // the socket opened all the same
  await assertNoRelayLeftOpen();
  assert.equal(pc.seen.requests.length, 0);
  await assertUntrusted();
});

finding('F-2', 'connections opened side by side are all ended when the key changes', async () => {
  await addComputer();
  server.dropRelays();                    // the computer went away: the phone's session is dead
  await sleep(100);
  reset(pc.seen);
  const slow = holding(pc);
  world.relay = slow;
  const sockets = server.relayLog.length;
  const requests = [1, 2, 3].map(() => settled(meta(), WAIT));
  await until(() => slow.sent >= 1);
  await sleep(100);
  await until(() => slow.sent === server.relayLog.length - sockets);
  await listAttackerKey();
  slow.release();
  for (const [state] of await Promise.all(requests)) assert.equal(state, 'rejected', 'a request went through after the key changed');
  await sleep(200);
  assert.equal(pc.seen.requests.length, 0, 'a request reached the computer after the key changed');
  assertKeyChanged(await settled(meta(), WAIT));
  await assertUntrusted();
  await assertNoRelayLeftOpen();
});

finding('F-2', 'turning to another computer does not shield a connection from a key change', async () => {
  world.devices = [device('dev-1', pcKey), device('dev-2', pc2Key)];
  await cloud.claimComputer(account, qr(pcKey, b64(random(32))));
  await cloud.claimComputer(account, qr(pc2Key, b64(random(32)), 'pair-2'));
  const slow = holding(pc);
  world.relay = { accept: (socket, req) => (req.url.includes('device=dev-2') ? pc2 : slow).accept(socket, req) };
  const first = settled(cloud.connectComputer(DEV1), WAIT);
  await until(() => slow.sent === 1);
  assert.equal((await settled(cloud.connectComputer(DEV2), WAIT))[0], 'resolved');
  await listAttackerKey();
  slow.release();
  assert.equal((await first)[0], 'rejected', 'the connection to the computer whose key changed went through');
  await sleep(200);
  await assertUntrusted();
  assert.equal(pc.seen.requests.length, 0);
  assertKeyChanged(await settled(meta(), WAIT));
  // The other computer is as it was.
  assert.equal((await settled(meta(DEV2), WAIT))[0], 'resolved');
  assert.equal((await stored(DEV2)).authorized, true);
  await assertNoRelayLeftOpen(0, 'dev-1');
});

for (const [order, keys] of [['the other key first', [attackerKey, pcKey]], ['the other key last', [pcKey, attackerKey]]]) {
  finding('F-2', `a computer the server lists twice with two keys counts as changed (${order})`, async () => {
    await addComputer();
    const before = pc.seen.requests.length;
    world.devices = keys.map((key) => device('dev-1', key));
    const listed = await cloud.refreshComputers(account);
    assert.equal(listed.filter((c) => c.id === DEV1).length, 1, 'the returned list has the computer twice');
    assert.equal((await cloud.getComputers()).filter((c) => c.id === DEV1).length, 1, 'the stored list has the computer twice');
    assertKeyChanged(await settled(meta(), WAIT));
    assertKeyChanged(await settled(cloud.connectComputer(DEV1), WAIT));
    assert.equal(pc.seen.requests.length, before, 'a request was still sent over the old connection');
    await assertUntrusted();
    assert.ok(!keychainHolds(ATTACKER_BYTES), 'the key the server listed was written to the keychain');
    await assertNoRelayLeftOpen();
  });
}

for (const [what, known] of [['still names the old key', true], ['does not have the computer yet', false]]) {
  finding('F-2', `a list the server sent before a scan does not undo the scan (it ${what})`, async () => {
    if (known) {
      await addComputer();
      cloud.closeRelay();
    }
    const late = gate();
    const before = { json: { devices: known ? [device('dev-1', pcKey)] : [] } };
    world.list = async () => {
      await late.passed;
      return before;
    };
    const requests = server.log.length;
    const refreshing = settled(cloud.refreshComputers(account), WAIT);
    await until(() => server.log.slice(requests).some((request) => request.path === '/v1/devices'));
    // While that answer is on its way the user scans the code of the (re)installed computer.
    const newKey = random(32);
    const reinstalled = computer(newKey);
    world.devices = [device('dev-1', newKey)];
    world.relay = reinstalled;
    world.list = null;
    const secret = b64(random(32));
    await cloud.claimComputer(account, qr(newKey, secret));
    late.open();
    assert.equal((await refreshing)[0], 'resolved');

    const id = pcIdOf(b64(publicKey(newKey)));
    assert.equal(await stored(DEV1), undefined, 'the computer from before the scan is back');
    const saved = await stored(id);
    assert.ok(saved, 'the computer that was just scanned is gone');
    assert.equal(saved.pcPublicKey, b64(publicKey(newKey)));
    assert.equal(saved.bindSecret, secret, 'the bind secret that was just scanned is gone');
    assert.ok(!saved.keyChanged, 'the computer that was just scanned is marked as changed');
    assert.equal((await settled(cloud.connectComputer(id), WAIT))[0], 'resolved');
    assert.equal(JSON.parse(reinstalled.seen.payloads[0]).bind_secret, secret);
    // The next list is taken as usual.
    const [listed] = await cloud.refreshComputers(account);
    assert.equal(listed.authorized, true);
    assert.equal(listed.pcPublicKey, b64(publicKey(newKey)));
  });
}
