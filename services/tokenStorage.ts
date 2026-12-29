import * as SecureStore from 'expo-secure-store';
import { chatKeySuffix, computerOwner } from '../lib/computerScope';
import { clearDownloads } from './transferCache';
import { clearApprovalKeys } from './approvalKeys';

const PAIRING_KEY = 'yu_pairing';
const CHAT_SESSION_KEY = 'yu_chat_session';
const PENDING_TASK_KEY = 'yu_pending_task';
const SELECTED_KEY = 'yu_selected_computer';

// The legacy LAN pairing keeps the original, unsuffixed keys.
let scope = '';

export function setComputerScope(id: string | null) {
  scope = id ? chatKeySuffix(id) : '';
}

/** `'lan'` or the full id of the selected computer. */
export async function saveSelectedComputer(id: string | null): Promise<void> {
  if (id) await SecureStore.setItemAsync(SELECTED_KEY, id);
  else await SecureStore.deleteItemAsync(SELECTED_KEY);
}

export async function getSelectedComputer(): Promise<string | null> {
  return SecureStore.getItemAsync(SELECTED_KEY);
}

export async function removeComputerState(id: string): Promise<void> {
  const owner = computerOwner(id);
  const suffix = chatKeySuffix(id);
  clearDownloads(owner);
  await SecureStore.deleteItemAsync(CHAT_SESSION_KEY + suffix);
  await SecureStore.deleteItemAsync(PENDING_TASK_KEY + suffix);
  await clearApprovalKeys(owner);
}

export interface Pairing {
  baseUrl: string;
  code: string;
  token: string | null;
  expiresAt: number | null;
}

async function clearLanChat(): Promise<void> {
  await SecureStore.deleteItemAsync(CHAT_SESSION_KEY);
  await SecureStore.deleteItemAsync(PENDING_TASK_KEY);
}

export async function savePairing(pairing: Pairing, previous?: Pairing | null): Promise<void> {
  await SecureStore.setItemAsync(PAIRING_KEY, JSON.stringify(pairing));
  // Only an explicit replacement owns the LAN chat keys. Token refreshes do not.
  if (previous && previous.baseUrl !== pairing.baseUrl) {
    try {
      clearDownloads(`lan:${previous.baseUrl}`);
      await clearLanChat();
      await clearApprovalKeys(`lan:${previous.baseUrl}`);
    } catch (err) {
      await SecureStore.setItemAsync(PAIRING_KEY, JSON.stringify(previous));
      throw err;
    }
  }
}

export async function getPairing(): Promise<Pairing | null> {
  const str = await SecureStore.getItemAsync(PAIRING_KEY);
  return str ? (JSON.parse(str) as Pairing) : null;
}

export async function removePairing(baseUrl?: string): Promise<void> {
  if (baseUrl) clearDownloads(`lan:${baseUrl}`);
  await SecureStore.deleteItemAsync(PAIRING_KEY);
  await clearLanChat();
  if (baseUrl) await clearApprovalKeys(`lan:${baseUrl}`);
}

export async function saveChatSessionId(id: string | null): Promise<void> {
  if (id) await SecureStore.setItemAsync(CHAT_SESSION_KEY + scope, id);
  else await SecureStore.deleteItemAsync(CHAT_SESSION_KEY + scope);
}

export async function getChatSessionId(): Promise<string | null> {
  return SecureStore.getItemAsync(CHAT_SESSION_KEY + scope);
}

/** The phone's record of the one hand-off it is following on the computer. */
export interface PendingTask {
  taskId: string;
  prompt: string;
  sessionId: string | null;
  /** Last task event sequence the phone has shown. */
  cursor: number;
}

export async function savePendingTask(task: PendingTask | null): Promise<void> {
  if (task) await SecureStore.setItemAsync(PENDING_TASK_KEY + scope, JSON.stringify(task));
  else await SecureStore.deleteItemAsync(PENDING_TASK_KEY + scope);
}

export async function getPendingTask(): Promise<PendingTask | null> {
  const raw = await SecureStore.getItemAsync(PENDING_TASK_KEY + scope);
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
