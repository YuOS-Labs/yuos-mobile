// F-9 and F-28: the browser build's storage module (services/tokenStorage.web.ts).
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import ts from 'typescript';
import { finding, repo, restart, REPO } from './support/harness.mjs';
import * as SecureStore from './stubs/expo-secure-store.mjs';

/**
 * A browser Storage that remembers everything ever written to it, also what was
 * removed again, and takes writes as properties (`localStorage.key = value`) too.
 */
function fakeStorage() {
  const data = new Map();
  const written = [];
  // `full`: writes are refused. `off`: the page is not allowed to reach the storage at all.
  const state = { full: false, off: false };
  const methods = {
    getItem: (key) => (data.has(String(key)) ? data.get(String(key)) : null),
    setItem: (key, value) => {
      // What a browser does when the storage is full or switched off for the page.
      if (state.full) throw Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
      written.push(`${key}=${value}`);
      data.set(String(key), String(value));
    },
    removeItem: (key) => { data.delete(String(key)); },
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
  };
  const storage = new Proxy(methods, {
    get: (target, name) => (name === 'length' ? data.size : name in target ? target[name] : typeof name === 'string' ? methods.getItem(name) ?? undefined : undefined),
    set: (target, name, value) => { methods.setItem(name, value); return true; },
    deleteProperty: (target, name) => { methods.removeItem(name); return true; },
    has: (target, name) => name in target || data.has(name),
    ownKeys: () => [...data.keys()],
    getOwnPropertyDescriptor: (target, name) => (data.has(name) ? { value: data.get(name), writable: true, enumerable: true, configurable: true } : undefined),
  });
  const working = () => { state.full = false; state.off = false; };
  return { storage, written, state, working, reset: () => { data.clear(); written.length = 0; working(); } };
}
const local = fakeStorage();
const session = fakeStorage();
// A browser that blocks site data throws as soon as the page asks for the storage object.
for (const [name, fake] of [['localStorage', local], ['sessionStorage', session]]) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    get() {
      if (fake.state.off) throw Object.assign(new Error(`Failed to read the '${name}' property from 'Window': Access is denied for this document.`), { name: 'SecurityError' });
      return fake.storage;
    },
  });
}
const cookies = [];
globalThis.document = { get cookie() { return cookies.join('; '); }, set cookie(value) { cookies.push(String(value)); } };
// In a browser the same things are reached through `window` too.
globalThis.window = globalThis;
// The other places a page can keep things. Nothing in this module has a reason to go there.
const elsewhere = [];
for (const name of ['indexedDB', 'caches']) {
  globalThis[name] = new Proxy({}, {
    get: (target, property) => {
      elsewhere.push(`${name}.${String(property)}`);
      return () => { throw new Error(`${name} is not available in this test`); };
    },
  });
}

const web = await repo('services/tokenStorage.web.ts');
const native = await repo('services/tokenStorage.ts');

const CODE = 'serve-token-0123456789abcdef';
const pairing = { baseUrl: 'https://192.168.1.20:7878', code: CODE, token: 'access-token-1', expiresAt: 1_900_000_000_000 };
const otherPairing = { baseUrl: 'https://192.168.1.31:7878', code: 'serve-token-of-the-other-one', token: 'access-token-9', expiresAt: 1_900_000_000_000 };
const task = { taskId: 't1', prompt: 'p', sessionId: null, cursor: 3 };

beforeEach(async () => {
  local.working();
  session.working();
  await web.removePairing();
  await native.removePairing();
  local.reset();
  session.reset();
  cookies.length = 0;
  elsewhere.length = 0;
});

/** A phone takes no pairing with a token: the computer has to give it a new pairing code. */
const assertRefusesPairing = () => assert.rejects(native.savePairing(pairing), /new pairing code/);
/** Puts a pairing in the module under test. The phone refuses it and keeps nothing of it. */
const givePairing = (storage) => (storage === native ? assertRefusesPairing() : storage.savePairing(pairing));

