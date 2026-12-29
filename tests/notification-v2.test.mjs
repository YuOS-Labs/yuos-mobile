// F-11, M6 §5.4. Exercise the app on both sides of the notification extension.
// The in-memory keychain records the groups requested by the app. It has no iOS entitlements.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as turn } from 'node:timers/promises';
import { b64, random, replace, restart, until } from './support/harness.mjs';
import { ACCOUNT, computer, startCloud } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { pcIdOf } from './support/claim-fixture.mjs';
import { mount } from './support/hooks.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { clearLastNotificationResponse, tap } from './stubs/expo-notifications.mjs';
import { router, pushed, replaced } from './stubs/expo-router.mjs';
import { alerts } from './stubs/react-native.mjs';

replace('modules/approval-key', 'stores/toastStore');
const APP = 'TEAMID0000.os.yu.mobile';
const GROUP = `${APP}.notifications`;
const A = 'dev-1', B = 'dev-2';
// These fictitious computers exercise both '-' and '_' in base64url.
const keys = { [A]: new Uint8Array(32).fill(4), [B]: new Uint8Array(32).fill(2) };
const entry = (id) => ({ id, name: `PC ${id}`, pc_public_key: b64(publicKey(keys[id])) });
const device = (id) => ({ ...entry(id), online: true });
// A and B are the cloud's device ids, which pushes name. The phone's own ids come from the keys.
const PC_A = pcIdOf(entry(A).pc_public_key), PC_B = pcIdOf(entry(B).pc_public_key);
const pcId = (id) => (id === A ? PC_A : PC_B);
let devices, pcs;
const server = await startCloud({
  api: ({ path }) => {
    if (path === '/v1/sessions') return { json: ACCOUNT };
    if (path === '/v1/devices') return { json: { devices } };
    const id = /^\/v1\/pairings\/pair-([^/]+)\/claim$/.exec(path)?.[1];
    return { json: id ? device(id) : {} };
  },
  relay: (socket, req) => {
    const pc = pcs[new URL(req.url, server.url).searchParams.get('device')];
    if (pc) pc.accept(socket);
    else socket.close(4404, 'device_offline');
  },
});
after(() => server.close());
// Constants captures the loopback server address at import time.
const extra = (await import('./stubs/expo-constants.mjs')).default.expoConfig.extra;

async function setup(t, os = 'ios', team = true) {
  keychain.reset();
  globalThis.__yuTest.os = os;
  if (!team) delete extra.keychainGroup;
  devices = [device(A), device(B)];
  pcs = Object.fromEntries([A, B].map((id) => [id, computer(keys[id], {
    respond: () => ({ status: 200, body: JSON.stringify({ hostname: id, version: '1', model: 'm', provider: 'p' }) }),
  })]));
  const load = restart();
  const cloud = await load('services/cloud.ts');
  t.after(() => { cloud.closeRelay(); extra.keychainGroup = GROUP; delete globalThis.__yuTest.os; });
  const { useAuthStore } = await load('stores/authStore.ts');
  const auth = useAuthStore.getState;
  await auth().restoreToken();
  await auth().signIn(ACCOUNT.email, 'pw');
  const phone = b64(await cloud.getPhoneKey());
  const secrets = { [A]: b64(random(32)), [B]: b64(random(32)) };
  const qr = (id) => `yuos://bind?p=pair-${id}&k=${entry(id).pc_public_key}&t=${secrets[id]}`;
  for (const id of [A, B]) await auth().addComputer(qr(id));
  async function connect(...ids) {
    for (const id of ids) {
      await cloud.connectComputer(pcId(id));
      assert.deepEqual(pcs[id].seen.payloads.map((p) => JSON.parse(p)), [{ bind_secret: secrets[id] }]);
      assert.equal((await cloud.getComputers()).find((c) => c.id === pcId(id)).authorized, true);
    }
  }
  return { load, cloud, useAuthStore, auth, account: auth().account, secrets, phone, connect };
}

const shared = () => keychain.all().filter((item) => item.options?.accessGroup === GROUP);
const list = () => JSON.parse(shared().find((i) => i.service === 'yu.cloud' && i.key === 'computers')?.value ?? '[]');
const byId = (a, b) => a.id.localeCompare(b.id);
function assertList(...expected) {
  assert.deepEqual(shared().filter((i) => i.service !== 'yu.cloud' || !['computers', 'phone_key'].includes(i.key)), []);
  const actual = list();
  assert.deepEqual(actual.sort(byId), expected.sort(byId), 'unexpected notification fields or computers');
  for (const { pc_public_key: key } of actual) {
    const bytes = Buffer.from(key, 'base64url');
    assert.equal(bytes.length, 32);
    assert.equal(b64(bytes), key, 'expected canonical unpadded base64url');
  }
}

