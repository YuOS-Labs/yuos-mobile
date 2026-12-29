// F-123: files downloaded from a computer leave the phone when the computer does.
// This is the part of audit finding F-14 (what stays behind after signing out, removing a
// computer or disconnecting) that is about the download cache. F-14 itself is closed with the
// chat state in computer-cleanup.test.mjs, so this part has an id of its own.
// Files are downloaded with `services/transfers.ts` from whichever computer `stores/authStore.ts`
// made the current one. The computers of the account are claimed with their codes; the ones on the
// local network are paired directly, without the account. What is left is found by the content of the files anywhere on the disk,
// so it does not matter how the cache is laid out. Approval keys are not covered here.
import { createHash } from 'node:crypto';
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, replace, restart, b64, random, text } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { directComputer, directPairing, stableId } from './support/bindings.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { disk, reset as resetDisk } from './stubs/expo-file-system.mjs';

replace('stores/toastStore');
const { toasts } = await import('./stubs/local/stores__toastStore.mjs');

// ── What the computers hold ──────────────────────────────────────────────────
// Every computer has the same two paths, with files of one size and date. Only the content
// says whose a file is.
const PATHS = ['/home/user/report.txt', '/home/user/notes.txt'];
const filesOf = (name) => PATHS.map((path) => `${path} as written on ${name}`);
/** How often each computer was asked for the content of a file. */
const fetched = {};
function answer(name, target) {
  const url = new URL(target, 'http://computer');
  const json = (value, status = 200) => ({ status, body: JSON.stringify(value) });
  if (!url.pathname.startsWith('/api/transfers/')) return json({ features: { file_digest: 1 }, hostname: name, model: 'm', provider: 'p', version: '1' });
  const path = url.searchParams.get('path');
  const content = filesOf(name)[PATHS.indexOf(path)];
  if (content === undefined) return json({ error: 'No such file.' }, 404);
  if (url.pathname === '/api/transfers/file/stat') return json({
    state: 'ready', path, sha256: createHash('sha256').update(content).digest('hex'),
    name: path.split('/').pop(), size: content.length, modified: 1_766_000_000
  });
  if (url.pathname !== '/api/transfers/file') return json({ error: 'Not found.' }, 404);
  fetched[name] = (fetched[name] ?? 0) + 1;
  const offset = Number(url.searchParams.get('offset'));
  return { status: 200, body: content.slice(offset, offset + Number(url.searchParams.get('length'))) };
}

// ── The account and its two computers ────────────────────────────────────────
const CLOUD = ['dev-1', 'dev-2'];
const keys = Object.fromEntries(CLOUD.map((id) => [id, random(32)]));
const pcs = Object.fromEntries(CLOUD.map((id) => [id, computer(keys[id], { respond: (request) => answer(id, request.path) })]));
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
const startLanComputer = (name) => directComputer((request) => answer(name, request.path));
const LAN = { 'lan-x': await startLanComputer('lan-x'), 'lan-y': await startLanComputer('lan-y') };
const EVERY = [...CLOUD, ...Object.keys(LAN)];
/** The id the app has for each computer: that of its key, however the phone reaches it. */
const ID = Object.fromEntries(EVERY.map((name) => [name, LAN[name]?.id ?? stableId(keys[name])]));

// ── The app ──────────────────────────────────────────────────────────────────
let app = null;
const auth = () => app.store.getState();
/** Starts the app; the keychain and the disk keep what an earlier run left there. */
async function launch() {
  app?.cloud.closeRelay();
  const load = restart();
  app = {
    store: (await load('stores/authStore.ts')).useAuthStore,
    cloud: await load('services/cloud.ts'),
    transfers: (await load('services/transfers.ts')).useTransferStore,
    pairDirect: await directPairing(load),
  };
  await auth().restoreToken();
}
beforeEach(async () => {
  keychain.reset();
  resetDisk();
  toasts.length = 0;
  onAccount = [];
  await launch();
});
after(() => {
  app?.cloud.closeRelay();
  server.close();
  for (const lan of Object.values(LAN)) lan.close();
});

const assertCurrent = (name) => assert.equal(auth().computer?.id, ID[name], 'the test did not get to the computer it is about');
const signIn = () => auth().signIn(ACCOUNT.email, 'pw');
async function signOut() {
  await auth().signOut();
  assert.equal(auth().account, null);
}
async function select(name) {
  await auth().selectComputer(ID[name]);
  assertCurrent(name);
}
/** Scans the code of a computer of the account and opens it. */
async function scan(id) {
  await auth().addComputer(`yuos://bind?p=pair-${id}&k=${b64(publicKey(keys[id]))}&t=${b64(random(32))}`);
  await select(id);
}
/** Scans the code a computer on the local network shows and opens it. */
async function pairLan(name) {
  assert.equal(await app.pairDirect(LAN[name]), ID[name]);
  await select(name);
}
/** Forgets the direct connection, the only way the phone reaches a computer on the local network. */
async function forgetLan(name) {
  await auth().removeDirectComputer(ID[name]);
  assert.ok(!auth().computers.some((c) => c.id === ID[name]), 'the computer is still paired');
}

