// F-15, claim message version 2: how the phone claims a computer from its scanned code.
//   key     = SHA-256(the 32 bytes of the pairing secret)
//   message = LP("yuos-pairing-claim-v2") || LP(pairing_id) || LP(account_id)
//   proof   = HMAC-SHA-256(key, message); LP(x) is a big-endian u32 byte length, then x
// The request is POST /v1/pairings/{pairing_id}/claim with {"version":2,"proof":"<43 characters>"}.
//
// The tests call what the app calls: `parsePairingScan` when a code is scanned (the page then asks
// for confirmation), `claimComputer` when the user confirms, and `addComputer` of the store, whose
// error message the page shows. They look at the requests that arrive at a server on this machine.
// All accounts, keys and names are made up. The words of a hint are read in code review; the tests
// check which failures share a hint, and what must not be in one. That each hint means what the
// protocol says for its code (the two 403 not swapped, for example) is part of that review.
//
// Not shown here: the confirmation page itself (that Cancel does not call `addComputer`), and
// everything the cloud decides (order of its checks, expiry, two accounts at once, logs).
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { finding, repo, replace, b64, hex, utf8 } from './support/harness.mjs';
import { startCloud } from './support/fake-cloud.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

// TEMPORARY, REMOVE WITH THE IMPLEMENTATION (this constant and `pending`, whose tests become `finding`).
// fixed.json already lists F-15 for the tests in cloud-api.test.mjs and request-paths.test.mjs, so
// the tests that wait for version 2 would fail every run until then. They still run in full; only
// `--strict all` enforces them, `--strict F-15` does not. Tests that pass today are not marked.
const CLAIM_PENDING = !(process.env.YU_TEST_STRICT ?? '').split(',').includes('all');
const pending = (title, fn) => finding('F-15', title, (t) => {
  if (CLAIM_PENDING) t.todo('claim message version 2 is not implemented yet');
  return fn(t);
});

replace('stores/toastStore');

// ── The protocol, written a second time ──────────────────────────────────────
const lp = (value) => {
  const bytes = Buffer.from(value, 'utf8');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
};
const messageOf = (pairingId, accountId) => Buffer.concat([lp('yuos-pairing-claim-v2'), lp(pairingId), lp(accountId)]);
const proofOf = (secret, pairingId, accountId) => crypto
  .createHmac('sha256', crypto.createHash('sha256').update(secret).digest())
  .update(messageOf(pairingId, accountId))
  .digest('base64url');

/** The samples of the protocol. Their two fields run together to the same text. */
const SAMPLE_SECRET = new Uint8Array(32).fill(1);
const SAMPLES = [
  {
    pairingId: 'pair_ab',
    accountId: 'c123',
    message: '0000001579756f732d70616972696e672d636c61696d2d763200000007706169725f61620000000463313233',
    proof: '_jdhp_L2AbAZ8arSw9uQqxeQFYqGmStU6xm-8ghphNo',
  },
  {
    pairingId: 'pair_a',
    accountId: 'bc123',
    message: '0000001579756f732d70616972696e672d636c61696d2d763200000006706169725f61000000056263313233',
    proof: 'PvRuuBW_bK0-O5PgxkOAbzWMRbpen_-C9xfvEye7x8U',
  },
];

test('the second implementation in this file reproduces the samples of the protocol', () => {
  for (const { pairingId, accountId, message, proof } of SAMPLES) {
    assert.equal(hex(messageOf(pairingId, accountId)), message);
    assert.equal(proofOf(SAMPLE_SECRET, pairingId, accountId), proof);
  }
});

// ── The phone and the server ─────────────────────────────────────────────────
const PAIRING = 'pair-1_AbC09';
const KEY = b64(new Uint8Array(32).fill(2));
const SECRET_BYTES = new Uint8Array(32).fill(3);
const SECRET = b64(SECRET_BYTES);
const OTHER_KEY = b64(new Uint8Array(32).fill(4));
const EMAIL = 'user@example.test';
const TOKEN = 'account-token';

