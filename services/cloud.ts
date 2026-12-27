/**
 * Yu account, bound computers and the encrypted relay to them.
 * The server only sees account/device metadata; requests are end-to-end encrypted.
 */
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import * as Application from 'expo-application';
import { getRandomBytes } from 'expo-crypto';
import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { publicKey } from './relay/noise';
import { RelayConnection, RelayError, type RelayRequest } from './relay/transport';

const extra = Constants.expoConfig?.extra ?? {};
export const CLOUD_SERVER: string | null =
  typeof extra.cloudServer === 'string' && extra.cloudServer.length > 0 ? extra.cloudServer : null;

// Shared with the Notification Service Extension, which decrypts pushes while the phone is locked.
const SHARED: SecureStore.SecureStoreOptions = {
  keychainService: 'yu.cloud',
  accessGroup: Platform.OS === 'ios' ? extra.keychainGroup : undefined,
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};
const ACCOUNT_KEY = 'account';
const PHONE_KEY = 'phone_key';
const COMPUTERS_KEY = 'computers';

export interface CloudAccount {
  token: string;
  accountId: string;
  email: string;
}

export interface CloudComputer {
  id: string;
  name: string;
  pcPublicKey: string;
  online: boolean;
  /** The phone learned this key from a scanned code. */
  scanned?: boolean;
  /** The server listed a different key from the scanned one. */
  keyChanged?: boolean;
  /** This phone completed the encrypted handshake with the computer. */
  authorized: boolean;
  /** One-time secret from the scanned QR, kept until the first handshake. */
  bindSecret?: string;
}

