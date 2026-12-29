import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { getRandomBytes } from 'expo-crypto';
import { computerId, type Binding } from '../lib/computerBindings';
import { removeComputerState } from './tokenStorage';

const notificationGroup = Platform.OS === 'ios' ? Constants.expoConfig?.extra?.keychainGroup : undefined;
// Scope lookups as well as writes. An unscoped iOS lookup can search both groups.
const PRIVATE: SecureStore.SecureStoreOptions = {
  keychainService: Platform.OS === 'ios' ? 'yu.cloud.private' : 'yu.cloud',
  accessGroup: notificationGroup?.slice(0, -'.notifications'.length),
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};
const NOTIFICATION_STORE: SecureStore.SecureStoreOptions = Platform.OS === 'ios' ? {
  keychainService: notificationGroup ? 'yu.cloud' : PRIVATE.keychainService,
  accessGroup: notificationGroup,
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
} : PRIVATE;
const ACCOUNT_KEY = 'account';
const PHONE_KEY = 'phone_key';
const COMPUTERS_KEY = 'computers';

export interface CloudAccount {
  token: string;
  accountId: string;
  email: string;
}

/** Flat fields keep existing clients working. Only Binding is persisted. */
export interface CloudComputer extends Binding {
  pcPublicKey: string;
  online: boolean;
  scanned: boolean;
  keyChanged?: boolean;
  authorized: boolean;
  bindSecret?: string;
}

export function asComputer(binding: Binding): CloudComputer {
  const { cloud, direct } = binding;
  return {
    ...binding,
    pcPublicKey: binding.pc_public_key,
    online: cloud?.online ?? false,
    scanned: !!direct || cloud?.scanned === true,
    authorized: !!direct || cloud?.authorized === true,
    keyChanged: cloud?.keyChanged,
    bindSecret: cloud?.bindSecret,
  };
}

export const b64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// Pairing and push registration can both ask for the first key on startup.
let loadingKey: Promise<Uint8Array> | undefined;
export function getPhoneKey(): Promise<Uint8Array> {
  loadingKey ??= (async () => {
    const stored = await SecureStore.getItemAsync(PHONE_KEY, NOTIFICATION_STORE);
    if (stored) return unb64(stored);
    const key = getRandomBytes(32);
    await SecureStore.setItemAsync(PHONE_KEY, b64(key), NOTIFICATION_STORE);
    return key;
  })().finally(() => { loadingKey = undefined; });
  return loadingKey;
}

// Account transitions, list edits and handshake results share one write queue.
// Network operations must stay outside the queue so direct use works offline.
let writes = Promise.resolve();
export function inRegistry<T>(operation: () => Promise<T>): Promise<T> {
  const result = writes.then(operation);
  writes = result.then(() => {}, () => {});
  return result;
}

export async function readAccount(): Promise<CloudAccount | null> {
  const raw = await SecureStore.getItemAsync(ACCOUNT_KEY, PRIVATE);
  return raw ? JSON.parse(raw) : null;
}

export function writeAccount(account: CloudAccount | null) {
  return account
    ? SecureStore.setItemAsync(ACCOUNT_KEY, JSON.stringify(account), PRIVATE)
    : SecureStore.deleteItemAsync(ACCOUNT_KEY, PRIVATE);
}

// Older versions also stored unclaimed server rows. Only an explicit scan or
// evidence of a scan from before the flag existed can pin an old key.
function fromLegacy(row: CloudComputer): Binding | null {
  if (!(row.scanned ?? (row.authorized === true || !!row.bindSecret)) || !row.pcPublicKey) return null;
  return {
    id: computerId(row.pcPublicKey),
    name: row.name,
    pc_public_key: row.pcPublicKey,
    direct: null,
    cloud: {
      device_id: row.id,
      superseded: [],
      scanned: true,
      online: row.online,
      keyChanged: row.keyChanged,
      authorized: !row.keyChanged && row.authorized === true,
      bindSecret: row.keyChanged ? undefined : row.bindSecret,
    },
  };
}

// Failure to persist a key change must never restore the previous trust.
const refused = new Set<string>();

export async function readBindings(): Promise<Binding[]> {
  const raw = await SecureStore.getItemAsync(COMPUTERS_KEY, PRIVATE);
  const rows: CloudComputer[] = raw ? JSON.parse(raw) : [];
  const bindings = new Map<string, Binding>();
  for (const row of rows) {
    const binding = row.pc_public_key ? row : fromLegacy(row);
    if (!binding || (!binding.direct && !binding.cloud)) continue;
    if (binding.id !== computerId(binding.pc_public_key)) throw new Error('Invalid saved computer.');
    if (binding.cloud && refused.has(binding.id)) {
      binding.cloud.keyChanged = true;
      binding.cloud.authorized = false;
      delete binding.cloud.bindSecret;
    }
    bindings.set(binding.id, binding);
  }
  return [...bindings.values()];
}

export function getComputers(): Promise<CloudComputer[]> {
  return inRegistry(async () => (await readBindings()).map(asComputer));
}

export function getAccount() {
  return inRegistry(readAccount);
}

// The extension identifies the sender by key and returns the stable id on tap.
const senders = (computers: Binding[]) => computers
  .filter(({ cloud }) => cloud?.scanned === true && cloud.authorized === true && !cloud.keyChanged)
  .map(({ id, name, pc_public_key }) => ({ id, name, pc_public_key }));

async function updateSenders(computers: Binding[]) {
  if (!notificationGroup) return;
  const expected = JSON.stringify(senders(computers));
  const stored = await SecureStore.getItemAsync(COMPUTERS_KEY, NOTIFICATION_STORE);
  if ((stored ?? '[]') !== expected) await SecureStore.setItemAsync(COMPUTERS_KEY, expected, NOTIFICATION_STORE);
}

export async function repairSenderList() {
  if (!notificationGroup) return;
  await inRegistry(async () => updateSenders(await readBindings())).catch(() => {});
}

/** Called inside inRegistry. Revoke before changing private state, grant only after saving it. */
export async function writeBindings(previous: Binding[], next: Binding[]) {
  for (const b of next) if (b.cloud?.keyChanged) refused.add(b.id);
  if (notificationGroup) {
    const trusted = new Set(senders(next).map((s) => s.id));
    const kept = senders(previous).filter((s) => trusted.has(s.id));
    if (kept.length !== senders(previous).length) {
      await SecureStore.setItemAsync(COMPUTERS_KEY, JSON.stringify(kept), NOTIFICATION_STORE)
        .catch(() => SecureStore.deleteItemAsync(COMPUTERS_KEY, NOTIFICATION_STORE));
    }
  }
  await SecureStore.setItemAsync(COMPUTERS_KEY, JSON.stringify(next), PRIVATE);
  refused.clear();
  // A grant can be retried on the next connection. The private write already succeeded.
  await updateSenders(next).catch(() => {});
  for (const { id } of previous) {
    if (!next.some((b) => b.id === id)) await removeComputerState(id);
  }
}
