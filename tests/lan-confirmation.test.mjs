// F-1: pairing over the local network must not send the pairing code in the clear without the
// user's consent. Only the browser build pairs with an address and a code, and it keeps the pairing
// in the page. `stores/authStore.ts`, `pair(address, code, options)`, is what both a typed
// address and a scanned code go through. `{ allowInsecureHttp: true }` says that the user has just
// confirmed this address for this attempt; nothing may remember it. No request leaves this process:
// `fetch` is replaced, and addresses and codes are made up.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, restart } from './support/harness.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { browserBuild } from './support/approval-pairing.mjs';

browserBuild();
const site = new Map();   // localStorage, which outlives a reload of the page
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key) => site.get(key) ?? null,
  setItem: (key, value) => { site.set(key, String(value)); },
  removeItem: (key) => { site.delete(key); },
} });

const CODE = 'made-up-code-0123456789';
const WRONG_CODE = 'made-up-wrong-code';
const CONFIRMED = { allowInsecureHttp: true };
const HTTPS = 'https://old-pc.example.test:7878';
const HTTP = 'http://192.0.2.10:7878';
const OTHER_HTTP = 'http://192.0.2.11:7878';

// ── The network ──────────────────────────────────────────────────────────────
const requests = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  // Not `new Request()`: Node's refuses `http://name@host`, which a phone may well send.
  const { origin, pathname } = new URL(input);
  const method = init.method ?? 'GET';
  const auth = new Headers(init.headers).get('authorization');
  requests.push({ method, origin, path: pathname, auth });
  if (pathname === '/api/auth/token') {
    if (auth !== `Bootstrap ${CODE}`) return Response.json({ error: 'no' }, { status: 401 });
    return Response.json({ access_token: `token for ${origin}`, expires_at: Math.floor(Date.now() / 1000) + 3600 });
  }
  if (pathname === '/api/meta' && auth === `Bearer token for ${origin}`) {
    return Response.json({ hostname: 'made-up-pc', model: 'm', provider: 'p', version: '1' });
  }
  return Response.json({ error: 'unexpected request' }, { status: 404 });
};
after(() => { globalThis.fetch = realFetch; });

// ── The app ──────────────────────────────────────────────────────────────────
let app;
/** Loads the page (again) with what the browser has stored. */
async function launch() {
  const load = restart();
  app = {
    store: (await load('stores/authStore.ts')).useAuthStore,
    api: await load('services/api.ts'),
    storage: await load('services/tokenStorage.ts'),
  };
}
const pair = (...args) => app.store.getState().pair(...args);
/** How an attempt ended, whatever the app says about it. */
const attempt = (...args) => pair(...args).then(() => 'paired', () => 'refused');
const originOf = (address) => new URL(address).origin;

/** Everything pairing changes, in memory and in the browser's storage. */
function pairingState() {
  const { computer, activation, isAuthenticated, lanAddress } = app.store.getState();
  return structuredClone({
    computer, activation, isAuthenticated, lanAddress,
    inUse: app.api.getPairingState(),
    cloudComputer: app.api.getCloudComputer(),
    stored: [...site],
    keychain: keychain.all().map(({ service, key, value }) => ({ service, key, value })),
  });
}

/** The attempt is turned down before anything is sent, and leaves the pairing as it was. */
async function assertRefused(...args) {
  const before = pairingState();
  requests.length = 0;
  const outcome = await attempt(...args);
  assert.deepEqual(requests, [], 'something was sent to an address the user has not confirmed');
  assert.equal(outcome, 'refused');
  assert.deepEqual(pairingState(), before, 'the refused attempt changed the pairing');
}

/** The attempt pairs with the computer at `address`, which is then the current one. */
async function assertPairs(address, ...options) {
  const origin = originOf(address);
  requests.length = 0;
  const computer = await pair(address, CODE, ...options);
  assert.deepEqual(requests, [
    { method: 'POST', origin, path: '/api/auth/token', auth: `Bootstrap ${CODE}` },
    { method: 'GET', origin, path: '/api/meta', auth: `Bearer token for ${origin}` },
  ]);
  const state = app.store.getState();
  assert.equal(computer.hostname, 'made-up-pc');
  assert.deepEqual(state.computer, computer);
  assert.equal(state.computer.kind, 'lan');
  assert.equal(originOf(state.computer.baseUrl), origin);
  assert.equal(originOf(state.lanAddress), origin);
  assert.equal(state.isAuthenticated, true);
  for (const pairing of [app.api.getPairingState(), await app.storage.getPairing()]) {
    assert.equal(originOf(pairing.baseUrl), origin);
    assert.equal(pairing.code, CODE);
    assert.equal(pairing.token, `token for ${origin}`);
  }
  assert.equal(await app.storage.getSelectedComputer(), 'lan');
}

