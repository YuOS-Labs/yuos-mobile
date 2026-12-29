/**
 * Yu account, bound computers and the encrypted relay to them.
 * The server only sees account/device metadata; requests are end-to-end encrypted.
 */
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as Application from 'expo-application';
import { getRandomBytes } from 'expo-crypto';
import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { parsePairingClaim } from '../lib/pairingClaim';
import { publicKey } from './relay/noise';
import {
  addDirect, claimCloud, computerId, detachChannel, refreshBindings, type Binding, type Device,
} from '../lib/computerBindings';
import {
  asComputer, b64, getAccount, getComputers, getPhoneKey, inRegistry, readAccount, readBindings,
  repairSenderList, retryComputerCleanup, unb64, writeAccount, writeBindings, type CloudAccount, type CloudComputer,
} from './computerRegistry';
import { RelayConnection, RelayError, type RelayRequest } from './relay/transport';
import { reopenDirect } from './relay/directOpener';

export { getAccount, getComputers, getPhoneKey, type CloudAccount, type CloudComputer };
export { registerDirectOpener } from './relay/directOpener';
export type { Device };

const extra = Constants.expoConfig?.extra ?? {};
export const CLOUD_SERVER: string | null =
  typeof extra.cloudServer === 'string' && extra.cloudServer.length > 0 ? extra.cloudServer : null;

export class CloudError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

