// F-16: what a scanned code is taken for, before anything is paired (lib/pairingScan.ts).
// Whether the screens ask for confirmation before they pair is read in code review.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { finding, repo, REPO } from './support/harness.mjs';

const MODULE = 'lib/pairingScan.ts';

/** Loaded inside each test, so that the missing module is a finding and not a broken test file. */
async function load() {
  // Only the absence of this one file is reported here; any other error while loading it surfaces as it is.
  assert.ok(fs.existsSync(path.join(REPO, MODULE)), `missing interface: ${MODULE} must export parsePairingScan(raw: string)`);
  const { parsePairingScan } = await repo(MODULE);
  assert.equal(typeof parsePairingScan, 'function', `missing interface: ${MODULE} does not export parsePairingScan(raw: string)`);
  return parsePairingScan;
}

const URL_HTTP = 'http://192.168.1.20:7878';
const URL_HTTPS = 'https://yu-pc.example.test:7878';
const CODE = 'example-code+/=&1';
const PAIRING = 'example-pairing-01';
const KEY = 'ZXhhbXBsZS1wdWJsaWMta2V5LW9mLTMyLWJ5dGVzLTA';
const SECRET = 'ZXhhbXBsZS1zZWNyZXQtb2YtMzItYnl0ZXMtMDAwMDA';

const query = (fields) => new URLSearchParams(fields).toString();
const pair = (fields) => `yuos://pair?${query(fields)}`;
const bind = (fields) => `yuos://bind?${query(fields)}`;

for (const url of [URL_HTTP, URL_HTTPS]) {
  for (const [what, raw] of [
    ['JSON', JSON.stringify({ url, code: CODE })],
    ['a yuos://pair link', pair({ url, code: CODE })],
  ]) {
    finding('F-16', `${what} with ${url} is a computer on the local network`, async () => {
      const scan = (await load())(raw);
      assert.ok(scan, 'the code was refused');
      assert.equal(scan.kind, 'lan');
      assert.equal(scan.url, url);
      assert.equal(scan.code, CODE);
    });
  }
}

finding('F-16', 'a yuos://bind link is a cloud computer, shown by its pairing id', async () => {
  // As the computer writes it (Yu-OS, core/src/cloud/mod.rs): there is no computer name in it.
  const scan = (await load())(`yuos://bind?p=${PAIRING}&k=${KEY}&t=${SECRET}`);
  assert.ok(scan, 'the code was refused');
  assert.equal(scan.kind, 'cloud');
  assert.equal(scan.pairingId, PAIRING);
});

const lan = { url: URL_HTTP, code: CODE };
const cloud = { p: PAIRING, k: KEY, t: SECRET };
const without = (fields, name) => Object.fromEntries(Object.entries(fields).filter(([key]) => key !== name));

const refused = [
  ['an empty code', ''],
  ['plain text', 'hello'],
  ['a web page', 'https://example.test/'],
  ['a Wi-Fi code', 'WIFI:T:WPA;S:Example;P:example-password;;'],

  // Another link does not become a pairing code through its parameters.
  ['a web link with url and code', `https://example.test/?${query(lan)}`],
  ['a web link with p, k and t', `https://example.test/?${query(cloud)}`],
  ['a web link around a yuos://pair link', `https://example.test/?next=${pair(lan)}`],
  ['a web link around a yuos://bind link', `https://example.test/?next=${bind(cloud)}`],
  ['another app\'s link with url and code', `other://pair?${query(lan)}`],
  ['another app\'s link with p, k and t', `other://bind?${query(cloud)}`],
  ['another yuos link with url and code', `yuos://open?${query(lan)}`],
  ['another yuos link with p, k and t', `yuos://open?${query(cloud)}`],
  ['text with url and code after a question mark', `hello?${query(lan)}`],
  ['a yuos://pair link with the fields of a bind link', pair(cloud)],
  ['a yuos://bind link with the fields of a pair link', bind(lan)],

  ['a yuos://pair link without parameters', 'yuos://pair'],
  ['a yuos://bind link without parameters', 'yuos://bind'],
  ['JSON null', 'null'],
  ['a JSON number', '42'],
  ['a JSON string', JSON.stringify(URL_HTTP)],
  ['a JSON array', JSON.stringify([URL_HTTP, CODE])],
  ['an empty JSON object', '{}'],
  ['broken JSON', JSON.stringify(lan).slice(0, -1)],
  ['JSON with the fields of a bind link', JSON.stringify(cloud)],
];
for (const name of ['url', 'code']) {
  refused.push(
    [`JSON without ${name}`, JSON.stringify(without(lan, name))],
    [`JSON with an empty ${name}`, JSON.stringify({ ...lan, [name]: '' })],
    [`a yuos://pair link without ${name}`, pair(without(lan, name))],
    [`a yuos://pair link with an empty ${name}`, pair({ ...lan, [name]: '' })],
  );
  for (const value of [null, 123456, true, [lan[name]], { value: lan[name] }]) {
    refused.push([`JSON whose ${name} is ${JSON.stringify(value)}`, JSON.stringify({ ...lan, [name]: value })]);
  }
}
for (const url of ['192.168.1.20:7878', 'yu-pc.example.test', '//192.168.1.20:7878', 'ftp://192.168.1.20:7878']) {
  refused.push(
    [`JSON with the address ${url}`, JSON.stringify({ ...lan, url })],
    [`a yuos://pair link with the address ${url}`, pair({ ...lan, url })],
  );
}
for (const name of ['p', 'k', 't']) {
  refused.push(
    [`a yuos://bind link without ${name}`, bind(without(cloud, name))],
    [`a yuos://bind link with an empty ${name}`, bind({ ...cloud, [name]: '' })],
  );
}
for (const [what, raw] of refused) {
  finding('F-16', `${what} is refused`, async () => {
    assert.equal((await load())(raw), null);
  });
}