beforeEach(async () => {
  keychain.reset();
  site.clear();
  requests.length = 0;
  await launch();
});

// ── Addresses that need no confirmation ──────────────────────────────────────
for (const address of [
  'https://pc.example.test',
  'https://192.0.2.10:7878',
  'HTTPS://pc.example.test:7878/',
  'http://localhost:7878',
  'http://127.0.0.1:7878',
  'http://[::1]:7878',
  'HTTP://LOCALHOST:7878/',
]) {
  test(`${address} pairs without a confirmation`, () => assertPairs(address));
}

// ── Plain HTTP to another machine ────────────────────────────────────────────
for (const address of [
  HTTP,
  'HTTP://192.0.2.10:7878/',
  'http://pc.example.test',
  'http://made-up-pc.local:7878',
  'http://[2001:db8::10]:7878',
  // These only look like this device.
  'http://localhost.example.test:7878',
  'http://127.0.0.1.example.test:7878',
  'http://localhost@192.0.2.10:7878',
]) {
  finding('F-1', `${address} is refused unless the user confirmed it`, () => assertRefused(address, CODE));
}

for (const options of [{}, { allowInsecureHttp: undefined }, { allowInsecureHttp: false }]) {
  const shown = 'allowInsecureHttp' in options ? `allowInsecureHttp: ${options.allowInsecureHttp}` : 'empty options';
  finding('F-1', `${shown} is not a confirmation`, () => assertRefused(HTTP, CODE, options));
}

finding('F-1', 'a refused address leaves the computer paired before in use', async () => {
  await assertPairs(HTTPS);
  await assertRefused(HTTP, CODE);
  requests.length = 0;
  await app.api.getMeta();
  assert.deepEqual(requests.map((r) => r.origin), [HTTPS]);
});

for (const address of [HTTP, 'http://pc.example.test', 'http://[2001:db8::10]:7878']) {
  test(`${address} pairs once the user confirmed it`, () => assertPairs(address, CONFIRMED));
}

test('a confirmed address takes the place of the computer paired before', async () => {
  await assertPairs(HTTPS);
  await assertPairs(HTTP, CONFIRMED);
});

// ── A confirmation counts for one attempt ────────────────────────────────────
finding('F-1', 'an address confirmed before has to be confirmed again', async () => {
  await assertPairs(HTTP, CONFIRMED);
  await assertRefused(HTTP, CODE);
  await assertPairs(HTTP, CONFIRMED);
});

finding('F-1', 'confirming one address does not confirm another', async () => {
  await assertPairs(HTTP, CONFIRMED);
  await assertRefused(OTHER_HTTP, CODE);
});

finding('F-1', 'a confirmed attempt that failed has to be confirmed again', async () => {
  assert.equal(await attempt(HTTP, WRONG_CODE, CONFIRMED), 'refused');
  assert.equal(requests.length, 1, 'the confirmed attempt did not reach the computer');
  await assertRefused(HTTP, CODE);
});

finding('F-1', 'a confirmation is not kept after disconnecting', async () => {
  await assertPairs(HTTP, CONFIRMED);
  await app.store.getState().disconnect();
  await assertRefused(HTTP, CODE);
});

finding('F-1', 'a confirmation is not kept over a restart of the app', async () => {
  await assertPairs(HTTP, CONFIRMED);
  await launch();
  await assertRefused(HTTP, CODE);
});

// ── Addresses without a protocol ─────────────────────────────────────────────
// The app may turn them down or use HTTPS. It may not choose plain HTTP by itself, not even after a
// confirmation: the user was not shown an http:// address.
for (const address of ['192.0.2.10:7878', 'pc.example.test', 'localhost:7878', '127.0.0.1:7878', '[::1]:7878']) {
  for (const [how, ...options] of [[''], [', even with a confirmation', CONFIRMED]]) {
    finding('F-1', `${address} is not taken for an http:// address${how}`, async () => {
      const before = pairingState();
      const outcome = await attempt(address, CODE, ...options);
      assert.deepEqual(requests.filter((r) => !r.origin.startsWith('https:')), [], 'the app chose plain HTTP by itself');
      if (outcome === 'refused') assert.deepEqual(pairingState(), before, 'the refused attempt changed the pairing');
      else assert.equal(new URL(app.api.getPairingState().baseUrl).protocol, 'https:');
    });
  }
}
