import * as SecureStore from 'expo-secure-store';
import { chatKeySuffix, computerOwner } from '../lib/computerScope';
import { clearDownloads } from './transferCache';
import { clearApprovalKeys } from './approvalKeys';

const PAIRING_KEY = 'yu_pairing';
const CHAT_SESSION_KEY = 'yu_chat_session';
const PENDING_TASK_KEY = 'yu_pending_task';
const SELECTED_KEY = 'yu_selected_computer';

// Native computers use the same suffix on both channels.
let scope = '';

export function setComputerScope(id: string | null) {
  scope = id ? chatKeySuffix(id) : '';
}

/** The stable pc: id. Older versions could also have saved 'lan' or a cloud device id. */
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

// The web implementation keeps its pairing in page memory. Native clients must
// never restore a bootstrap token, including after a failed direct handshake.
export async function savePairing(_pairing: Pairing, _previous?: Pairing | null): Promise<void> {
  throw new Error('Generate a new pairing code on the computer.');
}

export async function getPairing(): Promise<Pairing | null> {
  return null;
}

export async function discardLegacyPairing(): Promise<boolean> {
  const raw = await SecureStore.getItemAsync(PAIRING_KEY);
  if (raw === null) return false;
  let baseUrl: string | undefined;
  try {
    const saved = JSON.parse(raw);
    if (typeof saved?.baseUrl === 'string') baseUrl = saved.baseUrl;
  } catch {
    // Even malformed records must be erased.
  }
  await removePairing(baseUrl);
  return true;
}

export async function removePairing(baseUrl?: string): Promise<void> {
  await SecureStore.deleteItemAsync(PAIRING_KEY);
  if (baseUrl) clearDownloads(`lan:${baseUrl}`);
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
