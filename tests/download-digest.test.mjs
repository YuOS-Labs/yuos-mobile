// F-21: a downloaded file is handed out only when its SHA-256 is the one the computer named.
// Files are opened with `services/transfers.ts` as the card of a file does, from computers that
// are chosen through `stores/authStore.ts` and reached over real sockets on this machine: paired
// directly on the local network, or claimed for the account and reached through the relay. The computers here do what the protocol says and nothing older: without `digest=1`
// or `sha256` they answer 426. A computer stops answering after LIMIT transfer requests, so a
// phone that asks without end fails a test and does not hang it.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { gate, finding, replace, restart, b64, random, settled, sleep, until, text, utf8 } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { directComputer, directPairing, stableId } from './support/bindings.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import { disk, CACHE, reset as resetDisk } from './stubs/expo-file-system.mjs';
import { shared } from './stubs/react-native.mjs';

replace('stores/toastStore');
const { toasts } = await import('./stubs/local/stores__toastStore.mjs');

const MIB = 1024 * 1024;
const LIMIT = 60;
const PATH = '/home/user/hello.txt';
/** The sample of the protocol. */
const HELLO = 'hello\n';
const HELLO_SHA = '5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03';
const EMPTY_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

test('the digests written here are those of the samples', () => {
  assert.equal(sha(utf8(HELLO)), HELLO_SHA);
  assert.equal(sha(utf8('')), EMPTY_SHA);
});

// ── The computers ────────────────────────────────────────────────────────────
const error = (status, code) => ({ status, body: JSON.stringify({ error: 'made-up text', code }) });
function fileServer() {
  const pc = {
    reset() {
      Object.assign(pc, {
        features: { file_digest: 1 }, metaStatus: 200, metaReads: 0,
        /** Real path -> { bytes, name, modified, sha }; `sha` is a wrong digest to report. */
        files: new Map(), links: new Map(),
        /** How many of the next `stat` requests find the digest not ready yet. */
        hashing: 0,
        /** No request gets an answer: the connection is cut. */
        down: false,
        /** Called before an answer; what it returns is the answer: 'drop' or { status, body }. */
        onStat: null, onRead: null,
        stats: [], reads: [], unversioned: 0, runaway: false,
      });
      pc.put(HELLO);
    },
    put(content, path = PATH, more = {}) {
      const bytes = typeof content === 'string' ? utf8(content) : content;
      pc.files.set(path, { bytes, name: path.split('/').pop(), modified: 1_766_000_000, ...more });
    },
    forget() { pc.stats.length = pc.reads.length = 0; },
    transfer(url) {
      if (pc.stats.length + pc.reads.length >= LIMIT) {
        pc.runaway = true;
        return error(400, 'enough');
      }
      const query = url.searchParams;
      const asked = query.get('path');
      const path = pc.links.get(asked) ?? asked;
      if (url.pathname === '/api/transfers/file/stat') {
        pc.stats.push({ path: asked });
        if (query.get('digest') !== '1') { pc.unversioned++; return error(426, 'version_mismatch'); }
        const answer = pc.onStat?.();
        if (answer) return answer;
        const file = pc.files.get(path);
        if (!file) return error(404, 'not_found');
        const size = file.bytes.length;
        if (pc.hashing-- > 0) return { status: 202, body: JSON.stringify({ state: 'hashing', size, hashed: 0 }) };
        const digest = 'sha' in file ? file.sha : sha(file.bytes);
        return { status: 200, body: JSON.stringify({ state: 'ready', name: file.name, size, modified: file.modified, path, sha256: digest }) };
      }
      if (url.pathname !== '/api/transfers/file') return error(404, 'not_found');
      assert.match(query.get('offset') ?? '', /^\d+$/, 'offset must be explicit and non-negative');
      assert.ok(Number.isSafeInteger(Number(query.get('offset'))));
      const read = { path: asked, offset: Number(query.get('offset')), length: Number(query.get('length')), sha256: query.get('sha256') };
      pc.reads.push(read);
      if (read.sha256 === null) { pc.unversioned++; return error(426, 'version_mismatch'); }
      const answer = pc.onRead?.(read);
      if (answer) return answer;
      const file = pc.files.get(path);
      if (!file) return error(404, 'not_found');
      if (read.sha256 !== sha(file.bytes)) return error(409, 'file_changed');
      if (!(read.offset >= 0 && read.offset < file.bytes.length && read.length >= 1 && read.length <= 2 * MIB)) return error(400, 'bad_range');
      return { status: 200, body: file.bytes.slice(read.offset, read.offset + read.length) };
    },
    answer(target) {
      const url = new URL(target, 'http://computer');
      if (pc.down) return 'drop';
      if (url.pathname.startsWith('/api/transfers/')) return pc.transfer(url);
      if (url.pathname !== '/api/meta') return { status: 200, body: '{}' };
      pc.metaReads++;
      if (pc.metaStatus !== 200) return error(pc.metaStatus, 'not_now');
      return { status: 200, body: JSON.stringify({ hostname: 'PC', model: 'm', provider: 'p', version: '1', features: pc.features }) };
    },
  };
  pc.reset();
  return pc;
}

