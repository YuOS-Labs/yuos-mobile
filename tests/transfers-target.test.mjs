// F-105: file transfers and the computer they belong to.
// (F-1xx are findings of the reviews of whole stages; this is finding 5 of the review of
// stage M1.) A transfer is a row of requests. Each of them has to go to the computer the
// transfer started with, and a computer that needs a new scan is not worth waiting for.
import { createHash } from 'node:crypto';
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { finding, repo, replace, b64, random, settled, until, gate, utf8, text } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { stableId, webBuild, directComputer } from './support/relay-binding.mjs';
import { disk, CACHE, reset as resetDisk } from './stubs/expo-file-system.mjs';
import { shared } from './stubs/react-native.mjs';

replace('stores/toastStore');
const { toasts } = await import('./stubs/local/stores__toastStore.mjs');

/**
 * What one computer does with the transfer requests it gets. `files` maps a path to its
 * content. A download is handed out a few bytes at a time and an upload is taken a few
 * bytes at a time, so that every transfer is a row of requests.
 * `files` can be changed by a test, and `modified` is the date every file is said to have.
 * `log` is every request it got; `fail` makes that many of the next ones fail with 500, and
 * `expired` makes that many answer 401, as when the phone's token has run out;
 * `holdNext(match)` keeps the answer to the next matching request back until `release()`.
 */
const PIECE = 10;
const DATE = 1_766_000_000;
function fileServer(files) {
  const log = [];
  const state = { fail: 0, expired: 0, hold: null, modified: DATE, upload: { size: 0, offset: 0 } };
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
    if (url.pathname === '/api/meta') return json({ features: { file_digest: 1 } });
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
      if (content === undefined) return json({ error: 'No such file.' }, 404);
      return json({
        state: 'ready', path: url.searchParams.get('path'), sha256: createHash('sha256').update(content).digest('hex'),
        name: 'report.txt', size: content.length, modified: state.modified
      });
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
    files,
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
      Object.assign(state, { fail: 0, expired: 0, hold: null, modified: DATE, upload: { size: 0, offset: 0 } });
    },
  };
}

// Two computers of one account, reached through the relay. The same path is a different
// file on each.
const PATH = '/home/user/report.txt';
const FIRST = 'first computer: 0123456789 abcdefghij';
const SECOND = 'SECOND COMPUTER, ANOTHER FILE OF ANOTHER LENGTH ALTOGETHER';
// A file that looks the same from outside on both computers: same path, name, size and
// date. Only the content says whose it is.
const ALIKE = '/home/user/alike.txt';
const ALIKE_FIRST = 'the first computer wrote this one';
const ALIKE_SECOND = 'THE OTHER COMPUTER WROTE THIS ONE';
// Two files of the first computer, of one size and date, whose paths the short hash the
// cache folders were once named by cannot tell apart.
const TWINS = ['/home/user/shwpsxx.txt', '/home/user/vihay.txt'];
const TWIN_FILES = ['one of the twins', 'the other twin..'];
const first = fileServer({ [PATH]: FIRST, [ALIKE]: ALIKE_FIRST, [TWINS[0]]: TWIN_FILES[0], [TWINS[1]]: TWIN_FILES[1] });
const second = fileServer({ [PATH]: SECOND, [ALIKE]: ALIKE_SECOND, '/home/user/other.txt': 'a file of the second computer' });
const keys = { 'dev-1': random(32), 'dev-2': random(32), 'dev-3': random(32) };
// The app's ids for them; the 'dev-' names are only what the cloud calls them.
const PC1 = await stableId(keys['dev-1']);
const PC2 = await stableId(keys['dev-2']);
const PC3 = await stableId(keys['dev-3']);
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