/** What a page finds after a reload: the same browser storage, nothing in memory. */
const reloaded = () => restart()('services/tokenStorage.web.ts');
/** Another tab of the same browser: its own memory, the same localStorage. */
const anotherTab = reloaded;
/** The same after the browser was closed: sessionStorage is gone as well. */
const reopened = () => {
  session.reset();
  return reloaded();
};
/** Everything the browser holds for the page right now: the names things are kept under, and the things. */
const entries = (storage) => Object.entries({ ...storage }).flat();
const stored = () => [...entries(local.storage), ...entries(session.storage), ...cookies].join('\n');
/** Everything the page ever wrote, also what it took back since. */
const everWritten = () => [...local.written, ...session.written, ...cookies].join('\n');
/** Whether `text` holds `secret` as it is or in one of the usual encodings. */
function holds(text, secret) {
  const buffer = Buffer.from(secret, 'utf8');
  const spellings = [
    secret,
    encodeURIComponent(secret),
    buffer.toString('base64'),
    buffer.toString('base64').replace(/=+$/, ''),
    buffer.toString('base64url'),
    buffer.toString('hex'),
    buffer.toString('hex').toUpperCase(),
    [...buffer].join(','),
    [...secret].reverse().join(''),
  ];
  return spellings.some((spelling) => text.includes(spelling));
}
const SECRETS = [CODE, 'access-token-1', 'access-token-2'];
function assertNoSecretIn(text, where) {
  for (const secret of SECRETS) assert.ok(!holds(text, secret), `${secret === CODE ? 'the pairing code' : 'an access token'} is ${where}`);
}

for (const [name, storage] of [['browser', web], ['native', native]]) {
  test(`the ${name} module keeps the chat session, the hand-off and the selected computer`, async () => {
    await givePairing(storage);
    await storage.saveChatSessionId('chat-1');
    await storage.savePendingTask(task);
    await storage.saveSelectedComputer('lan');
    assert.equal(await storage.getChatSessionId(), 'chat-1');
    assert.deepEqual(await storage.getPendingTask(), task);
    assert.equal(await storage.getSelectedComputer(), 'lan');
    await storage.saveChatSessionId(null);
    await storage.savePendingTask(null);
    await storage.saveSelectedComputer(null);
    assert.equal(await storage.getChatSessionId(), null);
    assert.equal(await storage.getPendingTask(), null);
    assert.equal(await storage.getSelectedComputer(), null);
  });

  const keeps = storage === native
    ? 'refuses a pairing with a token and erases one an earlier version kept'
    : 'gives back the pairing it was given until it is removed';
  test(`the ${name} module ${keeps}`, async () => {
    await givePairing(storage);
    if (storage === native) {
      assert.equal(await storage.getPairing(), null);
      await SecureStore.setItemAsync('yu_pairing', JSON.stringify(pairing));
      assert.equal(await storage.getPairing(), null, 'the phone signed in with a token it had kept');
      assert.ok(!SecureStore.dump().includes(CODE), 'the pairing code is still in the keychain');
    } else {
      assert.deepEqual(await storage.getPairing(), pairing);
    }
    await storage.removePairing();
    assert.equal(await storage.getPairing(), null);
  });

  test(`removing the pairing from the ${name} module ends the chat session and the hand-off`, async () => {
    await givePairing(storage);
    await storage.saveChatSessionId('chat-1');
    await storage.savePendingTask(task);
    await storage.removePairing();
    assert.equal(await storage.getChatSessionId(), null);
    assert.equal(await storage.getPendingTask(), null);
    // They are gone, not only out of sight.
    await givePairing(storage);
    assert.equal(await storage.getChatSessionId(), null);
    assert.equal(await storage.getPendingTask(), null);
  });
}

test('the browser module finds the selected computer an earlier version stored', async () => {
  localStorage.setItem('yu_selected_computer', 'lan');
  const page = await reloaded();
  assert.equal(await page.getSelectedComputer(), 'lan');
});

finding('F-9', 'the browser build never writes the pairing code or the token to browser storage', async () => {
  await web.savePairing(pairing);
  // The page that paired keeps working until it is closed or reloaded.
  assert.deepEqual(await web.getPairing(), pairing);
  // What the page does keep in the browser is kept without them too, also in the names it is kept under.
  await web.saveSelectedComputer('lan');
  await web.saveChatSessionId('chat-1');
  await web.savePendingTask(task);
  const renewed = { ...pairing, token: 'access-token-2' };
  await web.savePairing(renewed);
  assert.deepEqual(await web.getPairing(), renewed);
  await web.saveChatSessionId('chat-2');
  await web.savePendingTask({ ...task, cursor: 4 });
  assert.ok(local.written.length >= 4, 'the chat was not written to localStorage');
  assertNoSecretIn(everWritten(), 'written to localStorage, sessionStorage or a cookie');
  assert.deepEqual(elsewhere, [], 'the page reached for another kind of browser storage');
  await web.removePairing();
  assert.equal(await web.getPairing(), null);
  assertNoSecretIn(everWritten(), 'written to localStorage, sessionStorage or a cookie');
  assert.ok(!everWritten().includes(String(pairing.expiresAt)), 'the expiry of the token is written to browser storage');
});

