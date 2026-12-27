// In-memory stand-in for the keychain. Options are recorded, not enforced.
export const store = new Map();
export const options = new Map();
export const AFTER_FIRST_UNLOCK = 'AFTER_FIRST_UNLOCK';
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY';
export const WHEN_UNLOCKED = 'WHEN_UNLOCKED';
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 'WHEN_UNLOCKED_THIS_DEVICE_ONLY';
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = 'WHEN_PASSCODE_SET_THIS_DEVICE_ONLY';
export async function getItemAsync(key) { return store.has(key) ? store.get(key) : null; }
export async function setItemAsync(key, value, opts) { store.set(key, value); options.set(key, opts); }
export async function deleteItemAsync(key) { store.delete(key); options.delete(key); }
/** For tests: empties the keychain. */
export function reset() { store.clear(); options.clear(); }
