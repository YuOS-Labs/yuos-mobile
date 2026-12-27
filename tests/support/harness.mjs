// Shared helpers for the tests.
import test from 'node:test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TESTS = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const REPO = path.dirname(TESTS);

const strict = new Set((process.env.YU_TEST_STRICT ?? '').split(',').filter(Boolean));

/**
 * A test for an audit finding (docs: tests/README.md). Until the finding is
 * listed in tests/fixed.json the test is a "todo": it runs and is reported,
 * but a failure does not fail the run.
 */
export function finding(id, title, fn) {
  if (!/^F-\d+$/.test(id)) throw new Error(`finding(): ${JSON.stringify(id)} is not a finding id like 'F-2'`);
  if (typeof title !== 'string' || typeof fn !== 'function') throw new Error(`finding('${id}'): needs a title and a function`);
  // The runner checks afterwards that the findings it was asked to enforce really had tests.
  if (process.env.YU_TEST_REGISTRY) fs.appendFileSync(process.env.YU_TEST_REGISTRY, `${id}\n`);
  const enforced = strict.has('all') || strict.has(id);
  test(`${id}: ${title}`, { todo: enforced ? false : 'not fixed yet' }, fn);
}

/** Imports a module of this repository, for example `repo('services/cloud.ts')`. */
export const repo = (rel) => import(pathToFileURL(path.join(REPO, rel)).href);

let instances = 0;
/** A second, separate instance of a repository module: what the app gets after a restart or a page reload. */
export const again = (rel) => import(`${pathToFileURL(path.join(REPO, rel)).href}?instance=${++instances}`);

let runs = 0;
/**
 * The app after its process was ended and started again: every module of this
 * repository is loaded anew, the stand-ins (keychain, files) keep what they hold.
 * `const app = restart(); const { useLockStore } = await app('stores/lockStore.ts');`
 * Modules loaded through the same `app` share one copy of what they import.
 */
export function restart() {
  const run = ++runs;
  return (rel) => import(`${pathToFileURL(path.join(REPO, rel)).href}?run=${run}`);
}

/**
 * Replaces repository modules with the stand-ins in tests/stubs/local for this
 * test file. Call it before the first `repo()` import: `replace('stores/toastStore')`.
 */
export function replace(...modules) {
  for (const rel of modules) {
    const stub = path.join(TESTS, 'stubs', 'local', `${rel.replace(/\//g, '__')}.mjs`);
    globalThis.__yuTest.local.set(rel, pathToFileURL(stub).href);
  }
}

export const b64 = (bytes) => Buffer.from(bytes).toString('base64url');
export const unb64 = (text) => new Uint8Array(Buffer.from(text, 'base64url'));
export const hex = (bytes) => Buffer.from(bytes).toString('hex');
export const unhex = (text) => new Uint8Array(Buffer.from(text, 'hex'));
export const utf8 = (text) => new TextEncoder().encode(text);
export const text = (bytes) => new TextDecoder().decode(bytes);
export const random = (n) => new Uint8Array(crypto.randomBytes(n));
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** How a promise stands after at most `ms`: ['resolved', value], ['rejected', error] or ['pending']. */
export const settled = (promise, ms) => {
  let timer;
  return Promise.race([
    promise.then((value) => ['resolved', value], (error) => ['rejected', error]),
    new Promise((resolve) => { timer = setTimeout(resolve, ms, ['pending']); }),
  ]).finally(() => clearTimeout(timer));
};

/** Something to hold back until `open()` is called: `await gate.passed`. */
export function gate() {
  let open;
  const passed = new Promise((resolve) => { open = resolve; });
  return { passed, open };
}

/** Polls `check` until it returns something truthy; rejects after `ms`. */
export async function until(check, ms = 3000) {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out waiting for a condition');
    await sleep(10);
  }
}
