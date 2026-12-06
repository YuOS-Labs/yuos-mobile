import * as SecureStore from 'expo-secure-store';

const PAIRING_KEY = 'yu_pairing';
const CHAT_SESSION_KEY = 'yu_chat_session';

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
}

export async function saveChatSessionId(id: string | null): Promise<void> {
  if (id) await SecureStore.setItemAsync(CHAT_SESSION_KEY, id);
  else await SecureStore.deleteItemAsync(CHAT_SESSION_KEY);
}

export async function getChatSessionId(): Promise<string | null> {
  return SecureStore.getItemAsync(CHAT_SESSION_KEY);
}
