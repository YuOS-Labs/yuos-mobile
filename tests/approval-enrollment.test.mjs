// F-18: the code the user compares before a computer trusts this phone. It covers the number of the
// enrollment, the key, the way to unlock and the name of the phone, and has four groups of four.
// Approvals are set up through `stores/approvalsStore.ts`, as the settings page does, with a
// computer on the local network that is reached over real HTTP. The native module is a stand-in.
// The codes in this file are written out. They were worked out from the protocol outside this
// repository, so neither the app nor `reference()` below is only compared with itself.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { finding, replace, restart, until, sleep, hex, unhex, utf8, unb64 } from './support/harness.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';
import * as native from './stubs/local/modules__approval-key.mjs';
import { toasts } from './stubs/local/stores__toastStore.mjs';

replace('modules/approval-key', 'stores/toastStore');

// ── The code, written from the protocol ──────────────────────────────────────
const lp = (bytes) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
};
const encode = ({ id, key, method, name }, domain = 'yuos-phone-enrollment-code-v2') =>
  Buffer.concat([utf8(domain), utf8(id), key, utf8(method), utf8(name)].map(lp));
function reference(input, domain) {
  const digest = crypto.createHash('sha256').update(encode(input, domain)).digest();
  let bits = BigInt(`0x${hex(digest.subarray(0, 10))}`);
  let code = '';
  for (let i = 0; i < 16; i++, bits >>= 5n) code = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[Number(bits & 31n)] + code;
  return code.match(/.{4}/g).join('-');
}

const ID = 'ph-00112233445566778899aabbccddeeff';
/** The sample of the protocol. Its key is not a point of the curve: it is for the encoding only. */
const SAMPLE = { id: ID, key: unhex(`04${'11'.repeat(32)}${'22'.repeat(32)}`), method: 'face', name: 'Test phone' };

test('the sample of the protocol has the bytes and the codes written there', () => {
  assert.equal(hex(encode(SAMPLE)), [
    '0000001d', '79756f732d70686f6e652d656e726f6c6c6d656e742d636f64652d7632',
    '00000023', '70682d3030313132323333343435353636373738383939616162626363646465656666',
    '00000041', '04', '11'.repeat(32), '22'.repeat(32),
    '00000004', '66616365',
    '0000000a', '546573742070686f6e65',
  ].join(''));
  assert.equal(reference(SAMPLE), 'WY2A-ZBYD-FIU6-ONCC');
  assert.equal(reference({ ...SAMPLE, method: 'passcode' }), 'MGND-LDT6-PXDE-PWTV');
});

test('changing any one of the five inputs changes the code of the sample', () => {
  const otherKey = Uint8Array.from(SAMPLE.key);
  otherKey[64] ^= 1;
  const codes = [
    reference(SAMPLE),
    reference(SAMPLE, 'yuos-phone-enrollment-code-v1'),
    reference({ ...SAMPLE, id: ID.replace(/f$/, 'e') }),
    reference({ ...SAMPLE, key: otherKey }),
    reference({ ...SAMPLE, method: 'fingerprint' }),
    reference({ ...SAMPLE, name: 'Test phonf' }),
  ];
  assert.equal(new Set(codes).size, codes.length);
});

