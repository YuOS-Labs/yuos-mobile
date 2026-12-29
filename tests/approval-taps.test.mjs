// F-104: a tap on the notification of a waiting request.
// (Finding 4 of the review of stage M1.) The notification names the computer that waits.
// The page it opens shows the requests of the current computer, so it must not open
// before that computer is the current one, and not at all when it cannot become it.
// A notification names the computer by the id of its registration with the account ('dev-1');
// the app knows a computer by the id of its key.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, repo, b64, random, sleep, until, gate } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { stableId } from './support/bindings.mjs';
import { mount } from './support/hooks.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { tap, clearLastNotificationResponse } from './stubs/expo-notifications.mjs';
import { pushed, replaced } from './stubs/expo-router.mjs';
import { alerts } from './stubs/react-native.mjs';

const keys = { 'dev-1': random(32), 'dev-2': random(32) };
const pcs = Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, computer(key)]));
const device = (id, key = keys[id]) => ({ id, name: `PC ${id}`, online: true, pc_public_key: b64(publicKey(key)) });
const PAIRINGS = { 'pair-1': 'dev-1', 'pair-2': 'dev-2' };
/** The id the app has for each computer. */
const ID = Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, stableId(key)]));
const world = { devices: [], offline: [] };
const server = await startCloud({
  api: ({ path }) => {
    if (path === '/v1/sessions') return { json: ACCOUNT };
    const claim = /^\/v1\/pairings\/([^/]+)\/claim$/.exec(path);
    if (claim) return { json: device(PAIRINGS[claim[1]]) };
    if (path === '/v1/devices') return { json: { devices: world.devices } };
    return { json: {} };
  },
  relay: (socket, req) => {
    const id = new URL(req.url, 'http://relay').searchParams.get('device');
    if (!pcs[id] || world.offline.includes(id)) return socket.close(4404, 'device_offline');
    pcs[id].accept(socket, req);
  },
});
const cloud = await repo('services/cloud.ts');
const { useAuthStore } = await repo('stores/authStore.ts');
const { useLockStore } = await repo('stores/lockStore.ts');
const { ApprovalTaps } = await repo('components/notifications/ApprovalTaps.tsx');
const auth = () => useAuthStore.getState();
let view = null;
after(() => { view?.unmount(); cloud.closeRelay(); server.close(); });

const TASKS = '/(tabs)/today/tasks';
const qr = (id) => `yuos://bind?p=${Object.keys(PAIRINGS).find((p) => PAIRINGS[p] === id)}&k=${b64(publicKey(keys[id]))}&t=${b64(random(32))}`;
const waiting = (device) => ({ kind: 'approval.waiting', ...(device ? { device_id: device } : {}) });
/** Long enough for a tap to have done whatever it does without waiting for anything. */
const aMoment = () => sleep(150);

// The user has two computers and is using dev-1.
beforeEach(async () => {
  view?.unmount();
  clearLastNotificationResponse();
  cloud.closeRelay();
  if (auth().account) await auth().signOut();
  keychain.reset();
  Object.assign(world, { devices: [device('dev-1'), device('dev-2')], offline: [] });
  server.handlers.upgrade = undefined;
  await auth().signIn('user@example.test', 'pw');
  for (const id of ['dev-2', 'dev-1']) {
    await auth().addComputer(qr(id));
    await auth().selectComputer(ID[id]);
  }
  pushed.length = 0;
  replaced.length = 0;
  alerts.length = 0;
  // The app is open: what a tap does while it is locked is in global-lock.test.mjs.
  useLockStore.getState().setStatus('unlocked');
  view = mount(ApprovalTaps);
});

test('a tap on a notification of the current computer opens its waiting requests', async () => {
  tap(waiting('dev-1'));
  await until(() => pushed.length > 0);
  assert.deepEqual(pushed, [TASKS]);
  assert.equal(auth().computer.id, ID['dev-1']);
  assert.deepEqual(alerts, []);
});

test('a notification that does not name a computer selects and opens nothing', async (t) => {
  const select = t.mock.method(auth(), 'selectComputer');
  tap(waiting());
  await aMoment();
  assert.equal(select.mock.callCount(), 0);
  assert.deepEqual(pushed, []);
  assert.equal(auth().computer.id, ID['dev-1']);
});

test('a notification about something else opens nothing', async () => {
  tap({ kind: 'task.done', device_id: 'dev-2' });
  await aMoment();
  assert.deepEqual(pushed, []);
  assert.equal(auth().computer.id, ID['dev-1']);
});

