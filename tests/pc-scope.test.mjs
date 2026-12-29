// M6 F-1a, protocol section 4.3: chats, hand-offs, approvals and downloads belong to the stable id
// of a computer, `pc:` and 32 hex digits, whichever way the phone reaches it. Computers that have no
// such id are the controls: those of an account as earlier versions stored them, and the one the
// browser build pairs with by its address, whose requests go to that address with a token.
// The keychain here also refuses the item names Expo SecureStore refuses. How an id becomes part of
// a name is up to the app: the tests look at what was submitted, never for a certain spelling.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { replace, repo } from './support/harness.mjs';
import { browserPairing } from './support/bindings.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import * as files from './stubs/expo-file-system.mjs';
import * as native from './stubs/local/modules__approval-key.mjs';

// ── The keychain, with the names Expo accepts ────────────────────────────────
const VALID_NAME = /^[A-Za-z0-9._-]+$/;
/** Every name submitted to the keychain, in order: { op, key }. */
const submitted = [];
globalThis.__pcScopeKey = (op, key) => {
  submitted.push({ op, key });
  if (typeof key !== 'string' || !VALID_NAME.test(key)) throw new Error(`Invalid key provided to SecureStore: ${JSON.stringify(key)}`);
};
const moduleOf = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const stub = JSON.stringify(new URL('./stubs/expo-secure-store.mjs', import.meta.url).href);
const checkedStore = moduleOf(`import * as store from ${stub}; export * from ${stub};
  export async function getItemAsync(key, options) { __pcScopeKey('read', key); return store.getItemAsync(key, options); }
  export async function setItemAsync(key, value, options) { __pcScopeKey('write', key); return store.setItemAsync(key, value, options); }
  export async function deleteItemAsync(key, options) { __pcScopeKey('delete', key); return store.deleteItemAsync(key, options); }`);
registerHooks({
  resolve: (spec, ctx, next) => (spec === 'expo-secure-store' ? { url: checkedStore, shortCircuit: true } : next(spec, ctx)),
});

// ── The computers, answering from memory ─────────────────────────────────────
const [A, B] = ['pc:0123456789abcdef0123456789abcdef', 'pc:fedcba9876543210fedcba9876543210'];
const [OLD, OLD2] = ['dev-1', 'dev-2'];
const LAN = 'http://127.0.0.1:47000';
const ALL = [A, B, OLD, OLD2, LAN];
/** What downloads and approvals of a computer are filed under. */
const ownerOf = (id) => (id === LAN ? `lan:${id}` : id.startsWith('pc:') ? id : `cloud:${id}`);
let serial = 0;
/** computer -> the ids of the phones it lets approve */
const allowed = new Map();
function answer(id, method, path) {
  assert.equal(path, '/api/phone-approvals', `unexpected request to ${id}`);
  if (method === 'GET') return JSON.stringify({ phones: (allowed.get(id) ?? []).map((phone) => ({ id: phone })), enrollment: null });
  const phone = `ph-${(++serial).toString(16).padStart(32, '0')}`;
  allowed.set(id, [...(allowed.get(id) ?? []), phone]);
  return JSON.stringify({ id: phone, expires_at: Math.floor(Date.now() / 1000) + 300 });
}
globalThis.__pcScopeAnswer = answer;
globalThis.fetch = async (url, init) => {
  assert.ok(url.startsWith(`${LAN}/`), `unexpected request to ${url}`);
  return new Response(answer(LAN, init?.method ?? 'GET', url.slice(LAN.length)));
};
// The real services/cloud.ts, except that requests through the relay are answered here.
const cloud = JSON.stringify(new URL('../services/cloud.ts', import.meta.url).href);
globalThis.__yuTest.local.set('services/cloud', moduleOf(`export * from ${cloud};
  export async function relayRequest(id, req, onChunk) { onChunk(__pcScopeAnswer(id, req.method, req.path)); return { status: 200, headers: {} }; }`));
replace('modules/approval-key', 'stores/toastStore');
// The computer at LAN is the browser's: only that build keeps a pairing by address.
browserPairing();

const storage = await repo('services/tokenStorage.ts');
const api = await repo('services/api.ts');
const approvalKeys = await repo('services/approvalKeys.ts');
const { downloadDirectory } = await repo('services/transferCache.ts');
const { useAuthStore } = await repo('stores/authStore.ts');
const { useApprovalsStore } = await repo('stores/approvalsStore.ts');
const approver = () => useApprovalsStore.getState();