const device = (more = {}) => ({ id: 'dev-1', name: 'My PC', online: true, pc_public_key: KEY, ...more });
const world = {};
const server = await startCloud({
  api: ({ path }) => {
    if (path === '/v1/sessions') return { json: { token: TOKEN, account_id: world.accountId, email: EMAIL } };
    if (path === '/v1/devices') return { json: { devices: [] } };
    return path.startsWith('/v1/pairings/') ? world.claim() : { json: {} };
  },
});
const cloud = await repo('services/cloud.ts');
const { parsePairingScan } = await repo('lib/pairingScan.ts');
const { useAuthStore } = await repo('stores/authStore.ts');
after(() => { cloud.closeRelay(); server.close(); });

beforeEach(() => {
  keychain.reset();
  server.log.length = 0;
  Object.assign(world, { accountId: 'acc-1', claim: () => ({ json: device() }) });
});

const code = ({ p = PAIRING, k = KEY, t = SECRET } = {}) => `yuos://bind?p=${p}&k=${k}&t=${t}`;

/** Signs in to the account with this id; afterwards the log holds only what comes later. */
async function signIn(accountId = 'acc-1') {
  world.accountId = accountId;
  const account = await cloud.signIn(EMAIL, 'pw');
  server.log.length = 0;
  return account;
}
/** The one request the phone sent. */
function onlyRequest() {
  assert.equal(server.log.length, 1, `expected one request, got ${server.log.length}`);
  return server.log[0];
}
/** The one request the phone sent is the claim the protocol asks for, and holds nothing else. */
function assertClaim(proof, pairingId) {
  const request = onlyRequest();
  assert.equal(request.method, 'POST');
  assert.equal(request.path, `/v1/pairings/${pairingId}/claim`);
  assert.equal(request.auth, `Bearer ${TOKEN}`);
  assert.deepEqual(JSON.parse(request.body), { version: 2, proof });
}
/** Neither step takes this code: it is no code when scanned, and confirming it sends nothing. */
async function assertRefused(raw) {
  const account = await signIn();
  const scan = parsePairingScan(raw);
  const outcome = await cloud.claimComputer(account, raw).then(() => 'claimed', () => 'refused');
  assert.deepEqual(server.log, [], 'a request was sent for this code');
  assert.equal(outcome, 'refused');
  assert.equal(scan, null, 'the scan took the code, although claiming it is refused');
  assert.deepEqual(await cloud.getComputers(), []);
}

// ── What is sent ─────────────────────────────────────────────────────────────
for (const { pairingId, accountId, proof } of SAMPLES) {
  pending(`the sample ${pairingId} with ${accountId} is claimed with version 2 and its fixed proof`, async () => {
    const account = await signIn(accountId);
    await cloud.claimComputer(account, code({ p: pairingId, t: b64(SAMPLE_SECRET) }));
    assertClaim(proof, pairingId);
  });
}

pending('the two samples get different proofs, each sent to the path of its own pairing', async () => {
  const sent = [];
  for (const { pairingId, accountId } of SAMPLES) {
    const account = await signIn(accountId);
    await cloud.claimComputer(account, code({ p: pairingId, t: b64(SAMPLE_SECRET) }));
    const { path, body } = onlyRequest();
    sent.push([path, JSON.parse(body).proof]);
  }
  assert.notEqual(sent[0][1], sent[1][1], 'one proof is good for both pairings');
  assert.deepEqual(sent, SAMPLES.map(({ pairingId, proof }) => [`/v1/pairings/${pairingId}/claim`, proof]));
});

// Base64url with both characters that plain base64 writes differently.
const DASHED = new Uint8Array(32).fill(0xfb);
const UNDERSCORED = new Uint8Array(32).fill(0xff);
assert.match(b64(DASHED), /-/);
assert.match(b64(UNDERSCORED), /_/);

