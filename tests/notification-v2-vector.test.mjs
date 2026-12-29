// F-11, M6 §5.6: the fixed sealed-push example, checked offline against the reference implementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { b64, unb64, hex, text, utf8 } from './support/harness.mjs';
import { publicKey, xInitiator, xResponder } from './support/noise-ref.mjs';

const v = JSON.parse(fs.readFileSync(new URL('./vectors/sealed-push-v2.json', import.meta.url), 'utf8'));
const key = (byte) => new Uint8Array(32).fill(byte);
const [pc, phone, ephemeral] = [v.pc_key_byte, v.phone_key_byte, v.ephemeral_key_byte].map(key);
const prologue = utf8(v.prologue);
const body = utf8(v.body_utf8);
const envelope = unb64(v.enc);

test('the v2 example is test material with the agreed pattern, keys and sizes', () => {
  assert.equal(v.test_only, true);
  assert.equal(v.pattern, 'Noise_X_25519_ChaChaPoly_SHA256');
  assert.equal(v.prologue, 'yuos-push-v2');
  assert.equal(b64(publicKey(pc)), v.pc_public_key);
  assert.equal(b64(publicKey(phone)), v.phone_public_key);
  assert.deepEqual([body.length, v.body_bytes], [198, 198]);
  assert.deepEqual([envelope.length, v.envelope_bytes], [295, 295]);
  assert.equal(b64(envelope), v.enc, 'expected canonical unpadded base64url');
});

test('the reference seals the v2 example to the same envelope', () => {
  const message = xInitiator({ s: pc, e: ephemeral, rs: publicKey(phone), prologue }).write(body);
  assert.equal(hex(Uint8Array.of(2, ...message)), hex(envelope));
});

test('the reference opens the v2 example to the sender key and the original body bytes', () => {
  assert.equal(envelope[0], 2);
  const { payload, initiatorStatic } = xResponder({ s: phone, prologue }).read(envelope.subarray(1));
  assert.equal(b64(initiatorStatic), v.pc_public_key);
  assert.equal(hex(payload), hex(body));
  assert.equal(text(payload), v.body_utf8);
});