// ── The computers ────────────────────────────────────────────────────────────
const PATH = '/api/phone-approvals';
const servers = [];
async function startComputer() {
  const pc = {
    reset() {
      Object.assign(pc, {
        features: { enrollment_code: 2 }, metaStatus: 200, metaReads: 0,
        /** Numbers for the next enrollments; after that they are random. */
        ids: [], posts: [], removed: [], phones: [], enrollment: null, extra: {}, refusal: null, removeStatus: 200,
      });
    },
    confirm() {
      pc.phones.push({ id: pc.enrollment.id });
      pc.enrollment = null;
    },
    answer(method, path, body) {
      if (path === '/api/auth/token') return [200, { access_token: 'made-up', expires_at: Math.floor(Date.now() / 1000) + 3600 }];
      if (path === '/api/meta') {
        pc.metaReads++;
        const meta = { hostname: 'PC', model: 'm', provider: 'p', version: '1' };
        if (pc.metaStatus !== 200) return [pc.metaStatus, { error: 'not now' }];
        return [200, pc.features === undefined ? meta : { ...meta, features: pc.features }];
      }
      if (path === PATH && method === 'GET') return [200, { phones: pc.phones, enrollment: pc.enrollment }];
      if (path === PATH && method === 'POST') {
        pc.posts.push(JSON.parse(body));
        if (pc.refusal) return pc.refusal;
        const id = pc.ids.shift() ?? `ph-${crypto.randomBytes(16).toString('hex')}`;
        pc.enrollment = { id, status: 'pending' };
        return [200, { id, expires_at: Math.floor(Date.now() / 1000) + 300, ...pc.extra }];
      }
      if (method === 'DELETE' && path.startsWith(`${PATH}/`)) {
        pc.removed.push(decodeURIComponent(path.slice(PATH.length + 1)));
        return [pc.removeStatus, pc.removeStatus === 200 ? {} : { error: 'not now' }];
      }
      return [404, { error: 'not found' }];
    },
  };
  pc.reset();
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const [status, json] = pc.answer(req.method, req.url, body);
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  pc.address = `http://127.0.0.1:${server.address().port}`;
  return pc;
}
const pc = await startComputer();
const other = await startComputer();
after(() => {
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
});

// ── The app ──────────────────────────────────────────────────────────────────
let app;
const auth = () => app.auth.getState();
const approver = () => app.approvals.getState();
async function startApp() {
  const load = restart();
  app = {
    auth: (await load('stores/authStore.ts')).useAuthStore,
    approvals: (await load('stores/approvalsStore.ts')).useApprovalsStore,
  };
  await auth().restoreToken();
}
async function connect(to = pc) {
  await auth().pair(to.address, 'made-up-code');
  approver().reset();
}
beforeEach(async () => {
  keychain.reset();
  native.reset();
  toasts.length = 0;
  pc.reset();
  other.reset();
  await startApp();
});

/** Sets up approvals until the code is shown. Returns that enrollment. */
async function enroll() {
  await approver().enroll();
  assert.ok(approver().enrollment, `approvals could not be set up: ${JSON.stringify(toasts)}`);
  return approver().enrollment;
}
/** The phone has nothing left of these keys: no native entry and no record. */
function assertGone(...tags) {
  const stored = keychain.dump();
  assert.deepEqual(tags.filter((tag) => native.entries.has(tag) || stored.includes(tag)), [], 'the phone still has a key that is of no use');
}
/** The computer was not asked, no code is shown and the phone kept nothing. */
function assertNotEnrolled(at = pc) {
  assert.deepEqual(at.posts, [], 'the computer was asked although it does not know this version');
  assert.equal(approver().enrollment, null, 'a code is shown');
  assert.equal(native.entries.size, 0, 'a key was left behind');
  assertGone(...native.created.map(({ tag }) => tag));
}
function assertToldToUpdateComputer() {
  assert.equal(toasts.length, 1, `expected one message: ${JSON.stringify(toasts)}`);
  assert.equal(toasts[0].type, 'error');
  assert.match(toasts[0].message, /update/i);
  assert.match(toasts[0].message, /computer/i);
}

// ── Which version the computer knows ─────────────────────────────────────────

for (const [what, features] of [['no features', undefined], ['features without this one', { approval_statement: 2, file_digest: 1 }]]) {
  finding('F-18', `a computer that reports ${what} is asked again, then the user is told to update it`, async () => {
    pc.features = features;
    await connect();
    const before = pc.metaReads;
    await approver().enroll();
    assertNotEnrolled();
    assertToldToUpdateComputer();
    assert.ok(pc.metaReads > before, 'the app did not look at the version again');
    // Only setting up approvals is off.
    assert.equal(auth().isAuthenticated, true);
    assert.equal(auth().computer?.id, pc.address);
  });
}

