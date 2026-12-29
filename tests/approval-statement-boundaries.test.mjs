// Additional phone-side checks for F-3. All computer replies and unlocks stay in memory; the requests
// and replies travel over the real encrypted direct channel on this machine.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { b64, gate, replace, repo, restart, until } from './support/harness.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import * as native from './stubs/local/modules__approval-key.mjs';
import { toasts } from './stubs/local/stores__toastStore.mjs';
import { closeDirectComputers, connectPhone, nativeApp, startDirectComputer, streams } from './support/approval-pairing.mjs';

replace('modules/approval-key', 'stores/toastStore');
const { agentPermission, approvalText, reviewCard, verifyStatement } = await repo('lib/approvalStatement.ts');
const session = { id: 'chat', created_ms: 0 };
const phone = 'ph-' + 'a'.repeat(32);
const once = { kind: 'allow_once', id: 'yes', name: 'Once' };
const options = [once, { kind: 'reject_once', id: 'no', name: 'Deny' }];
const fields = [
  { name: 'location', value: 'src/é' }, { name: 'input.command', value: '' },
  { name: 'location', value: 'src/e\u0301' }, { name: 'content', value: '🧭\u202e\t\n' },
];
const op = { tool_call_id: 'tool', title: 'Run\u202e', kind: 'execute', fields };
function request(operation = op, json = JSON.stringify(operation)) {
  return {
    type: 'permission_request', request_id: 'req', title: operation.title, options,
    review: 'phone', review_reason: [], operation_json: json,
    operation_sha256: createHash('sha256').update(json).digest('hex'),
  };
}
/** A connection lost on purpose. Anything else that goes wrong while the computer answers fails the test. */
class Lost extends TypeError {}
const cardFor = (event) => agentPermission(session.id, event);
const event = request();
const yu = {
  id: 'req', revision: '18446744073709551615', task_id: null, verb: 'open', label: 'Open file',
  target: 'document', description: '', reason: 'Reason', risk: 'medium', requires_administrator: false,
  details: [{ label: 'Note', value: 'Reason' }, { label: 'Note', value: '' }], choices: ['allow_once', 'deny'],
};

test('approval text escapes controls and bidi formatting for display only', () => {
  const raw = '\x00\x08\t\n\x0b\r\x1f\x7f\x80\x9f\u061c\u200e\u200f\u202a\u202e\u2066\u2069🧭';
  assert.equal(approvalText(raw),
    '\\u{0000}\\u{0008}\t\n\\u{000B}\\u{000D}\\u{001F}\\u{007F}\\u{0080}\\u{009F}' +
    '\\u{061C}\\u{200E}\\u{200F}\\u{202A}\\u{202E}\\u{2066}\\u{2069}🧭');
  const card = cardFor(event);
  assert.equal(card.target, '');
  assert.deepEqual(card.operation, op);
  assert.equal(card.operation_json, event.operation_json);
  assert.deepEqual(reviewCard(yu, true).details, yu.details);
});

test('phone operation limits count UTF-8 bytes and keep all 256 fields', () => {
  const full = {
    tool_call_id: 'é'.repeat(128), kind: '🧭'.repeat(16), title: 'é'.repeat(512),
    fields: Array(256).fill(fields[0]),
  };
  const raw = JSON.stringify(full);
  const bytes = raw + ' '.repeat(32768 - Buffer.byteLength(raw));
  assert.deepEqual(cardFor(request(full, bytes)).choices, ['allow_once']);
  assert.deepEqual(cardFor(request(full, bytes + ' ')).choices, []);
  for (const key of ['tool_call_id', 'kind', 'title']) {
    assert.deepEqual(cardFor(request({ ...full, [key]: full[key] + 'a' })).choices, []);
  }
  assert.deepEqual(cardFor(request({ ...full, fields: [...full.fields, fields[0]] })).choices, []);
});

test('incomplete operations, mismatched fields and ambiguous options are denial only', () => {
  for (const change of [
    { tool_call_id: '' }, { kind: 2 }, { fields: [] }, { fields: [null] },
    { fields: [{ name: 'input', value: 42 }] }, { fields: [{ name: 'content.other', value: '{}' }] },
  ]) assert.deepEqual(cardFor(request({ ...op, ...change })).choices, []);
  for (const change of [
    { review_reason: ['missing_details'] }, { options: [options[1]] }, { options: [once, once] },
    { options: [{ ...once, id: null }] }, { review_reason: null }, { operation_json: 'no' },
  ]) assert.deepEqual(cardFor({ ...event, ...change }).choices, []);
  for (const change of [{ task_id: undefined }, { revision: 1 }, { revision: '1e3' }, { verb: null }, { details: [null] }]) {
    assert.deepEqual(reviewCard({ ...yu, ...change }, true).choices, []);
  }
});

