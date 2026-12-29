// F-13: a token refresh that finishes after the pairing it belongs to is gone. Only the browser build
// pairs with an address and a code and refreshes a token.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { finding, repo, sleep, until } from './support/harness.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { browserBuild } from './support/approval-pairing.mjs';

browserBuild();
const site = new Map();   // localStorage
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key) => site.get(key) ?? null,
  setItem: (key, value) => { site.set(key, String(value)); },
  removeItem: (key) => { site.delete(key); },
} });
/** Everything the browser and the phone have stored, to search for a value that must not be there. */
const dump = () => `${keychain.dump()}\n${[...site].join('\n')}`;

const CODE = 'serve-token-0123456789abcdef';
let hold = null;         // while set, the token endpoint waits for it
let issued = 0;
const log = [];
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  log.push({ method: req.method, path: req.url, auth: req.headers.authorization });
  if (req.url === '/api/auth/token') {
    const token = `access-${++issued}`;
    await hold;
    return res.end(JSON.stringify({ access_token: token, expires_at: Math.floor(Date.now() / 1000) + 3600 }));
  }
  res.end(JSON.stringify({ hostname: 'pc' }));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;
after(() => { server.closeAllConnections(); server.close(); });

const api = await repo('services/api.ts');
const storage = await repo('services/tokenStorage.ts');
const expired = () => ({ baseUrl, code: CODE, token: 'access-old', expiresAt: Date.now() - 1 });
const tokenRequests = () => log.filter((entry) => entry.path === '/api/auth/token');

beforeEach(async () => {
  await storage.removePairing();
  keychain.reset();
  site.clear();
  api.setPairing(null);
  hold = null;
  log.length = 0;
});

/**
 * Starts a request with an expired token and stops the refresh half-way: the
 * computer has the token request and has not answered. `change()` runs then;
 * afterwards the answer is let through and the request ends.
 */
async function duringRefresh(change) {
  api.setPairing(expired());
  await storage.savePairing(expired());
  let release;
  hold = new Promise((resolve) => { release = resolve; });
  const inFlight = api.request('/api/meta').catch((error) => error);
  await until(() => tokenRequests().length === 1);
  assert.equal(tokenRequests()[0].auth, `Bootstrap ${CODE}`);
  await change();
  release();
  await inFlight;
  await sleep(50);   // anything the refresh still writes after the request ended
}

test('an expired token is refreshed and the new one is kept', async () => {
  api.setPairing(expired());
  await storage.savePairing(expired());
  await api.request('/api/meta');
  assert.match(api.getPairingState().token, /^access-\d+$/);
  assert.equal((await storage.getPairing()).token, api.getPairingState().token);
  assert.equal(log.at(-1).auth, `Bearer ${api.getPairingState().token}`);
});

finding('F-13', 'a refresh that ends after the user disconnected does not bring the pairing back', async () => {
  await duringRefresh(async () => {
    // What stores/authStore.ts does when the user disconnects from a LAN computer.
    api.setPairing(null);
    await storage.removePairing();
  });
  assert.equal(api.getPairingState(), null, 'the pairing is back in memory');
  assert.equal(await storage.getPairing(), null, 'the pairing is back in storage');
  assert.ok(!dump().includes(CODE), 'the pairing code is in storage');
});

// stores/authStore.ts, pair(): the new pairing takes the place of the old one directly.
const pairAgain = async (other) => {
  api.setPairing(other);
  await storage.savePairing(other);
};
// The same after the user disconnected first.
const disconnectAndPair = async (other) => {
  api.setPairing(null);
  await storage.removePairing();
  await pairAgain(other);
};
for (const [what, other] of [
  ['another computer', { baseUrl: 'https://other-pc.example.test:7878', code: 'another-code', token: 'other-token', expiresAt: Date.now() + 3_600_000 }],
  ['the same computer with a new code', { baseUrl, code: 'new-code-after-reset', token: 'token-for-new-code', expiresAt: Date.now() + 3_600_000 }],
]) {
  for (const [how, change] of [['', pairAgain], [', having disconnected first', disconnectAndPair]]) {
    finding('F-13', `a refresh that ends after the user paired again with ${what}${how} does not replace the new pairing`, async () => {
      await duringRefresh(() => change(other));
      assert.deepEqual(api.getPairingState(), other);
      assert.deepEqual(await storage.getPairing(), other);
    });
  }
}

test('a refresh that ends after the user paired again with the same computer and code leaves that pairing usable', async () => {
  // Address and code are what the refresh was started for, so its token may be kept or dropped.
  const again = { baseUrl, code: CODE, token: 'token-from-the-new-pairing', expiresAt: Date.now() + 3_600_000 };
  await duringRefresh(() => pairAgain(again));
  for (const pairing of [api.getPairingState(), await storage.getPairing()]) {
    assert.equal(pairing.baseUrl, baseUrl);
    assert.equal(pairing.code, CODE);
    assert.match(pairing.token, /^(token-from-the-new-pairing|access-\d+)$/);
  }
  assert.deepEqual(await storage.getPairing(), api.getPairingState());
});
