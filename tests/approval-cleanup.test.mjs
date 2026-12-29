// F-124 is the part of audit finding F-14 about approvals: what the phone keeps to approve requests
// of a computer goes when the computer does. That is its own record of the approval and the entry
// in the phone's native key store. (The chat state of F-14 is in `computer-cleanup.test.mjs`.)
// Approvals are set up through `stores/approvalsStore.ts`, as the settings page does, on whichever
// computer `stores/authStore.ts` made the current one. The computers of the account are claimed with
// their codes; the ones on the local network are paired directly, without the account. That no record is left is checked by looking
// for its identifiers in the whole keychain, so it does not matter how records are stored.
// The native module is a stand-in that only notes tags; keys and signatures are not covered here.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, replace, restart, b64, random } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { directComputer, directPairing, stableId } from './support/bindings.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import * as native from './stubs/local/modules__approval-key.mjs';
import { toasts } from './stubs/local/stores__toastStore.mjs';

replace('modules/approval-key', 'stores/toastStore');

// ── What each computer knows about phones that may approve ───────────────────
let serial = 0;
/** What /api/meta says: these computers know the current way to set up approvals. */
const META = { hostname: 'PC', model: 'm', provider: 'p', version: '1', features: { enrollment_code: 2 } };
/** The computer's end of setting up approvals. `confirm()` is its user allowing the phone. */
function approvalsOf(name) {
  let phones = [];
  let enrollment = null;
  return {
    reset() { phones = []; enrollment = null; },
    confirm() {
      assert.ok(enrollment, `${name} was not asked to allow this phone`);
      phones.push({ id: enrollment.id });
      enrollment = null;
    },
    /** The answer to a request, or undefined when it is not about approvals. */
    answer(method, path) {
      if (path === '/api/meta' && method === 'GET') return META;
      if (path === '/api/phone-approvals' && method === 'GET') return { phones, enrollment };
      if (path === '/api/phone-approvals' && method === 'POST') {
        enrollment = { id: `ph-${(++serial).toString(16).padStart(32, '0')}`, status: 'pending' };
        return { id: enrollment.id, expires_at: Math.floor(Date.now() / 1000) + 300 };
      }
      const removed = method === 'DELETE' && /^\/api\/phone-approvals\/([^/]+)$/.exec(path)?.[1];
      if (!removed) return undefined;
      phones = phones.filter((phone) => phone.id !== decodeURIComponent(removed));
      return {};
    },
  };
}

// ── The account and its two computers ────────────────────────────────────────
const CLOUD = ['dev-1', 'dev-2'];
const keys = Object.fromEntries(CLOUD.map((id) => [id, random(32)]));
/** By the name the tests have for the computer. */
const approvals = Object.fromEntries(CLOUD.map((id) => [id, approvalsOf(id)]));
const pcs = Object.fromEntries(CLOUD.map((id) => [id, computer(keys[id], {
  respond: ({ method, path }) => ({ status: 200, body: JSON.stringify(approvals[id].answer(method, path) ?? {}) }),
})]));
const device = (id) => ({ id, name: `PC ${id}`, online: true, pc_public_key: b64(publicKey(keys[id])) });
let onAccount = [];
const server = await startCloud({
  api: ({ method, path }) => {
    if (method === 'POST' && path === '/v1/sessions') return { json: ACCOUNT };
    if (method === 'GET' && path === '/v1/devices') return { json: { devices: onAccount.map(device) } };
    const claimed = /^\/v1\/pairings\/pair-([^/]+)\/claim$/.exec(path)?.[1];
    if (claimed) {
      onAccount = [...new Set([...onAccount, claimed])];
      return { json: device(claimed) };
    }
    const removed = method === 'DELETE' && /^\/v1\/devices\/([^/]+)$/.exec(path)?.[1];
    if (removed) onAccount = onAccount.filter((id) => id !== removed);
    return { json: {} };
  },
  relay: (socket, req) => pcs[new URL(req.url, 'http://relay').searchParams.get('device')].accept(socket, req),
});

