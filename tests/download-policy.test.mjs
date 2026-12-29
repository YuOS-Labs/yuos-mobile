// F-21: when a download asks first, and which failures it tries again.
// A small file is fetched at once. A very large one is fetched only after the user has
// agreed to it. A dropped connection is worth another try; an answer that says no, or one
// that cannot be read, is not.
// Where "large" begins and what the question says is up to the app. That a finished or
// partial copy is kept apart by computer, path, size and date is not checked here.
import { createHash } from 'node:crypto';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, repo, replace, utf8, text } from './support/harness.mjs';
import { disk, reset } from './stubs/expo-file-system.mjs';
import { alerts, shared } from './stubs/react-native.mjs';

replace('services/api', 'stores/toastStore');
const { routes, calls } = await import('./stubs/local/services__api.mjs');
const { toasts } = await import('./stubs/local/stores__toastStore.mjs');
const { useTransferStore } = await repo('services/transfers.ts');

const STAT = '/api/transfers/file/stat?';
const FILE = '/api/transfers/file?';
const GIB = 1024 ** 3;
const SMALL = 'a small file';
const DATE = 1_766_000_000;

beforeEach(() => {
  reset();
  routes.clear();
  for (const list of [calls, alerts, shared, toasts]) list.length = 0;
});

const asked = (prefix) => calls.filter((call) => call.path.startsWith(prefix)).length;
const notFound = () => Object.assign(new Error('No such file'), { status: 404 });
const stat = (size) => ({
  state: 'ready', path: '/home/user/file.bin', sha256: createHash('sha256').update(SMALL).digest('hex'),
  name: 'file.bin', size, modified: DATE
});
/** The bytes of the small file from the offset that was asked for, at most `most` of them. */
const piece = (url, most = Infinity) => {
  const offset = Number(new URL(url, 'http://x').searchParams.get('offset'));
  return utf8(SMALL).slice(offset, offset + most);
};
/** A handler that fails with `error()` the first `times` times and then answers. */
const failing = (times, error, answer) => (...args) => {
  if (times-- > 0) throw error();
  return answer(...args);
};

let serial = 0;
/**
 * Taps a file. Every timer of the app is on a clock of the test, and `pass()` lets two
 * minutes go by on it, more than all pauses between the attempts of one request together.
 * Nothing here waits for the download itself, so one that never ends cannot hang a test.
 */
async function tap(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const path = `/home/user/file-${++serial}`;
  const pass = async () => {
    for (let second = 0; second < 120; second++) {
      // By then everything that does not wait for a timer has been done.
      await new Promise((resolve) => setImmediate(resolve));
      t.mock.timers.tick(1000);
    }
    await new Promise((resolve) => setImmediate(resolve));
  };
  void useTransferStore.getState().open(path);
  await pass();
  return { pass, state: () => useTransferStore.getState().downloads[path] };
}

function assertDownloaded(download) {
  assert.deepEqual(toasts, []);
  assert.equal(download.state()?.done, true, 'the download did not finish');
  assert.equal(shared.length, 1, 'the file is handed to the share sheet once');
  assert.equal(text(disk.get(shared[0].content.url)), SMALL);
}

function assertFailed(download) {
  assert.equal(download.state()?.error, true, 'the download is not marked as failed');
  assert.equal(toasts.length, 1, 'the user is told once');
  assert.equal(toasts[0].type, 'error');
  assert.equal(shared.length, 0, 'nothing is shared');
}

test('a small file is downloaded without a question', async (t) => {
  routes.set(STAT, () => stat(SMALL.length));
  routes.set(FILE, (url) => piece(url));
  const download = await tap(t);
  assert.equal(alerts.length, 0, 'the user was asked');
  assertDownloaded(download);
});

/** Taps a file of 1 GiB, of which only the size exists, and returns the two answers to the question. */
async function tapLarge(t) {
  routes.set(STAT, () => stat(GIB));
  routes.set(FILE, () => { throw notFound(); });
  const download = await tap(t);
  assert.ok(asked(STAT) > 0, 'setup: the size was not asked for');
  assert.equal(alerts.length, 1, 'a file of 1 GiB is not fetched before the user was asked');
  assert.equal(asked(FILE), 0, 'content was fetched before the user answered');
  assert.equal(shared.length, 0);
  const buttons = alerts[0].buttons ?? [];
  const cancel = buttons.find((button) => button.style === 'cancel');
  const confirm = buttons.find((button) => button.style !== 'cancel' && button.onPress);
  assert.ok(cancel, 'the question has no cancel button');
  assert.ok(confirm, 'the question has no button that starts the download');
  return { ...download, cancel, confirm };
}

finding('F-21', 'a large file is not fetched when the user cancels', async (t) => {
  const { cancel, pass } = await tapLarge(t);
  cancel.onPress?.();
  await pass();
  assert.equal(asked(FILE), 0, 'content was fetched although the user cancelled');
  assert.equal(shared.length, 0, 'something was shared although the user cancelled');
});

finding('F-21', 'a large file is fetched once the user confirms', async (t) => {
  const { confirm, pass, state } = await tapLarge(t);
  confirm.onPress();
  await pass();
  // The computer answers 404, which ends the download without a gigabyte of content.
  assert.equal(asked(FILE), 1, 'the content was not asked for exactly once');
  assertFailed({ state });
});

// What services/api.ts passes on when no answer came: fetch's own error on the local
// network, and an error without a status through the relay.
const interruptions = {
  'a failed fetch': () => new TypeError('Network request failed'),
  'a lost relay connection': () => new Error('The connection to your computer was lost.'),
};
for (const [name, error] of Object.entries(interruptions)) {
  test(`${name} while the size is asked for is tried again`, async (t) => {
    routes.set(STAT, failing(2, error, () => stat(SMALL.length)));
    routes.set(FILE, (url) => piece(url));
    assertDownloaded(await tap(t));
    assert.equal(asked(STAT), 3);
  });

  test(`${name} in the middle of the content is tried again`, async (t) => {
    routes.set(STAT, () => stat(SMALL.length));
    const rest = failing(2, error, (url) => piece(url));
    routes.set(FILE, (url) => (asked(FILE) === 1 ? piece(url, 5) : rest(url)));
    assertDownloaded(await tap(t));
    assert.equal(asked(FILE), 4);
  });
}

test('404 for the size is not asked again', async (t) => {
  routes.set(STAT, () => { throw notFound(); });
  assertFailed(await tap(t));
  assert.equal(asked(STAT), 1);
  assert.equal(asked(FILE), 0);
});

test('404 for the content is not asked again', async (t) => {
  routes.set(STAT, () => stat(SMALL.length));
  routes.set(FILE, () => { throw notFound(); });
  assertFailed(await tap(t));
  assert.equal(asked(FILE), 1);
});

finding('F-21', 'an answer that cannot be parsed is not asked for again', async (t) => {
  // As services/api.ts does with the text of an answer; this throws a SyntaxError.
  routes.set(STAT, () => JSON.parse('<html>not JSON</html>'));
  assertFailed(await tap(t));
  assert.equal(asked(STAT), 1, 'the same unreadable answer was asked for again');
  assert.equal(asked(FILE), 0);
});