for (const value of [1, 3, '2', true, null]) {
  finding('F-18', `a computer with version ${JSON.stringify(value)} of the code is not asked to allow this phone`, async () => {
    pc.features = { enrollment_code: value };
    await connect();
    await approver().enroll();
    assertNotEnrolled();
    assertToldToUpdateComputer();
  });
}

finding('F-18', 'nothing is set up while the version of the computer cannot be read', async () => {
  await connect();
  pc.metaStatus = 500;
  await startApp();
  await until(() => pc.metaReads >= 2);
  await sleep(50);
  await approver().enroll();
  assertNotEnrolled();
  assert.equal(toasts.length, 1, 'the user is not told that it did not work');
});

finding('F-18', 'a computer that was updated since the app connected can be used at once', async () => {
  pc.features = undefined;
  await connect();
  pc.features = { enrollment_code: 2 };
  await enroll();
  assert.equal(pc.posts.length, 1);
  assert.equal(pc.posts[0].code_version, 2);
  assert.deepEqual(toasts, []);
});

finding('F-18', 'the version of one computer does not count for another', async () => {
  await connect();
  await enroll();
  await approver().cancelEnrollment();
  other.features = undefined;
  await connect(other);
  await approver().enroll();
  assertNotEnrolled(other);
  assertToldToUpdateComputer();
});

test('a computer that refuses the version leaves nothing behind on the phone', async () => {
  pc.refusal = [426, { error: 'Update Yu on your phone.', code: 'version_mismatch' }];
  await connect();
  await approver().enroll();
  assert.equal(pc.posts.length, 1);
  assert.equal(approver().enrollment, null);
  assertGone(native.created[0].tag);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].message, /update/i);
});

// ── What the phone sends ─────────────────────────────────────────────────────

for (const [what, given, sent] of [
  ['as it is', 'Test phone', 'Test phone'],
  ['without the space around it', ' \t Test phone \r\n', 'Test phone'],
  ['with the space inside it and its own Unicode form', '  Zoe\u0308\u2019s  \u624b\u673a ', 'Zoe\u0308\u2019s  \u624b\u673a'],
]) {
  finding('F-18', `the request has version 2 and the name ${what}`, async () => {
    native.phone.name = given;
    await connect();
    await enroll();
    const [{ publicKey, method }] = native.created;
    assert.equal(method, 'face');
    assert.deepEqual(pc.posts, [{ name: sent, public_key: publicKey, method: 'face', code_version: 2 }]);
  });
}

// ── The code the phone shows ─────────────────────────────────────────────────

/** Two valid points: the generator of P-256 and its double. Everyone knows their private keys. */
const KEY = 'BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU';
const OTHER_KEY = 'BHzyexiNA09-ilI4AwS1GsPAiWnid_IbNaYLSPxHZpl4B3dVENuO0EApPZrGn3Qw27p9reY86YIpngS3nSJ4c9E';
const BASE = { id: ID, publicKey: KEY, method: 'face', name: 'Test phone' };
const CODES = [
  ['the first phone', {}, '7K3B-6BM3-P7ND-TUH4'],
  ['another enrollment', { id: 'ph-00112233445566778899aabbccddeefe' }, '3Z2K-24RG-CBYU-TMVZ'],
  ['another key', { publicKey: OTHER_KEY }, '6MUB-A3CD-G34R-WJL4'],
  ['a fingerprint', { method: 'fingerprint' }, 'KYLJ-BMGT-Y6HE-R4UI'],
  ['a passcode', { method: 'passcode' }, 'BPNN-ZWSC-GLO6-B5YP'],
  ['another name', { name: 'test phone' }, 'G5LZ-FVWZ-RAUX-IKF2'],
  ['a name of several bytes per letter', { name: 'Zoe\u0308\u2019s  \u624b\u673a' }, 'ELEA-QPHW-JEDC-MCGI'],
  ['a name with space around it', { name: '\n Test phone  ' }, '7K3B-6BM3-P7ND-TUH4'],
];