// Computers on the local network, paired directly. Their files can be of any size and content.
const listeners = [];
async function onLan() {
  const pc = fileServer();
  const listener = await directComputer(({ path }) => pc.answer(path));
  listeners.push(listener);
  pc.code = listener.code;
  /** The id the app has for the computer. */
  pc.id = listener.id;
  return pc;
}
const pc = await onLan();
const other = await onLan();

// A computer of an account, reached through the relay. Its files are short texts.
const relayed = fileServer();
const key = random(32);
const relayEnd = computer(key, {
  respond: ({ path }) => {
    const { status, body } = relayed.answer(path);
    return { status, body: typeof body === 'string' ? body : text(body) };
  },
});
const device = { id: 'dev-1', name: 'PC dev-1', online: true, pc_public_key: b64(publicKey(key)) };
relayed.id = stableId(key);
let claimed = false;
const cloudServer = await startCloud({
  api: ({ path }) => {
    if (path === '/v1/sessions') return { json: ACCOUNT };
    if (path === '/v1/devices') return { json: { devices: claimed ? [device] : [] } };
    if (path === '/v1/pairings/pair-1/claim') { claimed = true; return { json: device }; }
    return { json: {} };
  },
  relay: (socket, req) => relayEnd.accept(socket, req),
});

// ── The app ──────────────────────────────────────────────────────────────────
let app = null;
const auth = () => app.auth.getState();
/** Starts the app; the keychain and the files are what an earlier run left. */
async function launch() {
  app?.cloud.closeRelay();
  const load = restart();
  app = {
    auth: (await load('stores/authStore.ts')).useAuthStore,
    cloud: await load('services/cloud.ts'),
    transfers: (await load('services/transfers.ts')).useTransferStore,
    pairDirect: await directPairing(load),
  };
  await auth().restoreToken();
}
/** Goes to a computer the phone has; its details have been read again when this returns. */
async function select(target) {
  const before = target.metaReads;
  await auth().selectComputer(target.id);
  assert.equal(auth().computer?.id, target.id);
  await until(() => target.metaReads > before);
  await sleep(30);
}
/** Scans the code a computer on the local network shows and opens it. */
async function use(target) {
  assert.equal(await app.pairDirect(target), target.id);
  await select(target);
}
beforeEach(async () => {
  keychain.reset();
  resetDisk();
  shared.length = toasts.length = 0;
  claimed = false;
  for (const each of [pc, other, relayed]) each.reset();
  await launch();
  await use(pc);
});
after(() => {
  app?.cloud.closeRelay();
  cloudServer.close();
  for (const listener of listeners) listener.close();
});
async function useRelayed() {
  await auth().signIn(ACCOUNT.email, 'pw');
  await auth().addComputer(`yuos://bind?p=pair-1&k=${device.pc_public_key}&t=${b64(random(32))}`);
  await auth().selectComputer(relayed.id);
  assert.equal(auth().computer?.id, relayed.id);
}

