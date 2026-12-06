import * as SecureStore from 'expo-secure-store';

const PAIRING_KEY = 'yu_pairing';
const CHAT_SESSION_KEY = 'yu_chat_session';
const PENDING_TASK_KEY = 'yu_pending_task';

export interface Pairing {
  baseUrl: string;
  code: string;
  token: string | null;
  expiresAt: number | null;
}

export async function savePairing(pairing: Pairing): Promise<void> {
  await SecureStore.setItemAsync(PAIRING_KEY, JSON.stringify(pairing));
}

export async function getPairing(): Promise<Pairing | null> {
  const str = await SecureStore.getItemAsync(PAIRING_KEY);
  return str ? (JSON.parse(str) as Pairing) : null;
}

export async function removePairing(): Promise<void> {
  await SecureStore.deleteItemAsync(PAIRING_KEY);
  await SecureStore.deleteItemAsync(CHAT_SESSION_KEY);
  await SecureStore.deleteItemAsync(PENDING_TASK_KEY);
}

export async function saveChatSessionId(id: string | null): Promise<void> {
  if (id) await SecureStore.setItemAsync(CHAT_SESSION_KEY, id);
  else await SecureStore.deleteItemAsync(CHAT_SESSION_KEY);
}

export async function getChatSessionId(): Promise<string | null> {
  return SecureStore.getItemAsync(CHAT_SESSION_KEY);
}

/** The agent task the phone is still following; it survives app restarts. */
/** The phone's record of the one hand-off it is following on the computer. */
export interface PendingTask {
  taskId: string;
  prompt: string;
  sessionId: string | null;
  /** Last task event sequence the phone has shown. */
  cursor: number;
}

export async function savePendingTask(task: PendingTask | null): Promise<void> {
  if (task) await SecureStore.setItemAsync(PENDING_TASK_KEY, JSON.stringify(task));
  else await SecureStore.deleteItemAsync(PENDING_TASK_KEY);
}

export async function getPendingTask(): Promise<PendingTask | null> {
  const raw = await SecureStore.getItemAsync(PENDING_TASK_KEY);
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
