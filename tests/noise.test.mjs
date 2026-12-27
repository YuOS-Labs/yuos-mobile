// F-24: the hand-written Noise code, checked against the published test vectors.
//
// The app's initiate() has no prologue parameter and the published vectors all
// use one, so the check is in two steps: the reference implementation in
// support/noise-ref.mjs must reproduce the published vectors exactly, and the
// app's code must then agree with the reference byte for byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { finding, repo, hex, unhex, utf8, text } from './support/harness.mjs';
import { ikInitiator, ikResponder, nInitiator, nResponder, cipher, publicKey } from './support/noise-ref.mjs';

const { vectors } = JSON.parse(fs.readFileSync(new URL('./vectors/noise-official.json', import.meta.url), 'utf8'));
const official = (name) => vectors.filter((v) => v.protocol_name === name);
const IK = official('Noise_IK_25519_ChaChaPoly_SHA256');
const N = official('Noise_N_25519_ChaChaPoly_SHA256');
const noise = await repo('services/relay/noise.ts');

test('the vector file holds two published vectors for each protocol', () => {
  assert.equal(IK.length, 2);
  assert.equal(N.length, 2);
});

for (const v of IK) {
  test(`reference IK reproduces the published vector (${v.source.split(' ')[0].split('/').pop()})`, () => {
    const prologue = unhex(v.init_prologue);
    const initiator = ikInitiator({ s: unhex(v.init_static), e: unhex(v.init_ephemeral), rs: unhex(v.init_remote_static), prologue });
    const responder = ikResponder({ s: unhex(v.resp_static), e: unhex(v.resp_ephemeral), prologue: unhex(v.resp_prologue) });
    const [m0, m1, ...transport] = v.messages;

    assert.equal(hex(initiator.write(unhex(m0.payload))), m0.ciphertext);
    const first = responder.read(unhex(m0.ciphertext));
    assert.equal(hex(first.payload), m0.payload);
    assert.equal(hex(first.initiatorStatic), hex(publicKey(unhex(v.init_static))));

    assert.equal(hex(responder.write(unhex(m1.payload))), m1.ciphertext);
    assert.equal(hex(initiator.read(unhex(m1.ciphertext))), m1.payload);
    assert.equal(hex(initiator.hash()), hex(responder.hash()));
    if (v.handshake_hash) assert.equal(hex(initiator.hash()), v.handshake_hash);

    // After the handshake the two sides take turns, the initiator first.
    const [toResponder, toInitiator] = initiator.split();
    const send = [cipher(toResponder), cipher(toInitiator)];
    const [fromInitiator, fromResponder] = responder.split();
    const receive = [cipher(fromInitiator), cipher(fromResponder)];
    transport.forEach((m, i) => {
      assert.equal(hex(send[i % 2].encrypt(unhex(m.payload))), m.ciphertext, `transport message ${i}`);
      assert.equal(hex(receive[i % 2].decrypt(unhex(m.ciphertext))), m.payload, `transport message ${i}`);
    });
  });
}

for (const v of N) {
  test(`reference N reproduces the published vector (${v.source.split(' ')[0].split('/').pop()})`, () => {
    const sender = nInitiator({ e: unhex(v.init_ephemeral), rs: unhex(v.init_remote_static), prologue: unhex(v.init_prologue) });
    const recipient = nResponder({ s: unhex(v.resp_static), prologue: unhex(v.resp_prologue) });
    const [m0, ...transport] = v.messages;
    assert.equal(hex(sender.write(unhex(m0.payload))), m0.ciphertext);
    assert.equal(hex(recipient.read(unhex(m0.ciphertext))), m0.payload);
    if (v.handshake_hash) assert.equal(hex(sender.hash()), v.handshake_hash);
    // N is one-way: every later message goes from the sender to the recipient.
    const out = cipher(sender.split()[0]);
    const into = cipher(recipient.split()[0]);
    transport.forEach((m, i) => {
      assert.equal(hex(out.encrypt(unhex(m.payload))), m.ciphertext, `transport message ${i}`);
      assert.equal(hex(into.decrypt(unhex(m.ciphertext))), m.payload, `transport message ${i}`);
    });
  });
}