for (const [os, team] of [['ios', true], ['ios', false], ['android', true]]) {
  test(`${os} (team: ${team}): private records survive pairing and restart`, async (t) => {
    const { load, connect, phone, secrets, account, cloud: first } = await setup(t, os, team);
    const pairing = { baseUrl: server.url, token: 'lan-token', expiresAt: null };
    const approval = { owner: PC_A, id: 'phone-id', tag: 'approval-tag', method: 'face' };
    await assert.rejects((await load('services/tokenStorage.ts')).savePairing(pairing), /new pairing code/);
    assert.ok(!keychain.dump().includes(pairing.token), 'a native client saved a pairing token');
    // What an earlier version left behind.
    await keychain.setItemAsync('yu_pairing', JSON.stringify(pairing));
    await (await load('services/approvalKeys.ts')).saveKey(approval);
    await connect(A);
    first.closeRelay();
    const app = restart();
    const cloud = await app('services/cloud.ts');
    assert.deepEqual(await cloud.getAccount(), account);
    assert.equal(b64(await cloud.getPhoneKey()), phone);
    let removed = 0;
    assert.equal(await (await app('services/tokenStorage.ts')).getPairing(() => { removed++; }), null, 'an old token was restored');
    assert.equal(removed, 1);
    assert.ok(!keychain.dump().includes(pairing.token), 'the old token is still stored');
    assert.deepEqual(await (await app('services/approvalKeys.ts')).loadKeys(), [approval]);
    assert.deepEqual((await cloud.getComputers()).sort(byId), [A, B].map((id) => ({
      id: pcId(id), name: entry(id).name, pc_public_key: entry(id).pc_public_key, direct: null,
      cloud: {
        device_id: id, superseded: [], online: true, scanned: true, authorized: id === A,
        ...(id === B ? { bindSecret: secrets[B] } : {}),
      },
      pcPublicKey: entry(id).pc_public_key, online: true, scanned: true, authorized: id === A,
      keyChanged: undefined, bindSecret: id === B ? secrets[B] : undefined,
    })).sort(byId));
    if (os !== 'ios' || !team) {
      assert.equal(keychain.all().filter((i) => i.key === 'computers').length, 1);
      assert.deepEqual(keychain.all().filter((i) => i.options?.accessGroup?.endsWith('.notifications')), []);
      return;
    }
    assert.deepEqual(shared().map((i) => [i.service, i.key]).sort(), [['yu.cloud', 'computers'], ['yu.cloud', 'phone_key']]);
    assert.equal(shared().find((i) => i.key === 'phone_key').value, phone);
    const outside = keychain.all().filter((i) => (i.options?.accessGroup ?? APP) !== APP);
    for (const value of [...Object.values(account), ...Object.values(secrets), pairing.baseUrl, pairing.token, approval.id, approval.tag]) {
      assert.ok(outside.every((i) => !i.value.includes(value)), 'a private value was stored outside the app group');
    }
  });
}

for (const ids of [[], [A], [A, B]]) {
  test(`only computers with completed handshakes are shared (${ids.length} of 2)`, async (t) => {
    const { cloud, connect } = await setup(t);
    const scanned = (await cloud.getComputers()).sort(byId).map((c) => [c.id, c.cloud.device_id, c.scanned, c.authorized]);
    assert.deepEqual(scanned, [A, B].map((id) => [pcId(id), id, true, false]).sort(([a], [b]) => a.localeCompare(b)));
    await connect(...ids);
    assertList(...ids.map(entry));
  });
}

test('a key change drops that computer, keeping the renamed offline peer', async (t) => {
  const { cloud, account, connect } = await setup(t);
  await connect(A, B);
  devices = [{ ...device(A), pc_public_key: b64(publicKey(random(32))) }, { ...device(B), name: 'Desk', online: false }];
  const changed = (await cloud.refreshComputers(account)).find((c) => c.id === PC_A);
  assert.equal(changed.keyChanged, true);
  assertList({ ...entry(B), name: 'Desk' });
});

test('revocation removes only the computer that no longer authorizes this phone', async (t) => {
  const { cloud, connect } = await setup(t);
  await connect(A, B);
  cloud.closeRelay(PC_A);
  pcs[A].accept = (socket) => socket.close(4403, 'phone_authorization_required');
  await assert.rejects(cloud.connectComputer(PC_A), { code: 'phone_authorization_required' });
  assert.equal((await cloud.getComputers()).find((c) => c.id === PC_A).authorized, false);
  assertList(entry(B));
});

