// F-1a: what a scanned code for pairing on the local network is taken for (lib/pairingScan.ts).
//   yuos://lan?v=1&k=<public key>&t=<one-time secret>&a=<1 to 4 IPv4:port, separated by commas>
// The keys, secrets and addresses are made up. Only the result of parsePairingScan() is looked at, and
// that it neither sends nor stores anything; connecting and authorizing are not part of the parser.
//
// The parser does not know yuos://lan yet, so it answers null to every such code. The refusals below
// therefore pass today and begin to count once the tests marked "todo" pass.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { repo, b64 } from './support/harness.mjs';
import * as keychain from './stubs/expo-secure-store.mjs';

// Temporary, until R4 teaches the parser this code: then `pending(` becomes `test(`. `--strict all` enforces these now.
const LAN_SCAN_PENDING = 'F-1a: yuos://lan is not parsed yet';
const strict = (process.env.YU_TEST_STRICT ?? '').split(',').includes('all');
const pending = (title, fn) => test(title, { todo: strict ? false : LAN_SCAN_PENDING }, fn);

// No cloud server is configured, and nothing may reach the network.
delete process.env.YU_TEST_CLOUD;
const sent = [];
globalThis.fetch = async (url) => { sent.push(`fetch ${url}`); throw new Error('no network in this test'); };
globalThis.WebSocket = class { constructor(url) { sent.push(`socket ${url}`); throw new Error('no network in this test'); } };
const { parsePairingScan } = await repo('lib/pairingScan.ts');

beforeEach(() => { sent.length = 0; keychain.reset(); });
afterEach(async () => {
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent, [], 'parsing sent a request');
  assert.deepEqual(keychain.all(), [], 'parsing stored something');
});

const KEY = b64(new Uint8Array(32).fill(2));
const SECRET = b64(new Uint8Array(32).fill(3));
const ADDRESS = '192.168.1.20:47913';
const FIELDS = { v: '1', k: KEY, t: SECRET, a: ADDRESS };
// Written out and not encoded, as the computer writes it.
const query = (fields) => Object.entries(fields).map(([name, value]) => `${name}=${value}`).join('&');
const lan = (more = {}) => `yuos://lan?${query({ ...FIELDS, ...more })}`;
const without = (name) => Object.fromEntries(Object.entries(FIELDS).filter(([key]) => key !== name));
const direct = ({ k = KEY, t = SECRET, a = ADDRESS } = {}) => ({ kind: 'direct', pcPublicKey: k, secret: t, addresses: a.split(',') });

// ── Codes that are taken ─────────────────────────────────────────────────────
pending('a code as the computer writes it is a direct computer, without any cloud server', () => {
  assert.deepEqual(parsePairingScan(lan()), direct());
});

const permutations = (list) => (list.length < 2 ? [list] : list.flatMap((one, i) => permutations(list.toSpliced(i, 1)).map((rest) => [one, ...rest])));
pending('the parameters may come in any order', () => {
  const orders = permutations(Object.keys(FIELDS));
  assert.equal(orders.length, 24);
  for (const order of orders) {
    assert.deepEqual(parsePairingScan(`yuos://lan?${query(Object.fromEntries(order.map((name) => [name, FIELDS[name]])))}`), direct(), order.join());
  }
});

const FOUR = ['192.168.1.20:47913', '10.0.0.5:1', '172.16.3.4:65535', '169.254.7.8:443'];
for (let count = 1; count <= 4; count++) {
  pending(`${count} address(es) are kept in the order of the code`, () => {
    for (const list of [FOUR.slice(0, count), FOUR.slice(0, count).reverse()]) {
      assert.deepEqual(parsePairingScan(lan({ a: list.join() })), direct({ a: list.join() }));
    }
  });
}