test('a tap on a notification of another computer switches to it and opens its waiting requests', async () => {
  tap(waiting('dev-2'));
  await until(() => pushed.length > 0);
  await until(() => auth().computer?.id === ID['dev-2']);
  assert.deepEqual(pushed, [TASKS]);
  assert.deepEqual(alerts, []);
});

finding('F-104', 'the waiting requests open only once the other computer is the current one', async () => {
  // The connection to dev-2 takes a while.
  cloud.closeRelay();
  const slow = gate();
  server.handlers.upgrade = (req) => (req.url.includes('device=dev-2') ? slow.passed : undefined);
  tap(waiting('dev-2'));
  await aMoment();
  assert.deepEqual(pushed, [], 'the page opened while the app was still on the other computer');
  assert.equal(auth().computer.id, ID['dev-1']);
  slow.open();
  await until(() => pushed.length > 0);
  assert.deepEqual(pushed, [TASKS]);
  assert.equal(auth().computer.id, ID['dev-2'], 'the page opened before the computer of the notification was the current one');
  assert.deepEqual(alerts, []);
});

/** The tap could not switch: the user is told why, and stays where they were. */
async function assertToldAndStayed(title, message) {
  await until(() => alerts.length > 0).catch(() => assert.fail(`nothing told the user that the switch failed; opened: ${JSON.stringify(pushed)}`));
  await aMoment();
  assert.deepEqual(pushed, [], 'the page opened with the requests of another computer');
  assert.deepEqual(replaced, []);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].title, title);
  assert.equal(alerts[0].message, message);
  assert.equal(auth().computer.id, ID['dev-1']);
  assert.equal(auth().isAuthenticated, true);
}

finding('F-104', 'a tap on a notification of a computer whose key changed opens nothing and says why', async () => {
  world.devices = [device('dev-1'), device('dev-2', random(32))];
  await auth().refreshComputers();
  tap(waiting('dev-2'));
  await assertToldAndStayed('PC dev-2', "This computer's key has changed. Scan its code again to keep using it.");
});

finding('F-104', 'a tap on a notification of a computer that is offline opens nothing and says why', async () => {
  cloud.closeRelay();
  world.offline = ['dev-2'];
  tap(waiting('dev-2'));
  await assertToldAndStayed('PC dev-2', 'Your computer is offline.');
});

finding('F-104', 'a tap on a notification of a computer this phone does not know opens nothing and says why', async () => {
  tap(waiting('dev-7'));
  await assertToldAndStayed('Computer', 'This phone is not authorized on this computer yet.');
});

test('a second tap while the first is still switching ends on the computer of the notification', async () => {
  cloud.closeRelay();
  const slow = gate();
  server.handlers.upgrade = (req) => (req.url.includes('device=dev-2') ? slow.passed : undefined);
  tap(waiting('dev-2'));
  await aMoment();
  tap(waiting('dev-2'));
  await aMoment();
  slow.open();
  await until(() => pushed.length > 0);
  await aMoment();
  assert.equal(auth().computer.id, ID['dev-2']);
  assert.ok(pushed.length >= 1 && pushed.every((href) => href === TASKS));
});

// F-118 (finding 18 of the review of stage M1): the tap that came last is the one that
// counts. An earlier tap that is still waiting for its computer must not take the user
// there afterwards.
/** The user taps a notification of dev-2, whose connection does not come through until `open()`. */
async function tappedSlowComputer() {
  cloud.closeRelay();
  const slow = gate();
  server.handlers.upgrade = (req) => (req.url.includes('device=dev-2') ? slow.passed : undefined);
  tap(waiting('dev-2'));
  await aMoment();
  return slow.open;
}
/** Long enough for a connection that was let through to be made and acted on. */
const aWhile = () => sleep(600);
// A tap that names no computer opens nothing itself (F-11), and the earlier one must not either.
for (const [which, later, opened] of [
  ['of the current computer', () => waiting('dev-1'), [TASKS]],
  ['that does not name a computer', () => waiting(), []],
]) {
  finding('F-118', `a tap on a notification ${which} is not undone by an earlier tap that was still switching`, async () => {
    const open = await tappedSlowComputer();
    tap(later());
    if (opened.length) await until(() => pushed.length > 0);
    else await aMoment();
    assert.deepEqual(pushed, opened);
    assert.equal(auth().computer.id, ID['dev-1']);
    open();
    await aWhile();
    assert.equal(auth().computer.id, ID['dev-1'], 'the earlier tap took the user to its computer after all');
    assert.deepEqual(pushed, opened, 'the earlier tap opened the page');
    assert.deepEqual(alerts, []);
    assert.equal(keychain.find('yu_selected_computer')?.value, ID['dev-1'], 'after a restart the app would open the computer of the earlier tap');
  });
}
