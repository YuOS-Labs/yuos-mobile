/**
 * Direct connections to one computer, on the local network or at an https:// address. They need no
 * account or cloud. The computer is recognized only by its public key, never by its address.
 */
import { getRandomBytes } from 'expo-crypto';
import { normalizeServerAddress } from '../../lib/pairingAddress';
import { isLanAddress } from '../../lib/pairingScan';
import { needsNativeSocket, openNativeSocket, type RelaySocket } from './directSocket';
import { RelayConnection, RelayError } from './transport';

const LAN_PAIRING_MS = 5_000;
const LAN_RECONNECT_MS = 3_000;
const SERVER_MS = 10_000;
const MAX_ADDRESSES = 4;

// 32 bytes leave two unused bits in the last base64url character.
const keyPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

export interface DirectTarget {
  /** 32 bytes as base64url. For a paired computer always the saved key. */
  pcPublicKey: string;
  /** `IPv4:port` on the local network. */
  addresses: string[];
  /** The https:// address entered by hand. */
  server: string | null;
  /** Only while pairing: 32 bytes as base64url. */
  bindSecret?: string;
}

export interface DirectResult {
  /** Belongs to the caller, who must close() it. The signal no longer affects it. */
  connection: RelayConnection;
  /** What to save as `direct.addresses`: the computer's own hint, or else the valid given ones. At most 4. */
  addresses: string[];
  hostname: string;
}

/**
 * In addition to the codes of RelayError:
 * - `invalid_target`: a key, secret or server is malformed, or there is no address to try.
 * - `handshake_failed`: something answered but did not prove to be this computer.
 * - `websocket_unavailable`: the server answered without upgrading to a WebSocket.
 * - `direct_authorization_required`: connected, but this phone has no `direct` authorization.
 * - `unexpected_response`: connected, but the computer's replies are not valid.
 * - `app_update_required`: this build lacks the native socket.
 */
export class DirectError extends RelayError {
  /** `authenticated`: the handshake succeeded, so the computer has accepted this phone. */
  constructor(code: string, public readonly authenticated = false) {
    super(code);
  }
}

const abortError = () => Object.assign(new Error('Aborted'), { name: 'AbortError' });
const isAbort = (error: unknown) => error instanceof Error && error.name === 'AbortError';

/** Valid local addresses without repeats, at most as many as a pairing code can hold. */
const usableAddresses = (addresses: string[]) => [...new Set(addresses.filter(isLanAddress))].slice(0, MAX_ADDRESSES);

/** Stays with the given address: neither Android's own socket nor iOS's WebSocket follows a redirect. */
function openDirectSocket(url: string): RelaySocket {
  if (!needsNativeSocket()) return new WebSocket(url);
  const socket = openNativeSocket(url);
  if (!socket) throw new DirectError('app_update_required');
  return socket;
}

const decodeKey = (text: string) =>
  Uint8Array.from(atob(`${text.replace(/-/g, '+').replace(/_/g, '/')}=`), (c) => c.charCodeAt(0));

async function getJson(connection: RelayConnection, path: string, signal: AbortSignal): Promise<any> {
  const decoder = new TextDecoder();
  let text = '';
  const { status } = await connection.request(
    { method: 'GET', path },
    (chunk) => { text += decoder.decode(chunk, { stream: true }); },
    signal,
  );
  text += decoder.decode();
  if (status !== 200) throw new DirectError('unexpected_response', true);
  try {
    return JSON.parse(text);
  } catch {
    throw new DirectError('unexpected_response', true);
  }
}

/** Confirms the authorization and reads the computer's name on the channel that will be used. */
async function verify(connection: RelayConnection, signal: AbortSignal): Promise<string> {
  const via = (await getJson(connection, '/api/phone-binding', signal))?.via;
  if (!Array.isArray(via)) throw new DirectError('unexpected_response', true);
  if (!via.includes('direct')) throw new DirectError('direct_authorization_required', true);
  const hostname = (await getJson(connection, '/api/meta', signal))?.hostname;
  if (typeof hostname !== 'string' || !hostname) throw new DirectError('unexpected_response', true);
  return hostname;
}

/** Aborts `controller` with `signal`; returns a function that unlinks them. */
function follow(signal: AbortSignal | undefined, controller: AbortController) {
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort);
  return () => signal?.removeEventListener('abort', abort);
}