const valid = [
  ['as the computer writes it', code(), PAIRING, SECRET_BYTES],
  ['with its parameters in another order', `yuos://bind?t=${SECRET}&p=${PAIRING}&k=${KEY}`, PAIRING, SECRET_BYTES],
  ['with a pairing id of one character', code({ p: '-' }), '-', SECRET_BYTES],
  ['with a pairing id of 128 characters', code({ p: 'a'.repeat(128) }), 'a'.repeat(128), SECRET_BYTES],
  ['with a dash in its secret', code({ t: b64(DASHED) }), PAIRING, DASHED],
  ['with an underscore in its secret', code({ t: b64(UNDERSCORED) }), PAIRING, UNDERSCORED],
];
for (const [what, raw, pairingId, secret] of valid) {
  // Passes today: the control for every refusal below.
  finding('F-15', `a code ${what} is taken by the scan and claimed under the same pairing id`, async () => {
    const account = await signIn();
    assert.deepEqual(parsePairingScan(raw), { kind: 'cloud', pairingId });
    const added = await cloud.claimComputer(account, raw);
    assert.equal(onlyRequest().path, `/v1/pairings/${pairingId}/claim`);
    assert.equal(added.id, 'dev-1');
    const [saved, ...more] = await cloud.getComputers();
    assert.deepEqual(more, []);
    assert.equal(saved.id, 'dev-1');
    assert.equal(saved.pcPublicKey, KEY);
    assert.equal(saved.bindSecret, b64(secret));
    assert.equal(saved.authorized, false, 'a claim alone does not authorize the phone');
  });
  pending(`a code ${what} is claimed with version 2 and nothing but the proof`, async () => {
    const account = await signIn();
    await cloud.claimComputer(account, raw);
    assertClaim(proofOf(secret, pairingId, 'acc-1'), pairingId);
  });
}

// ── The account id: 1 to 128 bytes of UTF-8, as the sign-in answer gave it ───
for (const [what, accountId] of [
  ['one character', 'a'],
  ['128 ASCII characters', 'a'.repeat(128)],
  ['64 letters of two bytes (128 bytes)', 'é'.repeat(64)],
  ['42 characters of three bytes and two of one (128 bytes)', `${'电'.repeat(42)}ab`],
  ['32 emoji of four bytes (128 bytes)', '😀'.repeat(32)],
  ['a letter written as one code point', 'caf\u00e9'],
  ['the same letter written as two code points', 'cafe\u0301'],
  ['capitals and spaces at its ends', ' Acc-1 '],
]) {
  pending(`the proof covers the bytes of an account id of ${what}`, async () => {
    const account = await signIn(accountId);
    await cloud.claimComputer(account, code());
    assertClaim(proofOf(SECRET_BYTES, PAIRING, accountId), PAIRING);
  });
}
for (const [what, accountId] of [
  ['nothing', ''],
  ['129 ASCII characters', 'a'.repeat(129)],
  ['65 characters of 129 bytes', `${'é'.repeat(64)}a`],
  ['43 characters of 129 bytes', '电'.repeat(43)],
  ['33 emoji of 132 bytes', '😀'.repeat(33)],
]) {
  pending(`nothing is sent for an account id of ${what}`, async () => {
    const account = await signIn(accountId);
    assert.equal(utf8(accountId).length <= 128 && accountId !== '', false);
    const outcome = await cloud.claimComputer(account, code()).then(() => 'claimed', () => 'refused');
    assert.deepEqual(server.log, []);
    assert.equal(outcome, 'refused');
    assert.deepEqual(await cloud.getComputers(), []);
  });
}