// The app pauses for one second between two questions about a digest, and for 1 to 15 seconds
// before it tries again after a failure. While `quick` is on, the timers of that length that
// `services/transfers.ts` sets run at once. The time a connection is given to come about is of
// the same length and is left as it is: a download may have to connect again.
const realSetTimeout = globalThis.setTimeout;
let quick = false;
/** Whether the code that is setting a timer is that file itself, not something it called or waits for. */
const setByTransfers = () => {
  const caller = new Error().stack.split('\n').slice(1).find((frame) => !frame.includes('download-digest.test.mjs'));
  return /[\\/]services[\\/]transfers\.ts/.test(caller ?? '');
};
globalThis.setTimeout = (callback, ms, ...args) => {
  if (!quick || !(ms >= 900 && ms <= 15_000) || !setByTransfers()) return realSetTimeout(callback, ms, ...args);
  return realSetTimeout(callback, 1, ...args);
};
after(() => { globalThis.setTimeout = realSetTimeout; });

/** Taps a file and waits until the app is done with it. */
async function open(path = PATH, { skipPauses = true } = {}) {
  quick = skipPauses;
  try {
    const [outcome] = await settled(app.transfers.getState().open(path), 20_000);
    assert.equal(outcome, 'resolved', 'the download neither finished nor failed');
  } finally {
    quick = false;
  }
  for (const each of [pc, other, relayed]) assert.ok(!each.runaway, `the phone sent more than ${LIMIT} requests for one file`);
}
const state = (path = PATH) => app.transfers.getState().downloads[path];
const offsets = (from = pc) => from.reads.map(({ offset }) => offset);
/** The files in the download cache: [uri, bytes]. */
const stored = () => [...disk].filter(([uri, bytes]) => bytes instanceof Uint8Array && uri.startsWith(`${CACHE}transfers/`));
const uriOf = (entry = shared.at(-1)) => entry.content.url;
const same = (actual, expected) => assert.ok(Buffer.from(actual ?? []).equals(Buffer.from(expected)), 'the content is not that of the file');

/** Opens a file, which has to work: it is shared once more, with this content. */
async function assertOpens(content = HELLO, path = PATH, options) {
  const before = shared.length;
  await open(path, options);
  assert.deepEqual(toasts, [], 'the download reported an error');
  assert.equal(state(path)?.done, true, 'the download did not finish');
  assert.equal(shared.length, before + 1, 'the file goes to the share panel once');
  same(disk.get(uriOf()), typeof content === 'string' ? utf8(content) : content);
}
/** Opens a file, which must not work: nothing is shared and the user is told once. */
async function assertRefused(path = PATH) {
  const before = shared.length;
  await open(path);
  assert.equal(shared.length, before, 'a file was shared');
  assert.equal(state(path)?.error, true, 'the download is not marked as failed');
  assert.ok(!state(path).done, 'the download is shown as finished');
  assert.equal(toasts.length, 1, `expected one message: ${JSON.stringify(toasts)}`);
  assert.equal(toasts[0].type, 'error');
}
/**
 * The phone was stopped while it had only `part` of the file. Where the app keeps the copy
 * is learned from a finished download; the protocol gives the name of the unfinished file.
 */
async function leavePart(part, path = PATH) {
  await open(path);
  assert.equal(shared.length, 1, `setup: the file could not be downloaded: ${JSON.stringify(toasts)}`);
  const uri = uriOf();
  disk.delete(uri);
  disk.set(`${uri.slice(0, uri.lastIndexOf('/') + 1)}download.part`, utf8(part));
  shared.length = 0;
  for (const each of [pc, relayed]) each.forget();
  await launch();
}

// ── Which version the computer knows ─────────────────────────────────────────

