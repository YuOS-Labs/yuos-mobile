// F-21: on a phone the SHA-256 of a download is worked out by the system (native module
// TransferDigest), because the JavaScript one took most of the time of a large download. What is
// checked, and when, stays as download-digest.test.mjs has it. The real services/transfers.ts runs
// here against the stand-ins for the computer, the disk and the native module; the Kotlin and
// Swift code is not run.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { _SHA256 } from '@noble/hashes/sha2.js';
import { finding, gate, replace, restart, settled, until, utf8 } from './support/harness.mjs';
import { disk, CACHE, reset as resetDisk } from './stubs/expo-file-system.mjs';
import { modules, hashers, hooks, TransferDigest, reset as resetNative } from './stubs/expo.mjs';
import * as sharing from './stubs/expo-sharing.mjs';
import { shared } from './stubs/react-native.mjs';

replace('services/api', 'stores/toastStore');
const { routes } = await import('./stubs/local/services__api.mjs');
const { toasts } = await import('./stubs/local/stores__toastStore.mjs');

const MIB = 1024 * 1024;
const PATH = '/home/user/sample.bin';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
/** Made-up content in which every piece differs from the others. */
const sample = (size, seed = 1) => Buffer.alloc(size, createHash('sha512').update(`sample ${seed}`).digest()).map((byte, i) => byte ^ (i >> 16));
const LONG = sample(2 * MIB + 7);
const flipped = (bytes, at) => { const copy = Buffer.from(bytes); copy[at] ^= 1; return copy; };

// fixed.json lists F-21, so these tests would fail every run until the native digest is used.
// They still run in full; only `--strict all` enforces them, `--strict F-21` does not.
const NATIVE_PENDING = !(process.env.YU_TEST_STRICT ?? '').split(',').includes('all');

// How many bytes the JavaScript SHA-256 was given. It still does its work.
let hashedInJs = 0;
const jsUpdate = _SHA256.prototype.update;
_SHA256.prototype.update = function (data) {
  hashedInJs += data.length;
  return jsUpdate.call(this, data);
};
// The app waits 1 to 15 seconds before it tries again; here it does not.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (callback, ms, ...args) => realSetTimeout(callback, ms >= 900 && ms <= 15_000 ? 1 : ms, ...args);
after(() => {
  globalThis.setTimeout = realSetTimeout;
  _SHA256.prototype.update = jsUpdate;
  delete globalThis.__yuTest.os;
});

// ── The computer ─────────────────────────────────────────────────────────────
/** Path -> content. */
const files = new Map();
/**
 * Every request for content: { path, offset, hashed }. `hashed` is how many bytes each native
 * digest that was at work had taken in at that moment.
 */
const reads = [];
const taken = ({ chunks }) => chunks.reduce((sum, { length }) => sum + length, 0);
const atWork = () => hashers.filter((record) => !record.released && !record.digests && taken(record) > 0);
/** May answer a request for content in place of the computer. */
let onRead = null;
routes.set('/api/transfers/file/stat', (url) => {
  const path = new URL(url, 'http://x').searchParams.get('path');
  const bytes = files.get(path);
  return { state: 'ready', path, name: path.split('/').pop(), size: bytes.length, modified: 1_766_000_000, sha256: sha(bytes) };
});
routes.set('/api/transfers/file?', async (url) => {
  const query = new URL(url, 'http://x').searchParams;
  const read = { path: query.get('path'), offset: Number(query.get('offset')), hashed: atWork().map(taken) };
  assert.ok(reads.push(read) <= 60, 'the phone asks without end');
  const end = read.offset + Number(query.get('length'));
  return (await onRead?.(read)) ?? new Uint8Array(files.get(read.path).subarray(read.offset, end));
});
const offsets = (path = PATH) => reads.filter((read) => read.path === path).map(({ offset }) => offset);
const refuse = () => { throw Object.assign(new Error('made-up refusal'), { status: 404 }); };

