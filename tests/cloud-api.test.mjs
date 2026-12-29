// F-22, F-15, F-20: how the phone talks to the cloud server's HTTP API.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, repo, b64, random } from './support/harness.mjs';
import { startCloud } from './support/fake-cloud.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

let answer = () => ({ json: {} });
const server = await startCloud({ api: (request) => answer(request) });
const cloud = await repo('services/cloud.ts');
after(() => { cloud.closeRelay(); server.close(); });
const account = { token: 'account-token', accountId: 'acc-1', email: 'user@example.test' };

beforeEach(() => {
  keychain.reset();
  server.log.length = 0;
  answer = () => ({ json: {} });
});

test('an error the server explains is passed on with its status', async () => {
  answer = () => ({ status: 401, json: { error: 'Wrong email or password.' } });
  await assert.rejects(cloud.signIn('user@example.test', 'pw'), (error) => {
    assert.ok(error instanceof cloud.CloudError);
    assert.equal(error.status, 401);
    assert.equal(error.message, 'Wrong email or password.');
    return true;
  });
});

test('an answer with no body is accepted', async () => {
  answer = () => ({ status: 204, body: '' });
  await cloud.requestPasswordReset('user@example.test');
});

// The server, or something in front of it, answers with a body that is not JSON.
const html = '<html><body><h1>502 Bad Gateway</h1></body></html>';
for (const [what, reply] of [
  ['a gateway error page (502, text/html)', { status: 502, type: 'text/html', body: html }],
  ['an error with a cut-off JSON body (500, application/json)', { status: 500, type: 'application/json', body: '{"error": "inter' }],
  ['a sign-in page of the network in place of the answer (200, text/html)', { status: 200, type: 'text/html', body: '<html><body>Sign in to this network</body></html>' }],
  ['a cut-off JSON body (200, application/json)', { status: 200, type: 'application/json', body: '{"token": "abc' }],
  ['plain text (503, text/plain)', { status: 503, type: 'text/plain', body: 'Service Unavailable' }],
]) {
  finding('F-22', `${what} is reported as a CloudError with the HTTP status`, async () => {
    answer = () => reply;
    // The call must reject; returning the error as a value would be taken for an account.
    await assert.rejects(cloud.signIn('user@example.test', 'pw'), (error) => {
      assert.ok(error instanceof cloud.CloudError, `got ${error?.constructor?.name}: ${error?.message}`);
      assert.equal(error.status, reply.status);
      // The message is shown to the user: not the JSON parser's words, not the page, not raw JSON.
      assert.ok(error.message.trim().length > 0);
      assert.doesNotMatch(error.message, /Unexpected (token|end of|non-whitespace|character|identifier|number|string)|is not valid JSON|JSON\.parse|in JSON at position|SyntaxError|<\/?[a-z][a-z0-9]*[\s>]|<!doctype|\{\s*"/i);
      return true;
    });
    assert.equal(await cloud.getAccount(), null, 'something was stored as an account');
  });
}

// F-15. A pairing id comes from a scanned QR code and goes into a URL path with the
// account token attached. The phone accepts only 1 to 128 characters out of
// A-Z a-z 0-9 - _ and sends nothing for anything else.
const key = b64(random(32));
const secret = b64(random(32));
/** Signs the user in, then scans a code with that account; `reply` is the server's answer to what the scan sends. */
async function claim(pairingId, reply = { json: {} }) {
  answer = () => ({ json: { token: account.token, account_id: account.accountId, email: account.email } });
  const signedIn = await cloud.signIn(account.email, 'pw');
  server.log.length = 0;
  answer = () => reply;
  return cloud.claimComputer(signedIn, `yuos://bind?p=${encodeURIComponent(pairingId)}&k=${key}&t=${secret}`);
}
for (const [what, pairingId] of [
  ['a path', '../devices/dev-9'],
  ['a path and a query', '../devices/dev-9?x='],
  ['a query', 'pair-1?admin=1'],
  ['a fragment', 'pair-1#x'],
  ['an encoded slash', 'pair-1%2F..%2Fx'],
  ['a percent sign', '100%'],
  ['a space', 'pair 1'],
  ['a line break', 'pair-1\nx'],
  ['a tab', 'pair-1\tx'],
  ['a NUL', 'pair-1\0x'],
  ['a backslash', 'pair-1\\x'],
  ['a dot', 'pair.1'],
  ['only dots', '..'],
  ['a semicolon', 'pair-1;x=1'],
  ['an ampersand', 'pair-1&x=1'],
  ['an equals sign', 'pair-1=x'],
  ['a plus sign', 'pair+1'],
  ['a colon', 'pair:1'],
  ['an at sign', 'pair@host'],
  ['a comma', 'pair,1'],
  ['a tilde', 'pair~1'],
  ['a quote', "pair'1"],
  ['a letter outside ASCII', 'pairé1'],
  ['a full-width digit', 'pair１'],
  ['129 characters', 'a'.repeat(129)],
  ['4000 characters', 'a'.repeat(4000)],
]) {
  finding('F-15', `a QR code whose pairing id holds ${what} is refused before anything is sent`, async () => {
    await assert.rejects(claim(pairingId));
    assert.deepEqual(server.log, [], 'a request carrying the account token was sent');
    assert.deepEqual(await cloud.getComputers(), []);
  });
}

for (const pairingId of ['pair-1_AbC09', 'a', '0', '-', '_', '3f2b1c9e-7a44-4c1d-9b0e-5d6f7a8b9c0d', 'Zm9vYmFyYmF6cXV4MDEyMzQ1Njc4OWFi', 'a'.repeat(128)]) {
  test(`a QR code with the pairing id ${JSON.stringify(pairingId.length > 40 ? `${pairingId.slice(0, 8)}… (${pairingId.length} characters)` : pairingId)} is claimed at /v1/pairings/<id>/claim`, async () => {
    await claim(pairingId, { json: { id: 'dev-1', name: 'My PC', online: true, pc_public_key: key } });
    assert.equal(server.log.length, 1);
    assert.equal(server.log[0].method, 'POST');
    assert.equal(server.log[0].path, `/v1/pairings/${pairingId}/claim`);
    assert.equal(server.log[0].auth, 'Bearer account-token');
  });
}

// F-20. app.config.ts turns the YUOS_CLOUD_SERVER build variable into the address the app
// uses; services/cloud.ts derives the relay address from it (https -> wss). A value that
// is not an https URL stops the build with an error, as a malformed value already does.
const config = async (value) => {
  const saved = process.env.YUOS_CLOUD_SERVER;
  if (value === undefined) delete process.env.YUOS_CLOUD_SERVER;
  else process.env.YUOS_CLOUD_SERVER = value;
  try {
    const build = (await repo('app.config.ts')).default;
    return build({ config: { name: 'Yu', slug: 'yu', extra: {}, ios: { bundleIdentifier: 'os.yu.mobile' } } });
  } finally {
    if (saved === undefined) delete process.env.YUOS_CLOUD_SERVER;
    else process.env.YUOS_CLOUD_SERVER = saved;
  }
};

test('the build config accepts an https cloud address and drops trailing slashes', async () => {
  assert.equal((await config('https://cloud.example.test/')).extra.cloudServer, 'https://cloud.example.test');
  assert.equal((await config('https://cloud.example.test:8443')).extra.cloudServer, 'https://cloud.example.test:8443');
  assert.equal((await config('HTTPS://cloud.example.test')).extra.cloudServer.toLowerCase(), 'https://cloud.example.test');
  assert.equal((await config(undefined)).extra.cloudServer, undefined);
  assert.equal((await config('')).extra.cloudServer, undefined);
});

for (const address of [
  'cloud.example.test', 'ftp://cloud.example.test', 'httpx://cloud.example.test', 'httpss://cloud.example.test',
  'ws://cloud.example.test', 'wss://cloud.example.test', '//cloud.example.test', 'https//cloud.example.test', 'https:/cloud.example.test', 'https://',
]) {
  test(`the build config refuses ${JSON.stringify(address)}`, async () => {
    await assert.rejects(config(address));
  });
}

for (const address of [
  'http://cloud.example.test',
  'HTTP://cloud.example.test/',
  'http://203.0.113.7:8080',
  'http://localhost:8080',
  'http://cloud.example.test/https://',
]) {
  finding('F-20', `the build config refuses ${JSON.stringify(address)}`, async () => {
    await assert.rejects(config(address));
  });
}