// Refresh normally clears authorization along with a key change or missing scan.
// Vary one flag on a real private record to check each predicate independently.
for (const flag of [{ scanned: false }, { keyChanged: true }]) {
  test(`authorization alone is insufficient with ${JSON.stringify(flag)}`, async (t) => {
    const { cloud, account, connect } = await setup(t);
    await connect(A, B);
    const records = await cloud.getComputers();
    // The app reads the cloud channel; the flat field is what it must report for it.
    const flagged = records.find((c) => c.id === PC_A);
    Object.assign(flagged, flag);
    Object.assign(flagged.cloud, flag);
    const item = keychain.all().find((i) => i.key === 'computers' && (i.options?.accessGroup ?? APP) === APP);
    await keychain.setItemAsync(item.key, JSON.stringify(records), item.options);
    await cloud.removeComputer(account, PC_B);
    assert.deepEqual(await cloud.getComputers(), records.filter((c) => c.id === PC_A));
    assertList();
  });
}

test('removing a paired computer and signing out clear the respective entries', async (t) => {
  const { cloud, account, connect } = await setup(t);
  await connect(A, B);
  const before = list().sort(byId);
  assert.deepEqual(before.map((c) => c.id), [A, B]);
  await cloud.removeComputer(account, PC_A);
  assert.deepEqual(list(), [before[1]]);
  await cloud.signOut(account);
  assertList();
  assert.equal(await cloud.getAccount(), null);
  assert.deepEqual(await cloud.getComputers(), []);
});

// Mount the real listener with two paired computers and a current selection.
const waiting = { kind: 'approval.waiting', notification_id: 'note-1' };
const TASKS = '/(tabs)/today/tasks';
async function listener(t, status = 'unlocked') {
  const ctx = await setup(t);
  const { load, auth, connect } = ctx;
  await connect(A, B);
  await auth().selectComputer(PC_A);
  await until(() => auth().computer?.version === '1');
  const { useLockStore } = await load('stores/lockStore.ts');
  const { useApprovalsStore } = await load('stores/approvalsStore.ts');
  const { ApprovalTaps } = await load('components/notifications/ApprovalTaps.tsx');
  const select = t.mock.method(auth(), 'selectComputer');
  const decisions = ['allow', 'deny'].map((name) => t.mock.method(useApprovalsStore.getState(), name));
  const asked = () => select.mock.calls.map((call) => call.arguments[0]);
  const { push } = router;
  const atPush = [];
  t.mock.method(router, 'push', (href) => {
    atPush.push([useLockStore.getState().status, auth().computer?.id]);
    return push(href);
  });
  const lock = useLockStore.getState().setStatus;
  lock(status);
  pushed.length = replaced.length = alerts.length = 0;
  clearLastNotificationResponse();
  const view = mount(ApprovalTaps);
  t.after(() => { view.unmount(); clearLastNotificationResponse(); });
  async function check({ current = PC_A, routes = [], selected } = {}) {
    // Let hook effects run, then follow any real selection through success or failure.
    await turn();
    await Promise.allSettled(select.mock.calls.map((call) => call.result));
    await turn();
    assert.deepEqual(pushed, routes);
    assert.deepEqual(atPush, routes.map(() => ['unlocked', current]));
    assert.deepEqual(replaced, []);
    assert.equal(auth().computer?.id, current);
    if (selected !== undefined) assert.deepEqual(asked(), selected);
    if (current === PC_B) await until(() => auth().computer?.version === '1');
    assert.deepEqual(decisions.map((fn) => fn.mock.callCount()), [0, 0]);
    const requests = Object.values(pcs).flatMap((pc) => pc.seen.requests);
    assert.deepEqual(requests.filter((r) => r.method !== 'GET' && r.path.includes('approvals')), []);
  }
  return { ...ctx, asked, lock, check };
}

for (const [label, fields] of [
  ['missing device_id', {}], ['empty id', { device_id: '' }], ['blank id', { device_id: ' \t ' }],
  ['null id', { device_id: null }], ['number', { device_id: 1 }], ['array', { device_id: [B] }],
  ['object', { device_id: { id: B } }], ['unknown id', { device_id: 'dev-7' }], ['padded id', { device_id: ` ${B} ` }],
  ['non-waiting notification', { kind: 'task.done', device_id: B }],
]) {
  test(`${label} cannot select or open any computer`, async (t) => {
    const { check } = await listener(t);
    tap({ ...waiting, ...fields });
    await check({ selected: [] });
  });
}

