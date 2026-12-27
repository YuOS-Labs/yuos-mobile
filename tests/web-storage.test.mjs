// F-9 and F-28: the browser build's storage module (services/tokenStorage.web.ts).
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import ts from 'typescript';
import { finding, repo, REPO } from './support/harness.mjs';

/**
 * A browser Storage that remembers everything ever written to it, also what was
 * removed again, and takes writes as properties (`localStorage.key = value`) too.
 */
function fakeStorage() {
  const data = new Map();
  const written = [];
  const methods = {
    getItem: (key) => (data.has(String(key)) ? data.get(String(key)) : null),
    setItem: (key, value) => { written.push(`${key}=${value}`); data.set(String(key), String(value)); },
    removeItem: (key) => { data.delete(String(key)); },
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
  };
  const storage = new Proxy(methods, {
    get: (target, name) => (name === 'length' ? data.size : name in target ? target[name] : typeof name === 'string' ? methods.getItem(name) ?? undefined : undefined),
    set: (target, name, value) => { methods.setItem(name, value); return true; },
    deleteProperty: (target, name) => { methods.removeItem(name); return true; },
    has: (target, name) => name in target || data.has(name),
    ownKeys: () => [...data.keys()],
    getOwnPropertyDescriptor: (target, name) => (data.has(name) ? { value: data.get(name), writable: true, enumerable: true, configurable: true } : undefined),
  });
  return { storage, written, reset: () => { data.clear(); written.length = 0; } };
}
const local = fakeStorage();
const session = fakeStorage();
globalThis.localStorage = local.storage;
globalThis.sessionStorage = session.storage;
const cookies = [];
globalThis.document = { get cookie() { return cookies.join('; '); }, set cookie(value) { cookies.push(String(value)); } };

const web = await repo('services/tokenStorage.web.ts');
const native = await repo('services/tokenStorage.ts');

const CODE = 'serve-token-0123456789abcdef';
const pairing = { baseUrl: 'https://192.168.1.20:7878', code: CODE, token: 'access-token-1', expiresAt: 1_900_000_000_000 };

beforeEach(() => {
  local.reset();
  session.reset();
  cookies.length = 0;
});

for (const [name, storage] of [['browser', web], ['native', native]]) {
  test(`the ${name} module keeps the chat session, the hand-off and the selected computer`, async () => {
    const task = { taskId: 't1', prompt: 'p', sessionId: null, cursor: 3 };
    await storage.saveChatSessionId('chat-1');
    await storage.savePendingTask(task);
    await storage.saveSelectedComputer('lan');
    assert.equal(await storage.getChatSessionId(), 'chat-1');
    assert.deepEqual(await storage.getPendingTask(), task);
    assert.equal(await storage.getSelectedComputer(), 'lan');
    await storage.saveChatSessionId(null);
    await storage.savePendingTask(null);
    await storage.saveSelectedComputer(null);
    assert.equal(await storage.getChatSessionId(), null);
    assert.equal(await storage.getPendingTask(), null);
    assert.equal(await storage.getSelectedComputer(), null);
  });

  test(`the ${name} module gives back the pairing it was given until it is removed`, async () => {
    await storage.savePairing(pairing);
    assert.deepEqual(await storage.getPairing(), pairing);
    await storage.removePairing();
    assert.equal(await storage.getPairing(), null);
  });
}

finding('F-9', 'the browser build never writes the pairing code to browser storage, and the token at most to sessionStorage', async () => {
  await web.savePairing(pairing);
  // The page that paired keeps working until it is closed or reloaded.
  assert.deepEqual(await web.getPairing(), pairing);
  await web.savePairing({ ...pairing, token: 'access-token-2' });
  await web.removePairing();
  assert.equal(await web.getPairing(), null);

  const everywhere = [...local.written, ...session.written, ...cookies].join('\n');
  assert.ok(!everywhere.includes(CODE), 'the pairing code was written to localStorage, sessionStorage or a cookie');
  const outsideSession = [...local.written, ...cookies].join('\n');
  assert.ok(!/access-token-[12]/.test(outsideSession), 'an access token was written to localStorage or a cookie');
  assert.ok(!/access-token-[12]/.test(Object.values({ ...session.storage }).join('\n')), 'an access token is left in sessionStorage after the pairing was removed');
});

finding('F-28', 'the browser module and the native module export the same names', async () => {
  assert.deepEqual(Object.keys(web).sort(), Object.keys(native).sort());
  for (const name of Object.keys(native)) assert.equal(typeof web[name], typeof native[name], name);
});

finding('F-28', 'each of the two modules can stand in for the other as far as the type checker is concerned', async () => {
  // Compiles a small file that assigns each module to the type of the other, with the project's own settings.
  const probe = path.join(REPO, 'services', '__storage_parity_probe.ts').replace(/\\/g, '/');
  const source = [
    "import * as native from './tokenStorage';",
    "import * as web from './tokenStorage.web';",
    'export const webAsNative: typeof native = web;',
    'export const nativeAsWeb: typeof web = native;',
  ].join('\n');
  const found = ts.readConfigFile(path.join(REPO, 'tsconfig.json'), ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(found.config, ts.sys, REPO);
  const host = ts.createCompilerHost(parsed.options);
  const original = { fileExists: host.fileExists, readFile: host.readFile, getSourceFile: host.getSourceFile };
  const isProbe = (file) => file.replace(/\\/g, '/') === probe;
  host.fileExists = (file) => isProbe(file) || original.fileExists(file);
  host.readFile = (file) => (isProbe(file) ? source : original.readFile(file));
  host.getSourceFile = (file, ...rest) => (isProbe(file) ? ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, true) : original.getSourceFile(file, ...rest));
  const program = ts.createProgram([probe], { ...parsed.options, noEmit: true }, host);
  const problems = ts.getPreEmitDiagnostics(program)
    .filter((d) => d.file && (isProbe(d.file.fileName) || /services[\\/]tokenStorage(\.web)?\.ts$/.test(d.file.fileName)))
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
  assert.deepEqual(problems, []);
});