// ── Two computers on the local network ───────────────────────────────────────
function startLanComputer(name) {
  const known = approvalsOf(name);
  approvals[name] = known;
  return directComputer(({ method, path }) => ({ status: 200, body: JSON.stringify(known.answer(method, path) ?? {}) }));
}
const LAN = { 'lan-x': await startLanComputer('lan-x'), 'lan-y': await startLanComputer('lan-y') };
const [X, Y] = Object.keys(LAN);
/** The id the app has for each computer: that of its key, however the phone reaches it. */
const ID = { ...Object.fromEntries(CLOUD.map((id) => [id, stableId(keys[id])])), [X]: LAN[X].id, [Y]: LAN[Y].id };
const nameOf = (id) => Object.keys(ID).find((name) => ID[name] === id);

// ── The app ──────────────────────────────────────────────────────────────────
let app = null;
const auth = () => app.auth.getState();
const approver = () => app.approvals.getState();

/** Starts the app, or ends it and starts it again: what it stored is still there. */
async function startApp() {
  app?.cloud.closeRelay();
  const load = restart();
  app = {
    auth: (await load('stores/authStore.ts')).useAuthStore,
    approvals: (await load('stores/approvalsStore.ts')).useApprovalsStore,
    cloud: await load('services/cloud.ts'),
    pairDirect: await directPairing(load),
  };
  await auth().restoreToken();
}

beforeEach(async () => {
  keychain.reset();
  native.reset();
  toasts.length = 0;
  onAccount = [];
  for (const known of Object.values(approvals)) known.reset();
  await startApp();
});
after(() => {
  app?.cloud.closeRelay();
  server.close();
  for (const lan of Object.values(LAN)) lan.close();
});

const signIn = () => auth().signIn(ACCOUNT.email, 'pw');
/** The app is on this computer now. Its pages start over with approvals whenever the computer changes. */
function arrivedAt(name) {
  assert.equal(auth().computer?.id, ID[name], 'the test did not get to the computer it is about');
  approver().reset();
}
/** Goes to a computer the phone already has. */
async function open(name) {
  await auth().selectComputer(ID[name]);
  arrivedAt(name);
}
/** Scans the code of a computer of the account and opens it. */
async function scan(id) {
  await auth().addComputer(`yuos://bind?p=pair-${id}&k=${b64(publicKey(keys[id]))}&t=${b64(random(32))}`);
  await open(id);
}
/** Scans the code a computer on the local network shows and opens it. */
async function pairLan(name) {
  assert.equal(await app.pairDirect(LAN[name]), ID[name]);
  await open(name);
}
/** Forgets the direct connection, the only way the phone reaches a computer on the local network. */
async function forgetLan(name) {
  await auth().removeDirectComputer(ID[name]);
  assert.ok(!auth().computers.some((c) => c.id === ID[name]), 'the computer is still paired');
}

// ── Approvals ────────────────────────────────────────────────────────────────
/** Sets up approvals on the current computer. Returns what the phone calls it: { id, tag }. */
async function enroll() {
  const at = nameOf(auth().computer.id);
  await approver().enroll();
  assert.ok(approver().enrollment, `approvals could not be set up: ${JSON.stringify(toasts)}`);
  approvals[at].confirm();
  await approver().pollEnrollment();
  const { id, tag } = approver().phone;
  // The checks below find what there is to find.
  assert.deepEqual(leftovers({ id, tag }), [`record ${id}`, `native entry of ${id}`]);
  return { id, tag };
}
/** What the phone still has of these approvals, in its keychain and in the native key store. */
function leftovers(...phones) {
  const stored = keychain.dump();
  return phones.flatMap(({ id, tag }) => [
    ...(stored.includes(id) || stored.includes(tag) ? [`record ${id}`] : []),
    ...(native.entries.has(tag) ? [`native entry of ${id}`] : []),
  ]);
}
const assertGone = (...phones) => assert.deepEqual(leftovers(...phones), [], 'the phone still has approvals of a computer that is gone');
/** The phone can still approve on this computer, with what was set up there. */
async function assertKept(at, phone) {
  await open(at);
  const found = await approver().loadPhone();
  assert.deepEqual(found && { id: found.id, tag: found.tag }, phone, `the approvals of ${at} are gone`);
  assert.ok(native.entries.has(phone.tag), `the native entry for ${at} is gone`);
  assert.ok(!native.deletions.includes(phone.tag), `the native entry for ${at} was deleted`);
}
/** On the current computer the phone starts without approvals. */
const assertNotSetUp = async () => assert.equal(await approver().loadPhone(), null, 'the old approvals are back');