function statement(change = {}) {
  const issued_at = Math.floor(Date.now() / 1000);
  return {
    purpose: 'yuos-phone-agent-permission-v2', challenge: 'a'.repeat(32), phone, computer: 'Desk',
    issued_at, expires_at: issued_at + 60, id: event.request_id, session: session.id,
    choice: 'allow_once', option_id: once.id, operation_json: event.operation_json,
    operation_sha256: event.operation_sha256, ...change,
  };
}

test('the statement binds the offered option, phone, challenge and exact 60-second interval', () => {
  const s = statement();
  const verify = (fields, encoded = b64(JSON.stringify(fields))) =>
    verifyStatement({ challenge: fields.challenge, statement: encoded }, cardFor(event), 'allow_once', fields.phone);
  assert.equal(verify(s), s.expires_at);
  for (const change of [
    { option_id: 'no' }, { option_id: 'missing' }, { option_id: null }, { phone: 'ph-x' },
    { computer: null }, { challenge: 'a'.repeat(31) }, { challenge: 'x'.repeat(32) },
    { issued_at: String(s.issued_at) }, { expires_at: s.expires_at + 1 },
    { issued_at: s.issued_at + 0.1, expires_at: s.expires_at + 0.1 },
    { issued_at: s.issued_at + 20, expires_at: s.expires_at + 20 },
  ]) assert.equal(verify({ ...s, ...change }), null);
  const raw = JSON.stringify(s);
  const full = raw + ' '.repeat(65536 - Buffer.byteLength(raw));
  assert.equal(verify(s, b64(full)), s.expires_at);
  assert.equal(verify(s, b64(full + ' ')), null);
  // 65536 mod 3 = 1. Change only unused bits in the last character.
  assert.equal(verify(s, b64(full).slice(0, -1) + 'B'), null);
});

// Two computers, known to the tests by these names. What they answer is set by each test.
let answer;
const computers = {};
for (const name of ['http://127.0.0.1:31001', 'http://127.0.0.1:31002']) {
  computers[name] = await startDirectComputer(async (method, path, body) => {
    try {
      const reply = await answer(`${name}${path}`, { method, body });
      return [reply.status, await reply.json()];
    } catch (error) {
      if (!(error instanceof Lost)) throw error;
      // A lost signature takes the connection with it. A failed read leaves the event stream and
      // the other requests on the connection as they are.
      if (path === '/api/phone-approvals/sign') return [0];
      return [null];
    }
  });
}
after(closeDirectComputers);