// The same two as the browser reaches them on the local network, each at its own address.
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
const transfers = await repo('services/transfers.ts');
// A computer on the local network as the app reaches it: paired directly, with its own key.
// It has the files of the second computer.
const onNetwork = await directComputer(cloud, random(32), (request) => second.answer(request.method, request.path));
// The browser build, which talks HTTP with a token to a computer at an address.
const [webApi, webTransfers] = await webBuild('services/api.ts', 'services/transfers.ts');
const native = { api, transfers, os: 'ios' };
const web = { api: webApi, transfers: webTransfers, os: 'web' };
/** The build the running test uses, and its modules. */
let current, useTransferStore, uploadFile;
function use(build) {
  current = build;
  ({ useTransferStore, uploadFile } = build.transfers);
  globalThis.__yuTest.os = build.os;
}
use(native);
after(() => {
  cloud.closeRelay();
  server.close();
  onNetwork.close();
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
  for (const build of [web, native]) {
    use(build);
    useTransferStore.setState({ downloads: {} });
    build.api.setPairing(null);
    build.api.setCloudComputer(null);
  }
  // The user has scanned both computers and used both.
  world.devices = [device('dev-1'), device('dev-2')];
  world.offline = [];
  account = await cloud.signIn('user@example.test', 'pw');
  await cloud.claimComputer(account, qr('dev-1', 'pair-1'));
  await cloud.claimComputer(account, qr('dev-2', 'pair-2'));
  await cloud.connectComputer(PC1);
  await cloud.connectComputer(PC2);
  await onNetwork.pair();
  api.setCloudComputer(PC1);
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
/** The browser, connected to the first computer at its address. */
const lanFirstOnly = () => { use(web); current.api.setPairing(lanFirst.pairing); };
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
  ['that was never scanned', 'This phone needs authorization. Pair it with the computer again.', async () => {
    world.devices = [...world.devices, device('dev-3')];
    await cloud.refreshComputers(account);
    api.setCloudComputer(PC3);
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
  ['another computer of the account', () => api.setCloudComputer(PC2), second],
  ['the computer on the local network', () => api.setCloudComputer(onNetwork.id), second],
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
  lanFirstOnly();
  const held = first.holdNext(isPiece);
  const running = download();
  await until(() => held.reached);
  current.api.setPairing(lanSecond.pairing);
  held.release();
  assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
  assertStopped(second, 'the download');
  assert.equal(state().error, true, 'a download that could not be finished is shown as finished');
  assert.deepEqual(toasts.map((toast) => toast.message), [SWITCHED]);
});

// A 401 makes the phone get a new token and send the request once more. That second
// sending is a request like any other.
finding('F-105', 'a request that is sent again with a new token does not go to the computer the user switched to', async () => {
  lanFirstOnly();
  const held = first.holdNext(isPiece);
  const running = download();
  await until(() => held.reached);
  first.state.expired = 1;
  current.api.setPairing(lanSecond.pairing);
  held.release();
  assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
  assertStopped(second, 'the download');
  assert.deepEqual(second.log, [], 'the phone asked the other computer for a token for this transfer');
  assert.equal(state().error, true, 'a download that could not be finished is shown as finished');
  assert.deepEqual(toasts.map((toast) => toast.message), [SWITCHED]);
});

finding('F-105', 'the first request of an upload, sent again with a new token, does not go to the computer the user switched to', async () => {
  lanFirstOnly();
  const uri = localFile(first);
  second.state.upload = { size: first.state.upload.size, offset: 0 };
  const held = first.holdNext((method, url) => method === 'POST' && url.pathname === '/api/transfers/uploads');
  const running = upload(uri);
  running.catch(() => {});
  await until(() => held.reached);
  first.state.expired = 1;
  current.api.setPairing(lanSecond.pairing);
  held.release();
  const [outcome, error] = await settled(running, 5000);
  assert.equal(outcome, 'rejected', 'the upload was reported as done, or is still going');
  assert.deepEqual(second.log, [], 'the upload went on with the computer the user switched to');
  assert.equal(error.message, SWITCHED);
});

test('a token that ran out during a transfer is renewed and the transfer goes on', async () => {
  lanFirstOnly();
  const held = first.holdNext(isPiece);
  const running = download();
  await until(() => held.reached);
  first.state.expired = 1;
  held.release();
  await running;
  assert.equal(state().done, true, JSON.stringify(toasts));
  assert.deepEqual(downloaded(), [FIRST]);
  assert.equal(current.api.getPairingState().token, 'a new token');
});

finding('F-105', 'a download from a computer on the local network stops when the user disconnects', async () => {
  lanFirstOnly();
  const held = first.holdNext(isPiece);
  const running = download();
  await until(() => held.reached);
  current.api.setPairing(null);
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
  api.setCloudComputer(PC2);
  await download('/home/user/other.txt');
  assert.equal(state('/home/user/other.txt').done, true, JSON.stringify(toasts));
  assert.deepEqual(downloaded(), ['a file of the second computer']);
  assert.deepEqual(first.transfers(), []);
});

// F-113 (finding 13 of the review of stage M1): what a download keeps on the phone belongs
// to one computer. A file of another computer with the same path, size and date is another
// file, however alike the two look from outside.
assert.equal(ALIKE_FIRST.length, ALIKE_SECOND.length);
assert.equal(TWIN_FILES[0].length, TWIN_FILES[1].length);
/** The content of the file that was offered for sharing last. */
const offered = (entry = shared.at(-1)) => text(disk.get(entry.content.url));
const startedOver = (log) => log.some((line) => line.includes('/api/transfers/file?') && /[?&]offset=0(&|$)/.test(line));
const isThirdPiece = (method, url) => url.pathname === '/api/transfers/file' && url.searchParams.get('offset') === '20';
const others = [
  ['another computer of the account', () => api.setCloudComputer(PC1), () => api.setCloudComputer(PC2)],
  ['a computer on the local network', () => api.setCloudComputer(PC1), () => api.setCloudComputer(onNetwork.id)],
  ['another computer on the local network', lanFirstOnly, () => current.api.setPairing(lanSecond.pairing)],
];
for (const [where, useFirst, useSecond] of others) {
  finding('F-113', `a file that was fetched from one computer is not handed out as the file of ${where}`, async () => {
    useFirst();
    await download(ALIKE);
    assert.equal(state(ALIKE).done, true, JSON.stringify(toasts));
    assert.equal(offered(), ALIKE_FIRST);
    useSecond();
    await download(ALIKE);
    assert.equal(state(ALIKE).done, true, JSON.stringify(toasts));
    assert.equal(shared.length, 2);
    assert.equal(offered(), ALIKE_SECOND, 'the user asked the second computer for its file and was given the first computer\'s');
    assert.equal(offered(shared[0]), ALIKE_FIRST, 'the copy of the first computer\'s file was written over');
  });

  finding('F-113', `a download that stopped half way is not continued with the file of ${where}`, async () => {
    useFirst();
    const held = first.holdNext(isThirdPiece);
    const running = download(ALIKE);
    await until(() => held.reached);
    useSecond();
    held.release();
    assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
    assert.equal(state(ALIKE).error, true);
    toasts.length = 0;
    await download(ALIKE);
    assert.equal(state(ALIKE).done, true, JSON.stringify(toasts));
    assert.equal(offered(), ALIKE_SECOND, 'the file is not the second computer\'s from end to end');
    // Back on the first computer its own half is still there, and is what gets finished.
    useFirst();
    first.log.length = 0;
    await download(ALIKE);
    assert.equal(state(ALIKE).done, true, JSON.stringify(toasts));
    assert.equal(offered(), ALIKE_FIRST);
    assert.ok(!startedOver(first.log), 'the half that was already here was fetched again');
  });

  finding('F-113', `a file can be fetched from ${where} while the download from the computer the user left is still stopping`, async () => {
    useFirst();
    const held = first.holdNext(isThirdPiece);
    const old = download(ALIKE);
    await until(() => held.reached);
    useSecond();
    await download(ALIKE);
    assert.equal(state(ALIKE).done, true, `asking the second computer for the file did nothing: ${JSON.stringify(toasts)}`);
    assert.equal(shared.length, 1);
    assert.equal(offered(), ALIKE_SECOND);
    held.release();
    assert.equal((await settled(old, 5000))[0], 'resolved', 'the download from the first computer neither finished nor failed');
    assert.equal(state(ALIKE).done, true, 'the download the user left behind changed what is shown for the new one');
    assert.equal(shared.length, 1, 'the download the user left behind offered a file for sharing');
  });
}

test('asking twice for a file that is on its way from the selected computer starts one download', async () => {
  const held = first.holdNext(isThirdPiece);
  const running = download(ALIKE);
  await until(() => held.reached);
  const sent = first.transfers().length;
  await download(ALIKE);
  assert.equal(first.transfers().length, sent);
  held.release();
  await running;
  assert.equal(state(ALIKE).done, true, JSON.stringify(toasts));
  assert.equal(shared.length, 1);
  assert.equal(offered(), ALIKE_FIRST);
});

finding('F-113', 'two files that a short hash of path, size and date cannot tell apart are kept apart', async () => {
  await download(TWINS[0]);
  await download(TWINS[1]);
  assert.equal(state(TWINS[1]).done, true, JSON.stringify(toasts));
  assert.equal(shared.length, 2);
  assert.equal(offered(shared[0]), TWIN_FILES[0]);
  assert.equal(offered(), TWIN_FILES[1], 'the second file was taken to be the first, which was already here');
});

// F-114 (finding 14 of the review of stage M1): an answer that was on its way when the user
// switched still comes from the computer the user left. It must not end the transfer as if
// nothing had happened: the file would be offered for sharing, or its path on that computer
// handed to a chat with another.
const lastPieceOf = (content) => String(Math.floor((content.length - 1) / PIECE) * PIECE);
const isLastPiece = (method, url) => url.pathname === '/api/transfers/file' && url.searchParams.get('offset') === lastPieceOf(FIRST);
const leaving = [
  ...switches.map(([where, switchOver, other]) => [`switched to ${where}`, switchOver, other, SWITCHED]),
  ['disconnected', () => api.setCloudComputer(null), second, DISCONNECTED],
];
for (const [what, leave, other, message] of leaving) {
  finding('F-114', `a download is not finished by a last piece that arrives after the user ${what}`, async () => {
    const held = first.holdNext(isLastPiece);
    const running = download();
    await until(() => held.reached);
    leave();
    held.release();
    assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
    assert.deepEqual(shared, [], 'the file was offered for sharing');
    assert.equal(state().error, true, 'the download is shown as finished');
    assert.deepEqual(toasts.map((toast) => toast.message), [message]);
    assertStopped(other, 'the download');
  });

  finding('F-114', `a copy that is already here is not handed out when the computer's answer arrives after the user ${what}`, async () => {
    await download();
    assert.equal(shared.length, 1, JSON.stringify(toasts));
    const held = first.holdNext((method, url) => url.pathname === '/api/transfers/file/stat');
    const running = download();
    await until(() => held.reached);
    leave();
    held.release();
    assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
    assert.equal(shared.length, 1, 'the file was offered for sharing');
    assert.equal(state().error, true, 'the download is shown as finished');
    assert.deepEqual(toasts.map((toast) => toast.message), [message]);
    assertStopped(other, 'the download');
  });

  finding('F-114', `an upload is not reported as done by a last answer that arrives after the user ${what}`, async () => {
    const uri = localFile(first);
    const size = first.state.upload.size;
    other.state.upload = { size, offset: 0 };
    const held = first.holdNext((method, url) => method === 'PUT' && Number(url.searchParams.get('offset')) + PIECE >= size);
    const running = upload(uri);
    running.catch(() => {});
    await until(() => held.reached);
    leave();
    held.release();
    const [outcome, error] = await settled(running, 5000);
    assert.equal(outcome, 'rejected', `the upload ended with a path on the computer the user left: ${JSON.stringify(error)}`);
    assert.equal(error.message, message);
    assertStopped(other, 'the upload');
  });
}

finding('F-114', 'a download from a computer on the local network is not finished by a last piece that arrives after the user paired with another', async () => {
  lanFirstOnly();
  const held = first.holdNext(isLastPiece);
  const running = download();
  await until(() => held.reached);
  current.api.setPairing(lanSecond.pairing);
  held.release();
  assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
  assert.deepEqual(shared, [], 'the file was offered for sharing');
  assert.equal(state().error, true, 'the download is shown as finished');
  assert.deepEqual(toasts.map((toast) => toast.message), [SWITCHED]);
  assertStopped(second, 'the download');
});

// What the review of the fix for F-113 and F-114 found: the card of a file reads what is
// shown for a download, so every state of it has to say which computer the download is
// from (tests/file-card.test.mjs has the card's side). The rest are cases the tests above
// did not reach.
const folders = () => [...new Set([...disk.keys()].filter((uri) => uri.startsWith(`${CACHE}transfers/`)).map((uri) => uri.slice(`${CACHE}transfers/`.length).split('/')[0]).filter(Boolean))];

finding('F-113', 'a transfer names its computer: an account\'s computer by its id, one on the local network by its address', async () => {
  assert.equal(api.requestsForCurrentComputer().computer, PC1);
  api.setCloudComputer(PC2);
  assert.equal(api.requestsForCurrentComputer().computer, PC2);
  lanFirstOnly();
  assert.equal(current.api.requestsForCurrentComputer().computer, `lan:${lanFirst.pairing.baseUrl}`);
});

finding('F-121', 'what is shown for a download says which computer it is from, from the first moment to the last', async () => {
  const seen = [];
  const stop = useTransferStore.subscribe((s) => seen.push(s.downloads[PATH]));
  await download();
  stop();
  assert.equal(state().done, true, JSON.stringify(toasts));
  assert.ok(seen.length >= 3, 'the download was expected to be shown at several moments');
  assert.deepEqual(seen.filter((shown) => shown?.computer !== PC1), []);
  // One that fails says it too...
  await download('/home/user/none.txt');
  assert.equal(state('/home/user/none.txt').error, true);
  assert.equal(state('/home/user/none.txt').computer, PC1);
  // ...and so does one from a computer on the local network.
  lanFirstOnly();
  await download(ALIKE);
  assert.equal(state(ALIKE).done, true, JSON.stringify(toasts));
  assert.equal(state(ALIKE).computer, `lan:${lanFirst.pairing.baseUrl}`);
});

finding('F-121', 'a download that stopped because the user left is shown as a failed download from the computer it was started on', async () => {
  const held = first.holdNext(isThirdPiece);
  const running = download(ALIKE);
  await until(() => held.reached);
  api.setCloudComputer(PC2);
  held.release();
  assert.equal((await settled(running, 5000))[0], 'resolved', 'the download neither finished nor failed');
  assert.equal(state(ALIKE).error, true);
  assert.equal(state(ALIKE).computer, PC1, 'the failure would show on the card of the computer the user switched to');
});

finding('F-113', 'the folder a download is kept in is named by a hash in full', async () => {
  await download();
  await download(ALIKE);
  assert.equal(folders().length, 2);
  for (const name of folders()) assert.match(name, /^[0-9a-f]{64}$/);
});

test('a file that changed on the computer is fetched anew, whether its size or only its date changed', async () => {
  try {
    await download();
    assert.equal(offered(), FIRST, JSON.stringify(toasts));
    const longer = `${FIRST.toUpperCase()}, and then some more`;
    first.files[PATH] = longer;
    first.log.length = 0;
    await download();
    assert.equal(shared.length, 2, JSON.stringify(toasts));
    assert.equal(offered(), longer, 'the copy from before the file grew was handed out');
    assert.ok(startedOver(first.log));
    const rewritten = longer.toLowerCase();
    first.files[PATH] = rewritten;
    first.state.modified = DATE + 60;
    await download();
    assert.equal(shared.length, 3, JSON.stringify(toasts));
    assert.equal(offered(), rewritten, 'the copy from before the file was written again was handed out');
    assert.equal(offered(shared[1]), longer);
    assert.equal(offered(shared[0]), FIRST);
  } finally {
    first.files[PATH] = FIRST;
  }
});

finding('F-113', 'of three downloads of one path, from one computer, then another, then the first again, only the last one counts', async () => {
  await switchBackDuringDownload();
});

finding('F-121', 'the file card identifies the computer after switching back', async () => {
  const shown = await switchBackDuringDownload();
  assert.equal(shown.computer, PC1);
});

async function switchBackDuringDownload() {
  const heldFirst = first.holdNext(isThirdPiece);
  const one = download(ALIKE);
  await until(() => heldFirst.reached);
  api.setCloudComputer(PC2);
  const heldSecond = second.holdNext(isThirdPiece);
  const two = download(ALIKE);
  await until(() => heldSecond.reached);
  api.setCloudComputer(PC1);
  // The first computer's half is here; the third download finishes it.
  await download(ALIKE);
  assert.equal(state(ALIKE).done, true, `asking the first computer again did nothing: ${JSON.stringify(toasts)}`);
  assert.equal(shared.length, 1);
  assert.equal(offered(), ALIKE_FIRST);
  const shown = state(ALIKE);
  const sent = [first.transfers().length, second.transfers().length];
  heldFirst.release();
  heldSecond.release();
  assert.equal((await settled(one, 5000))[0], 'resolved', 'the first download neither finished nor failed');
  assert.equal((await settled(two, 5000))[0], 'resolved', 'the second download neither finished nor failed');
  assert.equal(state(ALIKE), shown, 'a download that was replaced changed what is shown');
  assert.equal(shared.length, 1, 'a download that was replaced offered a file for sharing');
  assert.equal(offered(), ALIKE_FIRST);
  assert.deepEqual([first.transfers().length, second.transfers().length], sent, 'a download that was replaced went on asking for the file');
  return shown;
}

finding('F-113', 'a download that was replaced while it was asking about the file does not go on to fetch it', async () => {
  const held = first.holdNext((method, url) => url.pathname === '/api/transfers/file/stat');
  const old = download(ALIKE);
  await until(() => held.reached);
  api.setCloudComputer(PC2);
  await download(ALIKE);
  assert.equal(state(ALIKE).done, true, `asking the second computer for the file did nothing: ${JSON.stringify(toasts)}`);
  // The user is back on the first computer when it answers, so the answer itself is in order.
  api.setCloudComputer(PC1);
  const shown = state(ALIKE);
  const sent = first.transfers().length;
  held.release();
  assert.equal((await settled(old, 5000))[0], 'resolved', 'the first download neither finished nor failed');
  assert.equal(first.transfers().length, sent, 'a download that was replaced went on to fetch the file');
  assert.equal(state(ALIKE), shown, 'a download that was replaced changed what is shown');
  assert.equal(shared.length, 1);
  assert.equal(offered(), ALIKE_SECOND);
});

finding('F-113', 'asking for a file after disconnecting fails at once, also while its download from the computer the user left is still stopping', async () => {
  const held = first.holdNext(isThirdPiece);
  const old = download(ALIKE);
  await until(() => held.reached);
  api.setCloudComputer(null);
  await download(ALIKE);
  assert.equal(state(ALIKE).error, true, 'the tap was ignored');
  assert.deepEqual(toasts.map((toast) => toast.message), ['Not connected to a computer']);
  const shown = state(ALIKE);
  held.release();
  assert.equal((await settled(old, 5000))[0], 'resolved', 'the download from the computer the user left neither finished nor failed');
  assert.equal(state(ALIKE), shown, 'the download the user left behind changed what is shown');
  assert.deepEqual(shared, []);
});

test('a request that is not part of a transfer is answered as before when the user switches meanwhile', async () => {
  const held = first.holdNext((method, url) => url.pathname === '/api/meta');
  const asked = api.request('/api/meta');
  await until(() => held.reached);
  api.setCloudComputer(PC2);
  held.release();
  assert.deepEqual(await settled(asked, 5000), ['resolved', { features: { file_digest: 1 } }]);
});
