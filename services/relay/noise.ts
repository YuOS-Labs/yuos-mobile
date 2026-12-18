// Noise_IK_25519_ChaChaPoly_SHA256, initiator side only (the phone).
import { x25519 } from '@noble/curves/ed25519.js';
import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';

const PROTOCOL = new TextEncoder().encode('Noise_IK_25519_ChaChaPoly_SHA256');
const EMPTY = new Uint8Array(0);

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function hkdf2(ck: Uint8Array, ikm: Uint8Array): [Uint8Array, Uint8Array] {
  const temp = hmac(sha256, ck, ikm);
  const a = hmac(sha256, temp, Uint8Array.of(1));
  const b = hmac(sha256, temp, concat(a, Uint8Array.of(2)));
  return [a, b];
}

function nonce(n: number): Uint8Array {
  const out = new Uint8Array(12);
  new DataView(out.buffer).setBigUint64(4, BigInt(n), true);
  return out;
}

export class CipherState {
  private n = 0;
  constructor(private readonly key: Uint8Array) {}

  encrypt(plaintext: Uint8Array, ad: Uint8Array = EMPTY): Uint8Array {
    return chacha20poly1305(this.key, nonce(this.n++), ad).encrypt(plaintext);
  }

  decrypt(ciphertext: Uint8Array, ad: Uint8Array = EMPTY): Uint8Array {
    const plaintext = chacha20poly1305(this.key, nonce(this.n), ad).decrypt(ciphertext);
    this.n++;
    return plaintext;
  }
}

class SymmetricState {
  h: Uint8Array = PROTOCOL.slice();
  ck: Uint8Array = PROTOCOL.slice();
  cipher: CipherState | null = null;

  mixHash(data: Uint8Array) {
    this.h = sha256(concat(this.h, data));
  }

  mixKey(ikm: Uint8Array) {
    const [ck, k] = hkdf2(this.ck, ikm);
    this.ck = ck;
    this.cipher = new CipherState(k);
  }

  encryptAndHash(plaintext: Uint8Array): Uint8Array {
    const out = this.cipher!.encrypt(plaintext, this.h);
    this.mixHash(out);
    return out;
  }

  decryptAndHash(ciphertext: Uint8Array): Uint8Array {
    const out = this.cipher!.decrypt(ciphertext, this.h);
    this.mixHash(ciphertext);
    return out;
  }

  split(): [CipherState, CipherState] {
    const [a, b] = hkdf2(this.ck, EMPTY);
    return [new CipherState(a), new CipherState(b)];
  }
}

export interface Session {
  send: CipherState;
  recv: CipherState;
  payload: Uint8Array;
}

export function publicKey(privateKey: Uint8Array): Uint8Array {
  return x25519.getPublicKey(privateKey);
}

/**
 * Writes `-> e, es, s, ss` and returns a reader for `<- e, ee, se`.
 * `ephemeral` must be 32 fresh random bytes.
 */
export function initiate(
  staticKey: Uint8Array,
  remoteStatic: Uint8Array,
  ephemeral: Uint8Array,
  payload: Uint8Array,
): { message: Uint8Array; finish(response: Uint8Array): Session } {
  const ss = new SymmetricState();
  ss.mixHash(EMPTY);
  ss.mixHash(remoteStatic);

  const ePub = x25519.getPublicKey(ephemeral);
  ss.mixHash(ePub);
  ss.mixKey(x25519.getSharedSecret(ephemeral, remoteStatic));
  const encStatic = ss.encryptAndHash(x25519.getPublicKey(staticKey));
  ss.mixKey(x25519.getSharedSecret(staticKey, remoteStatic));
  const encPayload = ss.encryptAndHash(payload);

  return {
    message: concat(ePub, encStatic, encPayload),
    finish(response) {
      if (response.length < 48) throw new Error('short handshake response');
      const re = response.subarray(0, 32);
      ss.mixHash(re);
      ss.mixKey(x25519.getSharedSecret(ephemeral, re));
      ss.mixKey(x25519.getSharedSecret(staticKey, re));
      const reply = ss.decryptAndHash(response.subarray(32));
      const [send, recv] = ss.split();
      return { send, recv, payload: reply };
    },
  };
}
