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
/** What the phone is like. With `publicKey` set, new keys have that one instead of a random one. */
export const phone = {};
export function reset() {
  entries.clear();
  deletions.length = 0;
  created.length = 0;
  Object.assign(phone, { method: 'face', name: 'Test phone', publicKey: null });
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
  async sign() { throw new Error('the stand-in for modules/approval-key does not sign'); },
  async deleteKey(tag) {
    deletions.push(tag);
    entries.delete(tag);
  },
};