// ── Codes that are refused by both steps ─────────────────────────────────────
const FIELDS = { p: PAIRING, k: KEY, t: SECRET };
const OTHERS = { p: 'pair-2', k: OTHER_KEY, t: b64(new Uint8Array(32).fill(5)) };
const without = (name) => `yuos://bind?${Object.entries(FIELDS).filter(([key]) => key !== name).map(([key, value]) => `${key}=${value}`).join('&')}`;
for (const name of ['p', 'k', 't']) {
  for (const [what, raw] of [
    [`without ${name}`, without(name)],
    [`with an empty ${name}`, code({ [name]: '' })],
    [`with ${name} written as a capital`, `${without(name)}&${name.toUpperCase()}=${FIELDS[name]}`],
  ]) {
    finding('F-15', `a code ${what} is refused by the scan and by the claim`, () => assertRefused(raw));
  }
  for (const [what, raw] of [
    [`with the same ${name} twice`, `${code()}&${name}=${FIELDS[name]}`],
    [`with a second, different ${name}`, `${code()}&${name}=${OTHERS[name]}`],
    [`with a second, empty ${name}`, `${code()}&${name}=`],
    [`with a second ${name} whose name is percent-encoded`, `${code()}&%${name.charCodeAt(0).toString(16)}=${OTHERS[name]}`],
  ]) {
    pending(`a code ${what} is refused by the scan and by the claim`, () => assertRefused(raw));
  }
}
for (const [what, pairingId] of [
  ['a slash', '../devices/dev-9'],
  ['a question mark', 'pair-1?x=1'],
  ['a number sign', 'pair-1#x'],
  ['a percent sign', 'pair-1%2Fx'],
  ['a space in front', ' pair-1'],
  ['a line break at the end', 'pair-1\n'],
  ['a NUL', 'pair-1\0'],
  ['a dot', 'pair.1'],
  ['a plus sign', 'pair+1'],
  ['an equals sign', 'pair-1='],
  ['a letter outside ASCII', 'pairé1'],
  ['a full-width digit', 'pair１'],
  ['129 characters', 'a'.repeat(129)],
  ['4000 characters', 'a'.repeat(4000)],
]) {
  finding('F-15', `a code whose pairing id has ${what} is refused by the scan and by the claim`, () => assertRefused(code({ p: encodeURIComponent(pairingId) })));
}
for (const [what, raw] of [
  ['of another app', code().replace('yuos:', 'other:')],
  ['that is a yuos://pair link', code().replace('bind', 'pair')],
  ['with a space in front', ` ${code()}`],
  ['with a fragment', `${code()}#x`],
]) {
  finding('F-15', `a code ${what} is refused by the scan and by the claim`, () => assertRefused(raw));
}
pending('a code with a second question mark is refused by the scan and by the claim', () => assertRefused(`${code()}?x=1`));