/** One address, from the first packet to the verified connection. A failed attempt leaves no socket. */
async function attempt(
  url: string, target: DirectTarget, phoneKey: Uint8Array, limitMs: number, signal: AbortSignal,
): Promise<{ connection: RelayConnection; hostname: string }> {
  if (signal.aborted) throw abortError();
  const connection = new RelayConnection({
    url,
    pcPublicKey: decodeKey(target.pcPublicKey),
    phoneKey,
    ephemeralKey: getRandomBytes(32),
    bindSecret: target.bindSecret,
    openSocket: openDirectSocket,
  });
  const requests = new AbortController();
  let authenticated = false;
  let timedOut = false;
  let stop!: (error: Error) => void;
  const stopped = new Promise<never>((_, reject) => { stop = reject; });
  const abort = () => stop(abortError());
  signal.addEventListener('abort', abort);
  const timer = setTimeout(() => {
    timedOut = true;
    stop(new RelayError('network'));
  }, limitMs);

  try {
    const established = connection.ready.then(() => {
      authenticated = true;
      return verify(connection, requests.signal);
    });
    const hostname = await Promise.race([established, stopped]);
    if (signal.aborted) throw abortError();
    if (connection.disconnected) throw new RelayError('network');
    return { connection, hostname };
  } catch (error) {
    // Also closes a socket that opens later.
    connection.close();
    requests.abort();
    if (signal.aborted) throw abortError();
    if (error instanceof DirectError) throw error;
    let code = error instanceof RelayError ? error.code : 'handshake_failed';
    if (code === 'network' && !authenticated && !timedOut) {
      // A computer with another key cannot read the first message and only hangs up.
      if (connection.opened) code = 'handshake_failed';
      else if (connection.upgradeFailed) code = 'websocket_unavailable';
    }
    throw new DirectError(code, authenticated);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

const severity = [
  'network', 'websocket_unavailable', 'handshake_failed', 'phone_authorization_required', 'app_update_required',
];

/** The failure that tells the user most, when several addresses failed. */
function worst(errors: DirectError[]): DirectError {
  const rank = (e: DirectError) => (e.authenticated ? severity.length : severity.indexOf(e.code));
  return errors.reduce((a, b) => (rank(b) > rank(a) ? b : a));
}

/** The first of several concurrent attempts to succeed. The others are closed, even if they succeed too. */
function first<T extends { connection: RelayConnection }>(
  count: number, start: (index: number, signal: AbortSignal) => Promise<T>, signal: AbortSignal,
): Promise<T> {
  const others = new AbortController();
  const unlink = follow(signal, others);
  return new Promise<T>((resolve, reject) => {
    const errors: DirectError[] = [];
    let remaining = count;
    let settled = false;
    for (let i = 0; i < count; i++) {
      start(i, others.signal).then((result) => {
        if (settled) return result.connection.close();
        settled = true;
        resolve(result);
        others.abort();
      }, (error) => {
        remaining--;
        if (error instanceof DirectError) errors.push(error);
        if (settled || remaining > 0) return;
        settled = true;
        reject(signal.aborted || !errors.length ? abortError() : worst(errors));
      });
    }
  }).finally(unlink);
}

/**
 * Connects and verifies the computer.
 * - With `bindSecret` and `server`: only that server, up to 10 s.
 * - With `bindSecret` alone: each local address in turn, up to 5 s each.
 * - Without `bindSecret`: the local addresses, up to 3 s together, then the server, up to 10 s.
 *
 * To change the address of a paired computer, pass its saved key and only the new address, and save
 * the address after this succeeds. Rejects with DirectError, or an `AbortError` once `signal` aborts.
 */
export async function openDirect(
  target: DirectTarget, phoneKey: Uint8Array, signal?: AbortSignal,
): Promise<DirectResult> {
  const controller = new AbortController();
  const unlink = follow(signal, controller);
  try {
    return await open(target, phoneKey, controller.signal);
  } finally {
    unlink();
  }
}

async function open(target: DirectTarget, phoneKey: Uint8Array, signal: AbortSignal): Promise<DirectResult> {
  if (signal.aborted) throw abortError();
  const { pcPublicKey, server, bindSecret } = target;
  const secretValid = bindSecret === undefined || keyPattern.test(bindSecret);
  if (!keyPattern.test(pcPublicKey) || !secretValid || phoneKey.length !== 32) throw new DirectError('invalid_target');

  const addresses = usableAddresses(target.addresses);
  let serverUrl: string | null = null;
  if (server !== null) {
    const normalized = normalizeServerAddress(server);
    if (!('base' in normalized)) throw new DirectError('invalid_target');
    serverUrl = `${normalized.base.replace(/^https:/, 'wss:')}/api/phone-link`;
  }
  const lan = bindSecret && serverUrl ? [] : addresses;
  if (!lan.length && !serverUrl) throw new DirectError('invalid_target');

  const finish = ({ connection, hostname }: { connection: RelayConnection; hostname: string }): DirectResult => {
    // An abort may have arrived after the attempt itself had succeeded.
    if (signal.aborted) {
      connection.close();
      throw abortError();
    }
    const hint = usableAddresses(connection.lan);
    return { connection, hostname, addresses: hint.length ? hint : addresses };
  };

  const errors: DirectError[] = [];
  const failed = (error: unknown) => {
    if (signal.aborted) throw abortError();
    if (isAbort(error) || !(error instanceof DirectError)) throw error;
    // The computer itself refused; another address leads to the same answer.
    if (error.code === 'direct_authorization_required') throw error;
    errors.push(error);
  };

  if (bindSecret) {
    for (const address of lan) {
      try {
        return finish(await attempt(`ws://${address}`, target, phoneKey, LAN_PAIRING_MS, signal));
      } catch (error) {
        failed(error);
      }
    }
  } else if (lan.length) {
    try {
      return finish(await first(
        lan.length,
        (i, stop) => attempt(`ws://${lan[i]}`, target, phoneKey, LAN_RECONNECT_MS, stop),
        signal,
      ));
    } catch (error) {
      failed(error);
    }
  }
  if (serverUrl) {
    try {
      return finish(await attempt(serverUrl, target, phoneKey, SERVER_MS, signal));
    } catch (error) {
      failed(error);
    }
  }
  throw worst(errors);
}
