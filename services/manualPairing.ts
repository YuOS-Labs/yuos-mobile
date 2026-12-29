/**
 * Pairing with a computer by its https:// address and a one-time code. Needs no account or cloud, and
 * never uses `serve.token`. Nothing is saved here: the caller saves the result.
 *
 *   const pairing = new ManualPairing(await getPhoneKey()); // one per page, kept across retries
 *   try {
 *     const result = await pairing.connect(address, code, setStage);
 *     // save result, then use result.connection or close() it
 *   } catch (error) {
 *     // error instanceof ManualPairingError: show error.message, decide by error.action
 *   }
 *   pairing.cancel(); // when the user cancels or leaves the page
 */
import { fetch } from 'expo/fetch';
import { getRandomBytes } from 'expo-crypto';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { ManualPairingError, normalizePairingCode, type ManualPairingCode } from '../lib/manualPairing';
import { normalizeServerAddress } from '../lib/pairingAddress';
import { DirectError, openDirect } from './relay/direct';
import type { RelayConnection } from './relay/transport';

export { ManualPairingError, normalizePairingCode, normalizeServerAddress };
export type { ManualPairingAction, ManualPairingCode } from '../lib/manualPairing';

const REQUEST_MS = 10_000;
const RETRY_DELAY_MS = 1_000;
const MAX_REDIRECTS = 5;
// 32 bytes leave two unused bits in the last base64url character.
const keyPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

export type ManualPairingStage = 'checking' | 'redeeming' | 'connecting';

export interface ManualPairingResult {
  /** The normalized address, for `direct.server`. */
  server: string;
  pcPublicKey: string;
  /** The computer's name from the pairing reply. */
  name: string;
  hostname: string;
  /** Local addresses the computer reported, for `direct.addresses`. May be empty. */
  addresses: string[];
  /** Open and verified. Belongs to the caller, who must close() it. */
  connection: RelayConnection;
}

/** Normalizes both fields for the confirmation page, without any request. Throws ManualPairingError. */
export function parseManualPairing(address: string, code: string): { server: string; code: string } {
  const server = normalizeServerAddress(address);
  if ('problem' in server) throw new ManualPairingError(server.problem);
  const normalized = normalizePairingCode(code);
  if ('problem' in normalized) throw new ManualPairingError(normalized.problem);
  return { server: server.base, code: normalized.code };
}

// ── HTTPS ────────────────────────────────────────────────────────────────

type Reply =
  | { kind: 'reply'; status: number; body: any }
  | { kind: 'redirected' }
  | { kind: 'failed'; certificate: boolean };

const CERTIFICATE_ERROR = /certif|certpath|trust anchor|chain validation|hostname .* not verified|\bssl/i;

/**
 * One JSON exchange with the origin of `url`. React Native's own fetch always follows redirects and
 * would repeat the code to another site. Expo's client can stop at a redirect on both platforms, so
 * each one is checked here before anything is sent again. Rejects only when `signal` aborts.
 */
async function exchange(url: string, body: string | undefined, signal: AbortSignal): Promise<Reply> {
  // An earlier abort sends no event, so without this the request would still go out.
  if (signal.aborted) throw new Error('Aborted');
  const request = new AbortController();
  let stop!: (reply: Reply) => void;
  const stopped = new Promise<Reply>((resolve) => { stop = resolve; });
  const abort = () => stop({ kind: 'failed', certificate: false });
  signal.addEventListener('abort', abort);
  const timer = setTimeout(abort, REQUEST_MS);
  try {
    const sent = send(url, body, request.signal).catch((error): Reply => ({
      kind: 'failed',
      certificate: CERTIFICATE_ERROR.test(String(error?.message ?? error)),
    }));
    // The race also ends a request whose native side never reports the cancellation.
    const reply = await Promise.race([sent, stopped]);
    if (signal.aborted) throw new Error('Aborted');
    return reply;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    request.abort();
  }
}

async function send(url: string, body: string | undefined, signal: AbortSignal): Promise<Reply> {
  const { origin } = new URL(url);
  let target = url;
  for (let redirects = 0; ; redirects++) {
    const response = await fetch(target, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-store',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body,
      credentials: 'omit',
      redirect: 'manual',
      signal,
    });
    const { status } = response;
    const location = response.headers.get('location');
    if ([301, 302, 303, 307, 308].includes(status) && location) {
      const next = new URL(location, target);
      if (next.origin !== origin || next.username || next.password) return { kind: 'redirected' };
      // The other redirects turn a POST into a GET.
      const repeatable = body === undefined || status === 307 || status === 308;
      if (repeatable && redirects < MAX_REDIRECTS) {
        target = next.href;
        continue;
      }
      return { kind: 'reply', status, body: undefined };
    }
    const text = await response.text();
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch { /* not this API */ }
    return { kind: 'reply', status, body: parsed };
  }
}

// ── Pairing ──────────────────────────────────────────────────────────────

/** Statuses of the documented refusals. Any other combination may come from a proxy. */
const refusals: Partial<Record<ManualPairingCode, number>> = {
  busy: 429,
  invalid_request: 400,
  version_mismatch: 426,
  invalid_code: 403,
  code_used: 409,
  code_expired: 410,
  phone_limit: 409,
};
/** Refusals that say what became of the code. The others only say that this request did not use it. */
const conclusive = new Set<ManualPairingCode>(['invalid_code', 'code_used', 'code_expired']);

interface Redeemed {
  pcPublicKey: string;
  name: string;
}

