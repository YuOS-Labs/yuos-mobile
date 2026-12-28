// F-14: what the phone keeps about the chat of a computer goes when the computer does. That is the
// chat it had open and the hand-off it was following, whose record holds the words of the task.
// The state is written and read through `services/tokenStorage.ts`, for whichever computer
// `stores/authStore.ts` made the current one, as the chat page does. That nothing is left over is
// checked by looking for the values in the whole keychain, so it does not matter how they are stored.
// Downloaded files and approval keys are not covered here.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { finding, restart, b64, random } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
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
const lanServers = [];
async function startLanComputer(name) {
  const lan = http.createServer((req, res) => {
    req.resume();
    if (req.url === '/api/auth/token') {
      return res.end(JSON.stringify({ access_token: `token-${name}`, expires_at: Math.floor(Date.now() / 1000) + 3600 }));
    }
    res.end(JSON.stringify({ hostname: name, model: 'm', provider: 'p', version: '1' }));
  });
  await new Promise((resolve) => lan.listen(0, '127.0.0.1', resolve));
  lanServers.push(lan);
  return `http://127.0.0.1:${lan.address().port}`;
}
const X = await startLanComputer('lan-x');
const Y = await startLanComputer('lan-y');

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
  };
  await auth().restoreToken();
});
after(() => {
  app?.cloud.closeRelay();
  server.close();
  for (const lan of lanServers) {
    lan.closeAllConnections();
    lan.close();
  }
});

const signIn = () => auth().signIn(ACCOUNT.email, 'pw');
/** Scans the code of a computer of the account and opens it. */
async function scan(id) {
  await auth().addComputer(`yuos://bind?p=pair-${id}&k=${b64(publicKey(keys[id]))}&t=${b64(random(32))}`);
  await auth().selectComputer(id);
  assertCurrent(id);
}
async function pairLan(address) {
  await auth().pair(address, 'pairing-code');
  assertCurrent(address);
}
const assertCurrent = (id) => assert.equal(auth().computer?.id, id, 'the test did not get to the computer it is about');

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
  await pairLan(X);
  await chatOn('lan-x');
  await chatOnBoth();
  for (const id of ['dev-1', 'dev-2', 'dev-1']) {
    await auth().selectComputer(id);
    assertCurrent(id);
    assert.deepEqual(await readState(), stateOf(id));
  }
  await auth().selectLan();
  assertCurrent(X);
  assert.deepEqual(await readState(), stateOf('lan-x'));
  await auth().selectComputer('dev-2');
  assertCurrent('dev-2');
  assert.deepEqual(await readState(), stateOf('dev-2'));
});

// ── Removing a computer ──────────────────────────────────────────────────────

for (const [which, removed, kept] of [['the current computer', 'dev-2', 'dev-1'], ['another computer', 'dev-1', 'dev-2']]) {
  test(`removing ${which} clears its chat state and leaves that of the other`, async () => {
    await chatOnBoth();
    await auth().removeComputer(removed);
    assert.deepEqual(leftovers(removed), []);
    await auth().selectComputer(kept);
    assertCurrent(kept);
    assert.deepEqual(await readState(), stateOf(kept));
    // Scanned again, the removed computer starts without the old chat.
    await scan(removed);
    assert.deepEqual(await readState(), NOTHING);
  });
}

// ── Disconnecting from the local network ─────────────────────────────────────

test('disconnecting from a computer on the local network clears its chat state', async () => {
  await pairLan(X);
  await chatOn('lan-x');
  await auth().disconnect();
  assert.equal(auth().computer, null);
  assert.deepEqual(leftovers('lan-x'), []);
  await pairLan(Y);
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
  await pairLan(X);
  await auth().signOut();
  assert.equal(auth().account, null);
  assert.deepEqual(leftovers(...CLOUD), [], 'chat state of the account\'s computers is still in the keychain');
});

test('signing out leaves a computer on the local network paired, with its chat state', async () => {
  await pairLan(X);
  await chatOn('lan-x');
  await signIn();
  await scan('dev-1');
  await auth().signOut();
  assert.equal(auth().account, null);
  await auth().selectLan();
  assertCurrent(X);
  assert.deepEqual(await readState(), stateOf('lan-x'));
});

// ── Another computer on the local network ────────────────────────────────────

// Nothing is restarted in between, and the first computer is never disconnected.
finding('F-14', 'a computer paired after signing out does not get the chat state of the one paired before', async () => {
  await pairLan(X);
  await chatOn('lan-x');
  await signIn();
  await scan('dev-1');
  await auth().signOut();
  assert.equal(auth().account, null);
  await pairLan(Y);
  assert.deepEqual(await readState(), NOTHING, 'the computer at Y was given the chat state of X');
});