/** Exercise the production decision path with an in-memory computer and the existing native stand-in. */
async function setup(t, checkingVersion, openChat = true) {
  keychain.reset();
  native.reset();
  native.phone.sign = 'test-signature';
  let pc = 'http://127.0.0.1:31001';
  const world = {
    reviews: [yu], sign: () => ({}), change: {}, asks: [], signatures: [], denials: [], offset: 0, reads: 0,
  };
  const now = Date.now;
  t.mock.method(Date, 'now', () => (world.now ?? now()) + world.offset);
  answer = async (url, init) => {
    const { pathname, origin } = new URL(url);
    assert.equal(origin, pc);
    const body = init.body && JSON.parse(init.body);
    const reply = (data) => Response.json(data);
    switch (pathname) {
      case '/api/meta':
        if (checkingVersion && !world.connected) {
          return reply({ features: { enrollment_code: 2, approval_statement: world.initialVersion } });
        }
        if (world.connected) world.reads++;
        if (typeof checkingVersion === 'function') return checkingVersion(world);
        await checkingVersion;
        return reply({ features: { approval_statement: 2, enrollment_code: 2 } });
      case '/api/phone-approvals':
        return reply(init.method === 'POST' ? { id: phone, expires_at: Math.floor(Date.now() / 1000) + 300 } : { phones: [{ id: phone }] });
      case '/api/approvals/reviews': {
        if (world.offline) throw new Lost('fetch failed');
        const reviews = structuredClone(world.reviews);
        const hold = world.holdPoll;
        if (hold) {
          hold.taken.open();
          await hold.passed;
        }
        return reply({ reviews, app_reviews: [], system_reviews: [] });
      }
      case '/api/phone-approvals/challenge':
      case '/api/phone-approvals/challenge-agent': {
        world.asks.push(body);
        const challenge = String(world.asks.length).padStart(32, '0');
        let s = statement({ id: body.request, session: body.session, challenge, ...world.change });
        if (body.id) {
          const { choices, requires_administrator, ...review } = world.reviews.find((r) => r.id === body.id);
          const { issued_at, expires_at } = s;
          s = { ...review, choice: body.choice, challenge, phone, computer: 'Desk', issued_at, expires_at,
            purpose: 'yuos-phone-approval-v2', ...world.change };
        }
        await world.holdChallenge;
        return reply({ challenge: s.challenge, statement: b64(JSON.stringify(s)) });
      }
      case '/api/phone-approvals/sign':
        world.signatures.push(body);
        return new Response(JSON.stringify(await world.sign()), { status: world.signStatus ?? 200 });
      case '/barrier': return reply({});
      case '/api/approvals/req/decision':
      case '/api/external-agents/sessions/next/decline':
      case '/api/external-agents/sessions/chat/decline':
        world.denials.push(body);
        await world.holdDeny;
        return reply({});
      default: assert.fail('Unexpected path ' + pathname);
    }
  };
  const load = restart();
  const app = await nativeApp(load);
  const approvals = (await load('stores/approvalsStore.ts')).useApprovalsStore;
  const agents = (await load('stores/agentStore.ts')).useAgentStore;
  const chat = await load('services/agentChat.ts');
  t.after(() => { chat.closeAgentChat(); app.cloud.closeRelay(); });
  const store = approvals.getState;
  const card = () => agents.getState().permissions[0];
  const emit = (...events) => streams[0].emit(...events);
  const pair = async (address, initialVersion) => {
    pc = address;
    Object.assign(world, { initialVersion, connected: false });
    await connectPhone(app, computers[address]);
    world.connected = true;
  };
  await pair(pc);
  await store().enroll();
  await store().pollEnrollment();
  toasts.length = 0;
  if (openChat) {
    void chat.followAgentChat(session);
    await until(() => streams.length);
    emit(event);
    await until(() => checkingVersion ? card() : card()?.choices.length);
  }
  // The connection keeps its order. Once this is answered, the computer has had everything the app
  // sent before it, and the app everything the computer sent before the answer.
  const arrive = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await app.cloud.relayRequest(app.auth.getState().computer.id, { method: 'GET', path: '/barrier' }, () => {});
    await new Promise((resolve) => setImmediate(resolve));
  };
  return Object.assign(world, {
    arrive, store, card, emit, chat, pair, subscribe: approvals.subscribe, agents: agents.getState,
    allow: () => store().allow(card(), 'allow_once'),
  });
}

test('duplicate taps and a status snapshot of the same request lead to one submission', async (t) => {
  const app = await setup(t);
  const unlock = gate();
  native.phone.sign = async () => { await unlock.passed; return 'test-signature'; };
  const pending = app.allow();
  await until(() => native.signatures.length);
  await app.allow();
  app.emit({ type: 'status', running: true, pending_permissions: [event] });
  await until(() => app.card()?.choices.length);
  unlock.open();
  await pending;
  assert.equal(native.signatures[0].reason, 'Run\\u{202E}');
  assert.deepEqual([app.asks.length, native.signatures.length, app.signatures.length], [1, 1, 1]);
  assert.equal(app.card(), undefined);
});

test('rejecting while a statement is in flight cancels the allow, even with a matching Yu ID', async (t) => {
  const app = await setup(t);
  await app.store().refresh();
  const hold = gate();
  app.holdChallenge = hold.passed;
  const pending = app.allow();
  await until(() => app.asks.length);
  await Promise.all([app.store().deny(app.card()), app.store().deny(app.card())]);
  hold.open();
  await pending;
  assert.deepEqual(app.denials, [{ request_id: 'req' }]);
  assert.deepEqual(native.signatures, []);
  assert.equal(app.store().reviews[0].id, yu.id);
  assert.equal(app.card(), undefined);
});

test('a denial made during the version read still removes the same request when the read finishes first', async (t) => {
  const [version, deny] = [gate(), gate()];
  const app = await setup(t, version.passed);
  app.holdDeny = deny.passed;
  assert.deepEqual(app.card().choices, []);
  const pending = app.store().deny(app.card());
  await until(() => app.denials.length);
  version.open();
  await until(() => app.card()?.choices.length);
  deny.open();
  await pending;
  assert.equal(app.card(), undefined);
  assert.deepEqual(app.asks, []);
});

test('a pending challenge in another chat cannot block a new request with the same ID', async (t) => {
  const app = await setup(t);
  const hold = gate();
  app.holdChallenge = hold.passed;
  const allowing = app.allow();
  await until(() => app.asks.length);
  const previous = streams[0];
  void app.chat.followAgentChat({ ...session, id: 'next' });
  await until(() => streams.length && streams[0] !== previous);
  app.emit(event);
  await until(() => app.card()?.choices.length);
  assert.equal(app.card().session, 'next');
  await app.store().deny(app.card());
  hold.open();
  await allowing;
  assert.equal(app.denials.length, 1);
  assert.equal(app.card(), undefined);
  assert.deepEqual(native.signatures, []);
});

