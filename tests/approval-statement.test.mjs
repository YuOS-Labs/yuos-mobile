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
const operation = (fields, id = 'call_7', title = 'Run command') =>
  JSON.stringify({ tool_call_id: id, kind: 'execute', title, fields: fields.map(([name, value]) => ({ name, value })) });
/** The event of a request for this operation. */
const asks = (json = OPERATION, change = {}) => ({
  type: 'permission_request', request_id: '9f2c', title: json === null ? 'Run command' : JSON.parse(json).title,
  options: [{ id: 'once', name: 'Allow once', kind: 'allow_once' }, { id: 'no', name: 'Reject', kind: 'reject_once' }],
  review: 'phone', review_reason: [], operation_json: json, operation_sha256: sha256(json ?? OPERATION), ...change,
});
/** What the operation of the same request may become. */
const PUSH = operation([['input.command', 'git push']], 'call_7', 'Push');
const tool = (id, command) => ({ type: 'tool_call', id, title: 'Run command', status: 'pending', input: { command } });

const REVIEW = {
  id: 'approval-1', revision: '18446744073709551615', task_id: 'task-1', verb: 'send', label: 'Send mail',
  description: 'Sends one message.', target: 'Zoë <zoe@example.test>', reason: 'You asked for it', risk: 'high',
  choices: ['allow_once', 'allow_session', 'deny'], requires_administrator: false,
  details: [{ label: 'Subject', value: 'Hello' }, { label: 'Amount', value: '9007199254740993' }, { label: 'Subject', value: 'Again' }],
};

/** The only way each of these may be asked for. */
const ROUTES = {
  decline: `POST /api/external-agents/sessions/${SESSION.id}/decline`,
  deny: `POST /api/approvals/${REVIEW.id}/decision`,
  challengeAgent: 'POST /api/phone-approvals/challenge-agent',
  challenge: 'POST /api/phone-approvals/challenge',
  sign: 'POST /api/phone-approvals/sign',
};

