import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '..');
const script = 'scripts/patch-expo-file-read.js';
const moduleDir = 'node_modules/expo-file-system';
const handle = moduleDir + '/android/src/main/java/expo/modules/filesystem/FileSystemFileHandle.kt';
const oldRead = 'length.coerceAtMost((fileChannel.size() - fileChannel.position()).toInt())';
const newRead = '(fileChannel.size() - fileChannel.position()).coerceIn(0L, length.toLong()).toInt()';
// Work with either a fresh checkout or an already patched installation.
const pristine = fs.readFileSync(path.join(repo, handle), 'utf8').replace(newRead, oldRead);

function fixture(t, source = pristine) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yu-file-read-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, handle);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.join(root, 'scripts'));
  for (const name of [script, moduleDir + '/package.json']) {
    fs.copyFileSync(path.join(repo, name), path.join(root, name));
  }
  fs.writeFileSync(file, source);
  return {
    file,
    read: () => fs.readFileSync(file, 'utf8'),
    run: () => spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' }),
  };
}

test('postinstall keeps the CSS patch and runs the Android patch after it', () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));
  assert.equal(scripts.postinstall, 'node scripts/patch-css-interop.js && node ' + script);
});

test('only the allocation changes and a second installation does not write', (t) => {
  const copy = fixture(t);
  assert.ok(pristine.includes(oldRead));
  const first = copy.run();
  assert.equal(first.status, 0, first.stderr);
  assert.equal(copy.read(), pristine.replace(oldRead, newRead));
  fs.utimesSync(copy.file, 1000, 1000);
  const before = fs.statSync(copy.file).mtimeMs;
  const second = copy.run();
  assert.equal(second.status, 0, second.stderr);
  assert.equal(fs.statSync(copy.file).mtimeMs, before);
  assert.equal(copy.read(), pristine.replace(oldRead, newRead));
});

for (const [name, source] of [
  ['missing expression', pristine.replace(oldRead, 'length')],
  ['duplicate expression', pristine + oldRead],
  ['unrecognized patched source', pristine.replace(oldRead, newRead) + '// changed'],
]) {
  test('rejects ' + name + ' without editing', (t) => {
    const copy = fixture(t, source);
    const result = copy.run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Unexpected expo-file-system/);
    assert.equal(copy.read(), source);
  });
}

// Interpret only the two audited allocation expressions. BigInt.asIntN models
// Kotlin Long.toInt() without allocating any file or byte buffer.
function allocation(source, size, position, length) {
  const expression = source.match(/ByteBuffer\.allocate\((.*)\)/)[1];
  const remaining = size - position;
  if (expression === oldRead) return Math.min(length, Number(BigInt.asIntN(32, remaining)));
  assert.equal(expression, newRead);
  const limit = BigInt(length);
  const bounded = remaining < 0n ? 0n : remaining > limit ? limit : remaining;
  return Number(BigInt.asIntN(32, bounded));
}

test('Android limits remaining Long bytes before narrowing even at large offsets and EOF', (t) => {
  const copy = fixture(t);
  const result = copy.run();
  assert.equal(result.status, 0, result.stderr);
  const patched = copy.read();
  const gib = 1n << 30n;
  const chunk = 1024 ** 2;
  assert.equal(allocation(pristine, 2n * gib, 0n, chunk), -(2 ** 31));
  assert.equal(allocation(pristine, 4n * gib + 7n, 0n, chunk), 7);
  for (const size of [2n * gib - 1n, 2n * gib, 3n * gib, 4n * gib, 4n * gib + 7n, (1n << 53n) - 1n]) {
    assert.equal(allocation(patched, size, 0n, chunk), chunk);
    assert.equal(allocation(patched, size, size - 37n, chunk), 37);
    assert.equal(allocation(patched, size, size, chunk), 0);
    assert.equal(allocation(patched, size, size + 1n, chunk), 0);
  }
  assert.equal(allocation(patched, 8n * gib, 5n * gib, 512), 512);
});

test('Expo forces only the patched Android file system project to build from source', () => {
  const cli = path.join(repo, 'node_modules/expo-modules-autolinking/bin/expo-modules-autolinking.js');
  const result = spawnSync(process.execPath, [cli, 'resolve', '--platform', 'android', '--json'], {
    cwd: repo, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const { configuration, modules } = JSON.parse(result.stdout);
  const patterns = configuration?.buildFromSource;
  assert.deepEqual(patterns, ['expo-file-system']);

  // SettingsManager.configurePublication uses Kotlin Regex.matches on project.name.
  const selected = modules.flatMap((mod) => (mod.projects ?? [])
    .filter((project) => patterns.some((pattern) => new RegExp('^(?:' + pattern + ')$').test(project.name)))
    .map((project) => [mod.packageName, project.name, fs.realpathSync(project.sourceDir)]));
  assert.deepEqual(selected, [['expo-file-system', 'expo-file-system', fs.realpathSync(path.join(repo, moduleDir, 'android'))]]);
});