test('an operation replaced while unlocking cannot be submitted, even before the next message flush', async (t) => {
  const app = await setup(t);
  native.phone.sign = async () => {
    app.emit(request({ ...op, fields: [{ name: 'input.path', value: 'elsewhere' }] }));
    // The event has to cross the connection. The card changes with it, ahead of the messages.
    await until(() => app.card()?.target === 'elsewhere');
    return 'test-signature';
  };
  await app.allow();
  assert.equal(app.card().target, 'elsewhere');
  assert.deepEqual(app.signatures, []);
});

test('an expired statement is never signed or sent and the next tap obtains a fresh one', async (t) => {
  const app = await setup(t);
  const then = Math.floor(Date.now() / 1000);
  app.change = { issued_at: then - 60, expires_at: then };
  await app.allow();
  assert.equal(native.signatures.length, 0);
  app.change = {};
  native.phone.sign = () => { app.offset += 60_000; return 'test-signature'; };
  await app.allow();
  assert.equal(native.signatures.length, 1);
  assert.deepEqual(app.signatures, []);
  assert.match(toasts.at(-1).message, /expired/i);
  native.phone.sign = 'next';
  await app.allow();
  assert.deepEqual(app.signatures, [{ challenge: '3'.padStart(32, '0'), signature: 'next' }]);
});

// A small difference between the two wall clocks is normal. The expiry itself stays fixed.
for (const seconds of [0.5, 1, 2, 5]) {
  test(`a phone ${seconds}s behind can unlock and submit a fresh statement`, async (t) => {
    const app = await setup(t);
    const issued_at = Math.floor(Date.now() / 1000);
    app.now = (issued_at - seconds) * 1000;
    app.change = { issued_at, expires_at: issued_at + 60 };
    await app.allow();
    assert.deepEqual([app.asks.length, native.signatures.length, app.signatures.length], [1, 1, 1]);
    assert.deepEqual(toasts, []);
  });
}

test('a statement outside the clock tolerance cannot be signed, and a fast phone can still approve before expiry', async (t) => {
  const app = await setup(t);
  const issued_at = Math.floor(Date.now() / 1000);
  app.change = { issued_at, expires_at: issued_at + 60 };
  app.now = issued_at * 1000 - 5001;
  await app.allow();
  assert.deepEqual([native.signatures.length, app.signatures.length], [0, 0]);
  app.now = (issued_at + 58) * 1000;
  await app.allow();
  assert.deepEqual([native.signatures.length, app.signatures.length], [1, 1]);
});

test('the same clock tolerance applies after unlocking, without extending expiry', async (t) => {
  const app = await setup(t, undefined, false);
  app.now = Math.floor(Date.now() / 1000) * 1000;
  for (const [offset, expected] of [[-20_000, 0], [60_000, 0], [-5_000, 1]]) {
    app.offset = 0;
    await app.store().refresh();
    native.phone.sign = () => { app.offset = offset; return 'test-signature'; };
    await app.store().allow(app.store().reviews[0], 'allow_once');
    assert.equal(app.signatures.length, expected);
  }
  assert.equal(native.signatures.length, 3);
});

const supported = () => Response.json({ features: { approval_statement: 2 } });

async function unlockingYu(t, meta) {
  const app = await setup(t, meta, false);
  await app.store().refresh();
  const card = app.store().reviews[0];
  const snapshots = [];
  t.after(app.subscribe(({ reviews }) => snapshots.push(reviews[0])));
  const unlock = gate();
  t.after(unlock.open);
  native.phone.sign = async () => { await unlock.passed; return 'unlocked'; };
  const decision = app.store().allow(card, 'allow_once');
  await until(() => native.signatures.length);
  app.offline = true;
  await app.store().refresh();
  app.offline = false;
  return { app, card, unlock, decision, snapshots };
}

for (const [source, meta] of [['known', undefined], ['reread', supported]]) {
  test(`a recovered poll keeps the same Yu card throughout unlock with a ${source} version`, async (t) => {
    const { app, card, unlock, decision, snapshots } = await unlockingYu(t, meta);
    assert.equal(app.store().reviews[0], card);
    await app.store().refresh();
    assert.ok(snapshots.length && snapshots.every((shown) => shown === card), 'the pending card disappeared or was replaced');
    assert.equal(app.store().busy, card);
    const repeated = app.store().allow(card, 'allow_once');
    unlock.open();
    await Promise.all([decision, repeated]);
    assert.deepEqual([app.asks.length, native.signatures.length, app.signatures.length], [1, 1, 1]);
    assert.equal(app.reads, meta ? 2 : 0);
    assert.deepEqual(app.store().reviews, []);
    assert.equal(app.store().busy, null);
    assert.deepEqual(toasts, []);
  });
}

