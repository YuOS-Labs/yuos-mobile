#!/usr/bin/env node
// Runs the tests: `npm test`, `npm test -- --strict F-2,F-4`, `npm test -- tests/noise.test.mjs`.
//
// A test written for an audit finding that is not fixed yet is reported as
// "todo" and does not fail the run. tests/fixed.json lists the findings whose
// tests must pass; `--strict <ids>` adds to that list for one run, and
// `--strict all` enforces every test.
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const fail = (message) => {
  console.error(`tests/run.mjs: ${message}`);
  process.exit(2);
};

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 15)) fail(`the tests need Node 22.15 or newer (found ${process.versions.node}).`);

const tests = path.dirname(fileURLToPath(import.meta.url));
const repo = path.dirname(tests);

/**
 * The findings a file seems to have tests for: every `finding('F-n', …)` in its
 * text. This is for catching a mistyped id before anything runs; what counts in
 * the end is which findings registered tests during the run (see below).
 */
const findingsIn = (file) => new Set([...fs.readFileSync(file, 'utf8').matchAll(/\bfinding\(\s*'(F-\d+)'/g)].map((m) => m[1]));
const allFiles = fs.readdirSync(tests).filter((name) => name.endsWith('.test.mjs')).sort().map((name) => path.join(tests, name));
const known = new Set(allFiles.flatMap((file) => [...findingsIn(file)]));

const fixed = JSON.parse(fs.readFileSync(path.join(tests, 'fixed.json'), 'utf8'));
if (!Array.isArray(fixed)) fail('tests/fixed.json must be an array of finding ids.');
for (const id of fixed) if (!known.has(id)) fail(`tests/fixed.json lists ${JSON.stringify(id)}, which no test belongs to.`);

const args = process.argv.slice(2);
const asked = new Set();
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--strict') {
    const value = args[++i];
    if (value === undefined || value.startsWith('-') || value.endsWith('.mjs')) fail('--strict needs finding ids, for example --strict F-2,F-4 or --strict all.');
    for (const id of value.split(',')) {
      if (id !== 'all' && !known.has(id)) fail(`--strict ${JSON.stringify(id)}: no test belongs to that finding. Known: all, ${[...known].sort((a, b) => a.slice(2) - b.slice(2)).join(', ')}.`);
      asked.add(id);
    }
  } else if (args[i].startsWith('-')) {
    fail(`unknown option ${args[i]}.`);
  } else {
    const file = path.resolve(repo, args[i]);
    if (!fs.existsSync(file) || !file.endsWith('.test.mjs')) fail(`${args[i]} is not a test file.`);
    files.push(file);
  }
}
// A finding asked for by name must have tests among the files of this run.
const selected = new Set((files.length ? files : allFiles).flatMap((file) => [...findingsIn(file)]));
for (const id of asked) {
  if (id !== 'all' && !selected.has(id)) fail(`--strict ${id}: none of the chosen files has tests for it.`);
}

const strict = [...new Set([...fixed, ...asked])];
console.log(`Findings whose tests must pass: ${strict.join(', ') || 'none'}. Tests marked "todo" are for findings not fixed yet; they do not fail the run.\n`);

const TEST_TIMEOUT_MS = 120_000;   // one test
const RUN_TIMEOUT_MS = 15 * 60_000; // everything
// finding() writes the id of every test it registers to this file.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'yu-tests-'));
const registry = path.join(scratch, 'registered.txt');
fs.writeFileSync(registry, '');
const result = spawnSync(
  process.execPath,
  [
    '--import', pathToFileURL(path.join(tests, 'loader.mjs')).href,
    '--test', `--test-timeout=${TEST_TIMEOUT_MS}`,
    ...(files.length ? files : allFiles),
  ],
  { cwd: repo, stdio: 'inherit', timeout: RUN_TIMEOUT_MS, env: { ...process.env, YU_TEST_STRICT: strict.join(','), YU_TEST_REGISTRY: registry } },
);
const registered = new Set(fs.readFileSync(registry, 'utf8').split('\n').filter(Boolean));
fs.rmSync(scratch, { recursive: true, force: true });
if (result.error) fail(`the test run did not finish: ${result.error.message}`);
// A finding that must pass and is among the chosen files, but registered no test, was not checked at all.
// With `all`, that is every finding the chosen files have tests for.
const enforced = strict.includes('all') ? [...selected] : strict.filter((id) => selected.has(id));
const unchecked = enforced.filter((id) => !registered.has(id));
if (unchecked.length) fail(`no test ran for ${unchecked.join(', ')}, although ${unchecked.length > 1 ? 'they are' : 'it is'} to be enforced.`);
process.exit(result.status ?? 1);