/** Makes a computer the current one, as choosing it does. */
function use(id) {
  const lan = id === LAN;
  api.setPairing({ baseUrl: LAN, code: 'code', token: 'token', expiresAt: Date.now() + 3_600_000 });
  api.setCloudComputer(lan ? null : id);
  storage.setComputerScope(lan ? null : id);
  useAuthStore.setState((s) => ({
    computer: { id, kind: lan ? 'lan' : 'cloud', baseUrl: lan ? id : '', hostname: 'PC', model: '', provider: '', version: '', features: { enrollment_code: 2 } },
    activation: s.activation + 1,
  }));
  approver().reset();
}
/** The result of a step; if it fails, that is a failed check which says why. */
const works = (step, what) => step.catch((err) => assert.fail(`${what}: ${err.message}`));

beforeEach(() => {
  keychain.reset();
  files.reset();
  native.reset();
  allowed.clear();
  use(LAN);
  submitted.length = 0;
});

// ── Chats and hand-offs ──────────────────────────────────────────────────────
const KINDS = {
  chat: { save: storage.saveChatSessionId, read: storage.getChatSessionId, of: (id) => `chat of ${id}` },
  'hand-off': { save: storage.savePendingTask, read: storage.getPendingTask, of: (id) => ({ taskId: `task of ${id}`, prompt: `words for ${id}`, sessionId: null, cursor: 3 }) },
};
async function saveOn(kind, ids) {
  for (const id of ids) {
    use(id);
    await works(kind.save(kind.of(id)), `saving for ${id}`);
  }
}
async function assertOnly(kind, kept, gone = []) {
  for (const id of [...kept, ...gone]) {
    use(id);
    assert.deepEqual(await works(kind.read(), `reading for ${id}`), gone.includes(id) ? null : kind.of(id), `what is kept for ${id}`);
  }
}
/** The names submitted while `step` runs. */
async function namesOf(op, step) {
  const from = submitted.length;
  await step();
  return submitted.slice(from).filter((entry) => entry.op === op).map((entry) => entry.key);
}
/** Saves, reads and deletes on `first`, with something on all the others. */
async function roundTrip(kind, first, others) {
  await saveOn(kind, others);
  const written = await namesOf('write', () => saveOn(kind, [first]));
  assert.ok(written.length, 'nothing was written');
  const read = await namesOf('read', () => assertOnly(kind, [first]));
  assert.ok(written.every((key) => read.includes(key)), 'what was written is not what is read');
  await assertOnly(kind, [...others, first]);
  use(first);
  const deleted = await namesOf('delete', () => works(kind.save(null), `deleting for ${first}`));
  assert.ok(written.every((key) => deleted.includes(key)), 'what was written is not what is deleted');
  await assertOnly(kind, others, [first]);
  assert.ok(submitted.every(({ key }) => VALID_NAME.test(key)), 'the system would refuse a name');
}

for (const [name, kind] of Object.entries(KINDS)) {
  test(`the ${name} of the computers without a stable id is kept, read and deleted for each`, async () => {
    await roundTrip(kind, OLD, [OLD2, LAN]);
    await roundTrip(kind, LAN, [OLD, OLD2]);
  });
  test(`F-1a: the ${name} of a computer with a stable id is kept, read and deleted for it alone`, async () => {
    await roundTrip(kind, A, [B, OLD, LAN]);
    await roundTrip(kind, B, [A, OLD, LAN]);
  });
}

test('chats stored by earlier versions are still found', async () => {
  await keychain.setItemAsync('yu_chat_session', KINDS.chat.of(LAN));
  await keychain.setItemAsync(`yu_chat_session.${OLD}`, KINDS.chat.of(OLD));
  await assertOnly(KINDS.chat, [LAN, OLD], [OLD2]);
});

test('the chosen computer is remembered by its whole id', async () => {
  for (const id of [A, B, OLD, 'lan']) {
    const names = await namesOf('write', () => storage.saveSelectedComputer(id));
    assert.deepEqual(names.map((key) => keychain.find(key).value), [id]);
    assert.equal(await storage.getSelectedComputer(), id);
  }
  await storage.saveSelectedComputer(null);
  assert.equal(await storage.getSelectedComputer(), null);
  assert.deepEqual(keychain.all(), []);
});