finding('F-9', 'a reloaded page has no pairing', async () => {
  await chatWith(web, pairing);
  const page = await reloaded();
  assert.equal(await page.getPairing(), null, 'a pairing came back after a reload');
  assert.equal(await page.getPairing(), null);
  assert.equal(await (await reopened()).getPairing(), null, 'a pairing came back after the browser was closed');
  assertNoSecretIn(stored(), 'in browser storage');
});

finding('F-9', 'a pairing that an earlier version left in localStorage is taken out of it', async () => {
  // Earlier versions kept the whole pairing, code included, under this key.
  const legacy = { ...pairing, token: 'access-token-1', expiresAt: Date.now() - 1000 };
  seedOld(legacy);
  const page = await reloaded();
  // The page that finds it does not sign in with it...
  assert.equal(await page.getPairing(), null);
  assert.equal(await page.getPairing(), null);
  // ...and nothing of it is left in the browser's storage, so the user has to pair.
  assertNoSecretIn(stored(), 'still in browser storage');
  assertNoSecretIn(session.written.join('\n') + cookies.join('\n'), 'written to sessionStorage or a cookie');
  assert.equal(await (await reloaded()).getPairing(), null);
  // Pairing again with that computer finds its chat.
  await page.savePairing(legacy);
  assert.equal(await page.getChatSessionId(), 'chat-1');
  await page.removePairing();
  assert.equal(await page.getPairing(), null);

  // Removing the pairing clears an old record too, also when it was never read.
  seedOld(legacy);
  await (await reloaded()).removePairing();
  assertNoSecretIn(stored(), 'left in browser storage by removePairing');

  // So does pairing anew.
  seedOld(legacy);
  const fresh = await reloaded();
  await fresh.savePairing(otherPairing);
  assert.deepEqual(await fresh.getPairing(), otherPairing);
  assertNoSecretIn(stored(), 'left in browser storage after pairing anew');
});

finding('F-9', 'an old record that cannot be used is removed and not taken over', async () => {
  const unusable = [
    ['is not JSON', '{oops'],
    ['is not a record', '"a string"'],
    ['is null', 'null'],
    ['is a list', '[]'],
    ['has no address', JSON.stringify({ code: CODE, token: null, expiresAt: null })],
    ['has an address that is not a URL', JSON.stringify({ ...pairing, baseUrl: 'garbage' })],
    ['has a code that is not text', JSON.stringify({ ...pairing, code: 42 })],
    ['has no code', JSON.stringify({ baseUrl: pairing.baseUrl, token: 'access-token-1', expiresAt: 1 })],
    ['has a token that is not text', JSON.stringify({ ...pairing, token: 42 })],
    ['has an expiry that is not a number', JSON.stringify({ ...pairing, expiresAt: 'tomorrow' })],
  ];
  for (const [what, value] of unusable) {
    seedOld();
    localStorage.setItem('yu_pairing', value);
    const page = await reloaded();
    assert.equal(await page.getPairing(), null, `an old record that ${what} was taken over`);
    assert.equal(localStorage.getItem('yu_pairing'), null, `an old record that ${what} was left in localStorage`);
    // The chat stored next to it has no computer it could go to, whatever address the record names.
    assertOldKeysGone(`next to an old record that ${what}`);
    await page.savePairing(pairing);
    await assertChatKept(page, false, `the chat next to an old record that ${what} was handed to a computer`);
  }
});

// The chat session and the hand-off belong to the computer they were made with. They outlive
// the pairing now (a reload ends it), so pairing is where they have to be told apart.
/** What an earlier version left in localStorage: one pairing, and one chat that went with it. */
function seedOld(record = pairing) {
  localStorage.setItem('yu_pairing', JSON.stringify(record));
  localStorage.setItem('yu_chat_session', 'chat-1');
  localStorage.setItem('yu_pending_task', JSON.stringify(task));
}
function assertOldKeysGone(where) {
  for (const key of ['yu_chat_session', 'yu_pending_task']) {
    assert.equal(localStorage.getItem(key), null, `${key} is still in localStorage ${where}`);
  }
}
async function chatWith(page, paired) {
  await page.savePairing(paired);
  await page.saveChatSessionId('chat-1');
  await page.savePendingTask(task);
}
async function assertChatKept(page, kept, why) {
  assert.equal(await page.getChatSessionId(), kept ? 'chat-1' : null, why);
  assert.deepEqual(await page.getPendingTask(), kept ? task : null, why);
}