test('a removed computer is ineligible even while the current reference remains', async (t) => {
  const { cloud, account, auth, useAuthStore, check } = await listener(t);
  await cloud.removeComputer(account, PC_A);
  useAuthStore.setState({ computers: await cloud.getComputers() });
  assert.deepEqual(auth().computers.map((c) => c.id), [PC_B]);
  assert.equal(auth().computer.id, PC_A);
  tap({ ...waiting, device_id: A });
  await check({ selected: [] });
});

test('an unknown computer still shows the F-104 explanation', async (t) => {
  const { check } = await listener(t);
  tap({ ...waiting, device_id: 'dev-7' });
  await check(); // The separate unknown-id case forbids even attempting selection.
  assert.deepEqual(alerts.map(({ title, message }) => [title, message]), [
    ['Computer', 'This phone is not authorized on this computer yet.'],
  ]);
});

test('a waiting notification for the current listed computer opens tasks once', async (t) => {
  const { check } = await listener(t);
  tap({ ...waiting, device_id: A });
  await check({ routes: [TASKS] });
});

test('a failed switch never opens tasks on the current computer', async (t) => {
  const { cloud, check } = await listener(t);
  cloud.closeRelay(PC_B);
  pcs[B].accept = (socket) => socket.close(4404, 'device_offline');
  tap({ ...waiting, device_id: B });
  await check({ selected: [PC_B] });
  assert.equal(alerts[0]?.message, 'Your computer is offline.');
});

test('selection waits for unlock and navigation waits for successful selection', async (t) => {
  const { auth, lock, check, asked } = await listener(t, 'locked');
  tap({ ...waiting, device_id: B });
  await check({ selected: [] });
  const write = keychain.holdWrite('yu_selected_computer');
  try {
    lock('unlocked');
    await until(() => write.reached);
    assert.deepEqual(asked(), [PC_B]);
    assert.equal(auth().computer.id, PC_A);
    assert.deepEqual([pushed, replaced], [[], []]);
  } finally { write.release(); }
  await check({ current: PC_B, routes: [TASKS], selected: [PC_B] });
});

test('a computer removed while its switch waits for the unlock never opens tasks', async (t) => {
  const { cloud, load, auth, lock, asked } = await listener(t);
  await (await load('services/approvalKeys.ts')).saveKey({ owner: PC_B, id: 'phone-id', tag: 'tag', method: 'face' });
  const selection = keychain.holdWrite('yu_selected_computer');
  let cleanup, removal;
  try {
    tap({ ...waiting, device_id: B });
    await until(() => selection.reached);
    // The computer is already off the stored list while the rest of its data is being cleared.
    cleanup = keychain.holdWrite('approval_keys');
    removal = auth().removeComputer(PC_B);
    await until(() => cleanup.reached);
    const written = keychain.all().find((i) => i.key === 'computers' && i.service === 'yu.cloud.private');
    assert.deepEqual(JSON.parse(written.value).map((c) => c.id), [PC_A]);
    lock('locked');
    selection.release();
    await until(() => auth().computer?.id === PC_B);
    await turn();
    assert.deepEqual(pushed, []);
    lock('unlocked');
    await turn();
    await turn();
    assert.deepEqual(pushed, [], 'tasks opened for a removed computer');
  } finally {
    selection.release();
    cleanup?.release();
    await removal;
  }
  // Behind any read of the list that the listener still had waiting.
  await cloud.getComputers();
  await turn();
  assert.deepEqual([pushed, asked()], [[], [PC_B]]);
});

test('the next connection restores a shared list whose write failed', async (t) => {
  const { cloud } = await setup(t);
  // The private record is written first, then the shared list. Refuse only the second write.
  const own = keychain.holdWrite('computers');
  const connecting = cloud.connectComputer(PC_A);
  await until(() => own.reached);
  const extension = keychain.holdWrite('computers');
  own.release();
  await until(() => extension.reached);
  // The write of the handshake, and the repair that connectComputer tries right after it.
  keychain.failing.writes = 2;
  extension.release();
  await connecting;
  assert.equal(keychain.failing.writes, 0);
  assert.equal((await cloud.getComputers()).find((c) => c.id === PC_A).authorized, true);
  assertList();
  const refreshes = () => server.log.filter((r) => r.path === '/v1/devices').length;
  const before = refreshes();
  cloud.closeRelay(PC_A);
  await cloud.connectComputer(PC_A);
  assertList(entry(A));
  assert.equal(refreshes(), before);
  assert.deepEqual(pcs[A].seen.payloads.map((p) => 'bind_secret' in JSON.parse(p || '{}')), [true, false]);
});
