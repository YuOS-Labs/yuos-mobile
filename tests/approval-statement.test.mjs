// F-3: what the user sees on an approval card is what the phone signs. The computer describes the
// operation, the phone compares that description with the statement it is given, field by field,
// and only then asks to unlock (docs: the statement of version 2, `approval_statement: 2`).
// Requests of coding agents come in through `services/agentChat.ts` as events, those of Yu through
// the list of `stores/approvalsStore.ts`. Both are decided in that store, as the card does it. The
// computer is on the local network and reached over real HTTP; only the event stream and the native
// module are stand-ins. Nothing is signed: the "signature" is a made-up text.
// Not covered here: how `ApprovalCard.tsx` draws a request (all fields, control characters, the
// words for `computer` and `none`), and unlocking on a real phone.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { finding, replace, restart, gate, sleep, until, b64 } from './support/harness.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import * as native from './stubs/local/modules__approval-key.mjs';
import { toasts } from './stubs/local/stores__toastStore.mjs';
import { XMLHttpRequest, streams } from './stubs/xml-http-request.mjs';

replace('modules/approval-key', 'stores/toastStore');
globalThis.XMLHttpRequest = XMLHttpRequest;

// ── What is asked ────────────────────────────────────────────────────────────
const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const AGENT_PURPOSE = 'yuos-phone-agent-permission-v2';
const YU_PURPOSE = 'yuos-phone-approval-v2';
const SIGNATURE = 'made-up-signature';
const SESSION = { id: 'session-1', agent_name: 'Agent', title: 'Chat', created_ms: 0, updated_ms: 0, archived: false };

/** The sample of the protocol, byte for byte. */
const OPERATION = String.raw`{"tool_call_id":"call_7","kind":"execute","title":"Run command","fields":[{"name":"input.command","value":"git status"},{"name":"input.cwd","value":"/home/me/project"}]}`;
const OPERATION_SHA256 = 'ef4cd8679a14650a475014096e0abb25e44018ab87626982fdd0599debc7b556';
const operation = (fields, id = 'call_7') =>
  JSON.stringify({ tool_call_id: id, kind: 'execute', title: 'Run command', fields: fields.map(([name, value]) => ({ name, value })) });
/** The event of a request for this operation. */
const asks = (json = OPERATION, change = {}) => ({
  type: 'permission_request', request_id: '9f2c', title: 'Run command',
  options: [{ id: 'once', name: 'Allow once', kind: 'allow_once' }, { id: 'no', name: 'Reject', kind: 'reject_once' }],
  review: 'phone', review_reason: [], operation_json: json, operation_sha256: sha256(json ?? OPERATION), ...change,
});
const tool = (id, command) => ({ type: 'tool_call', id, title: 'Run command', status: 'pending', input: { command } });

const REVIEW = {
  id: 'approval-1', revision: '18446744073709551615', task_id: 'task-1', verb: 'send', label: 'Send mail',
  description: 'Sends one message.', target: 'Zoë <zoe@example.test>', reason: 'You asked for it', risk: 'high',
  choices: ['allow_once', 'allow_session', 'deny'], requires_administrator: false,
  details: [{ label: 'Subject', value: 'Hello' }, { label: 'Amount', value: '9007199254740993' }, { label: 'Subject', value: 'Again' }],
};

