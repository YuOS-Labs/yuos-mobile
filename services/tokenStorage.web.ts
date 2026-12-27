import type { Pairing } from './tokenStorage';

export type { Pairing };

const PAIRING_KEY = 'yu_pairing';
const CHAT_SESSION_KEY = 'yu_chat_session';
const PENDING_TASK_KEY = 'yu_pending_task';
const CHAT_KEYS = [CHAT_SESSION_KEY, PENDING_TASK_KEY];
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

/** Browser chat follows the LAN pairing, independent of the cloud computer. */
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

function chatKey(key: string, pairing: Pairing): string {
  return `${key}.${pairing.baseUrl}`;
}

function migrateLegacyState(): Pairing | null {
  // Read both values before removing the pairing makes them look orphaned to other tabs.
  const chat = CHAT_KEYS.map((key) => ({ key, value: localStorage.getItem(key) }));
  const legacy = takeLegacyPairing();
  for (const { key, value } of chat) {
    if (value === null) continue;
    localStorage.removeItem(key);
    if (!legacy) continue;

    const destination = chatKey(key, legacy);
    if (localStorage.getItem(destination) !== null) continue;
    try {
      localStorage.setItem(destination, value);
    } catch {
      // A full store can cost us the old chat, but not the pairing.
    }
  }
  return legacy;
}

export async function savePairing(pairing: Pairing): Promise<void> {
  migrateLegacyState();
  currentPairing = pairing;
}

export async function getPairing(): Promise<Pairing | null> {
  currentPairing ??= migrateLegacyState();
  return currentPairing;
}

export async function removePairing(): Promise<void> {
  const legacy = takeLegacyPairing();
  const pairing = currentPairing ?? legacy;
  currentPairing = null;
  for (const key of CHAT_KEYS) {
    localStorage.removeItem(key);
    if (pairing) localStorage.removeItem(chatKey(key, pairing));
  }
}

export async function saveChatSessionId(id: string | null): Promise<void> {
  if (!currentPairing) return;
  const key = chatKey(CHAT_SESSION_KEY, currentPairing);
  if (id) localStorage.setItem(key, id);
  else localStorage.removeItem(key);
}

export async function getChatSessionId(): Promise<string | null> {
  if (!currentPairing) return null;
  return localStorage.getItem(chatKey(CHAT_SESSION_KEY, currentPairing));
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
  if (!currentPairing) return;
  const key = chatKey(PENDING_TASK_KEY, currentPairing);
  if (task) localStorage.setItem(key, JSON.stringify(task));
  else localStorage.removeItem(key);
}

export async function getPendingTask(): Promise<PendingTask | null> {
  if (!currentPairing) return null;
  const raw = localStorage.getItem(chatKey(PENDING_TASK_KEY, currentPairing));
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
