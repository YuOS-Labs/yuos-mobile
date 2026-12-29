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
import { parsePairingClaim } from '../lib/pairingClaim';
import { publicKey } from './relay/noise';
import { removeComputerState } from './tokenStorage';
import { RelayConnection, RelayError, type RelayRequest } from './relay/transport';

const extra = Constants.expoConfig?.extra ?? {};
export const CLOUD_SERVER: string | null =
  typeof extra.cloudServer === 'string' && extra.cloudServer.length > 0 ? extra.cloudServer : null;

const notificationGroup = Platform.OS === 'ios' ? extra.keychainGroup : undefined;
// Scope queries as well as writes: an unscoped iOS lookup can search both groups.
const PRIVATE: SecureStore.SecureStoreOptions = {
  keychainService: Platform.OS === 'ios' ? 'yu.cloud.private' : 'yu.cloud',
  accessGroup: notificationGroup?.slice(0, -'.notifications'.length),
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};
// Without a configured team, keep the phone key local and omit the notification list.
const NOTIFICATION_STORE: SecureStore.SecureStoreOptions = Platform.OS === 'ios' ? {
  keychainService: notificationGroup ? 'yu.cloud' : PRIVATE.keychainService,
  accessGroup: notificationGroup,
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
} : PRIVATE;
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
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

