import type { Pairing } from './tokenStorage';

export type { Pairing };

const PAIRING_KEY = 'yu_pairing';
const CHAT_SESSION_KEY = 'yu_chat_session';
const PENDING_TASK_KEY = 'yu_pending_task';
const SELECTED_KEY = 'yu_selected_computer';

export async function saveSelectedComputer(id: string | null): Promise<void> {
  if (id) localStorage.setItem(SELECTED_KEY, id);
  else localStorage.removeItem(SELECTED_KEY);
}

export async function getSelectedComputer(): Promise<string | null> {
  return localStorage.getItem(SELECTED_KEY);
}

/** A browser only reaches the computer on its own network, so there is one set of chat keys. */
export function setComputerScope() {}

export async function savePairing(pairing: Pairing): Promise<void> {
  localStorage.setItem(PAIRING_KEY, JSON.stringify(pairing));
}

export async function getPairing(): Promise<Pairing | null> {
  const str = localStorage.getItem(PAIRING_KEY);
  return str ? (JSON.parse(str) as Pairing) : null;
}

export async function removePairing(): Promise<void> {
  localStorage.removeItem(PAIRING_KEY);
  localStorage.removeItem(CHAT_SESSION_KEY);
  localStorage.removeItem(PENDING_TASK_KEY);
}

export async function saveChatSessionId(id: string | null): Promise<void> {
  if (id) localStorage.setItem(CHAT_SESSION_KEY, id);
  else localStorage.removeItem(CHAT_SESSION_KEY);
}

export async function getChatSessionId(): Promise<string | null> {
  return localStorage.getItem(CHAT_SESSION_KEY);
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
  if (task) await localStorage.setItem(PENDING_TASK_KEY, JSON.stringify(task));
  else await localStorage.removeItem(PENDING_TASK_KEY);
}

export async function getPendingTask(): Promise<PendingTask | null> {
  const raw = await localStorage.getItem(PENDING_TASK_KEY);
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
