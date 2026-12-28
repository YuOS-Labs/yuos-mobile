import * as SecureStore from 'expo-secure-store';
import type { UnlockMethod } from '../modules/approval-key';

const KEYS = 'approval_keys';

export interface PhoneKey {
  id: string;
  tag: string;
  method: UnlockMethod;
  /** Older records have no owner and can only be matched by phone id. */
  owner?: string;
}

export async function loadKeys(): Promise<PhoneKey[]> {
  return JSON.parse((await SecureStore.getItemAsync(KEYS)) ?? '[]');
}

export async function saveKey(key: PhoneKey & { owner: string }) {
  await SecureStore.setItemAsync(KEYS, JSON.stringify([...(await loadKeys()), key]));
}

async function removeKeys(matches: (key: PhoneKey) => boolean) {
  const keys = await loadKeys();
  const removed = keys.filter(matches);
  if (!removed.length) return;

  const { default: approvalKey } = await import('../modules/approval-key');
  for (const key of removed) await approvalKey?.deleteKey(key.tag);
  await SecureStore.setItemAsync(KEYS, JSON.stringify(keys.filter((key) => !matches(key))));
}

export function forgetKey(key: PhoneKey) {
  return removeKeys((stored) => stored.tag === key.tag);
}

export function clearApprovalKeys(owner: string) {
  return removeKeys((key) => key.owner === owner);
}