function cloudRequest(method: string, path: string, body?: unknown, token?: string) {
  if (!CLOUD_SERVER) {
    throw new CloudError(503, 'Cloud access is not configured in this build. Set YUOS_CLOUD_SERVER and rebuild.');
  }
  return fetch(`${CLOUD_SERVER}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function call<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const resp = await cloudRequest(method, path, body, token);
  const text = await resp.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!resp.ok) throw new CloudError(resp.status, data?.error ?? `Request failed (${resp.status})`);
  return data as T;
}

// ── Local state ──────────────────────────────────────────────────────────

export async function getAccount(): Promise<CloudAccount | null> {
  const raw = await SecureStore.getItemAsync(ACCOUNT_KEY, PRIVATE);
  return raw ? JSON.parse(raw) : null;
}

// A failed keychain write must not restore trust in a changed key.
const unsavedKeyChanges = new Set<string>();

export async function getComputers(): Promise<CloudComputer[]> {
  const raw = await SecureStore.getItemAsync(COMPUTERS_KEY, PRIVATE);
  const computers: CloudComputer[] = raw ? JSON.parse(raw) : [];
  // Capture legacy scan evidence before a handshake can clear it.
  for (const c of computers) {
    if (c.scanned === undefined) c.scanned = c.authorized === true || !!c.bindSecret;
    if (c.scanned && unsavedKeyChanges.has(c.id)) {
      c.keyChanged = true;
      c.authorized = false;
      delete c.bindSecret;
    }
  }
  return computers;
}

// Serialize list edits so a handshake cannot overwrite a concurrent key change.
let computerWrites = Promise.resolve();
let accountVersion = 0;
function queueComputerWrite<T>(write: () => Promise<T>) {
  const result = computerWrites.then(write);
  computerWrites = result.then(() => {}, () => {});
  return result;
}

/** What the notification extension may read: it identifies a sender by its key, so only trusted computers. */
const senderList = (computers: CloudComputer[]) => JSON.stringify(computers
  .filter((c) => c.scanned === true && c.authorized === true && !c.keyChanged)
  .map(({ id, name, pcPublicKey }) => ({ id, name, pc_public_key: pcPublicKey })));

/** Rewrites the shared list if an earlier write of it failed after the private list was saved. */
async function repairSenderList() {
  if (!notificationGroup) return;
  await queueComputerWrite(async () => {
    // Read inside the queue, so this always reflects the current account's own list.
    const expected = senderList(await getComputers());
    const stored = await SecureStore.getItemAsync(COMPUTERS_KEY, NOTIFICATION_STORE);
    if ((stored ?? '[]') !== expected) await SecureStore.setItemAsync(COMPUTERS_KEY, expected, NOTIFICATION_STORE);
  }).catch((e) => console.warn('[push] could not update the notification list', e)); // The next connection retries.
}

function editComputers(change: (current: CloudComputer[]) => CloudComputer[], version = accountVersion) {
  return queueComputerWrite(async () => {
    if (version !== accountVersion) throw new Error('The account has signed out.');
    const computers = change(await getComputers());
    await SecureStore.setItemAsync(COMPUTERS_KEY, JSON.stringify(computers), PRIVATE);
    // Every edit writes the entire list, including any outstanding changes.
    unsavedKeyChanges.clear();
    if (notificationGroup) {
      await SecureStore.setItemAsync(COMPUTERS_KEY, senderList(computers), NOTIFICATION_STORE);
    }
    return computers;
  });
}

function updateAuthorization(computer: CloudComputer, authorized: boolean, attempt: RelayAttempt) {
  return editComputers((computers) => computers.map((c) => {
    if (attempt.cancelled || c.id !== computer.id || !c.scanned || c.keyChanged) return c;
    if (c.pcPublicKey !== computer.pcPublicKey || c.bindSecret !== computer.bindSecret) return c;
    return { ...c, authorized, bindSecret: undefined };
  }));
}

/** The phone's static X25519 key; it identifies this phone to every computer. */
export async function getPhoneKey(): Promise<Uint8Array> {
  const stored = await SecureStore.getItemAsync(PHONE_KEY, NOTIFICATION_STORE);
  if (stored) return unb64(stored);
  const key = getRandomBytes(32);
  await SecureStore.setItemAsync(PHONE_KEY, b64(key), NOTIFICATION_STORE);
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
  await SecureStore.setItemAsync(ACCOUNT_KEY, JSON.stringify(account), PRIVATE);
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
  await SecureStore.setItemAsync(ACCOUNT_KEY, JSON.stringify(account), PRIVATE);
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

async function clearAccount(isStale: () => boolean) {
  closeRelay();
  await queueComputerWrite(async () => {
    const computers = await getComputers();
    if (isStale()) return;
    await SecureStore.deleteItemAsync(ACCOUNT_KEY, PRIVATE);
    for (const computer of computers) await removeComputerState(computer.id);
    await SecureStore.deleteItemAsync(COMPUTERS_KEY, PRIVATE);
    // Invalidate responses queued behind the deletion, even after another sign-in.
    accountVersion++;
    lastScan.clear();
    unsavedKeyChanges.clear();
    if (notificationGroup) await SecureStore.deleteItemAsync(COMPUTERS_KEY, NOTIFICATION_STORE);
  });
}

export async function signOut(account: CloudAccount, isCurrent?: () => boolean) {
  const session = accountVersion;
  const isStale = () => session !== accountVersion || isCurrent?.() === false;
  await call('DELETE', '/v1/phones/me', { public_key: await getPhonePublicKey() }, account.token).catch(() => {});
  if (isStale()) return;
  await call('DELETE', '/v1/sessions/current', undefined, account.token).catch(() => {});
  if (isStale()) return;
  await clearAccount(isStale);
}

export async function deleteAccount(account: CloudAccount, isCurrent?: () => boolean) {
  const session = accountVersion;
  await call('DELETE', '/v1/accounts/me', undefined, account.token);
  // A new sign-in can replace the account even without a local clear.
  const isStale = () => session !== accountVersion || isCurrent?.() === false;
  if (isStale()) return;
  await clearAccount(isStale);
}

// ── Computers ────────────────────────────────────────────────────────────

interface ServerDevice {
  id: string;
  name: string;
  pc_public_key: string;
  online: boolean;
}

// A list already in flight cannot invalidate a newer scan, even by omitting it.
let scanVersion = 0;
const lastScan = new Map<string, number>();

/** Server list merged with what this phone knows about each computer. */
export async function refreshComputers(account: CloudAccount): Promise<CloudComputer[]> {
  const session = accountVersion;
  const version = scanVersion;
  const { devices } = await call<{ devices: ServerDevice[] }>('GET', '/v1/devices', undefined, account.token);
  return editComputers((current) => {
    const known = new Map(current.map((c) => [c.id, c]));
    const merged = new Map<string, CloudComputer>();
    for (const d of devices) {
      // One mismatching entry wins over any matching duplicates.
      if (merged.get(d.id)?.keyChanged) continue;
      const local = known.get(d.id);
      const info = { id: d.id, name: d.name, online: d.online };
      if (local?.scanned !== true) {
        merged.set(d.id, { ...info, scanned: false, pcPublicKey: '', authorized: false });
        continue;
      }
      // The server can report a mismatch but only a new scan can replace the key.
      const pinned = { ...info, scanned: true, pcPublicKey: local.pcPublicKey };
      if (local.keyChanged || local.pcPublicKey !== d.pc_public_key) {
        merged.set(d.id, { ...pinned, keyChanged: true, authorized: false });
      } else {
        merged.set(d.id, { ...pinned, authorized: local.authorized, bindSecret: local.bindSecret });
      }
    }
    for (const c of current) {
      if ((lastScan.get(c.id) ?? 0) > version) merged.set(c.id, c);
    }
    // Apply refusals before trying to save, but only after protecting newer scans.
    for (const c of merged.values()) {
      if (c.keyChanged) unsavedKeyChanges.add(c.id);
    }
    for (const id of connections.keys()) {
      const c = merged.get(id);
      if (c?.keyChanged) cancelRelay(id, 'computer_key_changed');
      else if (!c?.scanned) cancelRelay(id, 'phone_authorization_required');
    }
    return [...merged.values()];
  }, session);
}

function claimErrorMessage(code?: string): string {
  switch (code) {
    case 'unauthorized': return 'Please sign in again.';
    case 'invalid_request': return 'This QR code is invalid. Generate a new one.';
    case 'version_mismatch': return 'Please update Yu.';
    case 'pairing_not_found': return 'This QR code is no longer valid. Generate a new one on your computer.';
    case 'invalid_proof': return 'This QR code is incorrect. Scan it again.';
    case 'pairing_claimed': return 'This QR code has already been used. Generate a new one on your computer.';
    case 'pairing_expired': return 'This QR code has expired. Generate a new one.';
    case 'account_not_allowed':
      return 'This account cannot add this computer. Check which account you are signed in to, or generate a new QR code on the computer.';
    default: return 'Could not claim the computer.';
  }
}

function claimProof(pairingId: string, accountId: string, secret: string): string {
  const utf8 = new TextEncoder();
  // TextEncoder replaces unpaired surrogates, which would change the account ID.
  const accountBytes = typeof accountId === 'string' && !/[\uD800-\uDFFF]/u.test(accountId)
    ? utf8.encode(accountId) : null;
  if (!accountBytes?.length || accountBytes.length > 128) throw new Error(claimErrorMessage('unauthorized'));

  const mac = hmac.create(sha256, sha256(unb64(secret)));
  for (const bytes of [utf8.encode('yuos-pairing-claim-v2'), utf8.encode(pairingId), accountBytes]) {
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, bytes.length, false);
    mac.update(length).update(bytes);
  }
  return b64(mac.digest());
}

async function requestClaim(pairingId: string, proof: string, token: string): Promise<ServerDevice> {
  let resp: Response;
  try {
    resp = await cloudRequest('POST', `/v1/pairings/${pairingId}/claim`, { version: 2, proof }, token);
  } catch (error) {
    if (error instanceof CloudError) throw error;
    throw new Error(claimErrorMessage());
  }

  // The confirmation page displays the message directly. Never pass on server text.
  const data = await resp.json().catch(() => undefined);
  if (resp.status !== 200) {
    const code = typeof data?.code === 'string' ? data.code : undefined;
    throw new CloudError(resp.status, claimErrorMessage(code), code);
  }
  if (typeof data?.id !== 'string' || !data.id || typeof data.name !== 'string'
      || typeof data.online !== 'boolean' || typeof data.pc_public_key !== 'string') {
    throw new CloudError(resp.status, claimErrorMessage());
  }
  return data;
}

/** Claims a computer from its `yuos://bind?p=&k=&t=` QR code. */
export async function claimComputer(account: CloudAccount, uri: string): Promise<CloudComputer> {
  const session = accountVersion;
  const claim = parsePairingClaim(uri);
  if (!claim) throw new Error(claimErrorMessage('invalid_request'));
  const { pairingId, pcPublicKey, secret } = claim;
  const proof = claimProof(pairingId, account.accountId, secret);
  const device = await requestClaim(pairingId, proof, account.token);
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
  await editComputers((current) => [...current.filter((c) => c.id !== device.id), computer], session);
  lastScan.set(device.id, ++scanVersion);
  closeRelay(device.id);
  return computer;
}

export async function removeComputer(account: CloudAccount, id: string) {
  const session = accountVersion;
  closeRelay(id);
  await call('DELETE', `/v1/devices/${encodeURIComponent(id)}`, undefined, account.token);
  await editComputers((current) => current.filter((c) => c.id !== id), session);
  lastScan.delete(id);
  // A new attempt could have started while the deletion was in flight.
  closeRelay(id);
}

// ── Relay ────────────────────────────────────────────────────────────────

// Keep one shared handshake per computer, including while another computer is selected.
const connections = new Map<string, RelayAttempt>();
const HANDSHAKE_TIMEOUT_MS = 15_000;

class RelayAttempt {
  private readonly ready: Promise<RelayConnection>;
  cancelled?: RelayError;
  private reject!: (error: RelayError) => void;
  socket?: RelayConnection;
  established = false;
  lan?: RelayConnection;
  pendingLan?: RelayConnection;
  private lanCheckedAt = 0;
  private checkingLan = false;

  constructor(private readonly deviceId: string) {
    // Wake waiters even if a socket never answers or an offline retry is sleeping.
    const cancellation = new Promise<never>((_, reject) => { this.reject = reject; });
    this.ready = Promise.race([openRelay(deviceId, this), cancellation]);
  }

  async connect(): Promise<RelayConnection> {
    if (this.lan && !this.lan.disconnected) return this.lan;
    let relay: RelayConnection;
    try {
      relay = await this.ready;
    } catch (err) {
      if (connections.get(this.deviceId) === this) closeRelay(this.deviceId);
      throw err;
    }
    if (this.cancelled) throw this.cancelled;
    if (relay.lan.length && !this.checkingLan && Date.now() - this.lanCheckedAt >= 30_000) {
      this.lanCheckedAt = Date.now();
      this.checkingLan = true;
      connectLan(this.deviceId, relay.lan, this).catch(() => {}).finally(() => { this.checkingLan = false; });
    }
    return relay;
  }

  async request(...args: Parameters<RelayConnection['request']>) {
    const relay = await this.connect();
    if (this.cancelled) throw this.cancelled;
    try {
      return await relay.request(...args);
    } catch (err) {
      // Closing an active request for a key change otherwise looks like a network failure.
      throw this.cancelled ?? err;
    }
  }

  cancel(code: string) {
    this.cancelled = new RelayError(code);
    this.reject(this.cancelled);
    if (this.established) this.socket?.close(this.cancelled);
    else if (this.socket) closePendingSocket(this.socket);
    if (this.pendingLan) closePendingSocket(this.pendingLan);
    this.lan?.close(this.cancelled);
  }
}

function closePendingSocket(relay: RelayConnection) {
  relay.close();
  if (relay.closed) return;
  // Android ignores close() until open. Retry even if the peer never answers the handshake.
  const retry = Platform.OS === 'android' ? setInterval(() => relay.close(), 1000) : undefined;
  relay.ready.then(() => relay.close()).catch(() => {}).finally(() => clearInterval(retry));
}

function cancelRelay(deviceId: string, code: string) {
  const attempt = connections.get(deviceId);
  connections.delete(deviceId);
  attempt?.cancel(code);
}

export function closeRelay(deviceId?: string) {
  if (deviceId !== undefined) return cancelRelay(deviceId, 'network');
  for (const id of connections.keys()) cancelRelay(id, 'network');
}

async function waitForHandshake(relay: RelayConnection) {
  // Keep relay.ready tied to the socket so Android close retries can outlive the timeout.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RelayError('network')), HANDSHAKE_TIMEOUT_MS);
  });
  try {
    await Promise.race([relay.ready, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function openRelay(deviceId: string, attempt: RelayAttempt): Promise<RelayConnection> {
  // A refresh may have just cancelled this device and still be saving the list.
  await computerWrites;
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
    if (attempt.cancelled) throw attempt.cancelled;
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
      await waitForHandshake(relay);
      if (attempt.cancelled) throw attempt.cancelled;
      if (!computer.authorized || computer.bindSecret) {
        await updateAuthorization(computer, true, attempt);
      } else {
        await repairSenderList();
      }
      if (attempt.cancelled) throw attempt.cancelled;
      attempt.established = true;
      return relay;
    } catch (err) {
      if (attempt.cancelled) throw attempt.cancelled;
      if (err instanceof RelayError && err.code === 'phone_authorization_required') {
        await updateAuthorization(computer, false, attempt);
      }
      if (!(err instanceof RelayError) || err.code !== 'device_offline' || Date.now() > deadline) throw err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

/** Opens a direct connection when the phone is on the computer's network. */
async function connectLan(deviceId: string, addresses: string[], attempt: RelayAttempt) {
  const computer = (await getComputers()).find((c) => c.id === deviceId);
  if (computer?.scanned !== true || computer.keyChanged) return;
  const pcPublicKey = unb64(computer.pcPublicKey);
  const phoneKey = await getPhoneKey();
  for (const address of addresses) {
    if (attempt.cancelled) return;
    const relay = new RelayConnection({ url: `ws://${address}`, pcPublicKey, phoneKey, ephemeralKey: getRandomBytes(32) });
    attempt.pendingLan = relay;
    const ok = await Promise.race([
      relay.ready.then(() => true, () => false),
      new Promise<boolean>((resolve) => setTimeout(resolve, 3000, false)),
    ]);
    attempt.pendingLan = undefined;
    if (attempt.cancelled) return;
    if (ok) {
      attempt.lan?.close();
      attempt.lan = relay;
      return;
    }
    closePendingSocket(relay);
  }
}

function relayFor(deviceId: string): RelayAttempt {
  let attempt = connections.get(deviceId);
  if (attempt?.lan && !attempt.lan.disconnected) return attempt;
  if (!attempt || (attempt.established && attempt.socket?.disconnected)) {
    if (attempt) closeRelay(deviceId);
    attempt = new RelayAttempt(deviceId);
    connections.set(deviceId, attempt);
  }
  return attempt;
}

/** One HTTP exchange with the computer's agent API, streamed as text. */
export async function relayRequest(
  deviceId: string,
  req: RelayRequest,
  onChunk: (text: string) => void,
  signal?: AbortSignal,
): Promise<{ status: number; headers: Record<string, string> }> {
  const decoder = new TextDecoder();
  const result = await relayFor(deviceId).request(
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
  const { status } = await relayFor(deviceId).request(req, (bytes) => chunks.push(bytes.slice()));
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
  await relayFor(deviceId).connect();
  // A connection that was already open has no handshake to repair the list after.
  await repairSenderList();
}
