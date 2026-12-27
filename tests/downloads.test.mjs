// F-4: where a downloaded file is written. The file name comes from the computer.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, repo, replace, utf8, text } from './support/harness.mjs';
import { disk, CACHE, reset } from './stubs/expo-file-system.mjs';
import { shared } from './stubs/react-native.mjs';

replace('services/api', 'stores/toastStore');
const { routes } = await import('./stubs/local/services__api.mjs');
const { toasts } = await import('./stubs/local/stores__toastStore.mjs');
const { useTransferStore } = await repo('services/transfers.ts');

const CONTENT = utf8('hello from the computer');
let serial = 0;

/** Downloads a file whose name, as the computer reports it, is `name`; returns what happened. */
async function download(name) {
  const path = `/home/user/file-${++serial}`;
  routes.set('/api/transfers/file/stat', () => ({ name, size: CONTENT.length, modified: 1_766_000_000 }));
  routes.set('/api/transfers/file?', (url) => {
    const offset = Number(new URL(url, 'http://x').searchParams.get('offset'));
    return CONTENT.slice(offset);
  });
  await useTransferStore.getState().open(path);
  const files = [...disk.entries()].filter(([, bytes]) => bytes instanceof Uint8Array);
  return { state: useTransferStore.getState().downloads[path], files, shared: shared.at(-1)?.content };
}

beforeEach(() => {
  reset();
  shared.length = 0;
  toasts.length = 0;
});

const TRANSFERS = `${CACHE}transfers/`;
/** The file sits directly in a folder the app made under cache/transfers/, with a plain name. */
function assertContained(uri) {
  assert.ok(uri.startsWith(TRANSFERS), `${uri} is outside ${TRANSFERS}`);
  const parts = uri.slice(TRANSFERS.length).split('/');
  assert.equal(parts.length, 2, `${uri} is not directly in its transfer folder`);
  assert.equal(disk.get(`${TRANSFERS}${parts[0]}/`), null, `${uri} is in a folder the app did not make for this download`);
  assert.equal([...disk.keys()].filter((entry) => entry.startsWith(TRANSFERS) && entry !== TRANSFERS && disk.get(entry) === null).length, 1,
    'more than one folder was made for one download');
  const name = decodeURIComponent(parts[1]);
  assert.ok(name.length > 0 && name !== '.' && name !== '..', `bad file name ${JSON.stringify(name)}`);
  assert.doesNotMatch(name, /[\/\\\0]/, `the file name ${JSON.stringify(name)} holds a separator`);
  return name;
}

for (const name of ['report.pdf', 'Quarterly report (final).pdf', '报告 2026.pdf', '.env', 'archive.tar.gz']) {
  test(`an ordinary file name is kept: ${JSON.stringify(name)}`, async () => {
    const result = await download(name);
    assert.deepEqual(toasts, []);
    assert.equal(result.state.done, true);
    assert.equal(result.files.length, 1);
    const [uri, bytes] = result.files[0];
    assert.equal(assertContained(uri), name);
    assert.equal(text(bytes), text(CONTENT));
    assert.equal(result.shared.url, uri);
  });
}

for (const name of [
  '../../../files/evil.db',
  '..',
  '.',
  '../other/x',
  'a/../../b',
  '/etc/passwd',
  'sub/dir/file.txt',
  '..\\..\\x',
  'C:\\Users\\me\\x.txt',
  'dir/',
  '',
]) {
  finding('F-4', `a file name that is not a plain name stays in the transfer folder: ${JSON.stringify(name)}`, async () => {
    const result = await download(name);
    assert.equal(result.files.length, 1, `files written: ${JSON.stringify(result.files.map(([uri]) => uri))}`);
    const [uri, bytes] = result.files[0];
    assertContained(uri);
    assert.equal(result.state.done, true, `the download failed: ${JSON.stringify(toasts)}`);
    assert.equal(text(bytes), text(CONTENT));
    assert.equal(result.shared.url, uri);
  });
}
