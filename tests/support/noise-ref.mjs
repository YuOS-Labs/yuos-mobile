// Reference implementation of three Noise handshakes, written from the Noise
// Protocol Framework specification (revision 34) and independent of the code
// under test: Noise_IK_25519_ChaChaPoly_SHA256 (the relay session),
// Noise_X_25519_ChaChaPoly_SHA256 (sealed push notifications, M6 §5) and
// Noise_N_25519_ChaChaPoly_SHA256 (their previous version).
// tests/noise.test.mjs checks this file against the published test vectors
// first, then checks the app's code against this file.
import { x25519 } from '@noble/curves/ed25519.js';
import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';

const EMPTY = new Uint8Array(0);
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) { out.set(p, offset); offset += p.length; }
  return out;
};
const hkdf2 = (ck, ikm) => {
  const temp = hmac(sha256, ck, ikm);
  const one = hmac(sha256, temp, Uint8Array.of(1));
  return [one, hmac(sha256, temp, concat(one, Uint8Array.of(2)))];
};
// ChaChaPoly nonce: 32 zero bits, then the 64-bit counter, little-endian.
const nonce = (n) => {
  const out = new Uint8Array(12);
  new DataView(out.buffer).setBigUint64(4, BigInt(n), true);
  return out;
};

export const publicKey = (privateKey) => x25519.getPublicKey(privateKey);
const dh = (privateKey, theirPublic) => x25519.getSharedSecret(privateKey, theirPublic);

/** A transport cipher: one key, a counter that goes up by one per message. */
export function cipher(key) {
  let n = 0;
  return {
    encrypt: (plaintext, ad = EMPTY) => chacha20poly1305(key, nonce(n++), ad).encrypt(plaintext),
    decrypt: (ciphertext, ad = EMPTY) => {
      const plaintext = chacha20poly1305(key, nonce(n), ad).decrypt(ciphertext);
      n++;
      return plaintext;
    },
  };
}

function symmetric(protocolName, prologue) {
  const name = new TextEncoder().encode(protocolName);
  let h = name.length <= 32 ? concat(name, new Uint8Array(32 - name.length)) : sha256(name);
  let ck = h;
  let k = null;
  let n = 0;
  const state = {
    mixHash(data) { h = sha256(concat(h, data)); },
    mixKey(ikm) { [ck, k] = hkdf2(ck, ikm); n = 0; },
    seal(plaintext) {
      const out = k ? chacha20poly1305(k, nonce(n++), h).encrypt(plaintext) : plaintext;
      state.mixHash(out);
      return out;
    },
    open(ciphertext) {
      const out = k ? chacha20poly1305(k, nonce(n), h).decrypt(ciphertext) : ciphertext;
      if (k) n++;
      state.mixHash(ciphertext);
      return out;
    },
    split: () => hkdf2(ck, EMPTY),
    hash: () => h,
  };
  state.mixHash(prologue);
  return state;
}

const IK = 'Noise_IK_25519_ChaChaPoly_SHA256';
const X = 'Noise_X_25519_ChaChaPoly_SHA256';
const N = 'Noise_N_25519_ChaChaPoly_SHA256';

/** IK initiator: `s` and `e` are private keys, `rs` is the responder's public key. */
export function ikInitiator({ s, e, rs, prologue = EMPTY, protocol = IK }) {
  const ss = symmetric(protocol, prologue);
  ss.mixHash(rs);
  return {
    /** -> e, es, s, ss */
    write(payload = EMPTY) {
      const ePub = publicKey(e);
      ss.mixHash(ePub);
      ss.mixKey(dh(e, rs));
      const encStatic = ss.seal(publicKey(s));
      ss.mixKey(dh(s, rs));
      return concat(ePub, encStatic, ss.seal(payload));
    },
    /** <- e, ee, se */
    read(message) {
      const re = message.subarray(0, 32);
      ss.mixHash(re);
      ss.mixKey(dh(e, re));
      ss.mixKey(dh(s, re));
      return ss.open(message.subarray(32));
    },
    /** [key for initiator -> responder, key for responder -> initiator] */
    split: ss.split,
    hash: ss.hash,
  };
}

/** IK responder: `s` and `e` are private keys. */
export function ikResponder({ s, e, prologue = EMPTY, protocol = IK }) {
  const ss = symmetric(protocol, prologue);
  ss.mixHash(publicKey(s));
  let re = null;
  let rs = null;
  return {
    /** Reads `-> e, es, s, ss`; returns the payload and the initiator's static public key. */
    read(message) {
      re = message.subarray(0, 32);
      ss.mixHash(re);
      ss.mixKey(dh(s, re));
      rs = ss.open(message.subarray(32, 80));
      ss.mixKey(dh(s, rs));
      return { payload: ss.open(message.subarray(80)), initiatorStatic: rs };
    },
    /** <- e, ee, se */
    write(payload = EMPTY) {
      const ePub = publicKey(e);
      ss.mixHash(ePub);
      ss.mixKey(dh(e, re));
      ss.mixKey(dh(e, rs));
      return concat(ePub, ss.seal(payload));
    },
    split: ss.split,
    hash: ss.hash,
  };
}

// X is one message with the same tokens as the first message of IK; only the name differs.
/** X initiator (the sender): `s` and `e` are private keys, `rs` is the recipient's public key. */
export const xInitiator = (keys) => ({ write: ikInitiator({ ...keys, protocol: X }).write });

/** X responder (the recipient): `s` is its private key. Reads the payload and the sender's static public key. */
export const xResponder = (keys) => ({ read: ikResponder({ ...keys, protocol: X }).read });

/** N initiator (the sender of a sealed message): `e` is a private key, `rs` the recipient's public key. */
export function nInitiator({ e, rs, prologue = EMPTY }) {
  const ss = symmetric(N, prologue);
  ss.mixHash(rs);
  return {
    /** -> e, es */
    write(payload = EMPTY) {
      const ePub = publicKey(e);
      ss.mixHash(ePub);
      ss.mixKey(dh(e, rs));
      return concat(ePub, ss.seal(payload));
    },
    split: ss.split,
    hash: ss.hash,
  };
}

/** N responder (the recipient): `s` is its private key. */
export function nResponder({ s, prologue = EMPTY }) {
  const ss = symmetric(N, prologue);
  ss.mixHash(publicKey(s));
  return {
    read(message) {
      const re = message.subarray(0, 32);
      ss.mixHash(re);
      ss.mixKey(dh(s, re));
      return ss.open(message.subarray(32));
    },
    split: ss.split,
    hash: ss.hash,
  };
}
