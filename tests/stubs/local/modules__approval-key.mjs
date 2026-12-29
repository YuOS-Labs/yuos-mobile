// Stands in for modules/approval-key, the native module that keeps the approval keys of the phone.
// An entry is only the made-up tag the app chose. What it returns as the public key is a valid
// P-256 point made for the test; its private half is thrown away. Nothing is signed here.
import crypto from 'node:crypto';

/** The tags the phone has an entry for. */
export const entries = new Set();
/** Every tag the app asked to delete, in order. */
export const deletions = [];
/** Every key the app asked for, in order: { tag, method, publicKey }. */
export const created = [];
/** Every time the app asked to unlock and sign, in order: { tag, method, data, reason }. */
export const signatures = [];
/**
 * What the phone is like. With `publicKey` set, new keys have that one instead of a random one.
 * `sign` is what a request to sign comes to: a made-up text, or a function that returns one or throws
 * (`{ code: 'CANCELLED' }`). Without it signing fails.
 */
export const phone = {};
export function reset() {
  entries.clear();
  deletions.length = 0;
  created.length = 0;
  signatures.length = 0;
  Object.assign(phone, { method: 'face', name: 'Test phone', publicKey: null, sign: null });
}
reset();

export default {
  method: () => phone.method,
  deviceName: () => phone.name,
  async createKey(tag, method) {
    const publicKey = phone.publicKey ?? crypto.createECDH('prime256v1').generateKeys('base64url');
    entries.add(tag);
    created.push({ tag, method, publicKey });
    return publicKey;
  },
  async sign(tag, method, data, reason) {
    signatures.push({ tag, method, data, reason });
    if (phone.sign === null) throw new Error('the stand-in for modules/approval-key does not sign');
    return typeof phone.sign === 'function' ? phone.sign() : phone.sign;
  },
  async deleteKey(tag) {
    deletions.push(tag);
    entries.delete(tag);
  },
};