/** What is known about one pairing code. Kept in memory only. */
interface Attempt {
  code: string;
  /** The same for every retry, so that the computer recognizes this phone. */
  secret: Uint8Array;
  /** A request was sent whose result is not known. */
  uncertain: boolean;
  /** Once set, the code is never sent again. */
  redeemed?: Redeemed;
}

function parseRedeemed(body: any): Redeemed | null {
  if (body?.version !== 1 || typeof body.name !== 'string' || !Number.isInteger(body.expires_at)) return null;
  if (typeof body.pc_public_key !== 'string' || !keyPattern.test(body.pc_public_key)) return null;
  return { pcPublicKey: body.pc_public_key, name: body.name };
}

const encodeKey = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

export class ManualPairing {
  private attempt: Attempt | null = null;
  private running: AbortController | null = null;

  /** `phoneKey` is the phone's 32-byte private key, from getPhoneKey(). */
  constructor(private readonly phoneKey: Uint8Array) {}

  /**
   * Checks the address, redeems the code and connects. Call it only after the user confirmed the
   * address. After a failure call it again on the same object: it continues where it stopped, with the
   * same secret. Another code starts over. Rejects only with ManualPairingError.
   */
  async connect(
    address: string, code: string, onStage?: (stage: ManualPairingStage) => void,
  ): Promise<ManualPairingResult> {
    const input = parseManualPairing(address, code);
    if (this.running) throw new ManualPairingError('in_progress');
    if (this.attempt?.code !== input.code) {
      this.attempt = { code: input.code, secret: getRandomBytes(32), uncertain: false };
    }
    const attempt = this.attempt!;
    const controller = new AbortController();
    this.running = controller;
    const { signal } = controller;
    try {
      if (!attempt.redeemed) {
        onStage?.('checking');
        await this.check(input.server, attempt, signal);
        onStage?.('redeeming');
        attempt.redeemed = await this.redeem(input.server, attempt, signal);
        attempt.uncertain = false;
      }
      onStage?.('connecting');
      return await this.open(input.server, attempt.redeemed, attempt.secret, signal);
    } catch (error) {
      if (signal.aborted) throw new ManualPairingError('cancelled', attempt.uncertain || !!attempt.redeemed);
      throw error;
    } finally {
      this.running = null;
    }
  }

  /** Stops connect(), which then rejects with `cancelled`. A connection it already returned stays open. */
  cancel() {
    this.running?.abort();
  }

  /** Confirms that the server knows this way of pairing, before it is sent the code. */
  private async check(server: string, attempt: Attempt, signal: AbortSignal) {
    const reply = await exchange(`${server}/api/phone-pairing`, undefined, signal);
    const fail = (code: ManualPairingCode) => new ManualPairingError(code, attempt.uncertain);
    if (reply.kind === 'redirected') throw fail('redirected');
    if (reply.kind === 'failed') throw fail(reply.certificate ? 'certificate' : 'unreachable');
    if (reply.status !== 200 || reply.body?.phone_pairing !== 1) throw fail('unsupported_server');
  }

  private async redeem(server: string, attempt: Attempt, signal: AbortSignal): Promise<Redeemed> {
    const body = JSON.stringify({
      version: 1,
      code: attempt.code,
      secret_sha256: bytesToHex(sha256(attempt.secret)),
    });
    for (let retried = false; ; retried = true) {
      if (signal.aborted) throw new ManualPairingError('cancelled', attempt.uncertain);
      const wasUncertain = attempt.uncertain;
      attempt.uncertain = true;
      const reply = await exchange(`${server}/api/phone-pairing`, body, signal);
      if (reply.kind === 'redirected') throw new ManualPairingError('redirected', true);
      if (reply.kind === 'reply') {
        const redeemed = reply.status === 200 ? parseRedeemed(reply.body) : null;
        if (redeemed) return redeemed;
        const code = reply.body?.code as ManualPairingCode;
        if (typeof code === 'string' && Object.hasOwn(refusals, code) && refusals[code] === reply.status) {
          if (conclusive.has(code)) {
            attempt.uncertain = false;
            throw new ManualPairingError(code, code === 'code_used');
          }
          // This request did not use the code, but an earlier one still may have.
          if (wasUncertain) throw new ManualPairingError('unknown_result', true);
          attempt.uncertain = false;
          throw new ManualPairingError(code);
        }
      }
      if (retried) throw new ManualPairingError('unknown_result', true);
      await delay(RETRY_DELAY_MS, signal);
    }
  }

  private async open(
    server: string, { pcPublicKey, name }: Redeemed, secret: Uint8Array, signal: AbortSignal,
  ): Promise<ManualPairingResult> {
    try {
      const target = { pcPublicKey, addresses: [], server, bindSecret: encodeKey(secret) };
      const { connection, addresses, hostname } = await openDirect(target, this.phoneKey, signal);
      if (signal.aborted) {
        connection.close();
        throw new ManualPairingError('cancelled', true);
      }
      return { server, pcPublicKey, name, hostname, addresses, connection };
    } catch (error) {
      if (!(error instanceof DirectError)) throw error;
      const code = ((): ManualPairingCode => {
        switch (error.code) {
          case 'phone_authorization_required':
          case 'direct_authorization_required': return 'authorization_expired';
          case 'websocket_unavailable':
          case 'app_update_required': return error.code;
          default: return error.authenticated ? 'not_saved' : 'connection_failed';
        }
      })();
      throw new ManualPairingError(code, true);
    }
  }
}