for (const [when, next] of [['on the same page', async () => web], ['after a reload', reloaded], ['after the browser was closed', reopened]]) {
  finding('F-9', `pairing with another computer ${when} starts without the first one's chat`, async () => {
    await chatWith(web, pairing);
    const page = await next();
    await page.savePairing(otherPairing);
    await assertChatKept(page, false, 'the chat of the first computer is used with the second');
  });

  finding('F-9', `pairing with the same computer again ${when} keeps its chat`, async () => {
    await chatWith(web, pairing);
    const page = await next();
    await page.savePairing({ ...pairing, token: 'access-token-2' });
    await assertChatKept(page, true, 'the chat with the computer was dropped');
  });
}

finding('F-9', 'going back and forth between two computers never mixes their chats', async () => {
  await chatWith(web, pairing);
  await web.savePairing(otherPairing);
  await assertChatKept(web, false, 'the chat of the first computer is used with the second');
  await web.saveChatSessionId('chat-of-the-second');
  // Each computer's chat waits for it; it ends when the user disconnects, not when they look elsewhere.
  await web.savePairing(pairing);
  await assertChatKept(web, true, 'the chat with the first computer was lost or replaced');
  await web.saveChatSessionId('chat-of-the-first');
  const page = await reloaded();
  await page.savePairing(otherPairing);
  assert.notEqual(await page.getChatSessionId(), 'chat-of-the-first', 'the chat of the first computer is used with the second');
  await page.savePairing(pairing);
  assert.equal(await page.getChatSessionId(), 'chat-of-the-first', 'the chat with the first computer was lost');
});

finding('F-9', 'a page that is not paired has no chat and keeps none', async () => {
  await chatWith(web, pairing);
  const page = await reloaded();
  assert.equal(await page.getChatSessionId(), null, 'a page without a pairing was given a chat session');
  assert.equal(await page.getPendingTask(), null, 'a page without a pairing was given a hand-off');
  // Whatever it is told to keep cannot be told apart later, so it is not kept and not handed to a computer.
  const before = local.written.length + session.written.length;
  await page.saveChatSessionId('chat-of-nobody');
  await page.savePendingTask({ ...task, taskId: 'task-of-nobody' });
  assert.equal(local.written.length + session.written.length, before, 'a page without a pairing wrote to browser storage');
  await page.savePairing(otherPairing);
  await assertChatKept(page, false, 'what an unpaired page stored was handed to a computer');
  // The chat of the first computer is untouched by all this.
  await assertChatKept(web, true, 'an unpaired page changed the chat of a computer');
});

// Two tabs of one browser share localStorage and nothing else. Each is paired with
// the computer its user typed in; what one does must not reach the other's computer.
const otherTask = { taskId: 't9', prompt: 'q', sessionId: 'chat-9', cursor: 0 };
async function twoTabs() {
  const tabA = await anotherTab();
  const tabB = await anotherTab();
  await chatWith(tabA, pairing);
  await tabB.savePairing(otherPairing);
  await tabB.saveChatSessionId('chat-9');
  await tabB.savePendingTask(otherTask);
  return [tabA, tabB];
}
async function assertOwnChat(tabA, tabB, why) {
  await assertChatKept(tabA, true, why);
  assert.equal(await tabB.getChatSessionId(), 'chat-9', why);
  assert.deepEqual(await tabB.getPendingTask(), otherTask, why);
}

finding('F-9', 'two tabs paired with different computers each keep their own chat', async () => {
  const [tabA, tabB] = await twoTabs();
  await assertOwnChat(tabA, tabB, 'a tab was given the chat of the other tab\'s computer');
});

