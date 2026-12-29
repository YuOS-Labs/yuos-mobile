// F-14: what the phone keeps about the chat of a computer goes when the computer does. That is the
// chat it had open and the hand-off it was following, whose record holds the words of the task.
// The state is written and read through `services/tokenStorage.ts`, for whichever computer
// `stores/authStore.ts` made the current one, as the chat page does. The computers of the account
// are claimed with their codes; those on the local network are paired directly, without the account. That nothing is left over is
// checked by looking for the values in the whole keychain, so it does not matter how they are stored.
// Downloaded files and approval keys are not covered here.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, restart, b64, random } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { directComputer, directPairing, stableId } from './support/bindings.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

// ── The account and its two computers ────────────────────────────────────────
const CLOUD = ['dev-1', 'dev-2'];
const keys = Object.fromEntries(CLOUD.map((id) => [id, random(32)]));
const pcs = Object.fromEntries(CLOUD.map((id) => [id, computer(keys[id])]));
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
const onLan = (name) => directComputer(() => ({ status: 200, body: JSON.stringify({ hostname: name, model: 'm', provider: 'p', version: '1' }) }));
const X = await onLan('lan-x');
const Y = await onLan('lan-y');
/** The id the app has for each computer: that of its key, however the phone reaches it. */
const ID = { ...Object.fromEntries(CLOUD.map((id) => [id, stableId(keys[id])])), 'lan-x': X.id, 'lan-y': Y.id };

// ── The app ──────────────────────────────────────────────────────────────────
let app = null;
const auth = () => app.store.getState();

beforeEach(async () => {
  app?.cloud.closeRelay();
  keychain.reset();
  onAccount = [];
  const load = restart();
  app = {
    store: (await load('stores/authStore.ts')).useAuthStore,
    cloud: await load('services/cloud.ts'),
    storage: await load('services/tokenStorage.ts'),
    pairDirect: await directPairing(load),
  };
  await auth().restoreToken();
});
after(() => {
  app?.cloud.closeRelay();
  server.close();
  X.close();
  Y.close();
});

const signIn = () => auth().signIn(ACCOUNT.email, 'pw');
/** Scans the code of a computer of the account and opens it. */
async function scan(id) {
  await auth().addComputer(`yuos://bind?p=pair-${id}&k=${b64(publicKey(keys[id]))}&t=${b64(random(32))}`);
  await open(id);
}
/** Scans the code a computer on the local network shows and opens it. */
async function pairLan(name) {
  assert.equal(await app.pairDirect(name === 'lan-x' ? X : Y), ID[name]);
  await open(name);
}
/** Goes to a computer the phone already has. */
async function open(name) {
  await auth().selectComputer(ID[name]);
  assertCurrent(name);
}
const assertCurrent = (name) => assert.equal(auth().computer?.id, ID[name], 'the test did not get to the computer it is about');

// ── Chat state ───────────────────────────────────────────────────────────────
const NOTHING = { chat: null, task: null };
const stateOf = (name) => ({
  chat: `chat of ${name}`,
  task: { taskId: `task of ${name}`, prompt: `words typed for ${name}`, sessionId: `chat of ${name}`, cursor: 3 },
});
/** What the chat page finds for the current computer. */
const readState = async () => ({ chat: await app.storage.getChatSessionId(), task: await app.storage.getPendingTask() });
/** Leaves a chat and a hand-off on the current computer. */
async function chatOn(name) {
  const { chat, task } = stateOf(name);
  await app.storage.saveChatSessionId(chat);
  await app.storage.savePendingTask(task);
  assert.deepEqual(await readState(), stateOf(name));
  assert.deepEqual(leftovers(name), [`chat of ${name}`, `task of ${name}`, `words typed for ${name}`]);
}
/** Which parts of the chat state of these computers are still anywhere in the keychain. */
function leftovers(...names) {
  const stored = keychain.dump();
  return names.flatMap((name) => [`chat of ${name}`, `task of ${name}`, `words typed for ${name}`]).filter((value) => stored.includes(value));
}

/** Signed in, with a chat on both computers of the account; dev-2 is the current one. */
async function chatOnBoth() {
  await signIn();
  for (const id of CLOUD) {
    await scan(id);
    await chatOn(id);
  }
}

// ── Switching ────────────────────────────────────────────────────────────────

test('switching between computers keeps the chat state of each', async () => {
  await pairLan('lan-x');
  await chatOn('lan-x');
  await chatOnBoth();
  for (const id of ['dev-1', 'dev-2', 'dev-1', 'lan-x', 'dev-2']) {
    await open(id);
    assert.deepEqual(await readState(), stateOf(id));
  }
});

// ── Removing a computer ──────────────────────────────────────────────────────

for (const [which, removed, kept] of [['the current computer', 'dev-2', 'dev-1'], ['another computer', 'dev-1', 'dev-2']]) {
  test(`removing ${which} clears its chat state and leaves that of the other`, async () => {
    await chatOnBoth();
    await auth().removeComputer(ID[removed]);
    assert.deepEqual(leftovers(removed), []);
    await open(kept);
    assert.deepEqual(await readState(), stateOf(kept));
    // Scanned again, the removed computer starts without the old chat.
    await scan(removed);
    assert.deepEqual(await readState(), NOTHING);
  });
}

// ── Forgetting a computer on the local network ───────────────────────────────

// Leaving such a computer (`disconnect()`) keeps it paired. It goes when the user forgets its
// direct connection, which is the only way the phone reaches it.
test('forgetting a computer on the local network clears its chat state', async () => {
  await pairLan('lan-x');
  await chatOn('lan-x');
  await auth().removeDirectComputer(ID['lan-x']);
  assert.equal(auth().computer, null);
  assert.deepEqual(leftovers('lan-x'), []);
  await pairLan('lan-y');
  assert.deepEqual(await readState(), NOTHING);
});

// ── Signing out ──────────────────────────────────────────────────────────────

finding('F-14', 'signing out clears the chat state of every computer of the account', async () => {
  await chatOnBoth();
  await auth().signOut();
  assert.equal(auth().account, null);
  assert.deepEqual(leftovers(...CLOUD), [], 'chat state of the account\'s computers is still in the keychain');
  await signIn();
  for (const id of CLOUD) {
    await scan(id);
    assert.deepEqual(await readState(), NOTHING, `the chat of ${id} is back after signing in again`);
  }
});

finding('F-14', 'signing out while a computer on the local network is in use clears the chat state of the account\'s computers', async () => {
  await chatOnBoth();
  await pairLan('lan-x');
  await auth().signOut();
  assert.equal(auth().account, null);
  assert.deepEqual(leftovers(...CLOUD), [], 'chat state of the account\'s computers is still in the keychain');
});

test('signing out leaves a computer on the local network paired, with its chat state', async () => {
  await pairLan('lan-x');
  await chatOn('lan-x');
  await signIn();
  await scan('dev-1');
  await auth().signOut();
  assert.equal(auth().account, null);
  await open('lan-x');
  assert.deepEqual(await readState(), stateOf('lan-x'));
});

// ── Another computer on the local network ────────────────────────────────────

// Nothing is restarted in between, and the first computer is never forgotten.
finding('F-14', 'a computer paired after signing out does not get the chat state of the one paired before', async () => {
  await pairLan('lan-x');
  await chatOn('lan-x');
  await signIn();
  await scan('dev-1');
  await auth().signOut();
  assert.equal(auth().account, null);
  await pairLan('lan-y');
  assert.deepEqual(await readState(), NOTHING, 'the computer at Y was given the chat state of X');
});
