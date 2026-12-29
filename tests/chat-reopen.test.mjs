// F-103: the chat page after its computer was opened again (hooks/useChat.ts).
// (Finding 3 of the review of stage M1, and what the review of its fix added.) Opening a
// computer empties the chat page, also when it is the computer already in use: its code was
// scanned again, or it was tapped in the list. The page then loads the conversation again.
// That has to work while the computer is still writing an answer.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { finding, restart, b64, random, sleep, until } from './support/harness.mjs';
import { startCloud, computer } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { stableId } from './support/bindings.mjs';
import { mount } from './support/hooks.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

const ACCOUNT = { account_id: 'acc-a', email: 'a@example.test' };
const key = random(32);
const DEVICE = { id: 'dev-1', name: 'PC', online: true, pc_public_key: b64(publicKey(key)) };
/** The id the app has for the computer, whatever the cloud calls its registration. */
const PC = stableId(key);
const history = [
  { id: 1, role: 'user', text: 'old question', ts_ms: 1 },
  { id: 2, role: 'assistant', text: 'old answer', ts_ms: 2 },
];
// The computer keeps the conversation and never finishes an answer: every chat request
// stays open, as it does while the answer is being written.
const asked = [];
const pc = computer(key, {
  respond: (request) => {
    if (request.path === '/api/sessions/s1/history') return { status: 200, body: JSON.stringify({ messages: history }) };
    if (request.path === '/api/chat' || /^\/api\/tasks\/[^/]+\/stream$/.test(request.path)) return void asked.push(request.path);
    return { status: 200, body: '{}' };
  },
});
const server = await startCloud({
  api: async ({ method, path }) => {
    if (path === '/v1/sessions' && method === 'POST') return { json: { ...ACCOUNT, token: 'token-1' } };
    if (/^\/v1\/pairings\/[^/]+\/claim$/.test(path)) return { json: DEVICE };
    if (path === '/v1/devices' && method === 'GET') return { json: { devices: [DEVICE] } };
    return { json: {} };
  },
  relay: (socket, req) => pc.accept(socket, req),
});

let app = null;
let page = null;
const auth = () => app.auth.getState();
const shown = () => app.chat.getState().messages.map((m) => m.content);
/** Opens the computer, as scanning its code or tapping it in the list does. */
const open = () => auth().selectComputer(PC);
/** What the chat page does when a computer was opened: its effects run, then it loads the conversation. */
async function pageLoads() {
  await sleep(20);
  await page.current.loadHistory();
}

/** Ends the app: an answer still being followed is given up, or it would be retried for ever. */
async function close() {
  await page?.current.clearHistory();
  page?.unmount();
  app?.cloud.closeRelay();
}

beforeEach(async () => {
  await close();
  keychain.reset();
  asked.length = 0;
  const load = restart();
  app = {
    auth: (await load('stores/authStore.ts')).useAuthStore,
    chat: (await load('stores/chatStore.ts')).useChatStore,
    cloud: await load('services/cloud.ts'),
    storage: await load('services/tokenStorage.ts'),
    useChat: (await load('hooks/useChat.ts')).useChat,
  };
  await auth().restoreToken();
  await auth().signIn(ACCOUNT.email, 'pw');
  await auth().addComputer(`yuos://bind?p=pair-1&k=${DEVICE.pc_public_key}&t=${b64(random(32))}`);
  await open();
  await app.storage.saveChatSessionId('s1');
  page = mount(app.useChat);
  await pageLoads();
});
after(async () => {
  await close();
  server.close();
});

test('the chat page shows the conversation its computer keeps', () => {
  assert.deepEqual(shown(), ['old question', 'old answer']);
});

test('opening the computer again shows the conversation again', async () => {
  await open();
  assert.deepEqual(shown(), [], 'opening a computer no longer empties the page');
  await pageLoads();
  assert.deepEqual(shown(), ['old question', 'old answer']);
});

finding('F-103', 'opening the computer again while it is writing an answer shows the conversation again', async () => {
  const sent = page.current.sendMessage('new question');
  sent.catch(() => {});
  await until(() => asked.length === 1);
  assert.equal(app.chat.getState().isStreaming, true);

  await open();
  await pageLoads();
  assert.deepEqual(shown().slice(0, 2), ['old question', 'old answer'], 'the page stays empty');
  // The answer that was being written is followed again.
  await until(() => asked.length === 2);
  assert.equal(app.chat.getState().isStreaming, true);
});