function cloudRequest(method: string, path: string, body?: unknown, token?: string, signal?: AbortSignal) {
  if (!CLOUD_SERVER) {
    throw new CloudError(503, 'Cloud access is not configured in this build. Set YUOS_CLOUD_SERVER and rebuild.');
  }
  return fetch(`${CLOUD_SERVER}${path}`, {
    method,
    signal,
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

// Compare the issue order of concurrent scans and the commit order seen by lists separately.
let accountVersion = 0;
let loginAttempt = 0;
let scanVersion = 0;
let claimRequest = 0;
const lastScan = new Map<string, { request: number; version: number }>();
let listVersion = 0;
let appliedList = 0;
const deletedAt = new Map<string, number>();
let listed = new Map<string, Device>();
let currentIds = new Set<string>();

// A request can finish a handshake or clean up an old id outside the selection screen.
const listeners = new Set<() => void>();
export function onBindingsChanged(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function bindingsChanged() {
  for (const listener of listeners) listener();
}

function accountChanged() {
  return new Error('The account has changed. Please try again.');
}

async function checkAccount(account: CloudAccount, version: number) {
  const saved = await readAccount();
  if (accountVersion !== version || saved?.accountId !== account.accountId || saved.token !== account.token) {
    throw accountChanged();
  }
}

/** Resolves with the computers removed here whose data could not be cleared yet. */
async function saveBindings(before: Binding[], after: Binding[]): Promise<string[]> {
  // Cancel refusals immediately, even when the subsequent keychain write fails.
  for (const b of after) {
    if (b.cloud?.keyChanged && !before.find((old) => old.id === b.id)?.cloud?.keyChanged) {
      cancelCloud(b.id, 'computer_key_changed');
      stopCleanup(b.id);
    }
  }
  const removed = await writeBindings(before, after);
  currentIds = new Set(after.flatMap((b) => b.cloud ? [b.cloud.device_id] : []));
  for (const b of before) {
    const next = after.find((item) => item.id === b.id);
    if (b.cloud && !next?.cloud?.authorized) stopCleanup(b.id);
    if (!next) cancelRelay(b.id, 'phone_authorization_required');
    else if (b.cloud && !next.cloud) cancelCloud(b.id, 'phone_authorization_required');
  }
  if (!removed.length) return [];
  // Close every lost channel first. Failures stay in the private cleanup list.
  const failed = await retryComputerCleanup(after).catch(() => removed);
  return removed.filter((id) => failed.includes(id));
}

// A sign-out that removed the account and could not finish clearing up. Only kept in memory:
// the same session may call signOut() again, and any sign-in ends that.
let unfinished: { accountId: string; token: string; version: number; ids: string[] } | undefined;


async function changeAccount(next: CloudAccount | null, isCurrent: () => boolean) {
  return inRegistry(async () => {
    const previous = await readAccount();
    const before = await readBindings();
    if (!isCurrent()) return false;
    stopCleanup();
    const direct = before.filter((b) => b.direct).map((b) => ({ ...b, cloud: null }));
    if (next) {
      unfinished = undefined;
      // Strip the old account's channels before making a different account visible.
      if (next.accountId !== previous?.accountId) await saveBindings(before, direct);
    }
    // A sign-out removes the account first. If that fails, its computers and their data are untouched.
    await writeAccount(next);
    for (const b of before) if (b.cloud) cancelCloud(b.id, 'network');
    accountVersion++;
    lastScan.clear();
    listed.clear();
    deletedAt.clear();
    if (next) return true;

    // Whatever fails from here on is reported, and the session that signed out may try again.
    const owner = previous ?? unfinished;
    const retry = owner && { accountId: owner.accountId, token: owner.token, version: accountVersion, ids: unfinished?.ids ?? [] };
    unfinished = retry;
    const failed = await saveBindings(before, direct);
    // Computers an earlier attempt removed are no longer among the bindings.
    const earlier = (retry?.ids ?? []).filter((id) => !failed.includes(id));
    const still = earlier.length ? await retryComputerCleanup(direct).catch(() => earlier) : [];
    failed.push(...earlier.filter((id) => still.includes(id)));
    if (retry) retry.ids = failed;
    if (failed.length) throw new Error('Could not clear the data of this account. Please try again.');
    unfinished = undefined;
    return true;
  });
}

async function acceptLogin(data: { token: string; account_id: string; email: string }, attempt: number) {
  const account = { token: data.token, accountId: data.account_id, email: data.email };
  if (!await changeAccount(account, () => attempt === loginAttempt)) throw accountChanged();
  return account;
}

export async function getPhonePublicKey(): Promise<string> {
  return b64(publicKey(await getPhoneKey()));
}

// ── Account ──────────────────────────────────────────────────────────────

export async function signIn(email: string, password: string): Promise<CloudAccount> {
  const attempt = ++loginAttempt;
  const data = await call<{ token: string; account_id: string; email: string }>(
    'POST',
    '/v1/sessions',
    { email: email.trim(), password },
  );
  return acceptLogin(data, attempt);
}

export async function beginSignUp(email: string, password: string): Promise<void> {
  await call('POST', '/v1/accounts', { email: email.trim(), password });
}

export async function resendVerification(email: string): Promise<void> {
  await call('POST', '/v1/accounts/resend-verification', { email: email.trim() });
}

export async function verifyEmail(email: string, code: string): Promise<CloudAccount> {
  const attempt = ++loginAttempt;
  const data = await call<{ token: string; account_id: string; email: string }>(
    'POST',
    '/v1/accounts/verify-email',
    { email: email.trim(), code },
  );
  return acceptLogin(data, attempt);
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
  const session = accountVersion;
  const { granted } = await Notifications.requestPermissionsAsync();
  if (!granted) return;
  const { data: token } = await Notifications.getDevicePushTokenAsync();
  const environment = await Application.getIosPushNotificationServiceEnvironmentAsync();
  const public_key = await getPhonePublicKey();
  await inRegistry(() => checkAccount(account, session));
  await call(
    'PUT',
    '/v1/phones/me',
    {
      public_key,
      apns_token: token,
      apns_environment: environment === 'development' ? 'sandbox' : 'production',
    },
    account.token,
  );
}

export async function signOut(account: CloudAccount, isCurrent?: () => boolean) {
  const session = accountVersion;
  loginAttempt++;
  const signedIn = await inRegistry(async () => {
    // Only the session whose sign-out removed the account and could not finish may complete it.
    if (unfinished?.version === session && unfinished.accountId === account.accountId
        && unfinished.token === account.token && !await readAccount()) return false;
    await checkAccount(account, session);
    return true;
  });
  const current = () => session === accountVersion && isCurrent?.() !== false;
  if (signedIn) {
    const phone = await getPhonePublicKey().catch(() => null);
    if (!current()) return;
    if (phone) await call('DELETE', '/v1/phones/me', { public_key: phone }, account.token).catch(() => {});
    if (!current()) return;
    await call('DELETE', '/v1/sessions/current', undefined, account.token).catch(() => {});
  }
  if (current()) await changeAccount(null, current);
}

export async function deleteAccount(account: CloudAccount, isCurrent?: () => boolean) {
  const session = accountVersion;
  loginAttempt++;
  await inRegistry(() => checkAccount(account, session));
  await call('DELETE', '/v1/accounts/me', undefined, account.token);
  const current = () => session === accountVersion && isCurrent?.() !== false;
  if (current()) await changeAccount(null, current);
}

// ── Computers ────────────────────────────────────────────────────────────

export type DirectComputer = Parameters<typeof addDirect>[1];

/** Takes ownership of the optional verified socket, never the one-time pairing secret. */
export async function saveDirectComputer(input: DirectComputer, verified?: RelayConnection): Promise<CloudComputer> {
  try {
    const id = computerId(input.pc_public_key);
    return await inRegistry(async () => {
      const before = await readBindings();
      const after = addDirect(before, input);
      const saved = after.find((b) => b.id === id)!;
      if (!saved.direct?.addresses.length && !saved.direct?.server) throw new Error('Provide a computer address.');
      await saveBindings(before, after);
      closeRelay(id);
      if (verified && !verified.disconnected) {
        connections.set(id, new RelayAttempt(id, verified));
        retryAuthorization(saved);
      }
      return asComputer(saved);
    });
  } catch (error) {
    verified?.close();
    throw error;
  }
}

export function removeDirectComputer(pcId: string): Promise<void> {
  return inRegistry(async () => {
    const before = await readBindings();
    if (!before.some((b) => b.id === pcId && b.direct)) return;
    await saveBindings(before, detachChannel(before, pcId, 'direct'));
    closeRelay(pcId);
  });
}

/** Derived only from the last successful list. No unclaimed key is ever pinned. */
export function getOtherBindings(): Device[] {
  return [...listed.values()].filter((device) => !currentIds.has(device.id)).map((d) => ({ ...d }));
}

function deviceRow(value: Device): Device {
  if (typeof value?.id !== 'string' || !value.id || typeof value.name !== 'string'
      || typeof value.online !== 'boolean' || typeof value.pc_public_key !== 'string') {
    throw new Error('Could not update the list of computers.');
  }
  const { id, name, online, pc_public_key } = value;
  return { id, name, online, pc_public_key };
}

export async function refreshComputers(account: CloudAccount): Promise<CloudComputer[]> {
  const session = accountVersion;
  const version = scanVersion;
  const request = ++listVersion;
  const data = await call<{ devices: Device[] }>('GET', '/v1/devices', undefined, account.token);
  if (!Array.isArray(data?.devices)) throw new Error('Could not update the list of computers.');
  const devices = data.devices.map(deviceRow);
  const computers = await inRegistry(async () => {
    await checkAccount(account, session);
    const before = await readBindings();
    if (request <= appliedList) return before;
    const protectedIds = new Set(before.filter((b) => (lastScan.get(b.id)?.version ?? 0) > version).map((b) => b.id));
    // Discard only the deleted rows. The list can still report a key change on another PC.
    const remaining = devices.filter((d) => (deletedAt.get(d.id) ?? 0) < request);
    const { computers } = refreshBindings(before, remaining, protectedIds);
    await saveBindings(before, computers);
    listed = new Map(remaining.map((d) => [d.id, d]));
    appliedList = request;
    for (const [id, at] of deletedAt) if (at < request) deletedAt.delete(id);
    return computers;
  });
  for (const b of computers) {
    retryCleanup(account, session, b);
    if (b.cloud?.online) retryAuthorization(b);
  }
  return computers.map(asComputer);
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

async function requestClaim(pairingId: string, proof: string, token: string): Promise<Device> {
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
  const id = computerId(pcPublicKey);
  const request = ++claimRequest;
  return changingChannel(id, async () => {
    const device = await requestClaim(pairingId, proof, account.token);
    if (device.pc_public_key !== pcPublicKey) throw new Error('The computer key does not match the code.');
    return inRegistry(async () => {
      await checkAccount(account, session);
      if ((lastScan.get(id)?.request ?? 0) > request) throw new Error('A newer scan has replaced this code.');
      const before = await readBindings();
      // Reclaiming a device id can also remove it from another key's cleanup list.
      cleaning.get(device.id)?.controller.abort();
      const after = claimCloud(before, device, secret);
      await saveBindings(before, after);
      lastScan.set(id, { request, version: ++scanVersion });
      cancelCloud(id, 'network');
      const saved = after.find((b) => b.id === id)!;
      retryAuthorization(saved);
      return asComputer(saved);
    });
  });
}

// Never start automatic cleanup while a user is replacing or removing the channel.
// Do not hold the local registry queue while waiting for the cloud.
const changing = new Map<string, number>();
interface Cleanup {
  owner: string;
  controller: AbortController;
}
const cleaning = new Map<string, Cleanup>();

function stopCleanup(owner?: string) {
  for (const [deviceId, job] of cleaning) {
    if (owner && owner !== job.owner) continue;
    cleaning.delete(deviceId);
    job.controller.abort();
  }
}

async function changingChannel<T>(id: string, operation: () => Promise<T>): Promise<T> {
  const count = (changing.get(id) ?? 0) + 1;
  changing.set(id, count);
  stopCleanup(id);
  try {
    return await operation();
  } finally {
    const remaining = (changing.get(id) ?? 1) - 1;
    if (remaining) changing.set(id, remaining);
    else changing.delete(id);
  }
}

async function deleteDevice(account: CloudAccount, deviceId: string, controller = new AbortController()) {
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const path = `/v1/devices/${encodeURIComponent(deviceId)}`;
    const response = await cloudRequest('DELETE', path, undefined, account.token, controller.signal).catch(() => null);
    if (controller.signal.aborted || (!response?.ok && response?.status !== 404)) {
      throw new CloudError(response?.status ?? 0, 'Could not reach the cloud. The binding is unchanged. Please try again.');
    }
  } finally {
    clearTimeout(timer);
  }
}

function forgetListed(deviceId: string) {
  listed.delete(deviceId);
  // A list that was requested before the DELETE might still contain this id.
  deletedAt.set(deviceId, listVersion);
}

export function removeComputer(account: CloudAccount, id: string): Promise<void> {
  const session = accountVersion;
  const scan = lastScan.get(id);
  return changingChannel(id, async () => {
    const deviceId = await inRegistry(async () => {
      await checkAccount(account, session);
      if (scan !== lastScan.get(id)) return;
      return (await readBindings()).find((b) => b.id === id)?.cloud?.device_id;
    });
    if (!deviceId) return;
    await deleteDevice(account, deviceId);
    await inRegistry(async () => {
      await checkAccount(account, session);
      const before = await readBindings();
      if (scan !== lastScan.get(id) || before.find((b) => b.id === id)?.cloud?.device_id !== deviceId) return;
      await saveBindings(before, detachChannel(before, id, 'cloud'));
      forgetListed(deviceId);
    });
  });
}

function retryCleanup(account: CloudAccount, session: number, binding: Binding) {
  const { cloud, id } = binding;
  if (!cloud?.authorized || cloud.keyChanged || cloud.bindSecret || changing.has(id)) return;
  for (const deviceId of cloud.superseded) {
    if (cleaning.has(deviceId)) continue;
    const job = { owner: id, controller: new AbortController() };
    cleaning.set(deviceId, job);
    // Cleaning an old registration never delays or fails the new connection.
    deleteOther(account, session, deviceId, job).catch(() => {}).finally(() => {
      if (cleaning.get(deviceId) === job) cleaning.delete(deviceId);
    });
  }
}

/** Automatic cleanup requires a still-authorized owner. Manual deletion requires a visible row. */
async function deleteOther(account: CloudAccount, session: number, deviceId: string, job?: Cleanup) {
  const eligible = (bindings: Binding[]) => {
    if (bindings.some((b) => b.cloud?.device_id === deviceId)) return false;
    if (!job) return listed.has(deviceId);
    if (job.controller.signal.aborted) return false;
    const channel = bindings.find((b) => b.id === job.owner)?.cloud;
    return channel?.authorized && !channel.keyChanged && !channel.bindSecret && channel.superseded.includes(deviceId);
  };
  const allowed = await inRegistry(async () => {
    await checkAccount(account, session);
    return eligible(await readBindings());
  });
  if (!allowed) {
    if (job) return;
    throw new Error('Refresh the list of bindings and try again.');
  }
  await deleteDevice(account, deviceId, job?.controller);
  await inRegistry(async () => {
    await checkAccount(account, session);
    const before = await readBindings();
    if (job?.controller.signal.aborted || before.some((b) => b.cloud?.device_id === deviceId)) return;
    if (before.some((b) => b.cloud?.superseded.includes(deviceId))) {
      const after = before.map((b) => {
        if (!b.cloud?.superseded.includes(deviceId)) return b;
        const superseded = b.cloud.superseded.filter((d) => d !== deviceId);
        return { ...b, cloud: { ...b.cloud, superseded } };
      });
      await saveBindings(before, after);
    }
    forgetListed(deviceId);
    bindingsChanged();
  });
}

export function removeOtherBinding(account: CloudAccount, deviceId: string): Promise<void> {
  return deleteOther(account, accountVersion, deviceId);
}

async function updateAuthorization(computer: Binding, authorized: boolean, attempt: Handshake, account: CloudAccount) {
  const session = accountVersion;
  const saved = await inRegistry(async () => {
    if (attempt.cancelled) throw attempt.cancelled;
    await checkAccount(account, session);
    const before = await readBindings();
    const binding = before.find((b) => b.id === computer.id);
    const channel = binding?.cloud;
    if (attempt.cancelled) throw attempt.cancelled;
    if (!binding || !channel?.scanned || channel.keyChanged || channel.device_id !== computer.cloud?.device_id
        || channel.bindSecret !== computer.cloud.bindSecret || binding.pc_public_key !== computer.pc_public_key) {
      throw new RelayError('phone_authorization_required');
    }
    const updated = { ...binding, cloud: { ...channel, authorized, bindSecret: undefined } };
    await saveBindings(before, before.map((b) => b.id === binding.id ? updated : b));
    return updated;
  });
  bindingsChanged();
  if (!attempt.cancelled && authorized) retryCleanup(account, session, saved);
}

// ── Relay ────────────────────────────────────────────────────────────────

// Keep one shared handshake per computer, including while another computer is selected.
const connections = new Map<string, RelayAttempt>();
const HANDSHAKE_TIMEOUT_MS = 15_000;

class Handshake {
  readonly controller = new AbortController();
  cancelled?: RelayError;
  socket?: RelayConnection;
  established = false;

  closeSocket() {
    if (this.established) this.socket?.close(this.cancelled);
    else if (this.socket) closePendingSocket(this.socket);
    this.socket = undefined;
  }

  cancel(code: string) {
    if (this.cancelled) return;
    this.cancelled = new RelayError(code);
    this.controller.abort();
    this.closeSocket();
  }
}

class RelayAttempt extends Handshake {
  private readonly ready: Promise<RelayConnection>;
  private waiters = 0;
  private reject?: (error: RelayError) => void;
  authorization?: Handshake;
  direct = false;
  probeLan = false;
  lan?: RelayConnection;
  pendingLan?: RelayConnection;
  private lanCheckedAt = 0;
  private checkingLan = false;

  constructor(private readonly pcId: string, verified?: RelayConnection) {
    super();
    if (verified) {
      this.direct = this.established = true;
      this.socket = verified;
      this.ready = Promise.resolve(verified);
      return;
    }
    // Wake waiters even if a socket never answers or an offline retry is sleeping.
    const cancellation = new Promise<never>((_, reject) => { this.reject = reject; });
    this.ready = Promise.race([openConnection(pcId, this), cancellation]);
  }

  async connect(signal?: AbortSignal): Promise<RelayConnection> {
    if (this.lan && !this.lan.disconnected) return this.lan;
    let relay: RelayConnection;
    let abort: (() => void) | undefined;
    this.waiters++;
    try {
      if (signal) {
        const aborted = new Promise<never>((_, reject) => {
          abort = () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          if (signal.aborted) abort();
          else signal.addEventListener('abort', abort);
        });
        relay = await Promise.race([this.ready, aborted]);
      } else {
        relay = await this.ready;
      }
    } catch (err) {
      // One cancelled request cannot abort another request's shared handshake.
      if (!this.established && this.waiters === 1 && connections.get(this.pcId) === this) closeRelay(this.pcId);
      throw err;
    } finally {
      if (abort) signal?.removeEventListener('abort', abort);
      this.waiters--;
    }
    if (this.cancelled) throw this.cancelled;
    if (this.probeLan && relay.lan.length && !this.checkingLan && Date.now() - this.lanCheckedAt >= 30_000) {
      this.lanCheckedAt = Date.now();
      this.checkingLan = true;
      connectLan(this.pcId, relay.lan, this).catch(() => {}).finally(() => { this.checkingLan = false; });
    }
    return relay;
  }

  async request(...args: Parameters<RelayConnection['request']>) {
    const relay = await this.connect(args[2]);
    if (this.cancelled) throw this.cancelled;
    try {
      return await relay.request(...args);
    } catch (err) {
      // Closing an active request for a key change otherwise looks like a network failure.
      throw this.cancelled ?? err;
    }
  }

  override cancel(code: string) {
    super.cancel(code);
    this.authorization?.cancel(code);
    if (this.cancelled) this.reject?.(this.cancelled);
    if (this.pendingLan) closePendingSocket(this.pendingLan);
    this.lan?.close(this.cancelled);
  }
}

function closePendingSocket(relay: RelayConnection) {
  relay.close();
  if (relay.closed) return;
  // Android ignores close() until open. Retry even if the peer never answers the handshake.
  let retries = HANDSHAKE_TIMEOUT_MS / 1000;
  const retry = Platform.OS === 'android' ? setInterval(() => {
    relay.close();
    if (relay.closed || --retries === 0) clearInterval(retry);
  }, 1000) : undefined;
  relay.ready.then(() => relay.close()).catch(() => {}).finally(() => clearInterval(retry));
}

function cancelRelay(pcId: string, code: string) {
  const attempt = connections.get(pcId);
  connections.delete(pcId);
  attempt?.cancel(code);
}

function cancelCloud(pcId: string, code: string) {
  const active = connections.get(pcId);
  if (!active?.direct) return cancelRelay(pcId, code);
  active.authorization?.cancel(code);
  active.authorization = undefined;
}

export function closeRelay(pcId?: string) {
  if (pcId !== undefined) return cancelRelay(pcId, 'network');
  for (const id of connections.keys()) cancelRelay(id, 'network');
}

async function waitForHandshake(relay: RelayConnection, attempt: Handshake, ms = HANDSHAKE_TIMEOUT_MS) {
  // Keep relay.ready tied to the socket so Android close retries can outlive the timeout.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const { signal } = attempt.controller;
  let abort!: () => void;
  const timeout = new Promise<never>((_, reject) => {
    abort = () => reject(attempt.cancelled ?? new RelayError('network'));
    signal.addEventListener('abort', abort);
    timer = setTimeout(abort, ms);
  });
  try {
    await Promise.race([relay.ready, timeout]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

async function rememberAddresses(computer: Binding, addresses: string[], attempt: RelayAttempt) {
  if (!addresses.length || !computer.direct) return;
  if (addresses.length === computer.direct.addresses.length &&
      addresses.every((a, i) => a === computer.direct!.addresses[i])) return;
  await inRegistry(async () => {
    const before = await readBindings();
    const saved = before.find((b) => b.id === computer.id);
    if (attempt.cancelled || !saved?.direct) return;
    const after = addDirect(before, {
      pc_public_key: saved.pc_public_key, name: saved.name, addresses, server: null,
    });
    await saveBindings(before, after);
    bindingsChanged();
  });
}

/** A working direct connection can stay in use while a claim is retried on its own socket. */
function retryAuthorization(computer: Binding) {
  if (!computer.direct || !computer.cloud?.bindSecret || !CLOUD_SERVER) return;
  const active = connections.get(computer.id);
  if (!active?.direct || active.socket?.disconnected || active.authorization) return;
  const job = new Handshake();
  active.authorization = job;
  getPhoneKey().then((key) => openCloud(computer, job, key, 'background')).catch(() => {
    // Transport failures leave the secret available for the next refresh or reconnect.
  }).finally(() => {
    job.cancel('network');
    if (active.authorization === job) active.authorization = undefined;
  });
}

async function openConnection(pcId: string, attempt: RelayAttempt): Promise<RelayConnection> {
  const currentBinding = () => inRegistry(async () => {
    const binding = (await readBindings()).find((b) => b.id === pcId);
    if (attempt.cancelled) throw attempt.cancelled;
    if (!binding) throw new RelayError('phone_authorization_required');
    return binding;
  });
  const computer = await currentBinding();
  const channel = computer.cloud;
  const phoneKey = await getPhoneKey();
  if (!computer.direct) {
    attempt.probeLan = true;
    return openCloud(computer, attempt, phoneKey);
  }
  // Give a pending claim one short relay attempt. Never send its secret to a direct address.
  let canUseRelay = !!channel && !channel.keyChanged && !!(channel.authorized || channel.bindSecret) && !!CLOUD_SERVER;
  if (canUseRelay && channel?.bindSecret) {
    try {
      return await openCloud(computer, attempt, phoneKey, 'probe');
    } catch (error) {
      if (attempt.cancelled) throw attempt.cancelled;
      attempt.closeSocket();
      // Handshake timeouts use 'network'. Never retry a rejected claim.
      canUseRelay = error instanceof RelayError && (error.code === 'network' || error.code === 'device_offline');
    }
  }
  try {
    const result = await reopenDirect(computer.pc_public_key, computer.direct, phoneKey, attempt.controller.signal);
    if (attempt.cancelled) {
      result.connection.close();
      throw attempt.cancelled;
    }
    attempt.direct = attempt.established = true;
    attempt.socket = result.connection;
    // A failure to save a new LAN hint must not discard a working connection.
    await rememberAddresses(computer, result.addresses, attempt).catch(() => {});
    if (attempt.cancelled) throw attempt.cancelled;
    return result.connection;
  } catch (error) {
    if (attempt.cancelled) throw attempt.cancelled;
    if (!canUseRelay) {
      throw error instanceof RelayError ? error : new RelayError('network');
    }
    // The probe may have saved authorization just before losing its socket.
    const latest = channel?.bindSecret ? await currentBinding() : computer;
    return openCloud(latest, attempt, phoneKey);
  }
}

async function openCloud(
  computer: Binding, attempt: Handshake, phoneKey: Uint8Array, mode: 'connect' | 'probe' | 'background' = 'connect',
): Promise<RelayConnection> {
  const channel = computer.cloud;
  if (!channel?.scanned) throw new RelayError('phone_authorization_required');
  if (channel.keyChanged) throw new RelayError('computer_key_changed');
  if (!CLOUD_SERVER) throw new RelayError('cloud_server_not_configured');
  const account = await getAccount();
  if (!account) throw new RelayError('phone_authorization_required');
  // The final relay path gets the full handshake and startup window even after a failed direct attempt.
  const timeout = mode === 'probe' ? 3000 : HANDSHAKE_TIMEOUT_MS;
  const deadline = channel.bindSecret && mode === 'connect' ? Date.now() + 30_000 : 0;
  for (;;) {
    if (attempt.cancelled) throw attempt.cancelled;
    const relay = new RelayConnection({
      url: `${CLOUD_SERVER.replace(/^http/, 'ws')}/v1/relay/connect?device=${encodeURIComponent(channel.device_id)}`,
      headers: { Authorization: `Bearer ${account.token}` },
      pcPublicKey: unb64(computer.pc_public_key),
      phoneKey,
      ephemeralKey: getRandomBytes(32),
      bindSecret: channel.bindSecret,
    });
    attempt.socket = relay;
    try {
      await waitForHandshake(relay, attempt, timeout);
      if (attempt.cancelled) throw attempt.cancelled;
      if (!channel.authorized || channel.bindSecret) {
        await updateAuthorization(computer, true, attempt, account);
      } else {
        await repairSenderList();
      }
      if (attempt.cancelled) throw attempt.cancelled;
      if (relay.disconnected) throw new RelayError('network');
      attempt.established = true;
      return relay;
    } catch (err) {
      if (attempt.cancelled) throw attempt.cancelled;
      if (err instanceof RelayError && err.code === 'phone_authorization_required') {
        await updateAuthorization(computer, false, attempt, account);
      }
      if (!(err instanceof RelayError) || err.code !== 'device_offline' || Date.now() >= deadline) throw err;
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          attempt.controller.signal.removeEventListener('abort', done);
          resolve();
        };
        const timer = setTimeout(done, 2000);
        attempt.controller.signal.addEventListener('abort', done);
      });
    }
  }
}

/** Opens a direct connection when the phone is on the computer's network. */
async function connectLan(pcId: string, addresses: string[], attempt: RelayAttempt) {
  const computer = (await getComputers()).find((c) => c.id === pcId);
  if (computer?.cloud?.scanned !== true || computer.cloud.keyChanged) return;
  const pcPublicKey = unb64(computer.pcPublicKey);
  const phoneKey = await getPhoneKey();
  for (const address of addresses) {
    if (attempt.cancelled) return;
    const relay = new RelayConnection({ url: `ws://${address}`, pcPublicKey, phoneKey, ephemeralKey: getRandomBytes(32) });
    attempt.pendingLan = relay;
    const ok = await waitForHandshake(relay, attempt, 3000).then(() => true, () => false);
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

function relayFor(pcId: string): RelayAttempt {
  let attempt = connections.get(pcId);
  if (attempt?.lan && !attempt.lan.disconnected) return attempt;
  if (!attempt || (attempt.established && attempt.socket?.disconnected)) {
    if (attempt) closeRelay(pcId);
    attempt = new RelayAttempt(pcId);
    connections.set(pcId, attempt);
  }
  return attempt;
}

/** One HTTP exchange with the computer's agent API, streamed as text. */
export async function relayRequest(
  pcId: string,
  req: RelayRequest,
  onChunk: (text: string) => void,
  signal?: AbortSignal,
): Promise<{ status: number; headers: Record<string, string> }> {
  if (signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
  const decoder = new TextDecoder();
  const result = await relayFor(pcId).request(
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
  pcId: string,
  req: RelayRequest,
): Promise<{ status: number; body: Uint8Array }> {
  const chunks: Uint8Array[] = [];
  const { status } = await relayFor(pcId).request(req, (bytes) => chunks.push(bytes.slice()));
  const body = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return { status, body };
}

/** Makes sure the phone can reach and is authorized on the computer. */
export async function connectComputer(pcId: string): Promise<void> {
  const attempt = relayFor(pcId);
  const socket = await attempt.connect();
  // A connection that was already open has no handshake to repair the list after.
  await repairSenderList();
  if (attempt.cancelled) throw attempt.cancelled;
  if (socket.disconnected) throw new RelayError('network');
}
