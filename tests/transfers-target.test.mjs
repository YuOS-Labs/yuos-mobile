// F-105: file transfers and the computer they belong to.
// (F-1xx are findings of the reviews of whole stages; this is finding 5 of the review of
// stage M1.) A transfer is a row of requests. Each of them has to go to the computer the
// transfer started with, and a computer that needs a new scan is not worth waiting for.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { finding, repo, replace, b64, random, settled, until, gate, utf8, text } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { disk, CACHE, reset as resetDisk } from './stubs/expo-file-system.mjs';
import { shared } from './stubs/react-native.mjs';

replace('stores/toastStore');
const { toasts } = await import('./stubs/local/stores__toastStore.mjs');

/**
 * What one computer does with the transfer requests it gets. `files` maps a path to its
 * content. A download is handed out a few bytes at a time and an upload is taken a few
 * bytes at a time, so that every transfer is a row of requests.
 * `log` is every request it got; `fail` makes that many of the next ones fail with 500, and
 * `expired` makes that many answer 401, as when the phone's token has run out;
 * `holdNext(match)` keeps the answer to the next matching request back until `release()`.
 */
const PIECE = 10;
function fileServer(files) {
  const log = [];
  const state = { fail: 0, expired: 0, hold: null, upload: { size: 0, offset: 0 } };
  const json = (value, status = 200) => ({ status, body: JSON.stringify(value) });
  async function answer(method, target) {
    log.push(`${method} ${target}`);
    const url = new URL(target, 'http://computer');
    const hold = state.hold;
    if (hold && hold.match(method, url)) {
      state.hold = null;
      hold.reached = true;
      await hold.gate.passed;
    }
    if (url.pathname === '/api/auth/token') return json({ access_token: 'a new token', expires_at: Math.floor(Date.now() / 1000) + 3600 });
    if (!url.pathname.startsWith('/api/transfers/')) return json({});
    if (state.expired > 0) {
      state.expired -= 1;
      return json({ error: 'The token has expired.' }, 401);
    }
    if (state.fail > 0) {
      state.fail -= 1;
      return json({ error: 'The computer is busy.' }, 500);
    }
    const content = files[url.searchParams.get('path')];
    if (url.pathname === '/api/transfers/file/stat') {
      return content === undefined ? json({ error: 'No such file.' }, 404) : json({ name: 'report.txt', size: content.length, modified: 1_766_000_000 });
    }
    if (url.pathname === '/api/transfers/file') {
      if (content === undefined) return json({ error: 'No such file.' }, 404);
      const offset = Number(url.searchParams.get('offset'));
      return { status: 200, body: content.slice(offset, offset + PIECE) };
    }
    const upload = state.upload;
    if (url.pathname === '/api/transfers/uploads' && method === 'POST') return json({ id: 'up-1' });
    if (url.pathname === '/api/transfers/uploads/up-1') {
      if (method === 'PUT') upload.offset = Math.min(upload.size, Number(url.searchParams.get('offset')) + PIECE);
      return json({ offset: upload.offset, size: upload.size, ...(upload.offset >= upload.size ? { path: '/home/user/Downloads/notes.txt' } : {}) });
    }
    return json({ error: 'Not found.' }, 404);
  }
  return {
    log,
    state,
    answer,
    /** The transfer requests among `log`. */
    transfers: () => log.filter((line) => line.includes('/api/transfers/')),
    holdNext(match) {
      const hold = { match, gate: gate(), reached: false };
      state.hold = hold;
      return { get reached() { return hold.reached; }, release: () => hold.gate.open() };
    },
    reset() {
      log.length = 0;
      state.hold?.gate.open();
      Object.assign(state, { fail: 0, expired: 0, hold: null, upload: { size: 0, offset: 0 } });
    },
  };
}

