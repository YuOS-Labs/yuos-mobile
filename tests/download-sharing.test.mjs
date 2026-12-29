// F-5: how a finished download reaches the share panel. On Android, React Native's
// Share ignores `url`, so the file has to go through expo-sharing instead.
// This checks what the app hands over; the native panel itself is not run here.
import { createHash } from 'node:crypto';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, replace, restart, utf8, text } from './support/harness.mjs';
import { disk, reset as resetDisk } from './stubs/expo-file-system.mjs';
import { shared } from './stubs/react-native.mjs';
import { sharedFiles, reset as resetSharing } from './stubs/expo-sharing.mjs';

replace('services/api', 'stores/toastStore');
const { routes, calls } = await import('./stubs/local/services__api.mjs');
const { toasts } = await import('./stubs/local/stores__toastStore.mjs');

beforeEach(() => {
  resetDisk();
  resetSharing();
  shared.length = 0;
  routes.clear();
  calls.length = 0;
  toasts.length = 0;
});

/** The transfer store of an app started on `os`, with an empty download list. */
async function start(os) {
  globalThis.__yuTest.os = os;
  const { useTransferStore } = await restart()('services/transfers.ts');
  return useTransferStore;
}

/** Puts files on the computer: path -> { name, content }. */
function serve(files) {
  const at = (url) => new URL(url, 'http://computer.test').searchParams;
  routes.set('/api/transfers/file/stat', (url) => {
    const { name, content } = files[at(url).get('path')];
    return {
      state: 'ready', path: at(url).get('path'), sha256: createHash('sha256').update(content).digest('hex'),
      name, size: utf8(content).length, modified: 1_766_000_000
    };
  });
  routes.set('/api/transfers/file?', (url) => {
    const query = at(url);
    const offset = Number(query.get('offset'));
    return utf8(files[query.get('path')].content).slice(offset, offset + Number(query.get('length')));
  });
}

/** How often the app asked the computer for file content. */
const fetches = () => calls.filter(({ path }) => path.startsWith('/api/transfers/file?')).length;

async function open(store, path) {
  await store.getState().open(path);
  assert.deepEqual(toasts, [], 'the download reported an error');
  assert.equal(store.getState().downloads[path]?.done, true, 'the download did not finish');
}

/** `uri` is a file on the phone that holds `content`. */
function assertFile(uri, content) {
  const bytes = disk.get(uri);
  assert.ok(bytes instanceof Uint8Array, `there is no file at ${uri}`);
  assert.equal(text(bytes), content);
}

const REPORT = { name: 'report.pdf', content: 'the content of the report' };
const NOTES = { name: '会议 notes (final).txt', content: '另一个文件的内容' };

finding('F-5', 'on Android each download is handed over as a local file with the right content', async () => {
  serve({ '/home/user/report.pdf': REPORT, '/home/user/notes.txt': NOTES });
  const store = await start('android');
  await open(store, '/home/user/report.pdf');
  await open(store, '/home/user/notes.txt');
  assert.equal(sharedFiles.length, 2, 'Android file sharing: each download goes to shareAsync once');
  assertFile(sharedFiles[0].uri, REPORT.content);
  assertFile(sharedFiles[1].uri, NOTES.content);
  assert.deepEqual(shared, [], 'the React Native share panel was opened as well');
});

finding('F-5', 'on Android a file that is already downloaded is shared again from the cache', async () => {
  serve({ '/home/user/report.pdf': REPORT });
  const store = await start('android');
  await open(store, '/home/user/report.pdf');
  const before = fetches();
  assert.ok(before > 0, 'the first opening downloads the file');
  await open(store, '/home/user/report.pdf');
  assert.equal(fetches(), before, 'the second opening downloaded the file again');
  assert.equal(sharedFiles.length, 2, 'Android file sharing: each opening goes to shareAsync once');
  assert.equal(sharedFiles[1].uri, sharedFiles[0].uri);
  assertFile(sharedFiles[1].uri, REPORT.content);
  assert.deepEqual(shared, [], 'the React Native share panel was opened as well');
});

test('on iOS a download, new or cached, is shared by its URL through React Native', async () => {
  serve({ '/home/user/report.pdf': REPORT });
  const store = await start('ios');
  await open(store, '/home/user/report.pdf');
  const before = fetches();
  await open(store, '/home/user/report.pdf');
  assert.equal(fetches(), before, 'the second opening downloaded the file again');
  assert.equal(shared.length, 2);
  for (const { content } of shared) assertFile(content.url, REPORT.content);
  assert.deepEqual(sharedFiles, [], 'expo-sharing was used on iOS');
});