// ── The computers ────────────────────────────────────────────────────────────
const servers = [];
async function startComputer() {
  const pc = {
    reset() {
      Object.assign(pc, {
        features: { approval_statement: 2, enrollment_code: 2 }, phones: [], enrollment: null, reviews: [], listed: 0,
        /** The requests of agents that wait, by number. */
        asked: new Map(),
        challenges: [], issued: [], submissions: [], declined: [], denied: [],
        /** Changes the fields of a statement, or its encoded form, before it is sent. */
        change: () => {}, encoded: (text) => text,
        /** Answers instead of the computer, and what an answer waits for. */
        refuse: {}, hold: {},
      });
    },
    confirm() {
      pc.phones.push({ id: pc.enrollment.id });
      pc.enrollment = null;
    },
    issue(body, fields) {
      const now = Math.floor(Date.now() / 1000);
      const challenge = crypto.randomBytes(16).toString('hex');
      const statement = { challenge, phone: body.phone, computer: 'Büro-PC', issued_at: now, expires_at: now + 60, ...fields };
      pc.change(statement);
      // Not how JSON.stringify writes it by default: the phone has to pass on these very bytes.
      let json = JSON.stringify(statement, null, 1);
      // A length that base64 would pad.
      if (Buffer.byteLength(json) % 3 === 0) json += '\n';
      const answer = { challenge, statement: pc.encoded(b64(json)) };
      pc.issued.push({ ...answer, waiting: body.request ?? body.id });
      return [200, answer];
    },
    challenge(body, agent) {
      const current = pc.features?.approval_statement === 2;
      if (current && body.statement_version !== 2) return [426, { error: 'Update Yu on your phone.', code: 'version_mismatch' }];
      const gone = [404, { error: 'Not waiting', code: 'approval_not_pending' }];
      const changed = [409, { error: 'The request changed', code: 'approval_changed' }];
      if (agent) {
        const event = pc.asked.get(body.request);
        if (!event || body.session !== SESSION.id) return gone;
        const { request_id: id, operation_json, operation_sha256 } = event;
        // What a computer from before this version signs: the title only.
        if (!current) return pc.issue(body, { purpose: 'yuos-phone-agent-permission-v1', id, session: body.session, label: event.title, choice: 'allow_once' });
        if (body.operation_sha256 !== operation_sha256) return changed;
        return pc.issue(body, { purpose: AGENT_PURPOSE, id, choice: 'allow_once', session: body.session, option_id: 'once', operation_json, operation_sha256 });
      }
      const review = pc.reviews.find((r) => r.id === body.id);
      if (!review) return gone;
      if (body.revision !== review.revision) return changed;
      const { choices, requires_administrator, ...shown } = structuredClone(review);
      return pc.issue(body, { purpose: current ? YU_PURPOSE : 'yuos-phone-approval-v1', choice: body.choice, ...shown });
    },
    async answer(method, path, body) {
      if (path === '/api/auth/token') return [200, { access_token: 'made-up', expires_at: Math.floor(Date.now() / 1000) + 3600 }];
      if (path === '/api/meta') return [200, { hostname: 'PC', model: 'm', provider: 'p', version: '1', features: pc.features }];
      if (path === '/api/approvals/reviews') {
        pc.listed++;
        return [200, { reviews: pc.reviews, app_reviews: [], system_reviews: [] }];
      }
      if (path === `/api/external-agents/sessions/${SESSION.id}/decline`) return pc.declined.push(body), [200, {}];
      if (/^\/api\/approvals\/[^/]+\/decision$/.test(path)) {
        pc.denied.push(body);
        pc.reviews = pc.reviews.filter((r) => !path.includes(r.id));
        return [200, {}];
      }
      if (path === '/api/phone-approvals' && method === 'GET') return [200, { phones: pc.phones, enrollment: pc.enrollment }];
      if (path === '/api/phone-approvals' && method === 'POST') {
        pc.enrollment = { id: `ph-${crypto.randomBytes(16).toString('hex')}`, status: 'pending' };
        return [200, { id: pc.enrollment.id, expires_at: Math.floor(Date.now() / 1000) + 300 }];
      }
      if (path.startsWith('/api/phone-approvals/ph-')) return [200, {}];
      const agent = path.endsWith('/challenge-agent');
      if (agent || path.endsWith('/challenge')) {
        pc.challenges.push(body);
        await pc.hold.challenge;
        return pc.refuse.challenge ?? pc.challenge(body, agent);
      }
      if (path.endsWith('/sign')) {
        pc.submissions.push(body);
        if (pc.refuse.sign) return pc.refuse.sign;
        const used = pc.issued.find((s) => s.challenge === body.challenge);
        if (!used) return [410, { error: 'Expired', code: 'approval_expired' }];
        pc.asked.delete(used.waiting);
        pc.reviews = pc.reviews.filter((r) => r.id !== used.waiting);
        return [200, {}];
      }
      return [404, { error: 'not found' }];
    },
  };
  pc.reset();
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const [status, json] = await pc.answer(req.method, req.url, body ? JSON.parse(body) : undefined);
    if (status === 0) return req.socket.destroy();
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  pc.address = `http://127.0.0.1:${server.address().port}`;
  return pc;
}
const pc = await startComputer();
const other = await startComputer();