/** Approvals on X, paired on the local network, and on both computers of the account; dev-2 is the current one. */
async function enrollEverywhere() {
  const phones = {};
  await pairLan(X);
  phones[X] = await enroll();
  await signIn();
  for (const id of CLOUD) {
    await scan(id);
    phones[id] = await enroll();
  }
  return phones;
}

// ── What works today ─────────────────────────────────────────────────────────

test('switching between computers keeps the approvals of each', async () => {
  const phones = await enrollEverywhere();
  for (const at of ['dev-1', X, 'dev-2', 'dev-1', X]) await assertKept(at, phones[at]);
  assert.deepEqual(native.deletions, []);
});

test('turning approvals off on one computer clears them there and nowhere else', async () => {
  const phones = await enrollEverywhere();
  await open('dev-1');
  await approver().loadPhone();
  await approver().turnOff();
  assertGone(phones['dev-1']);
  await assertNotSetUp();
  await assertKept('dev-2', phones['dev-2']);
  await assertKept(X, phones[X]);
});

for (const [when, current] of [['a computer of the account', 'dev-2'], ['the computer on the local network', X]]) {
  test(`signing out while ${when} is in use keeps the approvals of the computer on the local network`, async () => {
    const phones = await enrollEverywhere();
    await open(current);
    await auth().signOut();
    assert.equal(auth().account, null);
    await assertKept(X, phones[X]);
  });
}

// ── Signing out ──────────────────────────────────────────────────────────────

for (const [when, prepare] of [
  ['while one of them is in use', () => open('dev-2')],
  ['while a computer on the local network is in use', () => open(X)],
  ['after the app was started again', startApp],
]) {
  finding('F-124', `signing out ${when} clears the approvals of every computer of the account`, async () => {
    const phones = await enrollEverywhere();
    await prepare();
    await auth().signOut();
    assert.equal(auth().account, null);
    assertGone(...CLOUD.map((id) => phones[id]));
    await assertKept(X, phones[X]);
    await signIn();
    for (const id of CLOUD) {
      await scan(id);
      await assertNotSetUp();
    }
  });
}

// ── Removing a computer ──────────────────────────────────────────────────────

for (const [which, removed, kept] of [['the current computer', 'dev-2', 'dev-1'], ['another computer', 'dev-1', 'dev-2']]) {
  finding('F-124', `removing ${which} clears its approvals and leaves those of the others`, async () => {
    const phones = await enrollEverywhere();
    await auth().removeComputer(ID[removed]);
    assertGone(phones[removed]);
    await assertKept(kept, phones[kept]);
    await assertKept(X, phones[X]);
    // Scanned again, the removed computer starts without the old approvals.
    await scan(removed);
    await assertNotSetUp();
  });
}

// ── The computer on the local network ────────────────────────────────────────

// Leaving such a computer (`disconnect()`) keeps it paired. It goes when its direct connection is forgotten.
finding('F-124', 'forgetting a computer on the local network clears its approvals and leaves those of the account', async () => {
  const phones = await enrollEverywhere();
  await open(X);
  await forgetLan(X);
  assertGone(phones[X]);
  for (const id of CLOUD) await assertKept(id, phones[id]);
  await pairLan(X);
  await assertNotSetUp();
});

// Pairing a second computer no longer takes the place of the first: each is kept under its own id
// until it is forgotten. So the first is forgotten here, and the second starts with nothing of it.
for (const [when, current] of [['it is in use', X], ['a computer of the account is in use', 'dev-2']]) {
  finding('F-124', `pairing another computer on the local network in place of the one before, forgotten while ${when}, clears the approvals of the one before`, async () => {
    const phones = await enrollEverywhere();
    await open(current);
    await forgetLan(X);
    await pairLan(Y);
    assertGone(phones[X]);
    await assertNotSetUp();
    for (const id of CLOUD) await assertKept(id, phones[id]);
  });
}