test('the keys used here are points of the curve, and the reference gives the codes written here', () => {
  for (const [what, change, code] of CODES) {
    const { id, publicKey, method, name } = { ...BASE, ...change };
    // Throws for a point that is not on the curve.
    assert.equal(crypto.ECDH.convertKey(publicKey, 'prime256v1', 'base64url', 'base64url', 'uncompressed'), publicKey);
    assert.equal(reference({ id, key: unb64(publicKey), method, name: name.trim() }), code, what);
  }
});

for (const [what, change, code] of CODES) {
  finding('F-18', `the phone works out the code itself: ${what}`, async () => {
    const { id, publicKey, method, name } = { ...BASE, ...change };
    Object.assign(native.phone, { publicKey, method, name });
    pc.ids = [id];
    await connect();
    const enrollment = await enroll();
    assert.equal(enrollment.key.id, id);
    assert.equal(enrollment.code, code);
  });
}

finding('F-18', 'a code sent by the computer is not shown', async () => {
  native.phone.publicKey = KEY;
  pc.ids = [ID];
  pc.extra = { code: 'AAAA-AAAA-AAAA-AAAA' };
  await connect();
  assert.equal((await enroll()).code, '7K3B-6BM3-P7ND-TUH4');
});

finding('F-18', 'trying again after it ended makes a new key, a new enrollment and its code', async () => {
  await connect();
  const first = await enroll();
  pc.enrollment.status = 'expired';
  await approver().pollEnrollment();
  assert.equal(approver().enrollment.ended, true);
  assertGone(first.key.tag);
  const second = await enroll();
  assert.equal(second.ended, false);
  assert.notEqual(second.key.id, first.key.id);
  assert.notEqual(second.key.tag, first.key.tag);
  assert.notEqual(native.created[1].publicKey, native.created[0].publicKey);
  for (const [i, { key, code }] of [first, second].entries()) {
    assert.equal(code, reference({ id: key.id, key: unb64(native.created[i].publicKey), method: 'face', name: 'Test phone' }));
  }
});

// ── How it ends (works today and has to go on working) ───────────────────────

for (const [when, status] of [['', 200], [', also when the computer cannot be told', 500]]) {
  test(`cancelling withdraws the enrollment and deletes its key${when}`, async () => {
    pc.removeStatus = status;
    await connect();
    const { key } = await enroll();
    assert.ok(native.entries.has(key.tag) && keychain.dump().includes(key.tag), 'there was nothing to clean up');
    await approver().cancelEnrollment();
    assert.equal(approver().enrollment, null);
    assert.deepEqual(pc.removed, [key.id]);
    assertGone(key.tag);
  });
}

for (const [what, end] of [
  ['was cancelled on the computer', () => { pc.enrollment.status = 'cancelled'; }],
  ['expired', () => { pc.enrollment.status = 'expired'; }],
  ['was replaced by another phone', () => { pc.enrollment = { id: 'ph-ffffffffffffffffffffffffffffffff', status: 'pending' }; }],
]) {
  test(`an enrollment that ${what} ends as not confirmed and its key is deleted`, async () => {
    await connect();
    const { key } = await enroll();
    end();
    await approver().pollEnrollment();
    assert.equal(approver().enrollment.ended, true);
    assert.ok(!approver().phone);
    assertGone(key.tag);
  });
}

test('only the computer can confirm: until it does the phone goes on waiting, then keeps the key', async () => {
  await connect();
  const { key } = await enroll();
  await approver().pollEnrollment();
  assert.equal(approver().enrollment?.ended, false);
  assert.ok(!approver().phone);
  pc.confirm();
  await approver().pollEnrollment();
  assert.equal(approver().enrollment, null);
  assert.equal(approver().phone.id, key.id);
  assert.ok(native.entries.has(key.tag));
  assert.deepEqual(native.deletions, []);
});
