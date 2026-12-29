import { savePairing, type Pairing } from './tokenStorage';

const TOKEN_TTL_SECONDS = 60 * 60;
const TOKEN_REFRESH_MARGIN_MS = 60_000;

export function parsePairingAddress(address: string) {
  const value = address.trim();
  const invalid = new Error('Enter the full computer address, including http:// or https://.');
  if (!/^https?:\/\/[^/\\\s]/i.test(value)) throw invalid;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid;
  }
  if (url.username || url.password || /[?#]/.test(value)) throw invalid;
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase());
  return {
    baseUrl: url.href.replace(/\/+$/, ''),
    requiresConfirmation: url.protocol === 'http:' && !loopback,
  };
}

/** Exchange the computer's pairing code for a short-lived access token. */
export async function exchangeToken(baseUrl: string, code: string): Promise<Pairing> {
  const resp = await fetch(`${baseUrl}/api/auth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bootstrap ${code}` },
    body: JSON.stringify({ ttl_seconds: TOKEN_TTL_SECONDS }),
  });
  if (resp.status === 401 || resp.status === 403) throw new Error('Invalid server token');
  if (!resp.ok) throw new Error(`Could not connect to the server (${resp.status}).`);
  const data = await resp.json();
  return { baseUrl, code, token: data.access_token, expiresAt: data.expires_at * 1000 };
}

let pairing: Pairing | null = null;
let refreshPromise: Promise<Pairing> | null = null;

export function setBrowserPairing(next: Pairing | null) {
  pairing = next;
  refreshPromise = null;
}

export function getPairingState() {
  return pairing;
}

export async function getAccess(forceRefresh = false): Promise<{ baseUrl: string; token: string }> {
  if (!pairing) throw new Error('Not connected to a computer');
  const current = pairing;
  if (!forceRefresh && current.token && current.expiresAt && current.expiresAt - TOKEN_REFRESH_MARGIN_MS >= Date.now()) {
    return { baseUrl: current.baseUrl, token: current.token };
  }
  // An old refresh must not restore a disconnected or replaced pairing.
  const pending = refreshPromise ??= exchangeToken(current.baseUrl, current.code).then(async (next) => {
    if (pairing !== current) throw new Error('The computer changed.');
    pairing = next;
    await savePairing(next);
    return next;
  });
  try {
    const refreshed = await pending;
    if (pairing !== refreshed) throw new Error('The computer changed.');
    return { baseUrl: refreshed.baseUrl, token: refreshed.token! };
  } finally {
    if (refreshPromise === pending) refreshPromise = null;
  }
}