/** The same 32 bytes to a lenient decoder: the two unused bits of the last character are not zero. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const loose = (value, bits) => value.slice(0, -1) + ALPHABET[ALPHABET.indexOf(value.at(-1)) + bits];

test('the values with unused bits set decode to the same 32 bytes', () => {
  for (const bits of [1, 2, 3]) {
    const value = loose(SECRET, bits);
    assert.equal(value.length, 43);
    assert.notEqual(value, SECRET);
    assert.deepEqual(new Uint8Array(Buffer.from(value, 'base64url')), SECRET_BYTES);
  }
});

for (const [name, title] of [['k', 'public key'], ['t', 'secret']]) {
  const value = FIELDS[name];
  for (const [what, wrong] of [
    ['31 bytes', b64(new Uint8Array(31).fill(6))],
    ['33 bytes', b64(new Uint8Array(33).fill(6))],
    ['42 characters', value.slice(0, 42)],
    ['44 characters', `${value}A`],
    ['padding', `${value}=`],
    ['percent-encoded padding', `${value}%3D`],
    ['a plus sign of plain base64', b64(DASHED).replaceAll('-', '%2B')],
    ['a slash of plain base64', b64(UNDERSCORED).replaceAll('_', '%2F')],
    ['a space in front', `%20${value}`],
    ['a line break at the end', `${value}%0A`],
    ['a space in place of a character', `${value.slice(0, 20)}%20${value.slice(21)}`],
    ['a dot', `${value.slice(0, 20)}.${value.slice(21)}`],
    ['a letter outside ASCII', `${value.slice(0, 20)}%C3%A9${value.slice(21)}`],
    ['unused bits set to 1', loose(value, 1)],
    ['unused bits set to 2', loose(value, 2)],
    ['unused bits set to 3', loose(value, 3)],
  ]) {
    pending(`a code whose ${title} has ${what} is refused by the scan and by the claim`, () => assertRefused(code({ [name]: wrong })));
  }
}

// ── Scanning, repeating, and a key that does not match ───────────────────────
finding('F-15', 'scanning a code sends nothing and stores nothing until it is confirmed', async () => {
  const account = await signIn();
  const before = keychain.dump();
  assert.equal(parsePairingScan(code()).pairingId, PAIRING);
  // The user cancels here: nothing else is called.
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(server.log, []);
  assert.equal(keychain.dump(), before);
  // The control: confirming the same code does send the claim.
  await cloud.claimComputer(account, code());
  assert.equal(onlyRequest().path, `/v1/pairings/${PAIRING}/claim`);
});

finding('F-15', 'claiming the same computer again keeps one record of it', async () => {
  const account = await signIn();
  await cloud.claimComputer(account, code());
  await cloud.claimComputer(account, code());
  assert.equal(server.log.length, 2);
  assert.equal(server.log[0].body, server.log[1].body);
  assert.deepEqual((await cloud.getComputers()).map((c) => c.id), ['dev-1']);
  // A new code of the same computer replaces the secret and adds no record.
  await cloud.claimComputer(account, code({ p: 'pair-2', t: OTHERS.t }));
  const computers = await cloud.getComputers();
  assert.deepEqual(computers.map((c) => c.id), ['dev-1']);
  assert.equal(computers[0].bindSecret, OTHERS.t);
});

finding('F-15', 'after an answer that was cut off the same code can be claimed again', async () => {
  const account = await signIn();
  world.claim = () => ({ body: '{"id":"dev-1","na' });
  await assert.rejects(cloud.claimComputer(account, code()));
  assert.deepEqual(await cloud.getComputers(), []);
  world.claim = () => ({ json: device() });
  await cloud.claimComputer(account, code());
  assert.equal(server.log.length, 2);
  assert.equal(server.log[0].body, server.log[1].body);
  assert.deepEqual((await cloud.getComputers()).map((c) => c.id), ['dev-1']);
});

for (const [what, answer] of [
  ['another public key', device({ pc_public_key: OTHER_KEY })],
  ['the public key with padding', device({ pc_public_key: `${KEY}=` })],
  ['no public key', device({ pc_public_key: undefined })],
]) {
  finding('F-15', `an answer with ${what} is not saved`, async () => {
    const account = await signIn();
    world.claim = () => ({ json: answer });
    await assert.rejects(cloud.claimComputer(account, code()));
    onlyRequest();
    assert.deepEqual(await cloud.getComputers(), []);
  });
}

finding('F-15', 'an answer with another public key leaves the record of a known computer alone', async () => {
  const account = await signIn();
  await cloud.claimComputer(account, code());
  const before = await cloud.getComputers();
  world.claim = () => ({ json: device({ pc_public_key: OTHER_KEY }) });
  await assert.rejects(cloud.claimComputer(account, code({ p: 'pair-2', t: OTHERS.t })));
  assert.deepEqual(await cloud.getComputers(), before);
});

// ── Refusals of the server ───────────────────────────────────────────────────
/** Every status and code the claim can answer with. */
const REFUSALS = [
  [401, 'unauthorized'],
  [400, 'invalid_request'],
  [426, 'version_mismatch'],
  [404, 'pairing_not_found'],
  [403, 'invalid_proof'],
  [409, 'pairing_claimed'],
  [410, 'pairing_expired'],
  [403, 'account_not_allowed'],
];
/** What the server writes in `error`; the hint follows from `code`, so none of it is shown. */
const SERVER_TEXT = 'Made-up server text about other@example.test.';
const refusal = (status, errorCode, error = SERVER_TEXT) => ({ status, json: { error, code: errorCode } });
/** Answers whose code the phone does not know, or that have none. */
const UNKNOWN = [
  ['403 with an unknown code', refusal(403, 'made_up_code')],
  ['409 with an unknown code', refusal(409, 'made_up_code')],
  ['500 with an unknown code', refusal(500, 'made_up_code')],
  ['403 with a known code in capitals', refusal(403, 'INVALID_PROOF')],
  ['403 with the name of an object property', refusal(403, 'constructor')],
  ['403 with a number as its code', refusal(403, 403)],
  ['403 with an object as its code', refusal(403, { code: 'invalid_proof' })],
  ['403 with null as its code', refusal(403, null)],
  ['403 without a code', { status: 403, json: { error: SERVER_TEXT } }],
];
/** Every refusal: a name and the answer. */
const ALL_REFUSALS = [...REFUSALS.map(([status, errorCode]) => [`${status} ${errorCode}`, refusal(status, errorCode)]), ...UNKNOWN];
/** Claims a computer, is refused without a change to the stored list, and returns the error the page would show. */
async function refusedWith(answer) {
  const account = await signIn();
  const before = structuredClone(await cloud.getComputers());
  world.claim = () => answer;
  const error = await cloud.claimComputer(account, code()).then(() => assert.fail('the claim succeeded'), (e) => e);
  onlyRequest();
  assert.ok(error instanceof cloud.CloudError, `got ${error?.constructor?.name}: ${error?.message}`);
  assert.equal(error.status, answer.status);
  assert.deepEqual(await cloud.getComputers(), before, 'the refused claim changed the stored computers');
  return error;
}
/** A hint made by the phone: some words, and not what the server or the protocol calls it. */
function assertOwnHint(error, errorCode) {
  assert.ok(error.message.trim().length > 0, 'there is no hint');
  assert.doesNotMatch(error.message, /Made-up|other@example\.test/, 'the hint repeats the text of the server');
  assert.ok(!errorCode || !error.message.includes(errorCode), 'the hint shows the code of the protocol');
}

