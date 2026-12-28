// Stands in for modules/approval-key, the native module that keeps the approval keys of the phone.
// It holds no keys: an entry is only the made-up tag the app chose, and what it returns as the
// public key is a made-up text. Nothing is signed here.

/** The tags the phone has an entry for. */
export const entries = new Set();
/** Every tag the app asked to delete, in order. */
export const deletions = [];
export function reset() { entries.clear(); deletions.length = 0; }

export default {
  method: () => 'face',
  deviceName: () => 'Test phone',
  async createKey(tag) {
    entries.add(tag);
    return `made-up public key of ${tag}`;
  },
  async sign() { throw new Error('the stand-in for modules/approval-key does not sign'); },
  async deleteKey(tag) {
    deletions.push(tag);
    entries.delete(tag);
  },
};
