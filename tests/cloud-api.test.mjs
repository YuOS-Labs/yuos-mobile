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
  const error = await cloud.signIn('user@example.test', 'pw').catch((e) => e);
  assert.ok(error instanceof cloud.CloudError);
  assert.equal(error.status, 401);
  assert.equal(error.message, 'Wrong email or password.');
});

finding('F-22', 'a gateway error page is reported as a CloudError with the HTTP status', async () => {
  answer = () => ({ status: 502, type: 'text/html', body: '<html><body><h1>502 Bad Gateway</h1></body></html>' });
  const error = await cloud.signIn('user@example.test', 'pw').catch((e) => e);
  assert.ok(error instanceof cloud.CloudError, `got ${error?.constructor?.name}: ${error?.message}`);
  assert.equal(error.status, 502);
  assert.doesNotMatch(error.message, /Unexpected token|JSON|<html/i, 'the message is shown to the user');
});

finding('F-22', 'a page that is not JSON with status 200 is reported as a CloudError', async () => {
  // A captive portal or a proxy answering in place of the server.
  answer = () => ({ status: 200, type: 'text/html', body: '<html><body>Sign in to this network</body></html>' });
  const error = await cloud.signIn('user@example.test', 'pw').catch((e) => e);
  assert.ok(error instanceof cloud.CloudError, `got ${error?.constructor?.name}: ${error?.message}`);
  assert.doesNotMatch(error.message, /Unexpected token|JSON|<html/i);
  assert.equal(await cloud.getAccount(), null, 'nothing was stored as an account');
});

const key = b64(random(32));
const secret = b64(random(32));
for (const [what, pairingId] of [
  ['a path', '../devices/dev-9'],
  ['a path and a query', '../devices/dev-9?x='],
  ['a query', 'pair-1?admin=1'],
  ['a fragment', 'pair-1#x'],
  ['an encoded slash', 'pair-1%2F..%2Fx'],
  ['a space', 'pair 1'],
  ['a line break', 'pair-1\nx'],
]) {
  finding('F-15', `a QR code whose pairing id holds ${what} is refused before anything is sent`, async () => {
    const uri = `yuos://bind?p=${encodeURIComponent(pairingId)}&k=${key}&t=${secret}`;
    await assert.rejects(cloud.claimComputer(account, uri));
    assert.deepEqual(server.log, [], 'a request carrying the account token was sent');
    assert.deepEqual(await cloud.getComputers(), []);
  });
}

test('a QR code with an ordinary pairing id is claimed at /v1/pairings/<id>/claim', async () => {
  answer = () => ({ json: { id: 'dev-1', name: 'My PC', online: true, pc_public_key: key } });
  await cloud.claimComputer(account, `yuos://bind?p=pair-1_AbC09&k=${key}&t=${secret}`);
  assert.equal(server.log.length, 1);
  assert.equal(server.log[0].method, 'POST');
  assert.equal(server.log[0].path, '/v1/pairings/pair-1_AbC09/claim');
  assert.equal(server.log[0].auth, 'Bearer account-token');
});

// app.config.ts turns the YUOS_CLOUD_SERVER build variable into the address the app uses;
// services/cloud.ts derives the relay address from it (http -> ws, https -> wss).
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
  assert.equal((await config(undefined)).extra.cloudServer, undefined);
});

for (const address of ['http://cloud.example.test', 'HTTP://cloud.example.test/', 'http://203.0.113.7:8080']) {
  finding('F-20', `the build config refuses the plain-http cloud address ${address}`, async () => {
    await assert.rejects(config(address));
  });
}
