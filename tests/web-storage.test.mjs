// F-9 and F-28: the browser build's storage module (services/tokenStorage.web.ts).
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, repo } from './support/harness.mjs';

const fakeStorage = () => {
  const data = new Map();
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
    get length() { return data.size; },
  };
};
globalThis.localStorage = fakeStorage();
globalThis.sessionStorage = fakeStorage();
const web = await repo('services/tokenStorage.web.ts');
const native = await repo('services/tokenStorage.ts');
const everything = (storage) => [...storage.data.entries()].flat().join('\n');

const CODE = 'serve-token-0123456789abcdef';
const pairing = { baseUrl: 'https://192.168.1.20:7878', code: CODE, token: 'access-token-1', expiresAt: 1_900_000_000_000 };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

test('the browser build keeps the chat session and the selected computer', async () => {
  await web.saveChatSessionId('chat-1');
  await web.saveSelectedComputer('lan');
  assert.equal(await web.getChatSessionId(), 'chat-1');
  assert.equal(await web.getSelectedComputer(), 'lan');
});

finding('F-9', 'the browser build does not write the pairing code to localStorage or sessionStorage', async () => {
  await web.savePairing(pairing);
  assert.ok(!everything(localStorage).includes(CODE), 'the pairing code is in localStorage');
  assert.ok(!everything(sessionStorage).includes(CODE), 'the pairing code is in sessionStorage');
  assert.ok(!everything(localStorage).includes(pairing.token), 'the access token is in localStorage');
  // The page that paired keeps working until it is closed or reloaded.
  assert.deepEqual(await web.getPairing(), pairing);
  await web.removePairing();
  assert.equal(await web.getPairing(), null);
  assert.ok(!everything(sessionStorage).includes(pairing.token), 'the access token is left in sessionStorage');
});

finding('F-28', 'the browser module exports everything the native module exports', async () => {
  const missing = Object.keys(native).filter((name) => typeof web[name] !== typeof native[name]);
  assert.deepEqual(missing, []);
});