for (const [range, first, last] of [
  ['10.0.0.0/8', '10.0.0.0', '10.255.255.255'],
  ['172.16.0.0/12', '172.16.0.0', '172.31.255.255'],
  ['192.168.0.0/16', '192.168.0.0', '192.168.255.255'],
  ['169.254.0.0/16 (link-local)', '169.254.0.0', '169.254.255.255'],
]) {
  for (const ip of [first, last]) {
    pending(`${ip}, at the edge of ${range}, is taken`, () => {
      assert.deepEqual(parsePairingScan(lan({ a: `${ip}:47913` })), direct({ a: `${ip}:47913` }));
    });
  }
}
for (const port of [1, 65535]) {
  pending(`port ${port} is taken`, () => {
    assert.deepEqual(parsePairingScan(lan({ a: `10.0.0.5:${port}` })), direct({ a: `10.0.0.5:${port}` }));
  });
}
for (const name of ['k', 't']) {
  pending(`${name} may be any 32 bytes, with - and _ and every possible last character`, () => {
    const values = [0x00, 0xfb, 0xff].map((byte) => b64(new Uint8Array(32).fill(byte)));
    for (let low = 0; low < 16; low++) values.push(b64(new Uint8Array(32).fill(low, 31)));
    for (const value of values) assert.deepEqual(parsePairingScan(lan({ [name]: value })), direct({ [name]: value }), value);
  });
}

// ── Other versions ───────────────────────────────────────────────────────────
for (const v of ['2', '10', '9007199254740993']) {
  pending(`version ${v} only asks for an update`, () => {
    assert.deepEqual(parsePairingScan(lan({ v })), { kind: 'update' });
  });
}
// A valid code of version 1 stays below 200 bytes; a long version number is what brings one to the limit.
const sized = (bytes) => lan({ v: '9'.repeat(bytes - lan({ v: '' }).length) });
pending('a code of exactly 512 bytes is read', () => {
  assert.equal(Buffer.byteLength(sized(512)), 512);
  assert.deepEqual(parsePairingScan(sized(512)), { kind: 'update' });
});