for (const [result, reply, hint] of [
  ['supported', supported],
  ['unsupported', () => Response.json({ features: { approval_statement: 1 } }), /update.*computer/i],
  ['offline', () => { throw new Lost('fetch failed'); }, /reconnect/i],
  ['expired', supported, /expired/i],
]) {
  test(`unlock waits for the recovering Yu version check before submitting: ${result}`, async (t) => {
    const version = gate();
    t.after(version.open);
    const { app, card, unlock, decision } = await unlockingYu(t, async ({ reads }) => {
      if (reads === 1) return supported();
      await version.passed;
      return reply();
    });
    const recovering = app.store().refresh();
    await until(() => app.reads === 2);
    assert.equal(app.store().reviews[0], card);
    unlock.open();
    await app.arrive();
    assert.deepEqual(app.signatures, []);
    if (result === 'expired') app.offset = 60_000;
    version.open();
    await Promise.all([recovering, decision]);
    assert.deepEqual([app.reads, app.asks.length, native.signatures.length], [2, 1, 1]);
    assert.equal(app.signatures.length, result === 'supported' ? 1 : 0);
    if (result === 'expired') assert.match(toasts.at(-1).message, hint);
    else if (hint) {
      assert.match(app.store().reviews[0].unavailable, hint);
      assert.deepEqual(app.store().reviews[0].choices, []);
    }
  });
}

for (const stage of ['tap', 'challenge']) {
  test(`a version downgrade while recovering at the ${stage} cannot start a Yu unlock`, async (t) => {
    const [version, challenge] = [gate(), gate()];
    t.after(version.open);
    t.after(challenge.open);
    const app = await setup(t, async ({ reads }) => {
      if (reads === 1) return supported();
      await version.passed;
      return Response.json({ features: {} });
    }, false);
    await app.store().refresh();
    const card = app.store().reviews[0];
    const tap = () => app.store().allow(card, 'allow_once');
    let decision;
    if (stage === 'challenge') {
      app.holdChallenge = challenge.passed;
      decision = tap();
      await until(() => app.asks.length === 1);
    }
    app.offline = true;
    await app.store().refresh();
    app.offline = false;
    const recovering = app.store().refresh();
    await until(() => app.reads === 2);
    assert.equal(app.store().reviews[0], card);
    if (stage === 'tap') decision = tap();
    challenge.open();
    await app.arrive();
    version.open();
    await Promise.all([recovering, decision]);
    assert.equal(app.asks.length, stage === 'tap' ? 0 : 1);
    assert.deepEqual(native.signatures, []);
    assert.deepEqual(app.signatures, []);
    assert.match(app.store().reviews[0].unavailable, /update.*computer/i);
  });
}

test('a second missed poll cannot bypass a version check already running during unlock', async (t) => {
  const version = gate();
  t.after(version.open);
  const { app, card, unlock, decision } = await unlockingYu(t, async ({ reads }) => {
    if (reads !== 2) return supported();
    await version.passed;
    return Response.json({ features: {} });
  });
  const recovering = app.store().refresh();
  await until(() => app.reads === 2);
  app.offline = true;
  await app.store().refresh();
  assert.equal(app.store().reviews[0], card);
  unlock.open();
  await app.arrive();
  version.open();
  await Promise.all([recovering, decision]);
  assert.deepEqual(app.signatures, []);
  assert.match(app.store().reviews[0].unavailable, /update.*computer/i);
  app.offline = false;
  await app.store().refresh();
  assert.equal(app.reads, 3);
  assert.ok(app.store().reviews[0].choices.includes('allow_once'));
});

test('a late successful Yu denial removes the same request even if the version became unavailable first', async (t) => {
  const [version, deny] = [gate(), gate()];
  t.after(version.open);
  t.after(deny.open);
  const { app, card, unlock, decision } = await unlockingYu(t, async ({ reads }) => {
    if (reads === 1) return supported();
    await version.passed;
    return Response.json({ features: {} });
  });
  const recovering = app.store().refresh();
  await until(() => app.reads === 2);
  app.holdDeny = deny.passed;
  const denied = app.store().deny(card);
  await until(() => app.denials.length === 1);
  version.open();
  await recovering;
  assert.equal(app.store().busy, app.store().reviews[0]);
  assert.deepEqual(app.store().reviews[0].choices, []);
  const secondTap = app.store().deny(app.store().reviews[0]);
  deny.open();
  unlock.open();
  await Promise.all([decision, denied, secondTap]);
  assert.deepEqual(app.store().reviews, []);
  assert.deepEqual(app.signatures, []);
  assert.equal(app.denials.length, 1);
});