// Two computers of one account, reached through the relay. The same path is a different
// file on each.
const PATH = '/home/user/report.txt';
const FIRST = 'first computer: 0123456789 abcdefghij';
const SECOND = 'SECOND COMPUTER, ANOTHER FILE OF ANOTHER LENGTH ALTOGETHER';
const first = fileServer({ [PATH]: FIRST });
const second = fileServer({ [PATH]: SECOND, '/home/user/other.txt': 'a file of the second computer' });
const keys = { 'dev-1': random(32), 'dev-2': random(32), 'dev-3': random(32) };
const computers = {
  'dev-1': computer(keys['dev-1'], { respond: (request) => first.answer(request.method, request.path) }),
  'dev-2': computer(keys['dev-2'], { respond: (request) => second.answer(request.method, request.path) }),
};
const device = (id, key = keys[id]) => ({ id, name: `PC ${id}`, online: true, pc_public_key: b64(publicKey(key)) });
const world = { devices: [], offline: [] };
const PAIRINGS = { 'pair-1': 'dev-1', 'pair-2': 'dev-2' };
const server = await startCloud({
  api: ({ path }) => {
    if (path === '/v1/sessions') return { json: ACCOUNT };
    const claim = /^\/v1\/pairings\/([^/]+)\/claim$/.exec(path);
    if (claim) return { json: world.devices.find((d) => d.id === PAIRINGS[claim[1]]) };
    if (path === '/v1/devices') return { json: { devices: world.devices } };
    return { json: {} };
  },
  relay: (socket, req) => {
    const id = new URL(req.url, 'http://relay').searchParams.get('device');
    if (!computers[id] || world.offline.includes(id)) return socket.close(4404, 'device_offline');
    computers[id].accept(socket, req);
  },
});