finding('F-9', 'a tab that renews its token leaves the chat of the other tab alone', async () => {
  const [tabA, tabB] = await twoTabs();
  await tabB.savePairing({ ...otherPairing, token: 'access-token-8' });
  await assertOwnChat(tabA, tabB, 'renewing the token in one tab changed the chat in the other');
  await tabA.savePairing({ ...pairing, token: 'access-token-2' });
  await assertOwnChat(tabA, tabB, 'renewing the token in one tab changed the chat in the other');
});

finding('F-9', 'a tab that disconnects leaves the chat of the other tab alone', async () => {
  const [tabA, tabB] = await twoTabs();
  await tabB.removePairing();
  await assertChatKept(tabA, true, 'disconnecting one tab ended the chat in the other');
  await tabB.savePairing(otherPairing);
  assert.equal(await tabB.getChatSessionId(), null, 'the chat survived disconnecting');
  assert.equal(await tabB.getPendingTask(), null, 'the hand-off survived disconnecting');
});

finding('F-9', 'a tab that moves on to another computer leaves the chat of the tab that stays', async () => {
  const tabA = await anotherTab();
  const tabB = await anotherTab();
  await tabA.savePairing(pairing);
  await chatWith(tabB, pairing);
  await tabA.savePairing(otherPairing);
  await assertChatKept(tabB, true, 'pairing one tab with another computer ended the chat in the tab that stayed');
});

test('two tabs paired with the same computer share its chat', async () => {
  const tabA = await anotherTab();
  const tabB = await anotherTab();
  await chatWith(tabA, pairing);
  await tabB.savePairing({ ...pairing, token: 'access-token-2' });
  await assertChatKept(tabB, true, 'the second tab does not see the chat with its computer');
});

// A browser can refuse to store anything (the storage is full) or refuse the page its storage
// altogether (site data is blocked). Pairing needs neither, and a page that paired has to work.
// What it cannot write down it keeps for as long as it is open.
const broken = [
  ['refuses writes', () => { local.state.full = true; session.state.full = true; }],
  ['cannot be reached at all', () => { local.state.off = true; session.state.off = true; }],
];
for (const [how, breakStorage] of broken) {
  finding('F-9', `a browser storage that ${how} does not stop the user from pairing`, async () => {
    breakStorage();
    const page = await reloaded();
    assert.equal(await page.getPairing(), null);
    assert.equal(await page.getSelectedComputer(), null);
    // What the app does when the user pairs.
    await page.savePairing(pairing);
    await page.saveSelectedComputer('lan');
    assert.deepEqual(await page.getPairing(), pairing);
    assert.equal(await page.getSelectedComputer(), 'lan', 'the page forgot which computer is selected');
    await page.savePairing({ ...pairing, token: 'access-token-2' });
    assert.equal((await page.getPairing()).token, 'access-token-2');
    await page.saveSelectedComputer(null);
    assert.equal(await page.getSelectedComputer(), null);
    await page.removePairing();
    assert.equal(await page.getPairing(), null);
  });

  finding('F-9', `a page keeps its chat while it is open when the browser storage ${how}`, async () => {
    breakStorage();
    const page = await reloaded();
    await chatWith(page, pairing);
    await assertChatKept(page, true, 'the page lost the chat it could not write down');
    await page.saveChatSessionId(null);
    await page.savePendingTask(null);
    await assertChatKept(page, false, 'the page kept a chat it was told to end');
    // Kept in the page or in the browser, a chat belongs to its computer.
    await chatWith(page, pairing);
    await page.savePairing(otherPairing);
    await assertChatKept(page, false, 'the chat of the first computer is used with the second');
    // And it ends when the user disconnects.
    await chatWith(page, pairing);
    await page.removePairing();
    await assertChatKept(page, false, 'a page without a pairing was given a chat');
    await page.savePairing(pairing);
    await assertChatKept(page, false, 'the chat survived disconnecting');
    assertNoSecretIn(everWritten(), 'written to localStorage, sessionStorage or a cookie');
  });

  finding('F-9', `disconnecting works when the browser storage ${how}`, async () => {
    await chatWith(web, pairing);
    breakStorage();
    await web.removePairing();
    assert.equal(await web.getPairing(), null, 'the pairing is still in the page after disconnecting');
    await assertChatKept(web, false, 'a page without a pairing was given a chat');
  });
}