const b64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export class CloudError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  if (!CLOUD_SERVER) {
    throw new CloudError(503, 'Cloud access is not configured in this build. Set YUOS_CLOUD_SERVER and rebuild.');
  }
  const resp = await fetch(`${CLOUD_SERVER}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await resp.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!resp.ok) throw new CloudError(resp.status, data?.error ?? `Request failed (${resp.status})`);
  return data as T;
}

// ── Local state ──────────────────────────────────────────────────────────

export async function getAccount(): Promise<CloudAccount | null> {
  const raw = await SecureStore.getItemAsync(ACCOUNT_KEY, SHARED);
  return raw ? JSON.parse(raw) : null;
}

export async function getComputers(): Promise<CloudComputer[]> {
  const raw = await SecureStore.getItemAsync(COMPUTERS_KEY, SHARED);
  const computers: CloudComputer[] = raw ? JSON.parse(raw) : [];
  // Capture legacy scan evidence before a handshake can clear it.
  for (const c of computers) {
    if (c.scanned === undefined) c.scanned = c.authorized === true || !!c.bindSecret;
  }
  return computers;
}

// Serialize list edits so a handshake cannot overwrite a concurrent key change.
let computerWrites = Promise.resolve();
function editComputers(change: (current: CloudComputer[]) => CloudComputer[]) {
  const result = computerWrites.then(async () => {
    const computers = change(await getComputers());
    await SecureStore.setItemAsync(COMPUTERS_KEY, JSON.stringify(computers), SHARED);
    return computers;
  });
  computerWrites = result.then(() => {}, () => {});
  return result;
}

function updateAuthorization(computer: CloudComputer, authorized: boolean) {
  return editComputers((computers) => computers.map((c) => {
    if (c.id !== computer.id || !c.scanned || c.keyChanged) return c;
    if (c.pcPublicKey !== computer.pcPublicKey || c.bindSecret !== computer.bindSecret) return c;
    return { ...c, authorized, bindSecret: undefined };
  }));
}

/** The phone's static X25519 key; it identifies this phone to every computer. */
export async function getPhoneKey(): Promise<Uint8Array> {
  const stored = await SecureStore.getItemAsync(PHONE_KEY, SHARED);
  if (stored) return unb64(stored);
  const key = getRandomBytes(32);
  await SecureStore.setItemAsync(PHONE_KEY, b64(key), SHARED);
  return key;
}

export async function getPhonePublicKey(): Promise<string> {
  return b64(publicKey(await getPhoneKey()));
}

// ── Account ──────────────────────────────────────────────────────────────

export async function signIn(email: string, password: string): Promise<CloudAccount> {
  const data = await call<{ token: string; account_id: string; email: string }>(
    'POST',
    '/v1/sessions',
    { email: email.trim(), password },
  );
  const account = { token: data.token, accountId: data.account_id, email: data.email };
  await SecureStore.setItemAsync(ACCOUNT_KEY, JSON.stringify(account), SHARED);
  return account;
}

export async function beginSignUp(email: string, password: string): Promise<void> {
  await call('POST', '/v1/accounts', { email: email.trim(), password });
}

export async function resendVerification(email: string): Promise<void> {
  await call('POST', '/v1/accounts/resend-verification', { email: email.trim() });
}

export async function verifyEmail(email: string, code: string): Promise<CloudAccount> {
  const data = await call<{ token: string; account_id: string; email: string }>(
    'POST',
    '/v1/accounts/verify-email',
    { email: email.trim(), code },
  );
  const account = { token: data.token, accountId: data.account_id, email: data.email };
  await SecureStore.setItemAsync(ACCOUNT_KEY, JSON.stringify(account), SHARED);
  return account;
}

export async function requestPasswordReset(email: string): Promise<void> {
  await call('POST', '/v1/accounts/password-reset', { email: email.trim() });
}

export async function resetPassword(email: string, code: string, password: string): Promise<void> {
  await call('POST', '/v1/accounts/password-reset/confirm', { email: email.trim(), code, password });
}

/** Lets this account's computers push to this phone; the payload is sealed to the phone key. */
export async function registerPush(account: CloudAccount) {
  if (Platform.OS !== 'ios') return;
  const { granted } = await Notifications.requestPermissionsAsync();
  if (!granted) return;
  const { data: token } = await Notifications.getDevicePushTokenAsync();
  const environment = await Application.getIosPushNotificationServiceEnvironmentAsync();
  await call(
    'PUT',
    '/v1/phones/me',
    {
      public_key: await getPhonePublicKey(),
      apns_token: token,
      apns_environment: environment === 'development' ? 'sandbox' : 'production',
    },
    account.token,
  );
}

async function clearAccount() {
  closeRelay();
  await SecureStore.deleteItemAsync(ACCOUNT_KEY, SHARED);
  await SecureStore.deleteItemAsync(COMPUTERS_KEY, SHARED);
}

export async function signOut(account: CloudAccount) {
  await call('DELETE', '/v1/phones/me', { public_key: await getPhonePublicKey() }, account.token).catch(() => {});
  await call('DELETE', '/v1/sessions/current', undefined, account.token).catch(() => {});
  await clearAccount();
}

export async function deleteAccount(account: CloudAccount) {
  await call('DELETE', '/v1/accounts/me', undefined, account.token);
  await clearAccount();
}

// ── Computers ────────────────────────────────────────────────────────────

interface ServerDevice {
  id: string;
  name: string;
  pc_public_key: string;
  online: boolean;
}

/** Server list merged with what this phone knows about each computer. */
export async function refreshComputers(account: CloudAccount): Promise<CloudComputer[]> {
  const { devices } = await call<{ devices: ServerDevice[] }>('GET', '/v1/devices', undefined, account.token);
  const computers = await editComputers((current) => {
    const known = new Map(current.map((c) => [c.id, c]));
    return devices.map((d): CloudComputer => {
      const local = known.get(d.id);
      const info = { id: d.id, name: d.name, online: d.online };
      if (local?.scanned !== true) {
        return { ...info, scanned: false, pcPublicKey: '', authorized: false };
      }
      // The server can report a mismatch but only a new scan can replace the key.
      const pinned = { ...info, scanned: true, pcPublicKey: local.pcPublicKey };
      if (local.pcPublicKey !== d.pc_public_key) {
        return { ...pinned, keyChanged: true, authorized: false };
      }
      return { ...pinned, authorized: local.authorized, bindSecret: local.bindSecret };
    });
  });
  const trusted = new Set(computers.filter((c) => c.scanned && !c.keyChanged).map((c) => c.id));
  if (connection && !trusted.has(connection.deviceId)) closeRelay(connection.deviceId);
  if (lan && !trusted.has(lan.deviceId)) closeRelay(lan.deviceId);
  return computers;
}

/** Claims a computer from its `yuos://bind?p=&k=&t=` QR code. */
export async function claimComputer(account: CloudAccount, uri: string): Promise<CloudComputer> {
  const query = uri.startsWith('yuos://bind?') ? new URLSearchParams(uri.split('?')[1]) : null;
  const pairingId = query?.get('p');
  const pcPublicKey = query?.get('k');
  const secret = query?.get('t');
  if (!pairingId || !pcPublicKey || !secret) throw new Error('This is not a Yu computer code.');
  const encoder = new TextEncoder();
  const message = encoder.encode(`yuos pairing claim v1\0${pairingId}${account.accountId}`);
  const proof = hmac(sha256, sha256(unb64(secret)), message);
  const device = await call<ServerDevice>('POST', `/v1/pairings/${pairingId}/claim`, { proof: b64(proof) }, account.token);
  if (device.pc_public_key !== pcPublicKey) throw new Error('The computer key does not match the code.');
  const computer: CloudComputer = {
    id: device.id,
    name: device.name,
    pcPublicKey,
    online: device.online,
    scanned: true,
    authorized: false,
    bindSecret: secret,
  };
  await editComputers((current) => [...current.filter((c) => c.id !== device.id), computer]);
  closeRelay(device.id);
  return computer;
}

export async function removeComputer(account: CloudAccount, id: string) {
  closeRelay(id);
  await call('DELETE', `/v1/devices/${encodeURIComponent(id)}`, undefined, account.token);
  await editComputers((current) => current.filter((c) => c.id !== id));
}

// ── Relay ────────────────────────────────────────────────────────────────

interface RelayAttempt {
  cancelled: boolean;
  socket?: RelayConnection;
}
let connection: { deviceId: string; relay: Promise<RelayConnection>; attempt: RelayAttempt } | null = null;
/** A direct connection on the local network, preferred while it is open. */
let lan: { deviceId: string; relay: RelayConnection } | null = null;
let lanCheckedAt = 0;

export function closeRelay(deviceId?: string) {
  if (connection && (deviceId === undefined || connection.deviceId === deviceId)) {
    // Stop pending handshakes and offline retries as well as established sessions.
    connection.attempt.cancelled = true;
    connection.attempt.socket?.close();
    connection = null;
  }
  if (lan && (deviceId === undefined || lan.deviceId === deviceId)) {
    lan.relay.close();
    lan = null;
  }
}

async function openRelay(deviceId: string, attempt: RelayAttempt): Promise<RelayConnection> {
  const account = await getAccount();
  const computer = (await getComputers()).find((c) => c.id === deviceId);
  if (!account || !computer) throw new RelayError('phone_authorization_required');
  if (computer.scanned !== true) throw new RelayError('phone_authorization_required');
  if (computer.keyChanged) throw new RelayError('computer_key_changed');
  if (!CLOUD_SERVER) throw new RelayError('cloud_server_not_configured');
  const phoneKey = await getPhoneKey();
  // Right after a QR claim the computer starts its connector; give it a moment to come online.
  const deadline = Date.now() + (computer.bindSecret ? 30_000 : 0);
  for (;;) {
    if (attempt.cancelled) throw new RelayError('network');
    const relay = new RelayConnection({
      url: `${CLOUD_SERVER.replace(/^http/, 'ws')}/v1/relay/connect?device=${encodeURIComponent(deviceId)}`,
      headers: { Authorization: `Bearer ${account.token}` },
      pcPublicKey: unb64(computer.pcPublicKey),
      phoneKey,
      ephemeralKey: getRandomBytes(32),
      bindSecret: computer.bindSecret,
    });
    attempt.socket = relay;
    try {
      await relay.ready;
      if (!computer.authorized || computer.bindSecret) {
        await updateAuthorization(computer, true);
      }
      if (attempt.cancelled) throw new RelayError('network');
      lanCheckedAt = 0;
      return relay;
    } catch (err) {
      if (err instanceof RelayError && err.code === 'phone_authorization_required') {
        await updateAuthorization(computer, false);
      }
      if (!(err instanceof RelayError) || err.code !== 'device_offline' || Date.now() > deadline) throw err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

/** Opens a direct connection when the phone is on the computer's network. */
async function connectLan(deviceId: string, addresses: string[]) {
  const source = connection;
  if (source?.deviceId !== deviceId) return;
  const computer = (await getComputers()).find((c) => c.id === deviceId);
  if (computer?.scanned !== true || computer.keyChanged) return;
  const pcPublicKey = unb64(computer.pcPublicKey);
  const phoneKey = await getPhoneKey();
  for (const address of addresses) {
    if (connection !== source) return;
    const relay = new RelayConnection({ url: `ws://${address}`, pcPublicKey, phoneKey, ephemeralKey: getRandomBytes(32) });
    const ok = await Promise.race([
      relay.ready.then(() => true, () => false),
      new Promise<boolean>((resolve) => setTimeout(resolve, 3000, false)),
    ]);
    if (ok && connection === source) {
      lan?.relay.close();
      lan = { deviceId, relay };
      return;
    }
    relay.close();
  }
}

function checkLan(deviceId: string, relay: RelayConnection) {
  if (!relay.lan.length || Date.now() - lanCheckedAt < 30_000) return;
  lanCheckedAt = Date.now();
  connectLan(deviceId, relay.lan).catch(() => {});
}

async function cloudRelay(deviceId: string): Promise<RelayConnection> {
  if (connection?.deviceId === deviceId) {
    const cached = connection;
    const relay = await cached.relay.catch(() => null);
    if (connection === cached && relay && !relay.closed) return relay;
  }
  const attempt = { cancelled: false };
  const relay = openRelay(deviceId, attempt);
  connection = { deviceId, relay, attempt };
  relay.catch(() => {
    if (connection?.relay === relay) connection = null;
  });
  return relay;
}

async function relayFor(deviceId: string): Promise<RelayConnection> {
  if (lan?.deviceId === deviceId && !lan.relay.closed) return lan.relay;
  const relay = await cloudRelay(deviceId);
  checkLan(deviceId, relay);
  return relay;
}

/** One HTTP exchange with the computer's agent API, streamed as text. */
export async function relayRequest(
  deviceId: string,
  req: RelayRequest,
  onChunk: (text: string) => void,
  signal?: AbortSignal,
): Promise<{ status: number; headers: Record<string, string> }> {
  const decoder = new TextDecoder();
  const result = await (await relayFor(deviceId)).request(
    req,
    (bytes) => onChunk(decoder.decode(bytes, { stream: true })),
    signal,
  );
  const rest = decoder.decode();
  if (rest) onChunk(rest);
  return result;
}

/** One HTTP exchange with a binary response, for file transfers. */
export async function relayRequestBytes(
  deviceId: string,
  req: RelayRequest,
): Promise<{ status: number; body: Uint8Array }> {
  const chunks: Uint8Array[] = [];
  const { status } = await (await relayFor(deviceId)).request(req, (bytes) => chunks.push(bytes.slice()));
  const body = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return { status, body };
}

/** Makes sure the phone can reach and is authorized on the computer. */
export async function connectComputer(deviceId: string): Promise<void> {
  await relayFor(deviceId);
}