function assertNothingAsked(at = pc) {
  assert.deepEqual([...at.stats, ...at.reads], [], 'the computer was asked for a file although it does not know digests');
  assert.match(toasts[0].message, /update/i);
  assert.match(toasts[0].message, /computer/i);
}
for (const [what, features] of [['no features', undefined], ['features without this one', { approval_statement: 2, enrollment_code: 2 }]]) {
  finding('F-21', `a computer that reports ${what} is asked again, then the user is told to update it`, async () => {
    pc.features = features;
    await select(pc);
    const before = pc.metaReads;
    await assertRefused();
    assertNothingAsked();
    assert.ok(pc.metaReads > before, 'the app did not look at the version again');
    // Only downloads are off.
    assert.equal(auth().computer?.id, pc.id);
  });
}
for (const value of [0, 2, '1', true, null]) {
  finding('F-21', `nothing is downloaded from a computer with version ${JSON.stringify(value)} of the digest`, async () => {
    pc.features = { file_digest: value };
    await select(pc);
    await assertRefused();
    assertNothingAsked();
  });
}

finding('F-21', 'nothing is downloaded while the version of the computer cannot be read', async () => {
  pc.metaStatus = 500;
  const before = pc.metaReads;
  await launch();
  await until(() => pc.metaReads > before);
  await sleep(50);
  await assertRefused();
  assert.deepEqual([...pc.stats, ...pc.reads], []);
});

finding('F-21', 'a computer that was updated since the app connected can be used at once', async () => {
  pc.features = undefined;
  await select(pc);
  pc.features = { file_digest: 1 };
  await assertOpens();
});

finding('F-21', 'the version of one computer does not count for another', async () => {
  await assertOpens();
  other.features = undefined;
  await use(other);
  await assertRefused();
  assertNothingAsked(other);
});

finding('F-21', 'a computer that says the phone is too old is not asked again', async () => {
  pc.onStat = () => ({ status: 426, body: JSON.stringify({ error: 'Update Yu on your phone.', code: 'version_mismatch' }) });
  await assertRefused();
  assert.equal(pc.unversioned, 0, 'the phone did not ask for a digest');
  assert.equal(pc.stats.length, 1);
  assert.match(toasts[0].message, /update/i);
});

// ── What the phone asks for ──────────────────────────────────────────────────

finding('F-21', 'the digest is asked for first, and every piece is asked for with it', async () => {
  const path = '/home/user/报告 & notes #1.bin';
  const content = Buffer.alloc(MIB + 6, 'made-up content ');
  pc.put(content, path);
  await assertOpens(content, path);
  assert.deepEqual(pc.stats, [{ path }]);
  assert.deepEqual(offsets(), [0, MIB]);
  assert.equal(pc.reads[0].length, MIB);
  assert.deepEqual(pc.reads.map((read) => read.sha256), [sha(content), sha(content)]);
  assert.equal(pc.unversioned, 0);
});

finding('F-21', 'while the computer works out the digest the phone goes on asking, then downloads', async () => {
  pc.hashing = 12; // more often than a failed request is tried
  const early = [];
  pc.onStat = () => { if (state()?.done || state()?.error || pc.reads.length) early.push(pc.stats.length); };
  await assertOpens();
  assert.deepEqual(early, [], 'the download went on before the digest was there');
  assert.equal(pc.stats.length, 13);
  assert.deepEqual(offsets(), [0]);
});

finding('F-21', 'the phone lets a second pass before it asks for the digest again', async () => {
  pc.hashing = 2;
  const asked = [];
  pc.onStat = () => { asked.push(performance.now()); };
  await assertOpens(HELLO, PATH, { skipPauses: false });
  assert.equal(asked.length, 3);
  for (const gap of [asked[1] - asked[0], asked[2] - asked[1]]) {
    assert.ok(gap >= 900 && gap <= 3000, `the phone asked again after ${Math.round(gap)} ms`);
  }
});

finding('F-21', 'the phone stops asking for the digest when the user goes to another computer', async () => {
  pc.hashing = Infinity;
  const running = open(PATH, { skipPauses: false });
  let ended = false;
  running.catch(() => {}).then(() => { ended = true; });
  await until(() => ended || pc.stats.length >= 2, 5000).catch(() => {});
  assert.ok(pc.stats.length >= 2, 'the phone did not ask a second time');
  await use(other);
  const asked = pc.stats.length;
  await running;
  assert.equal(pc.stats.length, asked);
  assert.deepEqual([...pc.reads, ...other.stats, ...other.reads], []);
  assert.deepEqual(shared, []);
});

