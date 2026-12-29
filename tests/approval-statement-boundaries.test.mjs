// Additional phone-side checks for F-3. All computer replies and unlocks stay in memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { b64, gate, replace, repo, restart, until } from './support/harness.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import * as native from './stubs/local/modules__approval-key.mjs';
import { toasts } from './stubs/local/stores__toastStore.mjs';
import { XMLHttpRequest, streams } from './stubs/xml-http-request.mjs';

replace('modules/approval-key', 'stores/toastStore');
globalThis.XMLHttpRequest = XMLHttpRequest;
const { agentPermission, approvalText, reviewCard, verifyStatement } = await repo('lib/approvalStatement.ts');
const pc = 'http://127.0.0.1:31001';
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

/** Exercise the production decision path with an in-memory computer and the existing native stand-in. */
async function setup(t, checkingVersion) {
  keychain.reset();
  native.reset();
  native.phone.sign = 'test-signature';
  const world = {
    reviews: [yu], sign: () => ({}), change: {}, asks: [], signatures: [], denials: [], offset: 0,
  };
  const now = Date.now;
  t.mock.method(Date, 'now', () => now() + world.offset);
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname, origin } = new URL(url);
    assert.equal(origin, pc);
    const body = init.body && JSON.parse(init.body);
    const reply = (data) => Response.json(data);
    switch (pathname) {
      case '/api/auth/token': return reply({ access_token: 'test', expires_at: Math.floor(Date.now() / 1000) + 3600 });
      case '/api/meta':
        if (checkingVersion && !world.connected) return reply({ features: { enrollment_code: 2 } });
        await checkingVersion;
        return reply({ features: { approval_statement: 2, enrollment_code: 2 } });
      case '/api/phone-approvals':
        return reply(init.method === 'POST' ? { id: phone, expires_at: Math.floor(Date.now() / 1000) + 300 } : { phones: [{ id: phone }] });
      case '/api/approvals/reviews': {
        const reviews = structuredClone(world.reviews);
        await world.holdPoll;
        return reply({ reviews, app_reviews: [], system_reviews: [] });
      }
      case '/api/phone-approvals/challenge-agent': {
        world.asks.push(body);
        const s = statement({ challenge: String(world.asks.length).padStart(32, '0'), ...world.change });
        await world.holdChallenge;
        return reply({ challenge: s.challenge, statement: b64(JSON.stringify(s)) });
      }
      case '/api/phone-approvals/sign':
        world.signatures.push(body);
        return new Response(JSON.stringify(await world.sign()), { status: world.signStatus ?? 200 });
      case '/api/approvals/req/decision':
      case '/api/external-agents/sessions/next/decline':
      case '/api/external-agents/sessions/chat/decline':
        world.denials.push(body);
        await world.holdDeny;
        return reply({});
      default: assert.fail('Unexpected path ' + pathname);
    }
  });
  const load = restart();
  const auth = (await load('stores/authStore.ts')).useAuthStore;
  const approvals = (await load('stores/approvalsStore.ts')).useApprovalsStore;
  const agents = (await load('stores/agentStore.ts')).useAgentStore;
  const chat = await load('services/agentChat.ts');
  t.after(() => chat.closeAgentChat());
  const store = approvals.getState;
  const card = () => agents.getState().permissions[0];
  const emit = (...events) => streams[0].emit(...events);
  await auth.getState().pair(pc, 'test-code');
  world.connected = true;
  await store().enroll();
  await store().pollEnrollment();
  toasts.length = 0;
  void chat.followAgentChat(session);
  await until(() => streams.length);
  emit(event);
  await until(() => checkingVersion ? card() : card()?.choices.length);
  return Object.assign(world, { store, card, emit, chat, allow: () => store().allow(card(), 'allow_once') });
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
  await new Promise((resolve) => setImmediate(resolve));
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
  native.phone.sign = () => {
    app.emit(request({ ...op, fields: [{ name: 'input.path', value: 'elsewhere' }] }));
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

test('a late poll cannot restore a denied review or replace a newer revision', async (t) => {
  const app = await setup(t);
  await app.store().refresh();
  const old = gate();
  app.holdPoll = old.passed;
  const pending = app.store().refresh();
  await new Promise((resolve) => setImmediate(resolve));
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
  app.sign = () => { throw new TypeError('fetch failed'); };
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