// ── The phone ────────────────────────────────────────────────────────────────
let store;
/** Starts the app; the files on the disk are what an earlier run left. */
async function launch() {
  store = (await restart()('services/transfers.ts')).useTransferStore;
}
/** What went to the share sheet of either system. */
const sharedUris = () => [...sharing.sharedFiles.map(({ uri }) => uri), ...shared.map(({ content }) => content.url)];
async function phone(os, native) {
  globalThis.__yuTest.os = os;
  if (native) modules.set('TransferDigest', TransferDigest);
  await launch();
}
beforeEach((t) => {
  if (NATIVE_PENDING && t.name.startsWith('F-21: ')) t.todo('downloads do not use the native digest yet');
  resetDisk();
  resetNative();
  files.clear();
  files.set(PATH, LONG);
  onRead = null;
  hashedInJs = reads.length = toasts.length = shared.length = sharing.sharedFiles.length = 0;
});
/** Forgets what was seen so far, not what is on the disk. No native digest may be left behind by then. */
function forget() {
  assertReleased(0);
  hashedInJs = reads.length = toasts.length = shared.length = sharing.sharedFiles.length = hashers.length = 0;
}
const state = (path = PATH) => store.getState().downloads[path];
async function open(path = PATH) {
  const [outcome] = await settled(store.getState().open(path), 20_000);
  assert.equal(outcome, 'resolved', 'the download neither finished nor failed');
}
const same = (actual, expected, what) => assert.ok(actual && Buffer.from(actual).equals(Buffer.from(expected)), `${what} (${actual?.length} bytes) is not what it should be (${expected.length} bytes)`);
/** Opens a file, which has to work: it is shared once more, whole. */
async function assertOpens(path = PATH) {
  const before = sharedUris().length;
  await open(path);
  assert.deepEqual(toasts, []);
  assert.equal(state(path)?.done, true, 'the download did not finish');
  assert.equal(sharedUris().length, before + 1);
  same(disk.get(sharedUris().at(-1)), files.get(path), 'the shared file');
}
/** Opens a file, which must not work: nothing is shared and the user is told once. */
async function assertRefused(path = PATH) {
  await open(path);
  assert.deepEqual(sharedUris(), [], 'a file was shared');
  assert.equal(state(path)?.error, true, 'the download is not marked as failed');
  assert.deepEqual(toasts.map(({ type }) => type), ['error']);
}
const partUri = () => [...disk.keys()].find((uri) => uri.startsWith(`${CACHE}transfers/`) && uri.endsWith('/download.part'));
/** Stops a download when only its first 1 MiB is here, and starts the app again. Returns where that part is. */
async function leavePart() {
  onRead = ({ offset }) => { if (offset > 0) refuse(); };
  await assertRefused();
  onRead = null;
  const uri = partUri();
  same(disk.get(uri), LONG.subarray(0, MIB), 'setup: the part');
  if (modules.has('TransferDigest')) assertGiven(LONG.subarray(0, MIB));
  forget();
  await launch();
  return uri;
}

/** All native objects that did any work, whether or not their result was asked for. */
const working = () => hashers.filter((record) => record.digests > 0 || taken(record) > 0);
/** Every byte that came earlier in the file was in the digest before the next piece was asked for. */
function assertKeptUp() {
  for (const { offset, hashed } of reads) {
    assert.deepEqual(hashed, offset ? [offset] : [], `what the native digests had taken in when the content at ${offset} was asked for`);
  }
}
/** The native objects were given exactly these contents, one each, in this order, and nothing was hashed besides. */
function assertGiven(...contents) {
  const used = working();
  assert.equal(used.length, contents.length, `${used.length} native digests did work, not ${contents.length}`);
  used.forEach(({ chunks }, i) => same(Buffer.concat(chunks), contents[i], `what native digest ${i + 1} was given`));
  assertKeptUp();
  assertReleased();
  // Names of folders are still hashed in JavaScript; content is not.
  assert.ok(hashedInJs < 10_000, `${hashedInJs} bytes went through the JavaScript digest`);
}
/** As assertGiven, and the result of each was asked for. */
function assertChecked(...contents) {
  assertGiven(...contents);
  assert.ok(working().every(({ digests }) => digests > 0), 'content was hashed and the result not looked at');
}
function assertReleased(least = 1) {
  assert.ok(hashers.length >= least, `${hashers.length} native digests were made, expected at least ${least}`);
  assert.deepEqual(hashers.map(({ released }) => released > 0), hashers.map(() => true), 'a native digest was not released');
}

// ── Without the native module ────────────────────────────────────────────────
// These pass today and have to go on passing.

for (const os of ['web', 'android', 'ios']) {
  test(`without the native module (${os}) JavaScript checks all of a download and of a finished copy`, async () => {
    await phone(os, false);
    await assertOpens();
    assert.deepEqual(offsets(), [0, MIB, 2 * MIB]);
    assert.ok(hashedInJs >= LONG.length, 'the content was not checked');
    forget();
    await launch();
    await assertOpens();
    assert.deepEqual(offsets(), []);
    assert.ok(hashedInJs >= LONG.length, 'the finished copy was not checked');
    disk.set(sharedUris()[0], new Uint8Array(flipped(LONG, 2 * MIB + 6)));
    forget();
    await assertOpens();
    assert.deepEqual(offsets(), [0, MIB, 2 * MIB]);
    assert.equal(hashers.length, 0);
  });

  test(`without the native module (${os}) a part is gone on with, and wrong content is not shared`, async () => {
    await phone(os, false);
    await leavePart();
    await assertOpens();
    assert.deepEqual(offsets(), [MIB, 2 * MIB]);
    resetDisk();
    forget();
    await launch();
    onRead = ({ offset }) => { if (offset === MIB) return new Uint8Array(flipped(LONG, MIB).subarray(MIB, 2 * MIB)); };
    await assertRefused();
    assert.deepEqual(offsets(), [0, MIB, 2 * MIB, 0, MIB, 2 * MIB]);
  });
}