for (const [what, value] of [['no digest', undefined], ['a digest in capitals', HELLO_SHA.toUpperCase()], ['half a digest', HELLO_SHA.slice(32)]]) {
  finding('F-21', `a file is not shared when the computer names ${what}`, async () => {
    pc.put(HELLO, PATH, { sha: value });
    await assertRefused();
    assert.equal(pc.unversioned, 0, 'the phone did not ask for a digest');
  });
}

// ── Going on with a part ─────────────────────────────────────────────────────

finding('F-21', 'with the first 3 bytes of the sample here only the rest is fetched', async () => {
  await leavePart('hel');
  await assertOpens();
  assert.equal(pc.reads.length, 1);
  assert.equal(pc.reads[0].offset, 3);
  assert.equal(pc.reads[0].sha256, HELLO_SHA);
  assert.equal(stored().length, 1, 'the unfinished file is still here');
});

finding('F-21', 'a download that lost its connection goes on where it was, also after the app was restarted', async () => {
  const content = Buffer.alloc(MIB + 6, 'made-up content ');
  pc.put(content);
  pc.onRead = ({ offset }) => (offset > 0 ? 'drop' : undefined);
  await assertRefused();
  assert.ok(offsets().length > 2, 'the lost piece was not tried again');
  assert.deepEqual(offsets(), [0, ...offsets().slice(1).map(() => MIB)]);
  assert.deepEqual(stored().map(([uri, bytes]) => [uri.split('/').pop(), bytes.length]), [['download.part', MIB]]);
  toasts.length = 0;
  pc.onRead = null;
  pc.forget();
  await launch();
  await assertOpens(content);
  assert.deepEqual(offsets(), [MIB]);
});

finding('F-21', 'a part that is already whole is checked and shared without a request for content', async () => {
  await leavePart(HELLO);
  await assertOpens();
  assert.deepEqual(offsets(), []);
});

for (const [what, part, expected] of [['a damaged part', 'hXl', [3, 0]], ['a damaged part of full length', 'hellO\n', [0]], ['a part that is too long', 'hello\nhello\n', [0]]]) {
  finding('F-21', `${what} is thrown away and the file fetched from the start`, async () => {
    await leavePart(part);
    await assertOpens();
    assert.deepEqual(offsets(), expected);
  });
}

// ── A file that changes on the computer ──────────────────────────────────────

finding('F-21', 'when the file became another of the same size and date, its new version is fetched from the start', async () => {
  await leavePart('hel');
  pc.onRead = () => {
    pc.onRead = null;
    pc.put('HELLO!');
  };
  await assertOpens('HELLO!');
  assert.deepEqual(offsets(), [3, 0]);
  assert.deepEqual(pc.reads.map((read) => read.sha256), [HELLO_SHA, sha(utf8('HELLO!'))]);
  assert.equal(pc.stats.length, 2);
  assert.deepEqual(stored().map(([, bytes]) => text(bytes)), ['HELLO!'], 'the part of the old version is still here');
});

finding('F-21', 'when the computer only forgot the digest, the download goes on where it was', async () => {
  await leavePart('hel');
  pc.onRead = () => {
    pc.onRead = null;
    return error(409, 'file_changed');
  };
  await assertOpens();
  assert.deepEqual(offsets(), [3, 3]);
  assert.equal(pc.stats.length, 2);
});

finding('F-21', 'a file that changes while its digest is worked out is asked about again', async () => {
  pc.onStat = () => {
    pc.onStat = null;
    return error(409, 'file_changed');
  };
  await assertOpens();
  assert.equal(pc.stats.length, 2);
});

