// F-15: ids inside request paths. An id is one segment of the path, whatever it
// contains: the computer must find the same segments and get the same id back.
// (Pairing ids are covered in cloud-api.test.mjs.)
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { finding, repo, b64, random } from './support/harness.mjs';
import { startCloud, computer, ACCOUNT } from './support/fake-cloud.mjs';
import { publicKey } from './support/noise-ref.mjs';
import { stableId, webBuild } from './support/relay-binding.mjs';

const TOKEN = 'access-token';
// One answer that satisfies every call. It does not depend on the path, so that a wrong
// path is seen by the assertions below and not as an error of the stand-in.
const JSON_ANSWER = JSON.stringify({
  status: 'ready',
  view_id: 'view-1',
  result: { content: [{ type: 'text', text: '{"answer":42}' }] },
});
const STREAM_ANSWER = 'event: text\ndata: {"text":"你好"}\n\n';
const answerTo = (accept) => (accept === 'text/event-stream' ? STREAM_ANSWER : JSON_ANSWER);

// The computer on the local network.
const lanRequests = [];
const lan = http.createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  lanRequests.push({ method: req.method, path: req.url, auth: req.headers.authorization, body });
  res.end(answerTo(req.headers.accept));
});
await new Promise((resolve) => lan.listen(0, '127.0.0.1', resolve));
const lanUrl = `http://127.0.0.1:${lan.address().port}`;

// The same computer behind the cloud relay.
const pcKey = random(32);
/** The computer's id in the app; 'dev-1' is only what the cloud calls it. */
const PC = await stableId(pcKey);
const pcPublicKey = b64(publicKey(pcKey));
const pc = computer(pcKey, { respond: (request) => ({ status: 200, body: answerTo(request.headers.Accept) }) });
const device = { id: 'dev-1', name: 'My PC', online: true, pc_public_key: pcPublicKey };
const server = await startCloud({
  api: ({ path }) => {
    if (path === '/v1/sessions') return { json: ACCOUNT };
    if (path === '/v1/devices') return { json: { devices: [device] } };
    return { json: device };
  },
  relay: (socket, req) => pc.accept(socket, req),
});