test('a late successful Yu denial cannot remove a newer request after reconnecting', async (t) => {
  const { app, card, unlock, decision } = await unlockingYu(t, supported);
  const deny = gate();
  t.after(deny.open);
  app.holdDeny = deny.passed;
  const denied = app.store().deny(card);
  await until(() => app.denials.length === 1);
  app.reviews = [{ ...yu, revision: '2' }];
  await app.store().refresh();
  const next = app.store().reviews[0];
  assert.equal(next.revision, '2');
  deny.open();
  unlock.open();
  await Promise.all([decision, denied]);
  assert.equal(app.store().reviews[0], next);
  assert.deepEqual(app.signatures, []);
});

for (const change of ['computer', 'revision', 'task', 'details', 'choices', 'removal', 'denial']) {
  test(`a late Yu version result during unlock cannot undo a change of ${change}`, async (t) => {
    const version = gate();
    t.after(version.open);
    const { app, card, unlock, decision } = await unlockingYu(t, async ({ reads }) => {
      if (reads === 2) await version.passed;
      return supported();
    });
    const recovering = app.store().refresh();
    await until(() => app.reads === 2);
    if (change === 'denial') {
      await app.store().deny(card);
      assert.deepEqual(app.denials, [{ revision: yu.revision, choice: 'deny' }]);
    } else {
      if (change === 'computer') await app.pair('http://127.0.0.1:31002', 2);
      if (change === 'revision') app.reviews = [{ ...yu, revision: '2' }];
      if (change === 'task') app.reviews = [{ ...yu, task_id: 'another-task' }];
      if (change === 'details') app.reviews = [{ ...yu, details: [{ label: 'New', value: 'File' }] }];
      if (change === 'choices') app.reviews = [{ ...yu, choices: ['deny'] }];
      if (change === 'removal') app.reviews = [];
    }
    const next = change === 'denial' ? undefined : app.store().refresh();
    await app.arrive();
    unlock.open();
    version.open();
    await Promise.all([decision, recovering, next]);
    assert.deepEqual(app.signatures, []);
    const shown = app.store().reviews[0];
    if (change === 'denial' || change === 'removal') return assert.equal(shown, undefined);
    assert.notEqual(shown, card);
    assert.equal(shown.revision, app.reviews[0].revision);
    assert.equal(shown.task_id, app.reviews[0].task_id);
    assert.deepEqual(shown.details, app.reviews[0].details);
    assert.deepEqual(shown.choices, app.reviews[0].choices);
  });
}

for (const [problem, first, hint] of [
  ['an old computer', () => Response.json({ features: { enrollment_code: 2 } }), /update.*computer/i],
  ['a lost connection', () => { throw new Lost('fetch failed'); }, /could not.*check|reconnect/i],
  ['a 401 on the version check', () => Response.json({ error: 'server text' }, { status: 401 }), /could not.*check|reconnect/i],
]) {
  const meta = ({ reads }) => reads === 1 ? first() : supported();
  for (const reconnect of [false, true]) {
    const retry = reconnect ? 'reconnecting' : 'receiving a new request';
    test(`agent cards recover from ${problem} after ${retry}, with one read per request`, async (t) => {
      const app = await setup(t, meta);
      await until(() => app.card()?.unavailable || app.card()?.choices.length);
      assert.match(app.card().unavailable, hint);
      assert.deepEqual(app.card().choices, []);
      await app.allow();
      app.emit({ type: 'status', running: true, pending_permissions: [event] });
      await app.arrive();
      assert.equal(app.reads, 1);
      assert.deepEqual(app.asks, []);
      if (reconnect) {
        const previous = streams[0];
        void app.chat.followAgentChat(session);
        await until(() => streams.length && streams[0] !== previous);
      }
      const id = reconnect ? event.request_id : 'new';
      app.emit({ ...event, request_id: id });
      const next = () => app.agents().permissions.find((p) => p.id === id);
      await until(() => next()?.choices.length || next()?.unavailable);
      assert.equal(app.reads, 2);
      assert.deepEqual(next().choices, ['allow_once']);
      await app.store().allow(next(), 'allow_once');
      assert.deepEqual([app.reads, app.asks.length, app.signatures.length], [2, 1, 1]);
    });

    test(`Yu cards recover from ${problem} after ${retry}, with one read per request`, async (t) => {
      const app = await setup(t, meta, false);
      await app.store().refresh();
      const original = app.store().reviews[0];
      assert.match(original.unavailable, hint);
      assert.deepEqual(original.choices, []);
      await app.store().allow(original, 'allow_once');
      await app.store().refresh();
      assert.equal(app.reads, 1);
      assert.deepEqual(app.asks, []);
      if (reconnect) {
        app.offline = true;
        await app.store().refresh();
        app.offline = false;
      } else {
        app.reviews = [yu, { ...yu, id: 'new' }];
      }
      await app.store().refresh();
      assert.equal(app.reads, 2);
      const next = app.store().reviews.at(-1);
      assert.ok(next.choices.includes('allow_once'));
      await app.store().allow(next, 'allow_once');
      assert.deepEqual([app.reads, app.asks.length, app.signatures.length], [2, 1, 1]);
    });
  }
}