/** The file changes just before each of the next `times` pieces is read. */
function keepChanging(times) {
  let version = 0;
  pc.onRead = () => { if (version < times) pc.put(`text ${++version}`); };
}
finding('F-21', 'a file that changed three times is still downloaded', async () => {
  keepChanging(3);
  await assertOpens('text 3');
  assert.deepEqual(offsets(), [0, 0, 0, 0]);
});

finding('F-21', 'a file that goes on changing is given up after three new starts', async () => {
  keepChanging(Infinity);
  await assertRefused();
  assert.deepEqual(offsets(), [0, 0, 0, 0]);
  assert.match(toasts[0].message, /chang/i);
});

finding('F-21', 'a computer that calls the same file changed every time is not asked without end', async () => {
  pc.onRead = () => error(409, 'file_changed');
  await assertRefused();
  // The number of new starts is fixed above; this is only an outer bound.
  assert.ok(pc.reads.length >= 2 && pc.reads.length <= 10, `the content was asked for ${pc.reads.length} times`);
});

finding('F-21', 'a conflict of a kind the phone does not know ends the download', async () => {
  pc.onRead = () => error(409, 'something_else');
  await assertRefused();
  assert.deepEqual(offsets(), [0]);
});

// ── Content that is not what the digest says ─────────────────────────────────

/** The next `times` pieces arrive with one byte changed. */
function damage(times) {
  pc.onRead = () => (times-- > 0 ? { status: 200, body: 'hellO\n' } : undefined);
}
finding('F-21', 'content that does not match the digest is fetched once more from the start', async () => {
  damage(1);
  await assertOpens();
  assert.deepEqual(offsets(), [0, 0]);
});

finding('F-21', 'content that does not match twice is not shared, then or later', async () => {
  damage(Infinity);
  await assertRefused();
  assert.deepEqual(offsets(), [0, 0]);
  toasts.length = 0;
  pc.onRead = null;
  await launch();
  await assertOpens();
});

// ── An empty file ────────────────────────────────────────────────────────────

finding('F-21', 'an empty file is checked and shared without a request for content', async () => {
  pc.put('');
  await assertOpens('');
  assert.ok(disk.get(uriOf()) instanceof Uint8Array, 'there is no file');
  await assertOpens('');
  assert.deepEqual(offsets(), []);
});

finding('F-21', 'an empty file with the digest of another is not shared', async () => {
  pc.put('', PATH, { sha: HELLO_SHA });
  await assertRefused();
  assert.equal(pc.unversioned, 0, 'the phone did not ask for a digest');
  assert.deepEqual(offsets(), []);
});

// ── A copy that is already here ──────────────────────────────────────────────

finding('F-21', 'a finished copy is opened again after a look at the digest, without its content', async () => {
  await assertOpens();
  await assertOpens();
  await launch();
  // Another date with the same content is the same file.
  pc.put(HELLO, PATH, { modified: 1_777_000_000 });
  await assertOpens();
  assert.equal(pc.stats.length, 3);
  assert.deepEqual(offsets(), [0]);
  assert.equal(new Set(shared.map(uriOf)).size, 1);
});

for (const [what, damaged] of [['of the same length', 'hellO\n'], ['that is too short', 'hel'], ['that is too long', 'hello\nhello\n']]) {
  finding('F-21', `a damaged copy ${what} is thrown away and fetched again`, async () => {
    await assertOpens();
    disk.set(uriOf(), utf8(damaged));
    pc.forget();
    await assertOpens();
    assert.deepEqual(offsets(), [0]);
    assert.deepEqual(stored().map(([, bytes]) => text(bytes)), [HELLO]);
  });
}

finding('F-21', 'a finished copy is not opened while the computer cannot be reached', async () => {
  await assertOpens();
  pc.down = true;
  await assertRefused();
  toasts.length = 0;
  await launch();
  await assertRefused();
});

finding('F-21', 'a file whose own name is that of an unfinished one is downloaded and opened again', async () => {
  pc.put(HELLO, PATH, { name: 'download.part' });
  await assertOpens();
  await assertOpens();
});

// ── Whose copy it is ─────────────────────────────────────────────────────────

