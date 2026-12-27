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
import path from 'node:path';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 15)) {
  console.error(`The tests need Node 22.15 or newer (found ${process.versions.node}).`);
  process.exit(1);
}

const tests = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const strict = new Set(JSON.parse(fs.readFileSync(path.join(tests, 'fixed.json'), 'utf8')));
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--strict') for (const id of (args[++i] ?? '').split(',')) strict.add(id.trim());
  else files.push(args[i]);
}

console.log(`Findings whose tests must pass: ${[...strict].filter(Boolean).join(', ') || 'none'}. Tests marked "todo" are for findings not fixed yet; they do not fail the run.\n`);
const result = spawnSync(
  process.execPath,
  [
    '--import', pathToFileURL(path.join(tests, 'loader.mjs')).href,
    '--test', '--test-force-exit',
    ...(files.length ? files : ['tests/**/*.test.mjs']),
  ],
  { cwd: path.dirname(tests), stdio: 'inherit', env: { ...process.env, YU_TEST_STRICT: [...strict].filter(Boolean).join(',') } },
);
process.exit(result.status ?? 1);