finding('F-9', 'a browser storage that refuses writes does not keep the pairing an earlier version left', async () => {
  seedOld();
  local.state.full = true;
  const page = await reloaded();
  assert.equal(await page.getPairing(), null);
  assert.equal(await page.getPairing(), null);
  assert.equal(localStorage.getItem('yu_pairing'), null, 'the old record was left in localStorage');
  // The old chat could not be moved to its computer. It is dropped, not left where it was.
  assertOldKeysGone('after the old pairing was taken over');
  await page.savePairing(pairing);
  await assertChatKept(page, false, 'the dropped chat came back');
});

// Two addresses that differ anywhere are two computers.
const sameHost = [
  ['on another port', pairing.baseUrl.replace(':7878', ':7879')],
  ['without https', pairing.baseUrl.replace('https:', 'http:')],
  ['under another path', `${pairing.baseUrl}/yu`],
];
for (const [where, baseUrl] of sameHost) {
  finding('F-9', `a computer at the same host ${where} is another computer`, async () => {
    await chatWith(web, pairing);
    await web.savePairing({ ...otherPairing, baseUrl });
    await assertChatKept(web, false, `the chat was kept for a computer ${where}`);
    await web.saveChatSessionId('chat-of-the-second');
    await web.savePairing(pairing);
    await assertChatKept(web, true, `the chat was replaced by that of a computer ${where}`);
  });
}

finding('F-9', 'the chat of a pairing taken over from an earlier version stays with its computer', async () => {
  seedOld();
  const page = await reloaded();
  assert.equal(await page.getPairing(), null);
  // It is kept under its computer now, and no longer where every page finds it.
  assertOldKeysGone('after the old pairing was taken over');
  await page.savePairing(pairing);
  await assertChatKept(page, true, 'taking over the old pairing dropped its chat');
  await page.savePairing({ ...pairing, token: 'access-token-2' });
  await assertChatKept(page, true, 'renewing the token dropped the chat');
  const later = await reopened();
  await later.savePairing(otherPairing);
  await assertChatKept(later, false, 'the chat of the first computer is used with the second');
  await later.savePairing(pairing);
  await assertChatKept(later, true, 'the old chat was not kept for its computer');
});

finding('F-9', 'a chat an earlier version left behind without its pairing is not handed to a computer', async () => {
  // Whose it was cannot be told any more.
  const seedChat = () => { seedOld(); localStorage.removeItem('yu_pairing'); };
  seedChat();
  await assertChatKept(await reloaded(), false, 'a page without a pairing was given a chat of unknown origin');
  const page = await reloaded();
  assert.equal(await page.getPairing(), null);
  assertOldKeysGone('after the page looked for a pairing');
  await assertChatKept(page, false, 'a page without a pairing was given a chat of unknown origin');
  await page.savePairing(otherPairing);
  await assertChatKept(page, false, 'a chat of unknown origin is used with this computer');
  await page.removePairing();
  await page.savePairing(pairing);
  await assertChatKept(page, false, 'a chat of unknown origin is used with this computer');

  // Pairing and disconnecting clear it away as well, on a page that never looked.
  seedChat();
  const pairs = await reloaded();
  await pairs.savePairing(otherPairing);
  assertOldKeysGone('after pairing');
  await assertChatKept(pairs, false, 'a chat of unknown origin is used with this computer');
  seedChat();
  await (await reloaded()).removePairing();
  assertOldKeysGone('after disconnecting');
});

finding('F-9', 'pairing anew over an old record keeps the old chat for the old computer only', async () => {
  seedOld();
  const page = await reloaded();
  // The user pairs with another computer before the old record was ever read.
  await page.savePairing(otherPairing);
  await assertChatKept(page, false, 'the chat of the old computer is used with the new one');
  assertOldKeysGone('after pairing anew');
  await page.savePairing(pairing);
  await assertChatKept(page, true, 'the old chat was not kept for the old computer');
});

finding('F-9', 'disconnecting on a page that never read the old record ends the chat of the old computer', async () => {
  seedOld();
  await (await reloaded()).removePairing();
  assertOldKeysGone('after disconnecting');
  const page = await reloaded();
  await page.savePairing(pairing);
  await assertChatKept(page, false, 'the old chat survived disconnecting');

  // Also the chat this version already keeps for that computer.
  await chatWith(page, pairing);
  localStorage.setItem('yu_pairing', JSON.stringify(pairing));
  await (await reloaded()).removePairing();
  const later = await reloaded();
  await later.savePairing(pairing);
  await assertChatKept(later, false, 'the chat with the computer of the old record survived disconnecting');
});