test('the keychain of these tests refuses the names the system refuses', async () => {
  const store = await import(checkedStore);
  for (const key of ['', 'a:b', 'a/b', 'a b', 'é', 'a\n']) {
    await assert.rejects(store.setItemAsync(key, 'x'), /Invalid key/);
    await assert.rejects(store.getItemAsync(key), /Invalid key/);
    await assert.rejects(store.deleteItemAsync(key), /Invalid key/);
  }
  await store.setItemAsync('aZ09._-', 'x');
  assert.equal(await store.getItemAsync('aZ09._-'), 'x');
});

// ── Whose downloads and approvals they are ───────────────────────────────────
async function assertTransferOwner(ids) {
  for (const id of ids) {
    use(id);
    assert.equal(api.requestsForCurrentComputer().computer, ownerOf(id));
  }
}
/** Sets up approvals on each computer, then finds each again, even if every computer knows all the phones. */
async function assertEnrollment(ids) {
  const phones = {};
  for (const id of ids) {
    use(id);
    await approver().enroll();
    await approver().pollEnrollment();
    assert.ok(approver().phone, `approvals could not be set up on ${id}`);
    phones[id] = approver().phone.id;
  }
  assert.deepEqual((await approvalKeys.loadKeys()).map(({ id, owner }) => ({ id, owner })), ids.map((id) => ({ id: phones[id], owner: ownerOf(id) })));
  for (const id of ids) allowed.set(id, Object.values(phones));
  for (const id of ids) {
    use(id);
    assert.equal((await approver().loadPhone())?.id, phones[id]);
  }
}

test('downloads and approvals of the computers without a stable id keep their owner', async () => {
  await assertTransferOwner([OLD, OLD2, LAN]);
  await assertEnrollment([OLD, OLD2, LAN]);
});
test('F-1a: downloads are filed under exactly the stable id', () => assertTransferOwner([A, B, OLD, LAN]));
test('F-1a: approvals are set up under exactly the stable id', () => assertEnrollment([A, B, OLD, LAN]));

// ── Removing one computer ────────────────────────────────────────────────────
const directory = (id) => downloadDirectory(ownerOf(id), `file of ${id}`);
const REMOVAL = {
  chats: {
    fill: async (ids) => { for (const kind of Object.values(KINDS)) await saveOn(kind, ids); },
    check: async (kept, gone) => { for (const kind of Object.values(KINDS)) await assertOnly(kind, kept, gone); },
  },
  downloads: {
    fill: async (ids) => { for (const id of ids) directory(id).create({ intermediates: true }); },
    check: async (kept) => assert.deepEqual(ALL.filter((id) => directory(id).exists), kept),
  },
  approvals: {
    fill: async (ids) => {
      for (const id of ids) {
        native.entries.add(`tag of ${id}`);
        await approvalKeys.saveKey({ id: `phone of ${id}`, tag: `tag of ${id}`, method: 'face', owner: ownerOf(id) });
      }
    },
    check: async (kept) => {
      assert.deepEqual((await approvalKeys.loadKeys()).map((key) => key.owner), kept.map(ownerOf));
      assert.deepEqual([...native.entries], kept.map((id) => `tag of ${id}`));
    },
  },
};
/** Removes one computer. What is left is checked first: it says more than an error of the removal. */
async function assertRemoval({ fill, check }, ids, removed) {
  await fill(ids);
  await check(ids, []);
  const error = await storage.removeComputerState(removed).then(() => null, (err) => err);
  await check(ids.filter((id) => id !== removed), [removed]);
  assert.equal(error, null);
}

for (const [name, what] of Object.entries(REMOVAL)) {
  test(`removing a computer without a stable id clears its ${name} and no others`, () =>
    assertRemoval(what, name === 'chats' ? [OLD, OLD2, LAN] : ALL, OLD));
  test(`F-1a: removing a computer with a stable id clears its ${name} and no others`, () => assertRemoval(what, ALL, A));
}

test('F-1a: removing another computer preserves the full id of the selected computer', async () => {
  await saveOn(KINDS.chat, [A]);
  use(B);
  await storage.saveSelectedComputer(B);
  await storage.removeComputerState(A);
  assert.equal(await storage.getSelectedComputer(), B);
});
