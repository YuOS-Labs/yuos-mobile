// In-memory stand-in for the keychain. As on a phone, an item is found only
// under the `keychainService` it was written with. The other options are
// recorded, not enforced.
const items = new Map();   // `${service}\n${key}` -> { service, key, value, options }
const slot = (key, options) => `${options?.keychainService ?? ''}\n${key}`;

export const AFTER_FIRST_UNLOCK = 'AFTER_FIRST_UNLOCK';
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY';
export const WHEN_UNLOCKED = 'WHEN_UNLOCKED';
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 'WHEN_UNLOCKED_THIS_DEVICE_ONLY';
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = 'WHEN_PASSCODE_SET_THIS_DEVICE_ONLY';

/** A real keychain takes a moment to answer. A test sets `ms` to make reads, writes and deletions overlap. */
export const latency = { ms: 0 };
const moment = () => (latency.ms ? new Promise((resolve) => setTimeout(resolve, latency.ms)) : undefined);

export async function getItemAsync(key, options) {
  await moment();
  if (failing.reads > 0) {
    failing.reads -= 1;
    throw new Error('the keychain refused the read');
  }
  return items.get(slot(key, options))?.value ?? null;
}
/**
 * A test sets `writes` (or `deletes`) to make that many of the next writes (or deletions) fail, as a
 * keychain that is locked or full does. An item whose key is in `keys` can be neither written nor
 * deleted, whatever the counts say. `reads` does the same for reads; `Infinity` makes all of them
 * fail until it is set back to 0.
 */
export const failing = { reads: 0, writes: 0, deletes: 0, keys: new Set() };

/** Keeps the next write of `key` back, as a slow keychain does, until `release()`. */
let held = null;
export function holdWrite(key) {
  let open;
  const hold = { key, reached: false, passed: new Promise((resolve) => { open = resolve; }) };
  held = hold;
  return { get reached() { return hold.reached; }, release: open };
}

export async function setItemAsync(key, value, options) {
  if (typeof value !== 'string') throw new Error('SecureStore values must be strings');
  await moment();
  if (held?.key === key) {
    const hold = held;
    held = null;
    hold.reached = true;
    await hold.passed;
  }
  if (failing.keys.has(key)) throw new Error('the keychain refused the write');
  if (failing.writes > 0) {
    failing.writes -= 1;
    throw new Error('the keychain refused the write');
  }
  items.set(slot(key, options), { service: options?.keychainService ?? '', key, value, options });
}
export async function deleteItemAsync(key, options) {
  await moment();
  if (failing.keys.has(key)) throw new Error('the keychain refused the deletion');
  if (failing.deletes > 0) {
    failing.deletes -= 1;
    throw new Error('the keychain refused the deletion');
  }
  items.delete(slot(key, options));
}

// For tests.
/** Empties the keychain. */
export function reset() { items.clear(); failing.reads = 0; failing.writes = 0; failing.deletes = 0; failing.keys.clear(); held = null; }
/** Every item: { service, key, value, options }. */
export const all = () => [...items.values()];
/** The item stored under `key` in any service, or undefined. */
export const find = (key) => all().find((item) => item.key === key);
/** Everything in the keychain as one string, to search for a value that must not be there. */
export const dump = () => all().map((item) => `${item.service} ${item.key} ${item.value}`).join('\n');