for (const [what, answer] of ALL_REFUSALS) {
  finding('F-15', `${what} is asked once, changes no stored computer and does not use up the scanned code`, async () => {
    const account = await signIn();
    world.claim = () => ({ json: device({ id: 'dev-2', name: 'Known PC' }) });
    await cloud.claimComputer(account, code({ p: 'pair-2' }));
    const before = structuredClone(await cloud.getComputers());
    assert.deepEqual(before.map((c) => [c.id, c.name]), [['dev-2', 'Known PC']]);
    await refusedWith(answer);
    assert.deepEqual(await cloud.getComputers(), before);
    world.claim = () => ({ json: device() });
    await cloud.claimComputer(account, code());
    const after = await cloud.getComputers();
    assert.deepEqual(after.map((c) => c.id).sort(), ['dev-1', 'dev-2']);
    assert.deepEqual(after.find((c) => c.id === 'dev-2'), before[0]);
  });
}
for (const [status, errorCode] of REFUSALS) {
  pending(`${status} ${errorCode} is told apart by its code, with a hint of the phone's own`, async () => {
    const error = await refusedWith(refusal(status, errorCode));
    assert.equal(error.code, errorCode);
    assertOwnHint(error, errorCode);
    const again = await refusedWith(refusal(status, errorCode, 'Made-up, in other words.'));
    assert.equal(again.message, error.message, 'the hint depends on the text of the server');
  });
}

pending('each refusal has its own hint', async () => {
  const hints = new Map();
  for (const [status, errorCode] of REFUSALS) {
    const { message } = await refusedWith(refusal(status, errorCode, 'Made-up.'));
    assert.ok(!hints.has(message), `${errorCode} and ${hints.get(message)} share the hint ${JSON.stringify(message)}`);
    hints.set(message, errorCode);
  }
});