// ── Downloads ────────────────────────────────────────────────────────────────
/** The files of these computers that are anywhere on the phone's disk. */
function onPhone(...names) {
  const stored = [...disk.values()].filter((value) => value instanceof Uint8Array).map(text);
  return names.flatMap(filesOf).filter((content) => stored.includes(content));
}
const allOf = (...names) => names.flatMap(filesOf);
/** Downloads both files of the current computer, which is `name`, and checks that they arrived. */
async function download(name) {
  for (const path of PATHS) {
    await app.transfers.getState().open(path);
    assert.equal(app.transfers.getState().downloads[path]?.done, true, `the download from ${name} did not finish: ${JSON.stringify(toasts)}`);
  }
  assert.deepEqual(onPhone(name), allOf(name), `the files of ${name} did not reach the phone`);
}
/** Opens both files of the current computer again, which must not fetch them again. */
async function assertReused(name) {
  const before = fetched[name];
  await download(name);
  assert.equal(fetched[name], before, `the files of ${name} were fetched again`);
}
const assertGone = (...names) => assert.deepEqual(onPhone(...names), [], `files downloaded from ${names.join(' and ')} are still on the phone`);
const assertKept = (...names) => assert.deepEqual(onPhone(...names), allOf(...names), `files downloaded from ${names.join(' and ')} should have been kept`);

/** Signed in, with downloads from both computers of the account; dev-2 is the current one. */
async function downloadFromBoth() {
  await signIn();
  for (const id of CLOUD) {
    await scan(id);
    await download(id);
  }
  assertKept(...CLOUD);
}
/** Downloads from lan-x and both computers of the account; dev-2 is the current one. */
async function downloadFromAll() {
  await pairLan('lan-x');
  await download('lan-x');
  await downloadFromBoth();
  assertKept('lan-x', ...CLOUD);
}

// ── What already works ───────────────────────────────────────────────────────

test('switching between computers keeps the downloads of each', async () => {
  await downloadFromAll();
  for (const id of ['dev-1', 'dev-2']) {
    await select(id);
    assertKept('lan-x', ...CLOUD);
    await assertReused(id);
  }
  await select('lan-x');
  assertKept('lan-x', ...CLOUD);
  await assertReused('lan-x');
});

test('downloads are still there after the app was restarted', async () => {
  await downloadFromAll();
  await launch();
  assertCurrent('dev-2');
  assertKept('lan-x', ...CLOUD);
  await assertReused('dev-2');
});

test('signing out keeps the downloads of the computer on the local network, which stays paired', async () => {
  await downloadFromAll();
  await signOut();
  assertKept('lan-x');
  await select('lan-x');
  await assertReused('lan-x');
});

test('removing a computer keeps the downloads of the others', async () => {
  await downloadFromAll();
  await auth().removeComputer(ID['dev-1']);
  assertKept('lan-x', 'dev-2');
  assertCurrent('dev-2');
  await assertReused('dev-2');
});

// Leaving such a computer (`disconnect()`) keeps it paired. It goes when its direct connection is forgotten.
test('forgetting the computer on the local network keeps the downloads of the account\'s computers', async () => {
  await downloadFromAll();
  await select('lan-x');
  await forgetLan('lan-x');
  assertKept(...CLOUD);
  await select('dev-1');
  await assertReused('dev-1');
});

// ── Signing out ──────────────────────────────────────────────────────────────

finding('F-123', 'signing out deletes the downloads of every computer of the account', async () => {
  await downloadFromBoth();
  await signOut();
  assertGone(...CLOUD);
  // Signed in and scanned again, a computer can be downloaded from as before.
  await signIn();
  await scan('dev-1');
  await download('dev-1');
});

finding('F-123', 'signing out while the computer on the local network is in use deletes only the downloads of the account\'s computers', async () => {
  await downloadFromAll();
  await select('lan-x');
  await signOut();
  assertGone(...CLOUD);
  assertCurrent('lan-x');
  assertKept('lan-x');
});

finding('F-123', 'signing out deletes downloads made before the app was restarted', async () => {
  await downloadFromAll();
  await launch();
  assertKept('lan-x', ...CLOUD);
  await signOut();
  assertGone(...CLOUD);
  assertKept('lan-x');
});

// ── Removing a computer ──────────────────────────────────────────────────────

for (const [which, removed, kept] of [['the current computer', 'dev-2', 'dev-1'], ['another computer', 'dev-1', 'dev-2']]) {
  finding('F-123', `removing ${which} deletes its downloads and no others`, async () => {
    await downloadFromAll();
    await auth().removeComputer(ID[removed]);
    assertGone(removed);
    assertKept('lan-x', kept);
  });
}

// ── The computer on the local network ────────────────────────────────────────

finding('F-123', 'forgetting the computer on the local network deletes its downloads and no others', async () => {
  await downloadFromAll();
  await select('lan-x');
  await forgetLan('lan-x');
  assertGone('lan-x');
  assertKept(...CLOUD);
});

// Pairing a second computer no longer takes the place of the first: each is kept under its own id
// until it is forgotten. So the first is forgotten here, and the second gets nothing of it.
for (const [when, from] of [['while it is in use', 'lan-x'], ['while a computer of the account is in use', 'dev-2']]) {
  finding('F-123', `pairing another computer on the local network in place of the one before, forgotten ${when}, deletes the downloads of the one it replaces`, async () => {
    await downloadFromAll();
    if (from === 'lan-x') await select('lan-x');
    assertCurrent(from);
    await forgetLan('lan-x');
    await pairLan('lan-y');
    assertGone('lan-x');
    assertKept(...CLOUD);
    await download('lan-y');
    assert.deepEqual(onPhone(...EVERY), allOf(...CLOUD, 'lan-y'));
  });
}