finding('F-21', 'two ways to one file share a copy, which is kept by the path the computer names', async () => {
  pc.links.set('/home/user/link.txt', PATH);
  await assertOpens();
  await assertOpens(HELLO, '/home/user/link.txt');
  assert.deepEqual(offsets(), [0]);
  assert.equal(uriOf(shared[1]), uriOf(shared[0]));
});

finding('F-21', 'a link that leads to another file now does not get the copy of the first', async () => {
  const link = '/home/user/link.txt';
  pc.links.set(link, PATH);
  await assertOpens(HELLO, link);
  pc.put(HELLO, '/home/user/second/hello.txt');
  pc.links.set(link, '/home/user/second/hello.txt');
  await assertOpens(HELLO, link);
  assert.deepEqual(offsets(), [0, 0]);
  assert.notEqual(uriOf(shared[1]), uriOf(shared[0]));
});

finding('F-21', 'computers with the same file at the same path each have their own copy', async () => {
  await assertOpens();
  await useRelayed();
  await assertOpens(HELLO, PATH, { skipPauses: false });
  assert.deepEqual(offsets(relayed), [0], 'the copy of the other computer was used');
  assert.notEqual(uriOf(shared[1]), uriOf(shared[0]));
  // Forgetting the first computer takes its copy away and not the second's.
  await select(pc);
  await auth().removeDirectComputer(pc.id);
  assert.deepEqual(stored().map(([uri]) => uri), [uriOf(shared[1])]);
  await auth().selectComputer(relayed.id);
  await assertOpens(HELLO, PATH, { skipPauses: false });
  assert.deepEqual(offsets(relayed), [0], 'the copy was fetched again');
});

finding('F-21', 'a part from one computer is not finished with the file of another', async () => {
  await leavePart('hel');
  await useRelayed();
  await assertOpens(HELLO, PATH, { skipPauses: false });
  assert.deepEqual(offsets(relayed), [0]);
  // The first computer's part is still there to go on with.
  await select(pc);
  await assertOpens();
  assert.deepEqual(offsets(), [3]);
});

// Hold the second response on A until the user has left A and come back.
// Without a replacement the original card is still current, so comparing only
// the computer id or the card identity cannot detect the intervening switch.
for (const replaceDownload of [false, true]) {
  finding('F-21', 'leaving and returning stops the old download ' +
    (replaceDownload ? 'even after a replacement finishes' : 'without a replacement'), async () => {
    const content = Buffer.alloc(2 * MIB + 1, 'sample');
    pc.put(content);
    const held = gate();
    pc.onRead = ({ offset }) => {
      if (offset !== MIB) return;
      pc.onRead = null;
      return held.passed.then(() => ({ status: 200, body: content.subarray(MIB, 2 * MIB) }));
    };
    const running = app.transfers.getState().open(PATH);
    let shown;
    try {
      await until(() => pc.reads.length === 2);
      assert.deepEqual(offsets(), [0, MIB]);
      await useRelayed();
      if (replaceDownload) await assertOpens(HELLO, PATH, { skipPauses: false });
      await select(pc);
      if (replaceDownload) {
        await assertOpens(content);
        shown = state();
      }
    } finally {
      held.open();
      await running;
    }
    if (replaceDownload) {
      assert.equal(state(), shown);
      assert.deepEqual(offsets(), [0, MIB, MIB, 2 * MIB]);
      assert.equal(shared.length, 2);
      same(disk.get(uriOf()), content);
      assert.deepEqual(toasts, []);
    } else {
      assert.equal(state().error, true);
      assert.deepEqual(offsets(), [0, MIB]);
      assert.deepEqual(shared, []);
      assert.deepEqual(stored().map(([uri, bytes]) => [uri.split('/').pop(), bytes.length]), [['download.part', MIB]]);
      same(stored()[0][1], content.subarray(0, MIB));
      toasts.length = 0;
      await assertOpens(content);
      assert.deepEqual(offsets(), [0, MIB, MIB, 2 * MIB]);
    }
  });
}