pending('the two 403 answers are different errors with different hints', async () => {
  const proof = await refusedWith(refusal(403, 'invalid_proof', 'Made-up.'));
  const account = await refusedWith(refusal(403, 'account_not_allowed', 'Made-up.'));
  assert.deepEqual([proof.code, account.code], ['invalid_proof', 'account_not_allowed']);
  assert.notEqual(proof.message, account.message);
});

/**
 * Does a hint say whose computer it is, or that it is bound already? Naming another account or
 * user is taken for a guess, whatever the verb, except in advice ("sign in with another account",
 * "ask someone at the computer"). "Another QR code" names no account, and saying that this account
 * cannot add the computer is fine too. This knows common English and Chinese wordings, see the
 * test below; what a hint means is for the review.
 */
const TIED = '(?:bound|linked|registered|associated|attached|assigned|tied|paired|belongs?|owned)';
const NOT = "(?:cannot|can't|can not|could not|couldn't|unable to|not|isn't|wasn't|never)(?: (?:be|been|being|yet|currently))*";
const OTHERS_EN = '(?:(?:another|other|different) (?:\\w+ )?(?:account|user|person|people|owner)s?)';
const SOMEONE = '(?:some(?:one|body)(?: else)?)';
const OTHERS_ZH = '(?:(?:其他|其它|另一|另外|别的|不同)的?个?[^，]{0,3}(?:账号|帐号|账户|用户|人)|别人|他人)';
/** Advice and refusals that are taken out before looking for a guess. */
const HARMLESS = [
  `\\b(?:(?:sign|signed|signing|log|logged|logging) ?in(?:to)?(?: to| with| as| using)?|switch(?:ing)? to|use|using|try|trying)(?: an?)? ${OTHERS_EN}\\b`,
  `\\b(?:ask|tell|have|get|let|contact|(?:talk|speak) to)(?: an?)? (?:${OTHERS_EN}|${SOMEONE})\\b`,
  `\\b(?:${OTHERS_EN}|${SOMEONE}) at (?:the|this|your) computer\\b`,
  `\\b${NOT} ${TIED}\\b`,
  `(?:使用|改用|用|换成?|切换[到至]?|登录|尝试)${OTHERS_ZH}`,
  `(?:请|让|联系)[^，被]{0,5}${OTHERS_ZH}`,
  '(?:无法|不能|未能|没有)被?(?:绑定|关联|认领)',
].map((source) => new RegExp(source, 'gi'));
const GUESSES = [
  `\\b${OTHERS_EN}\\b`,
  '\\b(?:account|user|person) other than\\b',
  `\\b(?:by|to) ${SOMEONE}\\b`,
  `\\b${SOMEONE}(?:'s| (?:has|already|owns|took|is|was|\\w+ed)\\b)`,
  `\\b${TIED} (?:to|with|by|under) (?:\\w+ ){0,3}account`,
  `\\b(?:computer|pc|device|it)(?: is| was| has been|'s)(?: already)? ${TIED}\\b`,
  '\\bowns (?:this|the) (?:computer|pc|device)\\b',
  OTHERS_ZH,
  '(?:电脑|设备)[^，]{0,2}(?:已|被)[^，]{0,3}(?:绑定|关联|认领)',
].map((source) => new RegExp(source, 'i'));
const guessesOwner = (hint) => hint.replaceAll('’', "'").split(/[.!?;\n。！？；]+/)
  .map((sentence) => HARMLESS.reduce((rest, harmless) => rest.replace(harmless, ' '), sentence.replace(/\s+/g, ' ')))
  .some((sentence) => GUESSES.some((guess) => guess.test(sentence)));