// The app's code against the reference, with the keys of the published vectors
// and the empty prologue the app uses.
const payloads = [
  ['no payload', new Uint8Array(0)],
  ['a bind secret', utf8(JSON.stringify({ bind_secret: 'c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LTAxMjM' }))],
  ['4 KiB', Uint8Array.from({ length: 4096 }, (_, i) => (i * 31) & 0xff)],
];
for (const v of IK) {
  const keys = { s: unhex(v.init_static), e: unhex(v.init_ephemeral), rs: unhex(v.init_remote_static) };
  const label = v.source.includes('cacophony') ? 'cacophony keys' : 'snow keys';
  for (const [what, payload] of payloads) {
    finding('F-24', `the app's IK initiator equals the reference (${label}, ${what})`, () => {
      const reference = ikInitiator(keys);
      const app = noise.initiate(keys.s, keys.rs, keys.e, payload);
      assert.equal(hex(app.message), hex(reference.write(payload)));

      const responder = ikResponder({ s: unhex(v.resp_static), e: unhex(v.resp_ephemeral) });
      const first = responder.read(app.message);
      assert.equal(hex(first.payload), hex(payload));
      assert.equal(hex(first.initiatorStatic), hex(noise.publicKey(keys.s)));

      const replyPayload = utf8('{"lan":["192.168.1.20:7879"]}');
      const reply = responder.write(replyPayload);
      const session = app.finish(reply);
      assert.equal(text(session.payload), text(replyPayload));
      assert.equal(hex(reference.read(reply)), hex(replyPayload));

      // Transport keys: the app's two ciphers against the reference, three messages each way.
      const [toResponder, toInitiator] = reference.split();
      const [fromInitiator, fromResponder] = responder.split();
      assert.equal(hex(toResponder), hex(fromInitiator));
      assert.equal(hex(toInitiator), hex(fromResponder));
      const referenceSend = cipher(toResponder);
      const computerReceive = cipher(fromInitiator);
      const computerSend = cipher(fromResponder);
      for (let i = 0; i < 3; i++) {
        const request = utf8(`request ${i}`);
        const sealed = session.send.encrypt(request);
        assert.equal(hex(sealed), hex(referenceSend.encrypt(request)));
        assert.equal(text(computerReceive.decrypt(sealed)), `request ${i}`);
        assert.equal(text(session.recv.decrypt(computerSend.encrypt(utf8(`reply ${i}`)))), `reply ${i}`);
      }
    });
  }
}

finding('F-24', "the app's IK initiator accepts a reply with no payload, and its ciphers carry empty and many messages", () => {
  const v = IK[0];
  const keys = { s: unhex(v.init_static), e: unhex(v.init_ephemeral), rs: unhex(v.init_remote_static) };
  const app = noise.initiate(keys.s, keys.rs, keys.e, new Uint8Array(0));
  const responder = ikResponder({ s: unhex(v.resp_static), e: unhex(v.resp_ephemeral) });
  responder.read(app.message);
  const reply = responder.write();
  assert.equal(reply.length, 48, 'a reply with no payload is a key and a tag');
  const session = app.finish(reply);
  assert.equal(session.payload.length, 0);

  const [fromInitiator, fromResponder] = responder.split();
  const computerReceive = cipher(fromInitiator);
  const computerSend = cipher(fromResponder);
  // Empty messages, and enough messages for the counter to pass one byte.
  for (let i = 0; i < 600; i++) {
    const out = i % 7 === 0 ? new Uint8Array(0) : utf8(`request ${i}`);
    assert.equal(hex(computerReceive.decrypt(session.send.encrypt(out))), hex(out), `message ${i} to the computer`);
    const back = i % 5 === 0 ? new Uint8Array(0) : utf8(`reply ${i}`);
    assert.equal(hex(session.recv.decrypt(computerSend.encrypt(back))), hex(back), `message ${i} from the computer`);
  }
});