// The same two as computers on the local network, each at its own address.
async function onLan(files) {
  const listener = http.createServer(async (req, res) => {
    for await (const _ of req) { /* the body is not looked at */ }
    const { status, body } = await files.answer(req.method, req.url);
    res.writeHead(status, { 'Content-Type': 'application/octet-stream' }).end(body);
  });
  await new Promise((resolve) => listener.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${listener.address().port}`;
  return { listener, pairing: { baseUrl, code: 'code', token: 'token', expiresAt: Date.now() + 3_600_000 } };
}
const lanFirst = await onLan(first);
const lanSecond = await onLan(second);

const cloud = await repo('services/cloud.ts');
const api = await repo('services/api.ts');
const { useTransferStore, uploadFile } = await repo('services/transfers.ts');
after(() => {
  cloud.closeRelay();
  server.close();
  for (const lan of [lanFirst, lanSecond]) { lan.listener.closeAllConnections(); lan.listener.close(); }
});

const qr = (id, pairing) => `yuos://bind?p=${pairing}&k=${b64(publicKey(keys[id]))}&t=${b64(random(32))}`;
let account;
beforeEach(async () => {
  cloud.closeRelay();
  first.reset();
  second.reset();
  if (account) await cloud.signOut(account).catch(() => {});
  keychain.reset();
  resetDisk();
  shared.length = 0;
  toasts.length = 0;
  useTransferStore.setState({ downloads: {} });
  // The user has scanned both computers and used both.
  world.devices = [device('dev-1'), device('dev-2')];
  world.offline = [];
  account = await cloud.signIn('user@example.test', 'pw');
  await cloud.claimComputer(account, qr('dev-1', 'pair-1'));
  await cloud.claimComputer(account, qr('dev-2', 'pair-2'));
  await cloud.connectComputer('dev-1');
  await cloud.connectComputer('dev-2');
  api.setPairing(null);
  api.setCloudComputer('dev-1');
  first.log.length = 0;
  second.log.length = 0;
});

/** The files a download left in the cache, as text. */
const downloaded = () => [...disk.entries()].filter(([uri, value]) => value instanceof Uint8Array && uri.startsWith(`${CACHE}transfers/`)).map(([, value]) => text(value));
const download = (path = PATH) => useTransferStore.getState().open(path);
const state = (path = PATH) => useTransferStore.getState().downloads[path];
/** A file on the phone to send to the computer; the computer takes it a few bytes at a time. */
function localFile(target, content = 'notes taken on the phone, to be sent over') {
  const uri = `${CACHE}picked/notes.txt`;
  disk.set(`${CACHE}picked/`, null);
  disk.set(uri, utf8(content));
  target.state.upload = { size: content.length, offset: 0 };
  return uri;
}
const upload = (uri) => uploadFile(uri, 'notes.txt', () => {}, new AbortController().signal);
const isPiece = (method, url) => url.pathname === '/api/transfers/file' && url.searchParams.get('offset') !== '0';

// A transfer that fails pauses before it tries again, up to 15 seconds at a time and about a
// minute in all. The tests do not sit through that: while `withoutWaiting` runs, a timer of
// 400 ms or more is kept back, and is then run without the wait. Shorter ones, and the
// clock itself, go on as usual.
const clock = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, holding: false, held: new Set() };
globalThis.setTimeout = (callback, ms, ...args) => {
  if (!clock.holding || !(ms >= 400)) return clock.setTimeout(callback, ms, ...args);
  const timer = { run: () => callback(...args), ref: () => timer, unref: () => timer, hasRef: () => false, refresh: () => timer };
  clock.held.add(timer);
  return timer;
};
globalThis.clearTimeout = (timer) => { if (!clock.held.delete(timer)) clock.clearTimeout(timer); };
const moment = (ms) => new Promise((resolve) => clock.setTimeout(resolve, ms));

/**
 * Starts a transfer and says how it stood half a second later, pauses not counted:
 * `['resolved', value]`, `['rejected', error]`, or `['pending']` when it was waiting to try
 * again. One that was waiting is then taken through its pauses, so that it does not
 * outlive the test.
 */
async function withoutWaiting(start) {
  clock.holding = true;
  try {
    let outcome = ['pending'];
    start().then((value) => { outcome = ['resolved', value]; }, (error) => { outcome = ['rejected', error]; });
    for (const end = Date.now() + 500; outcome[0] === 'pending' && Date.now() < end;) await moment(5);
    const result = outcome;
    for (const end = Date.now() + 10_000; outcome[0] === 'pending' && Date.now() < end;) {
      for (const timer of [...clock.held]) {
        clock.held.delete(timer);
        timer.run();
      }
      await moment(2);
    }
    return result;
  } finally {
    clock.holding = false;
    clock.held.clear();
  }
}

test('a file comes from the selected computer, piece by piece', async () => {
  await download();
  assert.equal(state().done, true, JSON.stringify(toasts));
  assert.deepEqual(downloaded(), [FIRST]);
  assert.ok(first.transfers().length >= 4, 'the file was expected to take several requests');
  assert.deepEqual(second.transfers(), []);
});

test('a file goes to the selected computer, piece by piece', async () => {
  const path = await upload(localFile(first));
  assert.equal(path, '/home/user/Downloads/notes.txt');
  assert.ok(first.transfers().length >= 4, 'the file was expected to take several requests');
  assert.deepEqual(second.transfers(), []);
});

test('a transfer goes on after a failure that may pass', async () => {
  first.state.fail = 1;
  await download();
  assert.equal(state().done, true, JSON.stringify(toasts));
  assert.deepEqual(downloaded(), [FIRST]);
});

// A computer whose key changed, or that does not know this phone, will not answer until
// the user scans its code. Trying again for a minute only keeps the user waiting.
const needsScan = [
  ['whose key changed', "This computer's key has changed. Scan its code again to keep using it.", async () => {
    world.devices = [device('dev-1', random(32)), device('dev-2')];
    await cloud.refreshComputers(account);
  }],
  ['that was never scanned', 'This phone is not authorized on this computer yet.', async () => {
    world.devices = [...world.devices, device('dev-3')];
    await cloud.refreshComputers(account);
    api.setCloudComputer('dev-3');
  }],
];
for (const [which, message, arrange] of needsScan) {
  finding('F-105', `a request to a computer ${which} fails as a refusal, not as a network failure`, async () => {
    await arrange();
    for (const call of [() => api.request('/api/meta'), () => api.requestBytes('/api/transfers/file?path=x&offset=0')]) {
      const [outcome, error] = await settled(call(), 3000);
      assert.equal(outcome, 'rejected');
      assert.equal(error.message, message);
      // What the chat already does with these two: a 403, which nothing retries.
      assert.equal(error.status, 403, 'the error does not say that the computer refused');
    }
  });

  finding('F-105', `a download from a computer ${which} fails at once`, async () => {
    await arrange();
    const [outcome] = await withoutWaiting(() => download());
    assert.equal(outcome, 'resolved', 'the download is waiting to try again');
    assert.equal(state().error, true);
    assert.deepEqual(toasts.map((toast) => toast.message), [message]);
    assert.deepEqual(downloaded(), []);
  });

  finding('F-105', `an upload to a computer ${which} fails at once`, async () => {
    await arrange();
    const uri = localFile(first);
    const [outcome, error] = await withoutWaiting(() => upload(uri));
    assert.equal(outcome, 'rejected', 'the upload is waiting to try again');
    assert.equal(error.message, message);
  });
}

test('a computer that is offline is still tried again', async () => {
  cloud.closeRelay();
  world.offline = ['dev-1'];
  const asked = () => server.knocks.filter((path) => path.includes('device=dev-1')).length;
  const before = asked();
  const [outcome] = await withoutWaiting(() => download());
  assert.equal(outcome, 'pending', 'the download gave up on a computer that may come back');
  // And when it does not come back, the download ends as a failure.
  assert.ok(asked() - before >= 2, 'the computer was asked for only once');
  assert.equal(state().error, true);
});

// The user picks another computer while a transfer is under way. The rest of the transfer
// must not go to that computer: the same path is another file there.
const SWITCHED = 'The transfer stopped because you switched to another computer.';
const DISCONNECTED = 'The transfer stopped because the computer was disconnected.';
function assertStopped(other, what) {
  assert.deepEqual(other.transfers(), [], `${what} went on with the computer the user switched to`);
}

const switches = [
  ['another computer of the account', () => api.setCloudComputer('dev-2'), second],
  ['the computer on the local network', () => { api.setPairing(lanSecond.pairing); api.setCloudComputer(null); }, second],
];
for (const [where, switchOver, other] of switches) {
  finding('F-105', `a download stops when the user switches to ${where}`, async () => {
    const held = first.holdNext(isPiece);
    const running = download();
    await until(() => held.reached);
    switchOver();
    held.release();
    assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
    assertStopped(other, 'the download');
    assert.equal(state().error, true, 'a download that could not be finished is shown as finished');
    assert.deepEqual(toasts.map((toast) => toast.message), [SWITCHED]);
    assert.deepEqual(shared, [], 'a file that was not finished was offered for sharing');
    for (const content of downloaded()) assert.ok(FIRST.startsWith(content), `the cache holds a file that is not the first computer's: ${JSON.stringify(content)}`);
  });

  finding('F-105', `a download that is waiting to try again stops when the user switches to ${where}`, async () => {
    const held = first.holdNext(isPiece);
    const running = download();
    await until(() => held.reached);
    first.state.fail = 1;
    held.release();
    // The piece fails; the download pauses before it tries again. Meanwhile:
    await until(() => first.log.some((line) => line.includes('/api/transfers/file?') && !line.includes('offset=0')));
    switchOver();
    assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
    assertStopped(other, 'the download');
    assert.equal(state().error, true, 'a download that could not be finished is shown as finished');
    assert.deepEqual(toasts.map((toast) => toast.message), [SWITCHED]);
    for (const content of downloaded()) assert.ok(FIRST.startsWith(content), `the cache holds a file that is not the first computer's: ${JSON.stringify(content)}`);
  });

  finding('F-105', `a download whose first request is under way stops when the user switches to ${where}`, async () => {
    const held = first.holdNext((method, url) => url.pathname === '/api/transfers/file/stat');
    const running = download();
    await until(() => held.reached);
    switchOver();
    held.release();
    assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
    assertStopped(other, 'the download');
    assert.equal(state().error, true, 'a download that could not be finished is shown as finished');
    assert.deepEqual(toasts.map((toast) => toast.message), [SWITCHED]);
    assert.deepEqual(shared, []);
  });

  finding('F-105', `a download whose first request is waiting to try again stops when the user switches to ${where}`, async () => {
    first.state.fail = 1;
    const running = download();
    await until(() => first.transfers().length === 1);
    switchOver();
    assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
    assertStopped(other, 'the download');
    assert.equal(first.transfers().length, 1, 'the download went on with the computer the user left');
    assert.equal(state().error, true, 'a download that could not be finished is shown as finished');
    assert.deepEqual(toasts.map((toast) => toast.message), [SWITCHED]);
  });

  finding('F-105', `an upload that is waiting to try again stops when the user switches to ${where}`, async () => {
    const uri = localFile(first);
    other.state.upload = { size: first.state.upload.size, offset: 0 };
    const isLaterPiece = (method, url) => method === 'PUT' && url.searchParams.get('offset') !== '0';
    const held = first.holdNext(isLaterPiece);
    const running = upload(uri);
    running.catch(() => {});
    await until(() => held.reached);
    first.state.fail = 1;
    const sent = first.transfers().length;
    held.release();
    // The piece fails; the upload pauses before it asks how far the computer got. Meanwhile:
    await until(() => first.state.fail === 0);
    switchOver();
    const [outcome, error] = await settled(running, 5000);
    assert.equal(outcome, 'rejected', 'the upload was reported as done, or is still going');
    assertStopped(other, 'the upload');
    assert.equal(first.transfers().length, sent, 'the upload went on with the computer the user left');
    assert.equal(error.message, SWITCHED);
  });

  finding('F-105', `an upload stops when the user switches to ${where}`, async () => {
    const uri = localFile(first);
    other.state.upload = { size: first.state.upload.size, offset: 0 };
    const held = first.holdNext((method, url) => method === 'PUT' && url.searchParams.get('offset') !== '0');
    const running = upload(uri);
    running.catch(() => {});
    await until(() => held.reached);
    switchOver();
    held.release();
    const [outcome, error] = await settled(running, 5000);
    assert.equal(outcome, 'rejected', 'the upload was reported as done, or is still going');
    assertStopped(other, 'the upload');
    assert.equal(error.message, SWITCHED);
  });
}

finding('F-105', 'a download from a computer on the local network stops when the user pairs with another', async () => {
  api.setCloudComputer(null);
  api.setPairing(lanFirst.pairing);
  const held = first.holdNext(isPiece);
  const running = download();
  await until(() => held.reached);
  api.setPairing(lanSecond.pairing);
  held.release();
  assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
  assertStopped(second, 'the download');
  assert.equal(state().error, true, 'a download that could not be finished is shown as finished');
  assert.deepEqual(toasts.map((toast) => toast.message), [SWITCHED]);
});

// A 401 makes the phone get a new token and send the request once more. That second
// sending is a request like any other.
finding('F-105', 'a request that is sent again with a new token does not go to the computer the user switched to', async () => {
  api.setCloudComputer(null);
  api.setPairing(lanFirst.pairing);
  const held = first.holdNext(isPiece);
  const running = download();
  await until(() => held.reached);
  first.state.expired = 1;
  api.setPairing(lanSecond.pairing);
  held.release();
  assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
  assertStopped(second, 'the download');
  assert.deepEqual(second.log, [], 'the phone asked the other computer for a token for this transfer');
  assert.equal(state().error, true, 'a download that could not be finished is shown as finished');
  assert.deepEqual(toasts.map((toast) => toast.message), [SWITCHED]);
});

finding('F-105', 'the first request of an upload, sent again with a new token, does not go to the computer the user switched to', async () => {
  api.setCloudComputer(null);
  api.setPairing(lanFirst.pairing);
  const uri = localFile(first);
  second.state.upload = { size: first.state.upload.size, offset: 0 };
  const held = first.holdNext((method, url) => method === 'POST' && url.pathname === '/api/transfers/uploads');
  const running = upload(uri);
  running.catch(() => {});
  await until(() => held.reached);
  first.state.expired = 1;
  api.setPairing(lanSecond.pairing);
  held.release();
  const [outcome, error] = await settled(running, 5000);
  assert.equal(outcome, 'rejected', 'the upload was reported as done, or is still going');
  assert.deepEqual(second.log, [], 'the upload went on with the computer the user switched to');
  assert.equal(error.message, SWITCHED);
});

test('a token that ran out during a transfer is renewed and the transfer goes on', async () => {
  api.setCloudComputer(null);
  api.setPairing(lanFirst.pairing);
  const held = first.holdNext(isPiece);
  const running = download();
  await until(() => held.reached);
  first.state.expired = 1;
  held.release();
  await running;
  assert.equal(state().done, true, JSON.stringify(toasts));
  assert.deepEqual(downloaded(), [FIRST]);
  assert.equal(api.getPairingState().token, 'a new token');
});

finding('F-105', 'a download from a computer on the local network stops when the user disconnects', async () => {
  api.setCloudComputer(null);
  api.setPairing(lanFirst.pairing);
  const held = first.holdNext(isPiece);
  const running = download();
  await until(() => held.reached);
  api.setPairing(null);
  // It ends at once: there is nothing to wait for.
  const [outcome] = await withoutWaiting(() => {
    held.release();
    return running;
  });
  assert.equal(outcome, 'resolved', 'the download is waiting to try again without a computer');
  assert.equal(state().error, true);
  assert.deepEqual(toasts.map((toast) => toast.message), [DISCONNECTED]);
});

finding('F-105', 'a transfer that is started without a computer fails at once', async () => {
  api.setCloudComputer(null);
  api.setPairing(null);
  const [outcome] = await withoutWaiting(() => download());
  assert.equal(outcome, 'resolved', 'the download is waiting to try again without a computer');
  assert.equal(state().error, true);
  assert.deepEqual(toasts.map((toast) => toast.message), ['Not connected to a computer']);
  const [uploaded, error] = await withoutWaiting(() => upload(localFile(first)));
  assert.equal(uploaded, 'rejected', 'the upload is waiting to try again without a computer');
  assert.equal(error.message, 'Not connected to a computer');
});

test('after switching, transfers work with the computer the user switched to', async () => {
  api.setCloudComputer('dev-2');
  await download('/home/user/other.txt');
  assert.equal(state('/home/user/other.txt').done, true, JSON.stringify(toasts));
  assert.deepEqual(downloaded(), ['a file of the second computer']);
  assert.deepEqual(first.transfers(), []);
});