test('a late version read for an agent cannot disable a separate Yu approval or enrollment', async (t) => {
  const first = gate();
  const app = await setup(t, async ({ reads }) => {
    if (reads > 1) return supported();
    await first.passed;
    throw new Lost('fetch failed');
  });
  const pending = app.store().refresh();
  await until(() => app.reads === 2);
  first.open();
  await pending;
  await until(() => app.card()?.unavailable);
  assert.equal(app.reads, 2);
  assert.doesNotMatch(app.card().unavailable, /update/i);
  assert.ok(app.store().reviews[0].choices.includes('allow_once'));
  await app.store().enroll();
  assert.ok(app.store().enrollment?.code);
  assert.equal(app.reads, 2);
});

test('checking the version again after a reconnect preserves a computer-only decision', async (t) => {
  const app = await setup(t, supported, false);
  await app.store().refresh();
  app.signStatus = 409;
  app.sign = () => ({ code: 'approval_computer_only' });
  await app.store().allow(app.store().reviews[0], 'allow_once');
  assert.deepEqual(app.store().reviews[0].choices, []);
  app.offline = true;
  await app.store().refresh();
  app.offline = false;
  await app.store().refresh();
  assert.equal(app.reads, 2);
  assert.deepEqual(app.store().reviews[0].choices, []);
  assert.match(app.store().reviews[0].unavailable, /decide on your computer/i);
});

test('overlapping polls share one read until the pending revision changes', async (t) => {
  const first = gate();
  const app = await setup(t, async ({ reads }) => {
    if (reads > 1) return supported();
    await first.passed;
    return Response.json({ features: {} });
  }, false);
  app.reviews = [yu, structuredClone(yu)];
  const a = app.store().refresh();
  await until(() => app.reads === 1);
  const b = app.store().refresh();
  await app.arrive();
  first.open();
  await Promise.all([a, b]);
  assert.equal(app.reads, 1);
  assert.equal(app.store().reviews.length, 1);
  assert.deepEqual(app.store().reviews[0].choices, []);
  app.reviews = [{ ...yu, revision: '18446744073709551614' }];
  await app.store().refresh();
  await app.store().allow(app.store().reviews[0], 'allow_once');
  assert.deepEqual([app.reads, app.asks.length, app.signatures.length], [2, 1, 1]);
});

test('one stalled version check does not hold up the next Yu request or restore a decided card', async (t) => {
  const first = gate();
  const app = await setup(t, async ({ reads }) => {
    if (reads > 1) return supported();
    await first.passed;
    throw new Lost('fetch failed');
  }, false);
  const original = app.store().refresh();
  await until(() => app.reads === 1);
  app.reviews = [yu, { ...yu, id: 'later' }];
  const next = app.store().refresh();
  await until(() => app.reads === 2);
  await app.arrive();
  const ready = app.store().reviews.find((r) => r.id === 'later');
  try {
    assert.ok(ready?.choices.includes('allow_once'));
    await app.store().allow(ready, 'allow_once');
    assert.deepEqual([app.reads, app.asks.length, app.signatures.length], [2, 1, 1]);
  } finally {
    first.open();
    await Promise.all([original, next]);
  }
  assert.deepEqual(app.store().reviews.map((r) => r.id), [yu.id]);
  assert.match(app.store().reviews[0].unavailable, /reconnect/i);
});

test('a late positive read from the first computer does not authorize the same ID on the next', async (t) => {
  const first = gate();
  const app = await setup(t, async ({ reads }) => {
    if (reads === 1) await first.passed;
    if (reads === 2) return Response.json({ features: { approval_statement: '2' } });
    return supported();
  }, false);
  const previous = app.store().refresh();
  await until(() => app.reads === 1);
  await app.pair('http://127.0.0.1:31002', 1);
  await app.store().refresh();
  first.open();
  await previous;
  const card = app.store().reviews[0];
  assert.match(card.unavailable, /update.*computer/i);
  await app.store().allow(card, 'allow_once');
  assert.deepEqual([app.reads, app.asks.length], [2, 0]);
  app.reviews = [{ ...yu, id: 'later' }];
  await app.store().refresh();
  assert.equal(app.reads, 3);
  assert.ok(app.store().reviews[0].choices.includes('allow_once'));
});