/** React Native's XMLHttpRequest as far as services/chat.ts needs it; Node has none. */
globalThis.XMLHttpRequest = class {
  status = 0;
  responseText = '';
  #headers = {};
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(name, value) { this.#headers[name] = value; }
  abort() {}
  send(body) {
    fetch(this.url, { method: this.method, headers: this.#headers, body })
      .then(async (resp) => { this.responseText = await resp.text(); this.status = resp.status; })
      .then(() => this.onload(), () => this.onerror());
  }
};

const cloud = await repo('services/cloud.ts');
const api = await repo('services/api.ts');
const chat = await repo('services/chat.ts');
// Only the browser talks to a computer on the local network over HTTP with a token.
const [webApi, webChat] = await webBuild('services/api.ts', 'services/chat.ts');
const native = { api, chat, os: 'ios' };
const web = { api: webApi, chat: webChat, os: 'web' };
/** The build the running test uses. */
let app = native;
function use(build) {
  app = build;
  globalThis.__yuTest.os = build.os;
}

before(async () => {
  const account = await cloud.signIn(ACCOUNT.email, 'pw');
  await cloud.claimComputer(account, `yuos://bind?p=pair-1&k=${pcPublicKey}&t=${b64(random(32))}`);
  await cloud.connectComputer(PC);
});
after(() => {
  cloud.closeRelay();
  server.close();
  lan.closeAllConnections();
  lan.close();
});
beforeEach(() => {
  for (const { api } of [native, web]) {
    api.resetAppViews();
    api.setCloudComputer(null);
  }
  web.api.setPairing({ baseUrl: lanUrl, code: 'code', token: TOKEN, expiresAt: Date.now() + 3_600_000 });
  lanRequests.length = 0;
  pc.seen.requests.length = 0;
});

const attachments = [{ name: '说明 1.txt', media_type: 'text/plain', data: 'aGk=' }];
async function callApp(id) {
  assert.deepEqual(await app.api.appCall(id, 'notes/list', { folder: '工作/2026' }), { answer: 42 });
}

/** Each call: how the app makes it, the segments around the id, and the body it sends. */
const CALLS = [
  {
    name: 'prompt of an agent session',
    run: (id) => app.api.promptAgent(id, '看看 a/b?', attachments),
    path: (id) => ['api', 'external-agents', 'sessions', id, 'prompt'],
    body: { text: '看看 a/b?', attachments },
  },
  {
    name: 'cancel of an agent session',
    run: (id) => app.api.cancelAgent(id),
    path: (id) => ['api', 'external-agents', 'sessions', id, 'cancel'],
  },
  {
    name: 'decline of an agent session',
    run: (id) => app.api.declineAgent({ session: id, id: 'request/1 号', label: '', target: '', choices: [] }),
    path: (id) => ['api', 'external-agents', 'sessions', id, 'decline'],
    body: { request_id: 'request/1 号' },
  },
  {
    name: 'events of an agent session',
    run: async (id) => {
      const events = [];
      await app.chat.streamAgent(id, (event) => events.push(event));
      assert.deepEqual(events, [{ type: 'text', data: { text: '你好' } }]);
    },
    path: (id) => ['api', 'external-agents', 'sessions', id, 'events'],
    body: {},
  },
  {
    name: 'open of an app',
    run: callApp,
    of: 2,
    path: (id) => ['api', 'apps', id, 'open'],
  },
  {
    name: 'call of an app',
    run: callApp,
    at: 1,
    of: 2,
    path: (id) => ['api', 'apps', id, 'call'],
    body: { view_id: 'view-1', tool: 'notes/list', arguments: { folder: '工作/2026' } },
  },
];

/** The path as the computer reads it: split at the slashes first, then decoded. */
function assertPath(path, segments) {
  assert.match(path, /^\/[\x21-\x7e]*$/, `not a valid request path: ${JSON.stringify(path)}`);
  const url = new URL(path, lanUrl);
  assert.deepEqual(url.pathname.slice(1).split('/').map(decodeURIComponent), segments, `wrong segments in ${path}`);
  assert.equal(url.search + url.hash, '', `part of the id left the path: ${path}`);
}

async function check(call, id, route) {
  use(route === 'relay' ? native : web);
  if (route === 'relay') app.api.setCloudComputer(PC);
  await call.run(id);
  const requests = route === 'relay' ? pc.seen.requests : lanRequests;
  assert.equal(requests.length, call.of ?? 1);
  const request = requests[call.at ?? 0];
  assert.equal(request.method, 'POST');
  assertPath(request.path, call.path(id));
  if (route === 'relay') {
    assert.equal(lanRequests.length, 0);
    return; // the stand-in for the relayed computer records request heads only
  }
  assert.equal(request.auth, `Bearer ${TOKEN}`);
  if (call.body) assert.deepEqual(JSON.parse(request.body), call.body);
}

const ROUTES = { lan: 'on the local network', relay: 'through the relay' };
for (const call of CALLS) {
  for (const [route, where] of Object.entries(ROUTES)) {
    test(`${call.name} ${where}: an ordinary id is one path segment`, () => check(call, '3f2b1c9e-7a44_AbC', route));
    for (const [what, id] of [
      ['a space', 'my notes'],
      ['Chinese characters', '会话一'],
      ['a slash', 'team/notes'],
      ['a question mark', 'notes?new'],
      ['a number sign', 'notes#2'],
    ]) {
      const title = `${call.name} ${where}: an id with ${what} is one path segment`;
      // fetch and XMLHttpRequest escape spaces and Chinese characters by themselves; the relay does not.
      const works = route === 'lan' && !/[/?#]/.test(id);
      if (works) test(title, () => check(call, id, route));
      else finding('F-15', title, () => check(call, id, route));
    }
  }
}