// ── Codes that are refused ───────────────────────────────────────────────────
const wide = `${lan()}&x=${'\u{1F4F1}'.repeat(120)}`; // under 512 characters, over 512 bytes
assert.ok(wide.length < 512 && Buffer.byteLength(wide) > 512);
const refused = [
  ['of 513 bytes', sized(513)],
  ['over 512 bytes only when counted in UTF-8', wide],
  ['without parameters', 'yuos://lan'],
  ['with an empty query', 'yuos://lan?'],
  ['with a fragment', `${lan()}#x`],
  ['with an empty fragment', `${lan()}#`],
  ['with a fragment before its last field', `yuos://lan?${query(without('a'))}#&a=${ADDRESS}`],
  ['with a second question mark', `${lan()}?`],
  ['with a line break at its end', `${lan()}\n`],
  ['with a space before it', ` ${lan()}`],
  // One kind of code does not become another through its fields.
  ['with a path', lan().replace('lan?', 'lan/pair?')],
  ['with a longer host name', lan().replace('lan?', 'lanx?')],
  ['of another app', lan().replace('yuos:', 'other:')],
  ['of a web page', lan().replace('yuos://lan', 'https://example.test/')],
  ['inside a web link', `https://example.test/?next=${lan()}`],
  ['with the fields of a bind link', `yuos://lan?p=example&k=${KEY}&t=${SECRET}`],
  ['with the fields of a pair link', 'yuos://lan?url=http://192.168.1.20:7878&code=example'],
  ['under yuos://bind', lan().replace('lan?', 'bind?')],
  ['under yuos://pair', lan().replace('lan?', 'pair?')],
  ['as JSON', JSON.stringify(FIELDS)],
];
for (const extra of ['x=1', 'x', 'p=example', 'url=http://192.168.1.20:7878', 'code=example', `K=${KEY}`]) {
  refused.push([`with the extra field ${extra}`, `${lan()}&${extra}`]);
}
for (const name of Object.keys(FIELDS)) {
  refused.push(
    [`without ${name}`, `yuos://lan?${query(without(name))}`],
    [`with an empty ${name}`, lan({ [name]: '' })],
    [`with ${name} twice, the same`, `${lan()}&${name}=${FIELDS[name]}`],
    [`with ${name} twice, the second empty`, `${lan()}&${name}=`],
  );
}
for (const v of ['0', '-1', '+2', '01', '02', '1.0', '2.5', '1e1', '0x2', 'two', '\u0662']) refused.push([`with version ${v}`, lan({ v })]);
for (const name of ['k', 't']) {
  const value = FIELDS[name];
  for (const [what, bad] of [
    ['31 bytes', b64(new Uint8Array(31).fill(2))], ['33 bytes', b64(new Uint8Array(33).fill(2))],
    ['42 characters', value.slice(1)], ['44 characters', `A${value}`], ['padding', `${value}=`],
    ['unused bits set', `${'A'.repeat(42)}B`], ['the highest unused bits set', `${'A'.repeat(42)}_`],
    ['a +', `+${value.slice(1)}`], ['a /', `/${value.slice(1)}`], ['a space', ` ${value.slice(1)}`], ['a letter outside ASCII', `é${value.slice(1)}`],
  ]) refused.push([`whose ${name} has ${what}`, lan({ [name]: bad })]);
}
for (const ip of [
  '9.255.255.255', '11.0.0.0', '172.15.255.255', '172.32.0.0', '192.167.255.255', '192.169.0.0', '169.253.255.255', '169.255.0.0',
  '0.0.0.0', '127.0.0.1', '100.64.0.1', '203.0.113.5', '224.0.0.1', '255.255.255.255',
  '192.168.1.256', '10.0.0.-1', '192.168.1', '10.1', '192.168.1.2.3', '192.168..1', '010.0.0.1', '0xa.0.0.1', '167772161', '[fe80::1]', 'yu-pc.example.test', 'user@10.0.0.5', 'http://10.0.0.5',
]) refused.push([`with the address ${ip}`, lan({ a: `${ip}:47913` })]);
for (const port of ['', ':', ':0', ':65536', ':99999', ':-1', ':+1', ':1.5', ':1e3', ':0x50', ':port', ':80:80', ':80/x', ': 80']) refused.push([`with 10.0.0.5${port || ' and no port'}`, lan({ a: `10.0.0.5${port}` })]);
for (const separator of [';', '|', ' ', ', ', ',,', '\n']) refused.push([`with ${JSON.stringify(separator)} between addresses`, lan({ a: FOUR.slice(0, 2).join(separator) })]);
refused.push(
  ['with a comma before the addresses', lan({ a: `,${ADDRESS}` })],
  ['with a comma after the addresses', lan({ a: `${ADDRESS},` })],
  ['with five addresses', lan({ a: [...FOUR, '10.0.0.6:47913'].join() })],
  ['with a public address after a private one', lan({ a: `${ADDRESS},203.0.113.5:47913` })],
  // Another version is an update only when everything else is right.
  ['of version 2 without a key', `yuos://lan?${query({ ...without('k'), v: '2' })}`],
  ['of version 2 with a bad secret', lan({ v: '2', t: 'short' })],
  ['of version 2 with a public address', lan({ v: '2', a: '203.0.113.5:47913' })],
  ['of version 2 with an extra field', `${lan({ v: '2' })}&x=1`],
  ['of version 2 with a fragment', `${lan({ v: '2' })}#x`],
);
for (const [what, raw] of refused) test(`a code ${what} is refused`, () => assert.equal(parsePairingScan(raw), null));

// ── The codes the app takes today ────────────────────────────────────────────
const manual = { url: 'http://192.168.1.20:7878', code: 'example' };
test('a yuos://pair link, its JSON form and a yuos://bind link are taken as before', () => {
  assert.deepEqual(parsePairingScan(`yuos://pair?${new URLSearchParams(manual)}`), { kind: 'lan', ...manual });
  assert.deepEqual(parsePairingScan(JSON.stringify(manual)), { kind: 'lan', ...manual });
  assert.deepEqual(parsePairingScan(`yuos://bind?p=example&k=${KEY}&t=${SECRET}`), { kind: 'cloud', pairingId: 'example' });
});