// An old page and a new one can be open side by side, so a computer can have a chat in the
// new place already when an old record for it turns up. The newer one stays as it is; the old
// session and the old hand-off go together, and here they go.
for (const [has, saveNewer, assertNewer] of [
  ['a session', (page) => page.saveChatSessionId('chat-new'), async (page) => {
    assert.equal(await page.getChatSessionId(), 'chat-new', 'the newer chat was replaced by the old one');
    assert.equal(await page.getPendingTask(), null, 'the hand-off of the old chat was joined to the newer chat');
  }],
  ['a hand-off', (page) => page.savePendingTask(otherTask), async (page) => {
    assert.deepEqual(await page.getPendingTask(), otherTask, 'the newer hand-off was replaced by the old one');
    assert.equal(await page.getChatSessionId(), null, 'the session of the old chat was joined to the newer hand-off');
  }],
]) {
  finding('F-9', `an old chat is not mixed into a newer one that has ${has}`, async () => {
    await web.savePairing(pairing);
    await saveNewer(web);
    seedOld();
    const page = await reloaded();
    assert.equal(await page.getPairing(), null);
    await page.savePairing(pairing);
    await assertNewer(page);
    assertOldKeysGone('after the old pairing was taken over');
  });
}

finding('F-28', 'the browser has nothing to do for the calls that are about one computer', async () => {
  await chatWith(web, pairing);
  await web.saveSelectedComputer('lan');
  const before = JSON.stringify({ ...local.storage });
  assert.equal(await web.removeComputerState('dev-1'), undefined);
  assert.equal(web.setComputerScope('dev-1'), undefined);
  assert.equal(web.setComputerScope(null), undefined);
  assert.equal(JSON.stringify({ ...local.storage }), before, 'the stored values changed');
  assert.deepEqual(await web.getPairing(), pairing);
  await assertChatKept(web, true);
});

finding('F-28', 'the browser module and the native module export the same names', async () => {
  assert.deepEqual(Object.keys(web).sort(), Object.keys(native).sort());
  for (const name of Object.keys(native)) assert.equal(typeof web[name], typeof native[name], name);
});

finding('F-28', 'each of the two modules can stand in for the other as far as the type checker is concerned', async () => {
  // Everything either module exports, types included, must be exported by the other one
  // and be usable in its place. Checked with the compiler, under the project's own settings.
  const files = ['tokenStorage.ts', 'tokenStorage.web.ts'].map((name) => path.join(REPO, 'services', name).replace(/\\/g, '/'));
  const found = ts.readConfigFile(path.join(REPO, 'tsconfig.json'), ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(found.config, ts.sys, REPO);
  const program = ts.createProgram(files, { ...parsed.options, noEmit: true });
  const checker = program.getTypeChecker();
  const sources = files.map((file) => program.getSourceFile(file));
  const problems = ts.getPreEmitDiagnostics(program)
    .filter((d) => sources.includes(d.file))
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));

  const exportsOf = (source) => new Map(checker.getExportsOfModule(checker.getSymbolAtLocation(source))
    .map((symbol) => [symbol.getName(), symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol]));
  const [native, web] = sources.map(exportsOf);
  const sides = [
    ['value', ts.SymbolFlags.Value, (symbol) => checker.getTypeOfSymbol(symbol)],
    ['type', ts.SymbolFlags.Type, (symbol) => checker.getDeclaredTypeOfSymbol(symbol)],
  ];
  for (const name of [...new Set([...native.keys(), ...web.keys()])].sort()) {
    const a = native.get(name);
    const b = web.get(name);
    if (!a || !b) {
      problems.push(`${name}: exported by the ${a ? 'native' : 'browser'} module only`);
      continue;
    }
    for (const [side, flag, typeOf] of sides) {
      const inNative = (a.flags & flag) !== 0;
      const inWeb = (b.flags & flag) !== 0;
      if (inNative !== inWeb) problems.push(`${name}: a ${side} in the ${inNative ? 'native' : 'browser'} module only`);
      if (!inNative || !inWeb) continue;
      if (!checker.isTypeAssignableTo(typeOf(b), typeOf(a))) problems.push(`${name}: the browser module's ${side} cannot stand in for the native one`);
      if (!checker.isTypeAssignableTo(typeOf(a), typeOf(b))) problems.push(`${name}: the native module's ${side} cannot stand in for the browser one`);
    }
  }
  assert.deepEqual(problems, []);
});
