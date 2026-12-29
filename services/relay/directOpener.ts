import type { DirectChannel } from '../../lib/computerBindings';
import { RelayError, type RelayConnection } from './transport';

type DirectOpener = (
  target: DirectChannel & { pcPublicKey: string; bindSecret?: string },
  phoneKey: Uint8Array,
  signal?: AbortSignal,
) => Promise<{ connection: RelayConnection; addresses: string[]; hostname: string }>;

let opener: DirectOpener | undefined;

/** Installed at native startup. Web and relay-only builds need no direct transport. */
export function registerDirectOpener(fn: DirectOpener): void {
  opener = fn;
}

async function openWithin(
  open: DirectOpener, target: DirectChannel & { pcPublicKey: string }, phoneKey: Uint8Array,
  signal: AbortSignal, timeout: number,
) {
  if (signal.aborted) throw new RelayError('network');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timeoutId = setTimeout(cancel, timeout);
  signal.addEventListener('abort', cancel);
  const interrupted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(new RelayError('network')), { once: true });
  });
  try {
    const opening = open(target, phoneKey, controller.signal).then((result) => {
      // Some platforms can finish opening a socket after abort() has returned.
      if (controller.signal.aborted) result.connection.close();
      if (result.connection.disconnected || controller.signal.aborted) throw new RelayError('network');
      return result;
    });
    const result = await Promise.race([opening, interrupted]);
    if (controller.signal.aborted) {
      result.connection.close();
      throw new RelayError('network');
    }
    return result;
  } finally {
    clearTimeout(timeoutId);
    signal.removeEventListener('abort', cancel);
  }
}

/** Reconnect with the pinned key only. The LAN budget covers all known addresses together. */
export async function reopenDirect(
  pcPublicKey: string, direct: DirectChannel, phoneKey: Uint8Array, signal: AbortSignal,
) {
  const open = opener;
  if (!open) throw new RelayError('network');
  if (direct.addresses.length) {
    try {
      return await openWithin(open, { pcPublicKey, addresses: direct.addresses, server: null }, phoneKey, signal, 3000);
    } catch (error) {
      if (!direct.server || signal.aborted) throw error;
    }
  }
  if (!direct.server) throw new RelayError('network');
  return openWithin(open, { pcPublicKey, addresses: [], server: direct.server }, phoneKey, signal, 10_000);
}
