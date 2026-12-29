// F-17: what the iOS notification extension can read. It needs the phone key, to open a push, and
// the id, name and public key of each authorized computer, to say which one sent it (F-11, M6 §5.4).
// The account and the full computer records,
// with their one-time binding secrets, are for the app alone.
// The records are written by `services/cloud.ts` itself. The keychain stand-in records the access
// group of each write and does not enforce it, and it has one slot per service and key whatever the
// group. So these tests show which group the app asks for, not that iOS keeps the groups apart or
// that the app and the extension are entitled to them.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, restart, b64, random } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { pcIdOf } from './support/claim-fixture.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

/** The app's own group. iOS uses it when a write names no group. */
const APP_GROUP = 'TEAMID0000.os.yu.mobile';
/** The group the extension shares, `keychainGroup` in stubs/expo-constants.mjs. */
const NOTIFICATION_GROUP = 'TEAMID0000.os.yu.mobile.notifications';

// ── The account and its two computers ────────────────────────────────────────
const IDS = ['dev-1', 'dev-2'];
const keys = Object.fromEntries(IDS.map((id) => [id, random(32)]));
const publicKeys = Object.fromEntries(IDS.map((id) => [id, b64(publicKey(keys[id]))]));
const pcs = Object.fromEntries(IDS.map((id) => [id, computer(keys[id])]));
const device = (id) => ({ id, name: `PC ${id}`, online: true, pc_public_key: publicKeys[id] });
const server = await startCloud({
  api: ({ method, path }) => {
    if (method === 'POST' && path === '/v1/sessions') return { json: ACCOUNT };
    const claimed = /^\/v1\/pairings\/pair-([^/]+)\/claim$/.exec(path)?.[1];
    return { json: claimed ? device(claimed) : {} };
  },
  relay: (socket, req) => pcs[new URL(req.url, 'http://relay').searchParams.get('device')].accept(socket),
});
after(() => server.close());

// ── The app ──────────────────────────────────────────────────────────────────
beforeEach(() => {
  keychain.reset();
  globalThis.__yuTest.os = 'ios';
});
after(() => { delete globalThis.__yuTest.os; });

/** The app after a start: only what it stored is left from before. */
const startApp = () => restart()('services/cloud.ts');

const SIGNED_IN = { token: ACCOUNT.token, accountId: ACCOUNT.account_id, email: ACCOUNT.email };

/**
 * What the app reads back for a scanned computer: the record under its own id, with the cloud's
 * device id in the cloud channel, and the same facts in the flat fields.
 */
const scanned = (deviceId, bindSecret) => ({
  id: pcIdOf(publicKeys[deviceId]), name: `PC ${deviceId}`, pc_public_key: publicKeys[deviceId], direct: null,
  cloud: { device_id: deviceId, superseded: [], online: true, scanned: true, authorized: false, bindSecret },
  pcPublicKey: publicKeys[deviceId], online: true, scanned: true, authorized: false, keyChanged: undefined, bindSecret,
});
/** The same after its first handshake: authorized, and the secret is gone from the record. */
function authorized({ cloud: { bindSecret, ...cloud }, ...computer }) {
  return { ...computer, cloud: { ...cloud, authorized: true }, authorized: true, bindSecret: undefined };
}

/** Signs in and scans both computers, without connecting to them, so their secrets are still kept. */
async function setUp() {
  const cloud = await startApp();
  const account = await cloud.signIn(ACCOUNT.email, 'pw');
  const phoneKey = b64(await cloud.getPhoneKey());
  const computers = [];
  for (const id of IDS) {
    const bindSecret = b64(random(32));
    await cloud.claimComputer(account, `yuos://bind?p=pair-${id}&k=${publicKeys[id]}&t=${bindSecret}`);
    computers.push(scanned(id, bindSecret));
  }
  const state = { cloud, account, phoneKey, computers };
  await assertReads(cloud, state);
  return state;
}

/** Completes the real handshake with one computer, which uses up its binding secret. */
async function authorize(state, id) {
  const pcId = pcIdOf(publicKeys[id]);
  await state.cloud.connectComputer(pcId);
  state.cloud.closeRelay(pcId);
  state.computers = state.computers.map((c) => (c.id === pcId ? authorized(c) : c));
  await assertReads(state.cloud, state);
}

/** The app reads all of it back. */
async function assertReads(cloud, { phoneKey, computers }) {
  assert.deepEqual(await cloud.getAccount(), SIGNED_IN, 'the app does not read its account');
  assert.deepEqual(await cloud.getComputers(), computers, 'the app does not read its computers');
  assert.equal(b64(await cloud.getPhoneKey()), phoneKey, 'the phone key is not the one from before');
}

// ── What is stored where ─────────────────────────────────────────────────────
const groupOf = (item) => item.options?.accessGroup ?? APP_GROUP;
const where = (item) => `${groupOf(item)} / ${item.service} / ${item.key}`;
/** What the extension can find, by key. */
const forExtension = () => keychain.all().filter((item) => groupOf(item) === NOTIFICATION_GROUP);
const extensionItem = (key) => forExtension().find((item) => item.service === 'yu.cloud' && item.key === key);