test('a late poll cannot restore a denied review or replace a newer revision', async (t) => {
  const app = await setup(t);
  await app.store().refresh();
  const [old, taken] = [gate(), gate()];
  app.holdPoll = { passed: old.passed, taken };
  const pending = app.store().refresh();
  await taken.passed;
  app.holdPoll = null;
  app.reviews = [{ ...yu, revision: '2', target: 'new' }];
  await app.store().refresh();
  const current = app.store().reviews[0];
  assert.equal(current.target, 'new');
  await app.store().deny(current);
  old.open();
  await pending;
  assert.deepEqual(app.store().reviews, []);
  assert.ok(app.card());
});

test('a 401 never replays a signed decision', async (t) => {
  const app = await setup(t);
  app.signStatus = 401;
  await app.allow();
  assert.equal(app.signatures.length, 1);
  assert.equal(app.asks.length, 1);
  assert.ok(app.card());
});

test('after a lost response the replayed session reports a missing request without another decision', async (t) => {
  const app = await setup(t);
  app.sign = () => { throw new Lost('fetch failed'); };
  const first = streams[0];
  await app.allow();
  await until(() => streams.length && streams[0] !== first);
  app.emit({ type: 'status', running: false, pending_permissions: [] });
  await until(() => toasts.some((item) => /handled or cancelled/.test(item.message)));
  assert.equal(app.card(), undefined);
  assert.equal(app.signatures.length, 1);
});

// Render the actual component's JSX and run its hooks. Only its native view primitives
// and theming are placeholders. Device text measurement and scrolling remain manual checks.
test('the card exposes the complete escaped rows and offers only Deny when required', async (t) => {
  const { registerHooks } = await import('node:module');
  const { mount } = await import('./support/hooks.mjs');
  const ui = 'data:text/javascript,' + encodeURIComponent([
    'export const Pressable="Pressable", ScrollView="ScrollView", Text="Text", View="View";',
    'export const Icon="Icon", Button="Button", Raised="Raised", Collapse="Collapse", Pill="Pill", Turn="Turn";',
    'export const arrive=null, depart=null, useWindowDimensions=()=>({height:720});',
    'export const useThemeColors=()=>({primary:{500:"blue"}, ink:{muted:"gray"}, status:{warning:"orange"}});',
    'export default {View:"AnimatedView"};',
  ].join('\n'));
  const hooks = registerHooks({
    resolve(spec, ctx, next) {
      if (ctx.parentURL?.endsWith('/approvals/ApprovalCard.tsx') &&
          (spec.startsWith('../ui/') || spec.includes('useThemeColors') || spec.startsWith('react-native'))) {
        return { url: ui, shortCircuit: true };
      }
      return next(spec, ctx);
    },
  });
  const { ApprovalCard } = await repo('components/approvals/ApprovalCard.tsx').finally(() => hooks.deregister());
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node?.props) return [];
    if (node.type === 'Collapse' && !node.props.open) return [];
    return [node, ...nodes(node.props.children)];
  }
  function render(review) {
    const view = mount(ApprovalCard, { review });
    t.after(() => view.unmount());
    const all = (type) => nodes(view.current).filter((n) => n.type === type).map((n) => n.props);
    return {
      header: () => all('Pressable')[0],
      expand: async () => { all('Pressable')[0].onPress(); await Promise.resolve(); },
      buttons: () => all('Button').map((p) => p.children),
      lines: () => all('Text').map((p) => p.children),
    };
  }
  const card = render(cardFor(event));
  assert.deepEqual(card.buttons(), ['Deny', 'Allow once']);
  assert.match(card.header().accessibilityLabel, /Run\\u\{202E\}.*execute.*4 hidden rows/);
  assert.ok(!card.lines().includes('location'));
  await card.expand();
  assert.deepEqual(card.lines().slice(-8), [
    'location', 'src/é', 'input.command', '“”', 'location', 'src/e\u0301', 'content', '🧭\\u{202E}\t\n',
  ]);
  const capability = render(reviewCard(yu, true));
  await capability.expand();
  assert.deepEqual(capability.lines().slice(-4), ['Note', 'Reason', 'Note', '“”']);
  for (const [mode, reason] of [['computer', /missing.*computer/i], ['none', /too long.*only deny/i]]) {
    const limited = render(cardFor({ ...event, review: mode, operation_json: null, review_reason: ['missing_tool_call'] }));
    assert.deepEqual(limited.buttons(), ['Deny']);
    assert.match(limited.lines().join(' '), reason);
  }
});
