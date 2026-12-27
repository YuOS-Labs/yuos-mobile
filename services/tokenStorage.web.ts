import type { Pairing } from './tokenStorage';

export type { Pairing };

const PAIRING_KEY = 'yu_pairing';
const CHAT_SESSION_KEY = 'yu_chat_session';
const PENDING_TASK_KEY = 'yu_pending_task';
const SELECTED_KEY = 'yu_selected_computer';

// Only the page that paired can use the code to refresh its token.
let currentPairing: Pairing | null = null;

export async function saveSelectedComputer(id: string | null): Promise<void> {
  if (id) localStorage.setItem(SELECTED_KEY, id);
  else localStorage.removeItem(SELECTED_KEY);
}

export async function getSelectedComputer(): Promise<string | null> {
  return localStorage.getItem(SELECTED_KEY);
}

/** A browser only reaches the computer on its own network, so there is one set of chat keys. */
export function setComputerScope(_cloudComputerId: string | null) {}

export async function removeComputerState(_cloudComputerId: string): Promise<void> {}

export async function savePairing(pairing: Pairing): Promise<void> {
  localStorage.removeItem(PAIRING_KEY);
  currentPairing = pairing;
  const { baseUrl, token, expiresAt } = pairing;
  sessionStorage.setItem(PAIRING_KEY, JSON.stringify({ baseUrl, token, expiresAt }));
}

function parsePairing(raw: string, source: 'legacy' | 'session'): Pairing | null {
  try {
    const stored = JSON.parse(raw);
    const { baseUrl, token, expiresAt } = stored;
    const code = source === 'legacy' ? stored.code : '';
    if (typeof baseUrl !== 'string' || typeof code !== 'string') return null;
    if (token !== null && typeof token !== 'string') return null;
    if (expiresAt !== null && typeof expiresAt !== 'number') return null;
    return { baseUrl, code, token, expiresAt };
  } catch {
    return null;
  }
}

export async function getPairing(): Promise<Pairing | null> {
  if (currentPairing) return currentPairing;

  // Migrate the old record even if its token already needs refreshing.
  const legacy = localStorage.getItem(PAIRING_KEY);
  if (legacy !== null) {
    const pairing = parsePairing(legacy, 'legacy');
    if (pairing) await savePairing(pairing);
    else localStorage.removeItem(PAIRING_KEY);
    return pairing;
  }

  const raw = sessionStorage.getItem(PAIRING_KEY);
  if (raw === null) return null;
  const pairing = parsePairing(raw, 'session');
  if (pairing?.token && pairing.expiresAt !== null && pairing.expiresAt > Date.now()) return pairing;
  sessionStorage.removeItem(PAIRING_KEY);
  return null;
}

export async function removePairing(): Promise<void> {
  currentPairing = null;
  sessionStorage.removeItem(PAIRING_KEY);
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
