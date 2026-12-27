import type { Pairing } from './tokenStorage';

export type { Pairing };

const PAIRING_KEY = 'yu_pairing';
const CHAT_COMPUTER_KEY = 'yu_chat_computer';
const CHAT_SESSION_KEY = 'yu_chat_session';
const PENDING_TASK_KEY = 'yu_pending_task';
const SELECTED_KEY = 'yu_selected_computer';

// Reloading the page ends the pairing, including access to the token.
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

function takeLegacyPairing(): Pairing | null {
  const raw = localStorage.getItem(PAIRING_KEY);
  if (raw === null) return null;
  localStorage.removeItem(PAIRING_KEY);

  try {
    const { baseUrl, code, token, expiresAt } = JSON.parse(raw);
    if (typeof baseUrl !== 'string' || typeof code !== 'string') return null;
    if (token !== null && typeof token !== 'string') return null;
    if (expiresAt !== null && typeof expiresAt !== 'number') return null;
    new URL(baseUrl);
    return { baseUrl, code, token, expiresAt };
  } catch {
    return null;
  }
}

function rememberPairing(pairing: Pairing, legacyBaseUrl?: string) {
  // Before chat had its own address, it belonged to the stored pairing.
  const chatComputer = localStorage.getItem(CHAT_COMPUTER_KEY) ?? legacyBaseUrl;
  if (chatComputer !== pairing.baseUrl) {
    localStorage.removeItem(CHAT_SESSION_KEY);
    localStorage.removeItem(PENDING_TASK_KEY);
  }
  localStorage.setItem(CHAT_COMPUTER_KEY, pairing.baseUrl);
  currentPairing = pairing;
}

export async function savePairing(pairing: Pairing): Promise<void> {
  rememberPairing(pairing, takeLegacyPairing()?.baseUrl);
}

export async function getPairing(): Promise<Pairing | null> {
  if (currentPairing) return currentPairing;

  const legacy = takeLegacyPairing();
  if (legacy) rememberPairing(legacy, legacy.baseUrl);
  return legacy;
}

export async function removePairing(): Promise<void> {
  currentPairing = null;
  localStorage.removeItem(PAIRING_KEY);
  localStorage.removeItem(CHAT_COMPUTER_KEY);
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