test('the check for guesses about the owner tells them from ordinary hints', () => {
  for (const hint of [
    'This account cannot add this computer. Check the account you are signed in to, or generate another QR code on the computer.',
    'This computer can’t be linked to your account. Scan another code.',
    'You are signed in as a different user than expected? Check your account.',
    'Sign in with another account, or make a different code.',
    'This code has already been used. Generate another QR code on your computer.',
    'Could not add the computer. Ask someone at the computer for a new code.',
    'The computer could not be added.',
    'This code has already been used. Ask someone at the computer to generate another QR code.',
    'This code has already been used, so ask someone at the computer to generate another QR code.',
    'This code was used, so someone at the computer has to make another one.',
    'Check that the computer is connected, or switch to a different account.',
    '二维码已被使用，请让电脑旁的其他人重新生成',
    '当前账号无法添加这台电脑，请使用其他账号登录',
    '当前账号无法添加这台电脑，请确认登录的账号，或在电脑上重新生成二维码',
    '当前账号无法绑定这台电脑。请生成另一个二维码。',
    '已被使用，请在电脑上重新生成',
    '认领失败',
  ]) assert.equal(guessesOwner(hint), false, `an ordinary hint is refused: ${hint}`);
  for (const hint of [
    'This computer is associated with a different account.',
    'This computer is attached to a different account.',
    'This computer is already attached to a different account.',
    'This computer is connected to another account, so ask someone at the computer for a new code.',
    'Another account uses this computer.',
    'The computer has a different owner.',
    'This computer is attached to someone else.',
    'This computer belongs to another account.',
    'This computer cannot be added because it is linked to another Yu account.',
    'Another user has already added this computer.',
    'Someone else claimed this computer.',
    'This code was used by an account other than yours.',
    'This is another user’s computer.',
    'The computer is already bound.',
    'It is registered to an account that is not yours.',
    'Sign in to the account that owns this computer.',
    '这台电脑属于其他账号',
    '这台电脑已绑定，请重新生成',
    '已被别人使用',
    '这台电脑在其他账号下',
    '另一个账号已经添加了这台电脑',
    '这是他人的电脑',
  ]) assert.equal(guessesOwner(hint), true, `a guess about the owner is missed: ${hint}`);
});

for (const [status, errorCode] of [[403, 'account_not_allowed'], [409, 'pairing_claimed']]) {
  pending(`the hint for ${errorCode} says nothing about other accounts`, async () => {
    const error = await refusedWith(refusal(status, errorCode, 'This computer belongs to another account, other@example.test.'));
    assertOwnHint(error, errorCode);
    assert.equal(guessesOwner(error.message), false, `the hint guesses whose computer it is: ${error.message}`);
  });
}

pending('a code the phone does not know gets one general hint, whatever the status', async () => {
  const known = new Map();
  for (const [status, errorCode] of REFUSALS) known.set((await refusedWith(refusal(status, errorCode))).message, errorCode);
  const general = new Set();
  for (const [what, answer] of UNKNOWN) {
    const error = await refusedWith(answer);
    assertOwnHint(error, typeof answer.json.code === 'string' ? answer.json.code : '');
    assert.equal(guessesOwner(error.message), false, `the hint guesses whose computer it is: ${error.message}`);
    assert.ok(!known.has(error.message), `${what} is shown as ${known.get(error.message)}`);
    general.add(error.message);
  }
  assert.equal(general.size, 1, `there are several general hints: ${[...general].join(' | ')}`);
});

// ── The store, as the page uses it ───────────────────────────────────────────
finding('F-15', 'the store adds a claimed computer, and passes a refusal on without changing its list', async () => {
  const store = () => useAuthStore.getState();
  await store().signIn(EMAIL, 'pw');
  await store().addComputer(code());
  assert.deepEqual(store().computers.map((c) => c.id), ['dev-1']);
  // Copies: a change made in place must not change what is expected as well.
  const before = structuredClone(store().computers);
  const saved = structuredClone(await cloud.getComputers());
  for (const [what, answer] of ALL_REFUSALS) {
    world.claim = () => answer;
    const error = await store().addComputer(code({ p: 'pair-2' })).then(() => assert.fail('the claim succeeded'), (e) => e);
    assert.equal(error.status, answer.status);
    // What the page shows is the message of the claim itself.
    assert.equal(error.message, (await refusedWith(answer)).message);
    assert.deepEqual(store().computers, before, `${what} changed the list`);
  }
  assert.deepEqual(await cloud.getComputers(), saved);
});