// ── The computers ────────────────────────────────────────────────────────────
const servers = [];
async function startComputer() {
  const pc = {
    reset() {
      Object.assign(pc, {
        features: { approval_statement: 2, enrollment_code: 2 }, phones: [], enrollment: null, reviews: [], metaReads: 0,
        /** Everything the app asked the computer to do, as `POST /path`. */
        writes: [],
        /** The requests of agents that wait, by number. */
        asked: new Map(),
        challenges: [], issued: [], submissions: [], declined: [], denied: [],
        /** Changes the fields of a statement, or its encoded form, before it is sent. */
        change: () => {}, encoded: (text) => text,
        /** Called for an answer instead of the computer's, and what an answer waits for. */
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
        const { request_id: id, review, operation_json, operation_sha256 } = event;
        // What a computer from before this version signs: the title only.
        if (!current) return pc.issue(body, { purpose: 'yuos-phone-agent-permission-v1', id, session: body.session, label: event.title, choice: 'allow_once' });
        if (review === 'none') return [409, { error: 'Too long', code: 'approval_too_long' }];
        if (review !== 'phone') return [409, { error: 'Only on the computer', code: 'approval_computer_only' }];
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
      const route = `${method} ${path}`;
      if (route === 'POST /api/auth/token') return [200, { access_token: 'made-up', expires_at: Math.floor(Date.now() / 1000) + 3600 }];
      if (method !== 'GET') pc.writes.push(route);
      switch (route) {
        case 'GET /api/meta':
          pc.metaReads++;
          return [200, { hostname: 'PC', model: 'm', provider: 'p', version: '1', features: pc.features }];
        case 'GET /api/approvals/reviews':
          return [200, { reviews: pc.reviews, app_reviews: [], system_reviews: [] }];
        case ROUTES.decline:
          pc.declined.push(body);
          return [200, {}];
        case ROUTES.deny:
          pc.denied.push(body);
          pc.reviews = [];
          return [200, {}];
        case 'GET /api/phone-approvals':
          return [200, { phones: pc.phones, enrollment: pc.enrollment }];
        case 'POST /api/phone-approvals':
          pc.enrollment = { id: `ph-${crypto.randomBytes(16).toString('hex')}`, status: 'pending' };
          return [200, { id: pc.enrollment.id, expires_at: Math.floor(Date.now() / 1000) + 300 }];
        case ROUTES.challengeAgent:
        case ROUTES.challenge:
          pc.challenges.push(body);
          await pc.hold.challenge;
          return await pc.refuse.challenge?.() ?? pc.challenge(body, route === ROUTES.challengeAgent);
        case ROUTES.sign: {
          pc.submissions.push(body);
          const used = pc.issued.find((s) => s.challenge === body.challenge && !s.used);
          // A statement counts once, whatever comes of it.
          if (used) used.used = true;
          if (pc.refuse.sign) return pc.refuse.sign();
          if (!used) return [410, { error: 'Expired', code: 'approval_expired' }];
          pc.asked.delete(used.waiting);
          pc.reviews = pc.reviews.filter((r) => r.id !== used.waiting);
          return [200, {}];
        }
      }
      if (/^DELETE \/api\/phone-approvals\/ph-[0-9a-f]{32}$/.test(route)) return [200, {}];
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
  pc.writes = [];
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
/**
 * Both kinds of request: how one comes to wait, its card as the app has it now, and how it changes on
 * the computer. The app hears of that by itself for an agent, and when it reads the list for Yu.
 * `states` is what a request for a statement says about the operation, before and after the change.
 */
const KINDS = {
  'an agent': {
    ask: () => agent(tool('call_7', 'git status'), asks()),
    card: () => permissions().find((p) => p.id === '9f2c'),
    change: () => agent(asks(PUSH)),
    target: 'git push',
    states: (body) => body.operation_sha256, before: OPERATION_SHA256, after: sha256(PUSH),
    routes: [ROUTES.challengeAgent, ROUTES.sign], deny: ROUTES.decline,
  },
  Yu: {
    ask: () => yu(),
    card: () => approver().reviews.find((r) => r.id === REVIEW.id),
    change: async () => { pc.reviews = [{ ...structuredClone(REVIEW), revision: '18446744073709551614', target: 'Ann <ann@example.test>' }]; },
    target: 'Ann <ann@example.test>',
    states: (body) => body.revision, before: REVIEW.revision, after: '18446744073709551614',
    routes: [ROUTES.challenge, ROUTES.sign], deny: ROUTES.deny,
  },
};
/** Long enough for what the app does by itself after a decision. The tests do not read the list for it. */
const idle = () => sleep(80);
const offers = (card, choice) => card.choices.includes(choice);
/** Taps "Allow" on a card, if the card has that button. */
async function tap(card, choice = 'allow_once') {
  assert.ok(card, 'there is no card to tap');
  if (offers(card, choice)) await approver().allow(card, choice);
  await idle();
}
/** The card has neither button to allow; calling the store all the same signs nothing; it can be denied. */
async function assertDenyOnly({ card, deny }) {
  const count = () => [native.signatures.length, pc.submissions.length];
  const before = count();
  assert.ok(card(), 'there is no card');
  for (const choice of ['allow_once', 'allow_session']) assert.ok(!offers(card(), choice), `the card offers ${choice}`);
  const shown = card();
  for (const choice of ['allow_once', 'allow_session']) await approver().allow(shown, choice);
  await idle();
  assert.deepEqual(count(), before, 'it was signed or allowed without a button');
  assert.ok(card(), 'the card is gone although nothing was decided');
  for (const choice of ['allow_once', 'allow_session']) assert.ok(!offers(card(), choice), `the card offers ${choice} again`);
  pc.writes = [];
  await approver().deny(card());
  assert.deepEqual(pc.writes, [deny]);
}
/** Tapping "Allow" (again) asks for a new statement, unlocks for that one and submits what came of it. */
async function assertAllowsAnew({ card, states }, now) {
  pc.refuse = {};
  native.phone.sign = 'another-made-up-signature';
  const count = () => [pc.challenges.length, pc.issued.length, native.signatures.length, pc.submissions.length];
  const [asked, issued, signed, sent] = count();
  await tap(card());
  assert.deepEqual(count(), [asked + 1, issued + 1, signed + 1, sent + 1], 'not one new statement, unlock and submission');
  assert.equal(states(pc.challenges.at(-1)), now);
  const { challenge, statement } = pc.issued.at(-1);
  assert.equal(native.signatures.at(-1).data, statement);
  assert.deepEqual(pc.submissions.at(-1), { challenge, signature: 'another-made-up-signature' });
}
/** The card shows what the request has become, and that can be allowed. */
async function assertChangedCardWorks(kind) {
  assert.equal(kind.card()?.target, kind.target, 'the card does not show the new operation');
  await assertAllowsAnew(kind, kind.after);
}
/** One message, with words in it. Whether they are the right ones is read in code review. */
function assertTold() {
  assert.equal(toasts.length, 1, `expected one message: ${JSON.stringify(toasts)}`);
  assert.equal(toasts[0].type, 'error');
  assert.match(toasts[0].message, /\p{L}/u, 'the message is empty');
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

for (const [who, { ask, card, deny }] of Object.entries(KINDS)) {
  test(`a request of ${who} can be denied without unlocking`, async () => {
    await ask();
    await approver().deny(card());
    if (who === 'Yu') assert.deepEqual(pc.denied, [{ revision: REVIEW.revision, choice: 'deny' }]);
    else assert.deepEqual(pc.declined, [{ request_id: '9f2c' }]);
    assert.deepEqual(pc.writes, [deny]);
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
  await agent(asks(PUSH));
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
    await assertDenyOnly(KINDS['an agent']);
    assertNotAllowed();
    assert.deepEqual(pc.declined, [{ request_id: '9f2c' }]);
  });
}

// ── Allowing ─────────────────────────────────────────────────────────────────

/** One unlock, for the bytes the computer sent, and one submission of what came of it. */
function assertSignedAsSent({ routes }) {
  assertAllowed();
  assert.deepEqual(pc.writes, routes);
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
    assertSignedAsSent(KINDS['an agent']);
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
    assertSignedAsSent(KINDS.Yu);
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
      assertTold();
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

for (const [what, change] of [
  // Card and statement agree on it: the phone has to work out the digest itself.
  ['digest', { operation_sha256: sha256('something else') }],
  ['title', { title: 'Read a file' }],
]) {
  finding('F-3', `a request whose ${what} is not that of its operation is not signed`, async () => {
    await agent(asks());
    await tap(permissions()[0]);
    assertAllowed();
    await agent(asks(OPERATION, { request_id: 'a1', ...change }));
    await approver().allow(permissions().find((p) => p.id === 'a1'), 'allow_once');
    assertAllowed(1);
  });
}

for (const [who, kind] of Object.entries(KINDS)) {
  finding('F-3', `a card of ${who} from before the request changed does not allow the new operation`, async () => {
    await kind.ask();
    const old = kind.card();
    await kind.change();
    await approver().refresh();
    await approver().allow(old, 'allow_once');
    await idle();
    // The phone may see that by itself. If it asks the computer, then for what the old card showed.
    for (const body of pc.challenges) assert.equal(kind.states(body), kind.before);
    assertNotAllowed();
    await assertChangedCardWorks(kind);
  });
}

// ── Which version the computer knows ─────────────────────────────────────────

for (const [who, kind] of Object.entries(KINDS)) {
  for (const [what, features, missing] of [
    ['no features', undefined, true],
    ['features without this one', { enrollment_code: 2, file_digest: 1 }, true],
    ...[1, 3, '2', true, null].map((v) => [`version ${JSON.stringify(v)}`, { enrollment_code: 2, approval_statement: v }]),
  ]) {
    finding('F-3', `with ${what} on the computer a request of ${who} can only be denied`, async () => {
      pc.features = features;
      await pair(pc);
      // From here to the end of one attempt to allow: one check of the version.
      const read = pc.metaReads;
      await kind.ask();
      const offered = offers(kind.card(), 'allow_once');
      await approver().allow(kind.card(), 'allow_once');
      await idle();
      if (missing) assert.equal(pc.metaReads - read, 1, 'the app did not look at the version again exactly once');
      assert.deepEqual(pc.challenges, [], 'the phone asked for a statement');
      assertNotAllowed();
      if (offered) assertTold();
      await assertDenyOnly(kind);
      // Only allowing is off.
      assert.equal(auth().computer?.id, pc.address);
      if (features?.enrollment_code !== 2) return;
      await approver().turnOff();
      await approver().enroll();
      assert.ok(approver().enrollment, 'approvals cannot be set up any more');
    });
  }

  finding('F-3', `a computer that was updated since the app connected can be used at once for ${who}`, async () => {
    pc.features = { enrollment_code: 2 };
    await pair(pc);
    const read = pc.metaReads;
    pc.features = { enrollment_code: 2, approval_statement: 2 };
    await kind.ask();
    await idle();
    await tap(kind.card());
    assert.equal(pc.metaReads - read, 1, 'the app did not look at the version again exactly once');
    assertSignedAsSent(kind);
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

/** After it the card shows the new operation, can be tapped again, can only be denied, or is gone. */
const REFUSALS = [
  [409, 'approval_changed', 'shows the new operation'],
  [409, 'approval_computer_only', 'can only be denied'],
  [409, 'approval_too_long', 'can only be denied'],
  [410, 'approval_expired', 'can be tapped again'],
  [404, 'approval_not_pending', 'is gone'],
  [426, 'version_mismatch', 'can be tapped again'],
  // Codes of a later version: the phone does not guess what they mean.
  [409, 'made_up_code', 'can be tapped again'],
  [404, 'made_up_code', 'can be tapped again'],
];
/** What a message must not claim then. Saying that it did not work is fine. */
const GUESS = /made-up words|changed|update|expired|too long|cancell?ed|no longer|already/i;
for (const [who, kind] of Object.entries(KINDS)) {
  const { ask, card, change } = kind;
  for (const stage of ['challenge', 'sign']) {
    const of = `${stage === 'sign' ? 'signature' : 'statement'} of ${who}`;
    for (const [status, code, then] of REFUSALS) {
      finding('F-3', `${status} ${code} for the ${of}: the card ${then}`, async () => {
        await ask();
        pc.refuse[stage] = async () => {
          if (code === 'approval_changed') await change();
          if (code === 'approval_not_pending') pc.reviews = [];
          return [status, { error: 'made-up words', code }];
        };
        await approver().allow(card(), 'allow_once');
        await idle();
        assert.equal(pc.challenges[0].statement_version, 2);
        assert.equal(native.signatures.length, stage === 'sign' ? 1 : 0);
        assert.equal(pc.submissions.length, stage === 'sign' ? 1 : 0, 'it was sent again');
        assert.equal(approver().busy, null);
        assertTold();
        if (code === 'made_up_code') assert.doesNotMatch(toasts[0].message, GUESS);

        // The next event of the agent must not bring back what was there before.
        if (who !== 'Yu') await agent({ type: 'message_chunk', text: 'Waiting' });
        if (then === 'is gone') return assert.equal(card(), undefined, 'the card is still there');
        if (then === 'shows the new operation') return assertChangedCardWorks(kind);
        pc.refuse = {};
        if (then === 'can only be denied') return assertDenyOnly(kind);
        await assertAllowsAnew(kind, kind.before);
      });
    }

    for (const [status, code] of REFUSALS.filter(([, , then]) => /denied|gone/.test(then))) {
      finding('F-3', `a late ${code} for the ${of} does not count for what the request has become`, async () => {
        await ask();
        pc.refuse[stage] = async () => {
          await change();
          await approver().refresh();
          return [status, { error: 'made-up words', code }];
        };
        await approver().allow(card(), 'allow_once');
        await idle();
        if (who !== 'Yu') await agent({ type: 'message_chunk', text: 'Waiting' });
        await assertChangedCardWorks(kind);
      });
      if (code === 'approval_not_pending') continue;
      finding('F-3', `after ${code} for the ${of} the request can be allowed once it changes`, async () => {
        await ask();
        pc.refuse[stage] = () => [status, { error: 'made-up words', code }];
        await approver().allow(card(), 'allow_once');
        await idle();
        assert.ok(!offers(card(), 'allow_once'), 'the old operation can still be allowed');
        await change();
        await approver().refresh();
        await assertChangedCardWorks(kind);
      });
    }
  }

  finding('F-3', `a signature for ${who} is not sent again when the connection breaks`, async () => {
    pc.refuse.sign = () => [0];
    await ask();
    await tap(card());
    assertAllowed();
    assert.equal(pc.challenges.length, 1);
    assertTold();
    assert.equal(approver().busy, null);
  });
}
