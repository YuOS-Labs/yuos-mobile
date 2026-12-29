// F-4: where a downloaded file is written. The file name comes from the computer.
import { createHash } from 'node:crypto';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, repo, replace, utf8, text } from './support/harness.mjs';
import { disk, CACHE, DOCUMENT, reset } from './stubs/expo-file-system.mjs';
import { shared } from './stubs/react-native.mjs';

replace('services/api', 'stores/toastStore');
const { routes } = await import('./stubs/local/services__api.mjs');
const { toasts } = await import('./stubs/local/stores__toastStore.mjs');
const { useTransferStore } = await repo('services/transfers.ts');

let serial = 0;
/**
 * Downloads a file whose name, as the computer reports it, is `name`. Returns
 * the state of the download, the files it added to the disk, and what went to
 * the share sheet.
 */
async function download(name, content = `content of download ${serial + 1}`) {
  const path = `/home/user/file-${++serial}`;
  const bytes = utf8(content);
  const before = new Set(disk.keys());
  routes.set('/api/transfers/file/stat', () => ({
    state: 'ready', path, sha256: createHash('sha256').update(bytes).digest('hex'),
    name, size: bytes.length, modified: 1_766_000_000
  }));
  routes.set('/api/transfers/file?', (url) => bytes.slice(Number(new URL(url, 'http://x').searchParams.get('offset'))));
  await useTransferStore.getState().open(path);
  const files = [...disk.entries()].filter(([uri, value]) => value instanceof Uint8Array && !before.has(uri));
  return { content, state: useTransferStore.getState().downloads[path], files, shared: shared.at(-1)?.content };
}

beforeEach(() => {
  reset();
  shared.length = 0;
  toasts.length = 0;
});

const TRANSFERS = `${CACHE}transfers/`;
/**
 * The download succeeded and left exactly one new file: inside cache/transfers/,
 * in a folder below it, with a plain file name. Returns that name.
 */
function assertContained(result) {
  assert.equal(result.files.length, 1, `new files: ${JSON.stringify(result.files.map(([uri]) => uri))}; errors: ${JSON.stringify(toasts)}`);
  const [uri, bytes] = result.files[0];
  assert.ok(uri.startsWith(TRANSFERS), `${uri} is outside ${TRANSFERS}`);
  const slash = uri.lastIndexOf('/');
  const folder = uri.slice(0, slash + 1);
  assert.notEqual(folder, TRANSFERS, `${uri} is not in a folder of its own`);
  assert.equal(disk.get(folder), null, `${folder} is not a folder`);
  const name = decodeURIComponent(uri.slice(slash + 1));
  assert.ok(name.length > 0 && name !== '.' && name !== '..', `bad file name ${JSON.stringify(name)}`);
  assert.doesNotMatch(name, /[\/\\\0]/, `the file name ${JSON.stringify(name)} holds a separator`);
  assert.equal(result.state.done, true, `the download failed: ${JSON.stringify(toasts)}`);
  assert.equal(text(bytes), result.content);
  assert.equal(result.shared.url, uri);
  // Nothing was written anywhere else.
  for (const entry of disk.keys()) assert.ok(entry === CACHE || entry === DOCUMENT || entry.startsWith(TRANSFERS), `${entry} was created outside ${TRANSFERS}`);
  return name;
}

for (const name of ['report.pdf', 'Quarterly report (final).pdf', '报告 2026.pdf', '.env', 'archive.tar.gz', 'a..b', '...', 'file%2Fname', 'semi;colon & more']) {
  test(`an ordinary file name is kept: ${JSON.stringify(name)}`, async () => {
    const result = await download(name);
    assert.equal(assertContained(result), name);
    assert.deepEqual(toasts, []);
  });
}

test('two files with the same name from different places do not overwrite each other', async () => {
  const first = await download('report.pdf', 'the first report');
  const second = await download('report.pdf', 'the second report, longer');
  assertContained(first);
  assertContained(second);
  assert.notEqual(first.files[0][0], second.files[0][0]);
  assert.equal(text(disk.get(first.files[0][0])), 'the first report');
});

// Only the last part of the name counts; `/` and `\` both separate parts.
// A last part that is empty, `.` or `..` gives one fixed name.
const FIXED = Symbol('the fixed name');
const hostile = [
  ['../../../files/evil.db', 'evil.db'],
  ['..', FIXED],
  ['.', FIXED],
  ['../other/x', 'x'],
  ['a/../../b', 'b'],
  ['/etc/passwd', 'passwd'],
  ['sub/dir/file.txt', 'file.txt'],
  ['..\\..\\x', 'x'],
  ['C:\\Users\\me\\x.txt', 'x.txt'],
  ['a/b\\c/d.txt', 'd.txt'],
  ['dir/', FIXED],
  ['dir\\', FIXED],
  ['x/..', FIXED],
  ['', FIXED],
];
for (const [name, expected] of hostile) {
  finding('F-4', `a file name that is not a plain name stays in its transfer folder: ${JSON.stringify(name)}`, async () => {
    // Another download is on the disk already; this one must not land in its folder or touch its file.
    const earlier = await download('report.pdf', 'an earlier download');
    const result = await download(name);
    const kept = assertContained(result);
    if (expected !== FIXED) assert.equal(kept, expected, 'the last part of the name is kept');
    const folder = (uri) => uri.slice(0, uri.lastIndexOf('/') + 1);
    assert.notEqual(folder(result.files[0][0]), folder(earlier.files[0][0]), 'two downloads share a folder');
    assert.equal(text(disk.get(earlier.files[0][0])), 'an earlier download');
  });
}

finding('F-4', 'names with no usable last part all get the same fixed name', async () => {
  const names = [];
  for (const [name, expected] of hostile) if (expected === FIXED) names.push(assertContained(await download(name)));
  assert.equal(new Set(names).size, 1, `fixed names differ: ${JSON.stringify(names)}`);
});
