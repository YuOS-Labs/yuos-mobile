// F-13: a token refresh that finishes after the pairing it belongs to is gone.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { finding, repo, sleep } from './support/harness.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

const CODE = 'serve-token-0123456789abcdef';
let delay = 0;
let issued = 0;
const log = [];
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  log.push({ method: req.method, path: req.url, auth: req.headers.authorization });
  if (req.url === '/api/auth/token') {
    await sleep(delay);
    return res.end(JSON.stringify({ access_token: `access-${++issued}`, expires_at: Math.floor(Date.now() / 1000) + 3600 }));
  }
  res.end(JSON.stringify({ hostname: 'pc' }));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;
after(() => { server.closeAllConnections(); server.close(); });

const api = await repo('services/api.ts');
const storage = await repo('services/tokenStorage.ts');
const expired = () => ({ baseUrl, code: CODE, token: 'access-old', expiresAt: Date.now() - 1 });

beforeEach(() => {
  keychain.reset();
  api.setPairing(null);
  delay = 0;
  log.length = 0;
});

test('an expired token is refreshed and the new one is kept', async () => {
  api.setPairing(expired());
  await storage.savePairing(expired());
  await api.request('/api/meta');
  assert.match(api.getPairingState().token, /^access-\d+$/);
  assert.notEqual(api.getPairingState().token, 'access-old');
  assert.equal((await storage.getPairing()).token, api.getPairingState().token);
  assert.equal(log.at(-1).auth, `Bearer ${api.getPairingState().token}`);
});

finding('F-13', 'a refresh that ends after the user disconnected does not bring the pairing back', async () => {
  api.setPairing(expired());
  await storage.savePairing(expired());
  delay = 300;
  const inFlight = api.request('/api/meta').catch((error) => error);
  await sleep(50);
  // What stores/authStore.ts does when the user disconnects from a LAN computer.
  api.setPairing(null);
  await storage.removePairing();
  await inFlight;
  await sleep(50);
  assert.equal(api.getPairingState(), null, 'the pairing is back in memory');
  assert.equal(keychain.store.has('yu_pairing'), false, 'the pairing (with its code) is back in the keychain');
});

finding('F-13', 'a refresh that ends after the user paired with another computer does not replace the new pairing', async () => {
  api.setPairing(expired());
  await storage.savePairing(expired());
  delay = 300;
  const inFlight = api.request('/api/meta').catch((error) => error);
  await sleep(50);
  const other = { baseUrl: 'https://other-pc.example.test:7878', code: 'another-code', token: 'other-token', expiresAt: Date.now() + 3_600_000 };
  api.setPairing(other);
  await storage.savePairing(other);
  await inFlight;
  await sleep(50);
  assert.deepEqual(api.getPairingState(), other);
  assert.deepEqual(await storage.getPairing(), other);
});