finding('F-24', "the app's CipherState reproduces the published transport messages", () => {
  for (const v of IK) {
    const prologue = unhex(v.init_prologue);
    const initiator = ikInitiator({ s: unhex(v.init_static), e: unhex(v.init_ephemeral), rs: unhex(v.init_remote_static), prologue });
    const [m0, m1, ...transport] = v.messages;
    initiator.write(unhex(m0.payload));
    initiator.read(unhex(m1.ciphertext));
    const [toResponder, toInitiator] = initiator.split();
    const send = new noise.CipherState(toResponder);
    const recv = new noise.CipherState(toInitiator);
    assert.ok(transport.length >= 2);
    transport.forEach((m, i) => {
      if (i % 2 === 0) assert.equal(hex(send.encrypt(unhex(m.payload))), m.ciphertext, `transport message ${i}`);
      else assert.equal(hex(recv.decrypt(unhex(m.ciphertext))), m.payload, `transport message ${i}`);
    });
  }
});

finding('F-24', 'the app rejects a handshake reply that is not from the expected computer', () => {
  const v = IK[0];
  const keys = { s: unhex(v.init_static), e: unhex(v.init_ephemeral), rs: unhex(v.init_remote_static) };
  const reply = () => {
    const responder = ikResponder({ s: unhex(v.resp_static), e: unhex(v.resp_ephemeral) });
    responder.read(noise.initiate(keys.s, keys.rs, keys.e, new Uint8Array(0)).message);
    return responder.write(utf8('{}'));
  };
  const fresh = () => noise.initiate(keys.s, keys.rs, keys.e, new Uint8Array(0));

  assert.equal(text(fresh().finish(reply()).payload), '{}');
  for (const index of [0, 31, 32, reply().length - 1]) {
    const changed = reply();
    changed[index] ^= 1;
    assert.throws(() => fresh().finish(changed), `one bit changed at byte ${index}`);
  }
  assert.throws(() => fresh().finish(reply().subarray(0, 47)), 'reply shorter than a key and a tag');
  assert.throws(() => fresh().finish(reply().subarray(0, reply().length - 1)), 'reply cut short');

  // Someone who does not hold the computer's private key cannot answer.
  const other = unhex(IK[1].resp_static);
  const impostor = ikResponder({ s: other, e: unhex(v.resp_ephemeral) });
  assert.throws(() => impostor.read(fresh().message), 'the first message cannot be read with another key');
});

finding('F-24', 'the app rejects a transport message that was changed or replayed', () => {
  const key = Uint8Array.from({ length: 32 }, (_, i) => i);
  const sender = cipher(key);
  const receiver = new noise.CipherState(key);
  const first = sender.encrypt(utf8('one'));
  const second = sender.encrypt(utf8('two'));
  const changed = first.slice();
  changed[0] ^= 1;
  assert.throws(() => receiver.decrypt(changed));
  assert.equal(text(receiver.decrypt(first)), 'one');
  assert.throws(() => receiver.decrypt(first), 'the same message again');
  assert.equal(text(receiver.decrypt(second)), 'two');
});

// The notification extension (plugins/notification-service/NotificationService.swift)
// opens `0x01 || Noise_N message` with the phone key. Swift cannot run here; the file
// below holds known answers for it, and this test keeps the file honest.
finding('F-24', 'the known answers for the sealed-push format match the reference', () => {
  const file = JSON.parse(fs.readFileSync(new URL('./vectors/sealed-push.json', import.meta.url), 'utf8'));
  assert.ok(file.vectors.length >= 3);
  for (const v of file.vectors) {
    assert.equal(hex(publicKey(unhex(v.phone_private_key))), v.phone_public_key);
    const message = nInitiator({ e: unhex(v.sender_ephemeral_private_key), rs: unhex(v.phone_public_key) }).write(unhex(v.plaintext));
    assert.equal(`01${hex(message)}`, v.envelope);
    assert.equal(hex(nResponder({ s: unhex(v.phone_private_key) }).read(unhex(v.envelope).subarray(1))), v.plaintext);
  }
});