// ── The app: connected, with this phone allowed to approve ───────────────────
let app;
const auth = () => app.auth.getState();
const approver = () => app.approvals.getState();
const permissions = () => app.agents.getState().permissions;
const pair = (to) => auth().pair(to.address, 'made-up-code');
async function allowPhone() {
  await approver().enroll();
  pc.confirm();
  await approver().pollEnrollment();
  assert.ok(approver().phone, 'the test could not set up approvals');
}
beforeEach(async () => {
  app?.chat.closeAgentChat();
  streams.length = 0;
  keychain.reset();
  native.reset();
  native.phone.sign = SIGNATURE;
  pc.reset();
  other.reset();
  const load = restart();
  app = {
    auth: (await load('stores/authStore.ts')).useAuthStore,
    approvals: (await load('stores/approvalsStore.ts')).useApprovalsStore,
    agents: (await load('stores/agentStore.ts')).useAgentStore,
    chat: await load('services/agentChat.ts'),
  };
  await auth().restoreToken();
  await pair(pc);
  approver().reset();
  await allowPhone();
  toasts.length = 0;
});
after(() => {
  app?.chat.closeAgentChat();
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
});

/** The agent sends these events; resolves when the app has dealt with them (it collects them for 50 ms). */
async function agent(...events) {
  if (!streams.length) {
    void app.chat.followAgentChat(SESSION);
    await until(() => streams.length);
  }
  for (const event of events) {
    if (event.type === 'permission_request') pc.asked.set(event.request_id, event);
    if (event.type === 'permission_resolved') pc.asked.delete(event.request_id);
  }
  streams[0].emit(...events);
  await sleep(80);
}
async function yu(change = {}) {
  pc.reviews = [{ ...structuredClone(REVIEW), ...change }];
  await approver().refresh();
}
/** Both kinds of request: how one comes to wait, and its card as the app has it now. */
const KINDS = {
  'an agent': { ask: () => agent(tool('call_7', 'git status'), asks()), card: () => permissions().find((p) => p.id === '9f2c') },
  Yu: { ask: () => yu(), card: () => approver().reviews.find((r) => r.id === REVIEW.id) },
};
/** Taps "Allow" on a card, if the card has that button. */
async function tap(card, choice = 'allow_once') {
  assert.ok(card, 'there is no card to tap');
  if (card.choices.includes(choice)) await approver().allow(card, choice);
  await approver().refresh();
}
function assertAllowed(times = 1) {
  assert.equal(native.signatures.length, times, `the user was not asked to unlock: ${JSON.stringify(toasts)}`);
  assert.equal(pc.submissions.length, times);
}
function assertNotAllowed() {
  assert.deepEqual(native.signatures, [], 'the user was asked to unlock');
  assert.deepEqual(pc.submissions, [], 'the request was allowed');
  assert.equal(approver().busy, null);
}

// ── What works today and has to go on working ────────────────────────────────

test('the sample of the protocol has the digest written there', () => {
  assert.equal(sha256(OPERATION), OPERATION_SHA256);
  assert.equal(JSON.parse(OPERATION).fields[0].value, 'git status');
});

test('a request of an agent is shown until it is resolved', async () => {
  await agent(tool('call_7', 'git status'), asks());
  assert.equal(new URL(streams[0].url).pathname, `/api/external-agents/sessions/${SESSION.id}/events`);
  assert.equal(permissions().length, 1);
  const { id, session, label, target } = permissions()[0];
  assert.deepEqual({ id, session, label, target }, { id: '9f2c', session: SESSION.id, label: 'Run command', target: 'git status' });
  await agent({ type: 'permission_resolved', request_id: '9f2c' });
  assert.deepEqual(permissions(), []);
});