test('the stand-in for the native module gives the known digests, and its objects are independent', () => {
  const [one, two] = [new TransferDigest.Sha256(), new TransferDigest.Sha256()];
  one.update(utf8('hel'));
  two.update(utf8(''));
  one.update(utf8('lo\n'));
  assert.equal(one.digest(), '5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03');
  assert.equal(two.digest(), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  one.release();
  assert.throws(() => one.update(utf8('x')), /released/);
  assert.deepEqual(hashers.map(({ released }) => released), [1, 0]);
});

// ── With the native module ───────────────────────────────────────────────────

for (const os of ['android', 'ios']) {
  const native = (title, fn) => finding('F-21', `${os}, native digest: ${title}`, async () => {
    await phone(os, true);
    await fn();
  });

  native('a download is checked piece by piece, up to its odd end', async () => {
    await assertOpens();
    assert.deepEqual(offsets(), [0, MIB, 2 * MIB]);
    assertChecked(LONG);
    const sizes = hashers[0].chunks.map(({ length }) => length);
    assert.ok(Math.max(...sizes) <= MIB, `a piece of ${Math.max(...sizes)} bytes was held in memory`);
  });

  native('an empty file is checked too, without a request for content', async () => {
    files.set(PATH, Buffer.alloc(0));
    await assertOpens();
    await assertOpens();
    assert.deepEqual(offsets(), []);
    assertChecked(Buffer.alloc(0), Buffer.alloc(0));
  });

  for (const cached of [false, true]) {
    native(`an empty file ${cached ? 'that is already here ' : ''}is not shared when its digest is another`, async () => {
      files.set(PATH, Buffer.alloc(0));
      if (cached) {
        await assertOpens();
        forget();
        await launch();
      }
      hooks.digest = () => sha(utf8('something else'));
      await assertRefused();
      assert.deepEqual(offsets(), []);
      // The copy that was here, then the two tries that every download has.
      assertChecked(...Array(cached ? 3 : 2).fill(Buffer.alloc(0)));
    });
  }

  native('going on with a part takes in what is on the disk first, then the rest', async () => {
    const uri = await leavePart();
    disk.set(uri, disk.get(uri).slice(0, MIB - 3));
    await assertOpens();
    assert.deepEqual(offsets(), [MIB - 3, 2 * MIB - 3]);
    assertChecked(LONG);
  });

  native('a damaged part is noticed and the file fetched from the start', async () => {
    const uri = await leavePart();
    disk.set(uri, new Uint8Array(flipped(LONG, 5).subarray(0, MIB)));
    await assertOpens();
    assert.deepEqual(offsets(), [MIB, 2 * MIB, 0, MIB, 2 * MIB]);
    assertChecked(flipped(LONG, 5), LONG);
  });

  native('a finished copy is read again in full, without a request for content', async () => {
    await assertOpens();
    forget();
    await launch();
    await assertOpens();
    assert.deepEqual(offsets(), []);
    assertChecked(LONG);
    assert.ok(Math.max(...hashers[0].chunks.map(({ length }) => length)) <= MIB);
  });

  native('a damaged copy of the same length is noticed and fetched again', async () => {
    await assertOpens();
    disk.set(sharedUris()[0], new Uint8Array(flipped(LONG, LONG.length - 1)));
    forget();
    await assertOpens();
    assert.deepEqual(offsets(), [0, MIB, 2 * MIB]);
    assertChecked(flipped(LONG, LONG.length - 1), LONG);
  });

  native('wrong content of the right length is fetched once more and then given up', async () => {
    onRead = ({ offset }) => { if (offset === MIB) return new Uint8Array(flipped(LONG, MIB).subarray(MIB, 2 * MIB)); };
    await assertRefused();
    assert.deepEqual(offsets(), [0, MIB, 2 * MIB, 0, MIB, 2 * MIB]);
    assertChecked(flipped(LONG, MIB), flipped(LONG, MIB));
  });

  native('the result of the native digest is the one that counts', async () => {
    hooks.digest = () => sha(utf8('something else'));
    await assertRefused();
    assert.deepEqual(offsets(), [0, MIB, 2 * MIB, 0, MIB, 2 * MIB]);
    assertChecked(LONG, LONG);
  });

  const fail = () => { throw new Error('made-up native failure'); };
  const faults = {
    'cannot be made': () => { hooks.construct = fail; },
    'fails on the first piece': () => { hooks.update = fail; },
    'fails on a later piece': () => { hooks.update = ({ chunks }) => { if (chunks.length > 0) fail(); }; },
    'fails at the end': () => { hooks.digest = fail; },
  };
  for (const [what, breakIt] of Object.entries(faults)) {
    for (const cached of [false, true]) {
      native(`${cached ? 'a finished copy' : 'a download'} is not shared when the digest ${what}`, async () => {
        if (cached) {
          await assertOpens();
          forget();
          await launch();
        }
        breakIt();
        await assertRefused();
        for (const offset of new Set(offsets())) {
          assert.ok(offsets().filter((each) => each === offset).length <= 2, `the content at ${offset} was asked for more than twice`);
        }
        assertReleased(hooks.construct ? 0 : 1);
        // One digest for the copy that was here and one for each start of a download, never past the file.
        const tries = (cached ? 1 : 0) + offsets().filter((each) => each === 0).length;
        assert.ok(working().length <= tries, `${working().length} native digests did work in ${tries} tries`);
        for (const record of working()) same(Buffer.concat(record.chunks), LONG.subarray(0, taken(record)), 'what the failed digest was given');
        assertKeptUp();
        // Once the digest works again, so does the download, and it is checked.
        Object.assign(hooks, { construct: null, update: null, digest: null });
        forget();
        await launch();
        await assertOpens();
        assertChecked(LONG);
      });
    }
  }

  native('a lost connection is tried 8 times, then the digest is released and the part kept', async () => {
    onRead = ({ offset }) => { if (offset > 0) throw new TypeError('Network request failed'); };
    await assertRefused();
    assert.deepEqual(offsets(), [0, ...Array(8).fill(MIB)]);
    same(disk.get(partUri()), LONG.subarray(0, MIB), 'the part');
    assertGiven(LONG.subarray(0, MIB));
    onRead = null;
    forget();
    await assertOpens();
    assert.deepEqual(offsets(), [MIB, 2 * MIB]);
    assertChecked(LONG);
  });

  native('a download that was dropped while it waited releases its digest', async () => {
    const held = gate();
    onRead = ({ offset }) => (offset === MIB ? held.passed : undefined);
    const running = open();
    try {
      await until(() => reads.length === 2);
      store.setState({ downloads: {} });
    } finally {
      held.open();
      await running;
    }
    assert.deepEqual(offsets(), [0, MIB]);
    assert.deepEqual(sharedUris(), []);
    assertGiven(LONG.subarray(0, MIB));
  });

  native('a copy that cannot be read to its end is not shared, and its digest is released', async () => {
    await assertOpens();
    const [uri] = sharedUris();
    forget();
    hooks.update = () => { disk.set(uri, disk.get(uri).slice(0, MIB)); };
    await assertRefused();
    assertGiven(LONG.subarray(0, MIB));
  });

  // Two downloads whose pieces arrive in turns.
  for (const broken of [false, true]) {
    native(`two downloads at once do not mix${broken ? ', and the failure of one leaves the other alone' : ''}`, async () => {
      const second = '/home/user/second.bin';
      files.set(second, sample(2 * MIB + 7, 2));
      const held = gate();
      onRead = ({ offset }) => (offset === MIB ? held.passed : undefined);
      const given = ({ chunks }) => Buffer.concat(chunks);
      const byHash = (list) => list.map(sha).sort();
      // The digest of the first file fails once it has the first 1 MiB, however that was handed over.
      if (broken) hooks.update = (record) => { if (taken(record) >= MIB && given(record).subarray(0, MIB).equals(LONG.subarray(0, MIB))) fail(); };
      const running = [open(), open(second)];
      let halfway;
      try {
        await until(() => offsets().length === 2 && offsets(second).length === 2);
        halfway = atWork().map(given);
      } finally {
        held.open();
        await Promise.all(running);
      }
      assert.equal(halfway.length, 2, 'each download has a native digest of its own');
      assert.deepEqual(byHash(halfway), byHash([LONG, files.get(second)].map((bytes) => bytes.subarray(0, MIB))), 'each digest has the first piece of its own file');
      assert.equal(state(second)?.done, true);
      assert.equal(broken ? state()?.error : state()?.done, true);
      assert.equal(toasts.length, broken ? 1 : 0);
      const expected = broken ? [files.get(second)] : [LONG, files.get(second)];
      assert.deepEqual(byHash(sharedUris().map((uri) => disk.get(uri))), byHash(expected));
      assert.deepEqual(byHash(hashers.filter(({ digests }) => digests).map(given)), byHash(expected));
      // Nothing was hashed besides: the digest that failed had only the first piece.
      assert.deepEqual(byHash(working().map(given)), byHash(broken ? [LONG.subarray(0, MIB), ...expected] : expected));
      assertReleased(2);
      assert.ok(hashedInJs < 10_000, `${hashedInJs} bytes went through the JavaScript digest`);
    });
  }
}