/** The items that hold all of `values` exist, and every item that holds one of them is the app's own. */
function assertPrivate(what, values) {
  const items = keychain.all();
  assert.ok(items.some((item) => values.every((value) => item.value.includes(value))), `${what} is not stored`);
  const outside = items.filter((item) => groupOf(item) !== APP_GROUP && values.some((value) => item.value.includes(value)));
  assert.deepEqual(outside.map(where), [], `${what} is stored outside the app's own group`);
}

/**
 * The extension's list has these computers, each with its cloud device id (what a push names),
 * name and public key and nothing else. With none, the app may not have written a list at all.
 */
function assertShared(computers) {
  const item = extensionItem('computers');
  if (!item && computers.length === 0) return;
  assert.ok(item, 'the extension has no list of computers');
  const byId = (a, b) => a.id.localeCompare(b.id);
  assert.deepEqual(JSON.parse(item.value).sort(byId), computers.map(({ cloud, name, pcPublicKey }) => ({ id: cloud.device_id, name, pc_public_key: pcPublicKey })).sort(byId),
    'the extension must have the id, name and public key of each authorized computer and nothing else');
}

/** Runs `check` on what the first run of the app stored, and again after a restart. */
async function beforeAndAfterRestart(state, check) {
  check();
  await assertReads(await startApp(), state);
  check();
}

// ── What works today ─────────────────────────────────────────────────────────

for (const os of ['ios', 'android']) {
  test(`${os}: the account and computers waiting to be paired are read back, also after a restart`, async () => {
    globalThis.__yuTest.os = os;
    const state = await setUp();
    await assertReads(await startApp(), state);
  });

  test(`${os}: a removed computer is gone and the other one stays, also after a restart`, async () => {
    globalThis.__yuTest.os = os;
    const { cloud, account, phoneKey, computers: [removed, kept] } = await setUp();
    await cloud.removeComputer(account, removed.id);
    await assertReads(cloud, { phoneKey, computers: [kept] });
    await assertReads(await startApp(), { phoneKey, computers: [kept] });
    for (const value of [removed.name, removed.pcPublicKey, removed.bindSecret]) {
      assert.ok(!keychain.dump().includes(value), 'the removed computer is still stored');
    }
  });

  test(`${os}: signing out leaves no account and no computers, also after a restart`, async () => {
    globalThis.__yuTest.os = os;
    const { cloud, account, computers } = await setUp();
    await cloud.signOut(account);
    for (const app of [cloud, await startApp()]) {
      assert.equal(await app.getAccount(), null);
      assert.deepEqual(await app.getComputers(), []);
    }
    const values = [...Object.values(SIGNED_IN), ...computers.flatMap((c) => [c.name, c.pcPublicKey, c.bindSecret])];
    for (const value of values) assert.ok(!keychain.dump().includes(value), `${value} is still stored after signing out`);
  });
}

// ── What the extension can read ──────────────────────────────────────────────

finding('F-17', 'the account is stored for the app alone', async () => {
  const state = await setUp();
  await beforeAndAfterRestart(state, () => assertPrivate('the account', Object.values(SIGNED_IN)));
});

finding('F-17', 'full computer records with their binding secrets are stored for the app alone', async () => {
  const state = await setUp();
  await beforeAndAfterRestart(state, () => {
    for (const { id, pcPublicKey, bindSecret } of state.computers) {
      // The id is in the extension's list too, so it is not among the values that must stay private.
      assertPrivate(`the record of ${id}`, [pcPublicKey, bindSecret]);
    }
  });
});

finding('F-17', 'the extension has the phone key and the authorized computers and nothing else', async () => {
  const state = await setUp();
  const check = (shared) => beforeAndAfterRestart(state, () => {
    assert.deepEqual(forExtension().map((item) => `${item.service} / ${item.key}`).sort(), shared.length ? ['yu.cloud / computers', 'yu.cloud / phone_key'] : ['yu.cloud / phone_key'],
      'the extension must have the phone key and the list of computers and nothing else');
    assert.equal(extensionItem('phone_key').value, state.phoneKey);
    assertShared(shared);
  });
  await check([]); // Both are scanned and neither has completed a handshake.
  await authorize(state, IDS[0]);
  await check([state.computers[0]]);
  await authorize(state, IDS[1]);
  await check(state.computers);
});

finding('F-17', 'the phone key can be read after the first unlock and stays on this device', async () => {
  const { phoneKey } = await setUp();
  const item = extensionItem('phone_key');
  assert.equal(item?.value, phoneKey, 'the extension does not have the phone key');
  assert.equal(item.options.keychainAccessible, keychain.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY);
});

finding('F-17', 'removing a computer takes it off the list of the extension', async () => {
  const state = await setUp();
  for (const id of IDS) await authorize(state, id);
  const { cloud, account, computers } = state;
  assertShared(computers);
  await cloud.removeComputer(account, computers[0].id);
  assertShared([computers[1]]);
});

finding('F-17', 'signing out leaves the extension no account and no computers', async () => {
  const state = await setUp();
  for (const id of IDS) await authorize(state, id);
  const { cloud, account, computers } = state;
  assertShared(computers);
  await cloud.signOut(account);
  // The phone key belongs to the device and may stay. An empty list is as good as none.
  const left = forExtension().filter((item) => item.key !== 'phone_key' && !(item.key === 'computers' && item.value === '[]'));
  assert.deepEqual(left.map(where), [], 'the extension still has something of the account');
});