for (const [who, { ask, card }] of Object.entries(KINDS)) {
  test(`a request of ${who} can be denied without unlocking`, async () => {
    await ask();
    await approver().deny(card());
    if (who === 'Yu') assert.deepEqual(pc.denied, [{ revision: REVIEW.revision, choice: 'deny' }]);
    else assert.deepEqual(pc.declined, [{ request_id: '9f2c' }]);
    assert.deepEqual(pc.challenges, []);
    assertNotAllowed();
    assert.deepEqual(toasts, []);
  });

  test(`allowing a request of ${who} on a phone the computer does not know sets the phone up first`, async () => {
    pc.phones = [];
    await ask();
    await tap(card());
    assert.match(approver().enrollment?.code ?? '', /^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
    assert.deepEqual(pc.challenges, []);
    assertNotAllowed();
  });
}

// ── The card of an agent's request ───────────────────────────────────────────

finding('F-3', 'the card shows the command of its own tool call, not of the one that came last', async () => {
  await agent(tool('call_7', 'git status'), tool('call_8', 'git push'), asks());
  assert.equal(permissions()[0].target, 'git status');
  await agent(tool('call_9', 'rm -r build'), asks(operation([['input.command', 'git push']], 'call_8'), { request_id: 'a1' }));
  assert.deepEqual(permissions().map((p) => p.target), ['git status', 'git push']);
});

for (const [what, fields, target] of [
  ['the command', [['input.a', 'x'], ['input.command', 'ls'], ['input.path', '/p'], ['location', '/l:3']], 'ls'],
  ['the path without a command', [['input.a', 'x'], ['input.path', '/p'], ['location', '/l:3']], '/p'],
  ['the first location without either', [['input.a', 'x'], ['location', '/l:3'], ['location', '/m']], '/l:3'],
  ['the first field without any of them', [['input.a', '["x",9007199254740993]'], ['input.url', 'y']], '["x",9007199254740993]'],
]) {
  finding('F-3', `the target of the card is ${what}`, async () => {
    await agent(tool('call_8', 'git push'), asks(operation(fields)));
    assert.equal(permissions()[0].target, target);
  });
}

finding('F-3', 'a request that changes replaces its card in place, and is removed once', async () => {
  await agent(asks(), asks(operation([['input.command', 'ls']], 'call_8'), { request_id: 'a1' }));
  await agent(asks(operation([['input.command', 'git push']]), { title: 'Push' }));
  assert.deepEqual(permissions().map((p) => [p.id, p.label, p.target]), [['9f2c', 'Push', 'git push'], ['a1', 'Run command', 'ls']]);
  await agent({ type: 'permission_resolved', request_id: '9f2c' });
  assert.deepEqual(permissions().map((p) => p.id), ['a1']);
});

for (const [what, change] of [
  ['the computer only', { review: 'computer', review_reason: ['too_long'], operation_json: null }],
  ['nobody', { review: 'none', review_reason: ['too_long'], operation_json: null }],
  ['someone this version does not know', { review: 'later' }],
  ['no one in particular', { review: undefined }],
  ['the phone, but without the operation', { operation_json: null }],
]) {
  finding('F-3', `a request that can be allowed by ${what} can only be denied`, async () => {
    await agent(tool('call_7', 'git status'), asks(OPERATION, change));
    await tap(permissions()[0]);
    assert.deepEqual(pc.challenges, [], 'the phone asked for a statement');
    assertNotAllowed();
    await approver().deny(permissions()[0]);
    assert.deepEqual(pc.declined, [{ request_id: '9f2c' }]);
  });
}

// ── Allowing ─────────────────────────────────────────────────────────────────

/** One unlock, for the bytes the computer sent, and one submission of what came of it. */
function assertSignedAsSent() {
  assertAllowed();
  const { reason: _, ...signed } = native.signatures[0];
  const { tag, method } = approver().phone;
  assert.deepEqual(signed, { tag, method, data: pc.issued[0].statement });
  assert.deepEqual(pc.submissions, [{ challenge: pc.issued[0].challenge, signature: SIGNATURE }]);
  assert.deepEqual(toasts, []);
}

for (const [what, json] of [
  ['of the protocol', OPERATION],
  // Reading and writing this again would give other bytes.
  ['written in an unusual way', '{ "kind":"execute", "tool_call_id":"call_7","title":"\\u0052un command","fields":[ {"value":"echo \u202e\u{1f600} \\u001b[0m","name":"input.command"} ] }'],
]) {
  finding('F-3', `an agent's request is signed as the computer stated it: the sample ${what}`, async () => {
    await agent(asks(json));
    await tap(permissions()[0]);
    assert.deepEqual(pc.challenges, [{
      session: SESSION.id, request: '9f2c', phone: approver().phone.id, operation_sha256: sha256(json), statement_version: 2,
    }]);
    assertSignedAsSent();
  });
}

for (const [what, choice, change] of [
  ['once', 'allow_once', {}],
  ['for the session', 'allow_session', {}],
  ['without a task', 'allow_once', { task_id: null }],
  ['without details', 'allow_once', { details: [], description: '', reason: '' }],
]) {
  finding('F-3', `a request of Yu is signed as the computer stated it: ${what}`, async () => {
    await yu(change);
    await tap(KINDS.Yu.card(), choice);
    assert.deepEqual(pc.challenges, [{ id: REVIEW.id, revision: '18446744073709551615', choice, phone: approver().phone.id, statement_version: 2 }]);
    assertSignedAsSent();
    assert.deepEqual(approver().reviews, []);
  });
}

// ── A statement that differs from the card ───────────────────────────────────

const COMMON = [
  ['id', (s) => { s.id += '0'; }],
  ['choice', (s) => { s.choice = s.choice === 'allow_once' ? 'allow_session' : 'allow_once'; }],
  ['phone', (s) => { s.phone = `ph-${'0'.repeat(32)}`; }],
  ['challenge', (s) => { s.challenge = '0'.repeat(32); }],
  ['purpose of version 1', (s) => { s.purpose = s.purpose.replace('v2', 'v1'); }],
  ['purpose of the other kind', (s) => { s.purpose = s.purpose === YU_PURPOSE ? AGENT_PURPOSE : YU_PURPOSE; }],
];
const DIFFERENT = {
  'an agent': [
    ...COMMON,
    ['session', (s) => { s.session = 'session-2'; }],
    ['operation, with its own digest', (s) => { s.operation_json = OPERATION.replace('status', 'push'); s.operation_sha256 = sha256(s.operation_json); }],
    ['operation, with the digest of the card', (s) => { s.operation_json = OPERATION.replace('status', 'push'); }],
    ['spelling of the operation', (s) => { s.operation_json = `${OPERATION} `; }],
    ['digest', (s) => { s.operation_sha256 = sha256('something else'); }],
    ['digest, which is missing', (s) => { delete s.operation_sha256; }],
  ],
  Yu: [
    ...COMMON,
    // The same number once it is rounded.
    ['revision', (s) => { s.revision = '18446744073709551614'; }],
    ['revision, as a number', (s) => { s.revision = Number(s.revision); }],
    ['task', (s) => { s.task_id = 'task-2'; }],
    ['task, which is null', (s) => { s.task_id = null; }],
    ...['verb', 'label', 'description', 'target', 'reason'].map((field) => [field, (s) => { s[field] += ' '; }]),
    ['risk', (s) => { s.risk = 'low'; }],
    ['details, which are missing', (s) => { delete s.details; }],
    ['number of details', (s) => { s.details.pop(); }],
    ['details, with one more', (s) => { s.details.push({ label: 'Cc', value: 'x' }); }],
    ['order of the details', (s) => { s.details.reverse(); }],
    ['label of one detail', (s) => { s.details[1].label = 'Total'; }],
    ['value of one detail', (s) => { s.details[1].value = '9007199254740992'; }],
  ],
};
for (const [who, { ask, card }] of Object.entries(KINDS)) {
  for (const [what, change] of DIFFERENT[who]) {
    finding('F-3', `a statement for ${who} is not signed with another ${what}`, async () => {
      pc.change = change;
      await ask();
      await tap(card());
      assert.equal(pc.issued.length, 1, 'the phone did not get as far as a statement');
      assertNotAllowed();
      assert.equal(toasts.length, 1, 'the user is not told');
    });
  }
  for (const [what, encoded] of [['padding', (text) => text + '='.repeat(4 - (text.length % 4))], ['a line break', (text) => `${text}\n`]]) {
    finding('F-3', `a statement for ${who} that is encoded with ${what} is not signed`, async () => {
      pc.encoded = encoded;
      await ask();
      await tap(card());
      assert.equal(pc.issued.length, 1, 'the phone did not get as far as a statement');
      assertNotAllowed();
    });
  }
}

for (const [what, given, stated] of [['no task', null, ''], ['no task, and does not say so', null, undefined]]) {
  finding('F-3', `a statement is not signed when the card has ${what}`, async () => {
    pc.change = (s) => { s.task_id = stated; };
    await yu({ task_id: given });
    await tap(KINDS.Yu.card());
    assert.equal(pc.issued.length, 1, 'the phone did not get as far as a statement');
    assertNotAllowed();
  });
}

finding('F-3', 'the phone works out the digest itself: a wrong one is refused even if card and statement agree', async () => {
  await agent(asks());
  await tap(permissions()[0]);
  assertAllowed();
  await agent(asks(OPERATION, { request_id: 'a1', operation_sha256: sha256('something else') }));
  await tap(permissions().find((p) => p.id === 'a1'));
  assertAllowed(1);
});

finding('F-3', 'a card from before the request changed does not allow the new operation', async () => {
  await agent(asks());
  const [old] = permissions();
  await agent(asks(operation([['input.command', 'git push']])));
  await tap(old);
  assert.equal(pc.challenges[0].operation_sha256, OPERATION_SHA256);
  assertNotAllowed();
  assert.deepEqual(permissions().map((p) => p.target), ['git push']);
});

// ── Which version the computer knows ─────────────────────────────────────────

for (const [who, { ask, card }] of Object.entries(KINDS)) {
  for (const [what, features] of [['no features', undefined], ...[1, 3, '2', true, null].map((v) => [`version ${JSON.stringify(v)}`, { enrollment_code: 2, approval_statement: v }])]) {
    finding('F-3', `with ${what} on the computer a request of ${who} can only be denied`, async () => {
      pc.features = features;
      await pair(pc);
      await ask();
      await approver().allow(card(), 'allow_once');
      assert.deepEqual(pc.challenges, [], 'the phone asked for a statement');
      assertNotAllowed();
      assert.match(toasts.map((t) => t.message).join(), /update.*computer|computer.*update/i);
      await approver().deny(card());
      assert.equal(pc.declined.length + pc.denied.length, 1);
    });
  }

  finding('F-3', `a computer that was updated since the app connected can be used at once for ${who}`, async () => {
    pc.features = { enrollment_code: 2 };
    await pair(pc);
    pc.features = { enrollment_code: 2, approval_statement: 2 };
    await ask();
    await approver().allow(card(), 'allow_once');
    assertSignedAsSent();
  });
}

// ── Unlocking, and leaving the computer ──────────────────────────────────────

const failing = (code) => () => { throw Object.assign(new Error(code), { code }); };
for (const [who, { ask, card }] of Object.entries(KINDS)) {
  finding('F-3', `cancelling the unlock sends nothing and keeps the card of ${who}`, async () => {
    native.phone.sign = failing('CANCELLED');
    await ask();
    await tap(card());
    assert.equal(native.signatures.length, 1, 'the user was not asked to unlock');
    assert.deepEqual(pc.submissions, []);
    assert.deepEqual(toasts, []);
    assert.equal(approver().busy, null);
    // Tapping again starts over with a new statement.
    native.phone.sign = SIGNATURE;
    await tap(card());
    assert.equal(native.signatures[1].data, pc.issued[1].statement);
    assert.deepEqual(pc.submissions, [{ challenge: pc.issued[1].challenge, signature: SIGNATURE }]);
  });

  finding('F-3', `a key that is no longer valid is given up and does not allow the request of ${who}`, async () => {
    native.phone.sign = failing('KEY_INVALID');
    const { tag } = approver().phone;
    await ask();
    await tap(card());
    assert.equal(native.signatures.length, 1, 'the user was not asked to unlock');
    assert.deepEqual(pc.submissions, []);
    assert.deepEqual(native.deletions, [tag]);
    assert.ok(!keychain.dump().includes(tag));
  });

  for (const [where, leave] of [['another computer', () => pair(other)], ['another computer and back', async () => { await pair(other); await pair(pc); }]]) {
    finding('F-3', `changing to ${where} before the statement for ${who} arrives stops it`, async () => {
      const held = gate();
      pc.hold.challenge = held.passed;
      await ask();
      const allowing = approver().allow(card(), 'allow_once');
      await until(() => pc.challenges.length);
      await leave();
      held.open();
      await allowing;
      assert.equal(pc.issued.length, 1, 'the phone did not get as far as a statement');
      assertNotAllowed();
      assert.deepEqual([other.challenges, other.submissions], [[], []]);
    });

    finding('F-3', `changing to ${where} while the phone unlocks for ${who} stops it`, async () => {
      const [prompt, held] = [gate(), gate()];
      native.phone.sign = async () => { prompt.open(); await held.passed; return SIGNATURE; };
      await ask();
      const allowing = approver().allow(card(), 'allow_once');
      await Promise.race([prompt.passed, allowing]);
      assert.equal(native.signatures.length, 1, 'the user was not asked to unlock');
      await leave();
      held.open();
      await allowing;
      assert.deepEqual([pc.submissions, other.submissions], [[], []], 'what was signed for the computer the user left was sent');
    });
  }
}

// ── What the computer refuses ────────────────────────────────────────────────

/** After it the card is still there and can be tapped again, can only be denied, or is gone. */
const REFUSALS = [
  [409, 'approval_changed', 'stays', /changed|again/i],
  [409, 'approval_computer_only', 'deny', /computer/i],
  [409, 'approval_too_long', 'deny', /long|deny/i],
  [410, 'approval_expired', 'stays', /expired/i],
  [404, 'approval_not_pending', 'gone', /handled|decided|cancel|no longer|already|resolved/i],
  [426, 'version_mismatch', 'stays', /update/i],
  // Codes of a later version: the phone does not guess what they mean.
  [409, 'made_up_code', 'stays', /^(?!.*(changed|update|expired))/i],
  [404, 'made_up_code', 'stays', /^(?!.*(changed|update|expired))/i],
];
for (const [who, { ask, card }] of Object.entries(KINDS)) {
  for (const stage of ['challenge', 'sign']) {
    for (const [status, code, then, words] of REFUSALS) {
      finding('F-3', `${status} ${code} for the ${stage === 'sign' ? 'signature' : 'statement'} of ${who}: the card ${then === 'deny' ? 'can only be denied' : then}`, async () => {
        await ask();
        pc.refuse[stage] = [status, { error: 'made-up words', code }];
        const listed = pc.listed;
        if (then === 'gone') {
          if (stage === 'challenge') pc.reviews = [];
          else native.phone.sign = () => { pc.reviews = []; return SIGNATURE; };
        }
        await approver().allow(card(), 'allow_once');
        await approver().refresh();
        assert.equal(pc.challenges[0].statement_version, 2);
        assert.equal(native.signatures.length, stage === 'sign' ? 1 : 0);
        assert.equal(pc.submissions.length, stage === 'sign' ? 1 : 0, 'it was sent again');
        assert.equal(approver().busy, null);
        assert.ok(pc.listed > listed, 'the list was not read again');
        assert.equal(toasts.length, 1, `expected one message: ${JSON.stringify(toasts)}`);
        assert.equal(toasts[0].type, 'error');
        assert.match(toasts[0].message, words);

        // The next event of the agent must not bring back what was there before.
        if (who !== 'Yu') await agent({ type: 'message_chunk', text: 'Waiting' });
        if (then === 'gone') return assert.equal(card(), undefined, 'the card is still there');
        const tried = pc.challenges.length;
        pc.refuse = {};
        await tap(card());
        assert.equal(pc.challenges.length - tried, then === 'deny' ? 0 : 1);
        if (then === 'deny') {
          await approver().deny(card());
          assert.equal(pc.declined.length + pc.denied.length, 1);
        }
      });
    }
  }

  finding('F-3', `a signature for ${who} is not sent again when the connection breaks`, async () => {
    pc.refuse.sign = [0];
    await ask();
    await tap(card());
    assertAllowed();
    assert.equal(pc.challenges.length, 1);
    assert.equal(toasts.length, 1, 'the user is not told');
    assert.equal(approver().busy, null);
  });
}
