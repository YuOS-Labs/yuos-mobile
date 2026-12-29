import type { Pairing } from './tokenStorage';

export type { Pairing };

const PAIRING_KEY = 'yu_pairing';
const CHAT_SESSION_KEY = 'yu_chat_session';
const PENDING_TASK_KEY = 'yu_pending_task';
const CHAT_KEYS = [CHAT_SESSION_KEY, PENDING_TASK_KEY];
const SELECTED_KEY = 'yu_selected_computer';

// Reloading the page ends the pairing, including access to the token.
let currentPairing: Pairing | null = null;

// Keep the last known value if access is revoked. Only failed writes override other tabs.
const pageValues = new Map<string, { value: string | null; unsaved: boolean }>();

function rememberStoredValue(key: string, value: string | null) {
  if (value === null) pageValues.delete(key);
  else pageValues.set(key, { value, unsaved: false });
}

function readValue(key: string): string | null {
  const cached = pageValues.get(key);
  if (cached?.unsaved) return cached.value;
  try {
    const value = localStorage.getItem(key);
    rememberStoredValue(key, value);
    return value;
  } catch {
    return cached?.value ?? null;
  }
}

function saveValue(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    rememberStoredValue(key, value);
  } catch {
    // A failed deletion must also hide the previous value on this page.
    pageValues.set(key, { value, unsaved: true });
  }
}

export async function saveSelectedComputer(id: string | null): Promise<void> {
  saveValue(SELECTED_KEY, id || null);
}

export async function getSelectedComputer(): Promise<string | null> {
  return readValue(SELECTED_KEY);
}

/** Browser chat follows the LAN pairing, independent of the cloud computer. */
export function setComputerScope(_cloudComputerId: string | null) {}

export async function removeComputerState(_cloudComputerId: string): Promise<void> {}

function parseLegacyPairing(raw: string): Pairing | null {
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

function takeLegacyState() {
  try {
    // Read both values before removing the pairing makes them look orphaned to other tabs.
    const chat = CHAT_KEYS.map((key) => ({ key, value: localStorage.getItem(key) }));
    const raw = localStorage.getItem(PAIRING_KEY);
    if (raw !== null) localStorage.removeItem(PAIRING_KEY);
    for (const { key, value } of chat) {
      if (value !== null) localStorage.removeItem(key);
    }
    if (raw === null) return null;
    const pairing = parseLegacyPairing(raw);
    return pairing && { pairing, chat };
  } catch {
    // Site data may be blocked even before the page opens.
    return null;
  }
}

function migrateLegacyState(): Pairing | null {
  const legacy = takeLegacyState();
  if (!legacy) return null;
  const { pairing, chat } = legacy;
  // Keep the newer chat together, including deletions that only this page knows about.
  for (const key of CHAT_KEYS) {
    const destination = chatKey(key, pairing);
    if (pageValues.get(destination)?.unsaved || readValue(destination) !== null) return pairing;
  }
  for (const { key, value } of chat) {
    if (value === null) continue;
    const destination = chatKey(key, pairing);
    try {
      localStorage.setItem(destination, value);
      rememberStoredValue(destination, value);
    } catch {
      // Discard legacy chat that cannot be moved, even on this page.
      break;
    }
  }
  return pairing;
}

export async function savePairing(pairing: Pairing): Promise<void> {
  migrateLegacyState();
  currentPairing = pairing;
}

export async function getPairing(): Promise<Pairing | null> {
  // Only migrate chat. A new page must never sign in with a token from localStorage.
  migrateLegacyState();
  return currentPairing;
}

export async function removePairing(): Promise<void> {
  const active = currentPairing;
  currentPairing = null;
  const legacy = takeLegacyState();
  const pairing = active ?? legacy?.pairing;
  if (!pairing) return;
  for (const key of CHAT_KEYS) saveValue(chatKey(key, pairing), null);
}

export async function saveChatSessionId(id: string | null): Promise<void> {
  if (!currentPairing) return;
  saveValue(chatKey(CHAT_SESSION_KEY, currentPairing), id || null);
}

export async function getChatSessionId(): Promise<string | null> {
  if (!currentPairing) return null;
  return readValue(chatKey(CHAT_SESSION_KEY, currentPairing));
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
  saveValue(chatKey(PENDING_TASK_KEY, currentPairing), task ? JSON.stringify(task) : null);
}

export async function getPendingTask(): Promise<PendingTask | null> {
  if (!currentPairing) return null;
  const raw = readValue(chatKey(PENDING_TASK_KEY, currentPairing));
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
