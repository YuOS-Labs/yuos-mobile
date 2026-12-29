import { isLanAddress } from '../../lib/pairingScan';
import { getPhoneKey } from '../../services/cloud';
import {
  ManualPairing, ManualPairingError, normalizePairingCode, normalizeServerAddress, parseManualPairing,
  type ManualPairingStage,
} from '../../services/manualPairing';
import { DirectError, openDirect, type DirectTarget } from '../../services/relay/direct';

export type VerifiedDirect = {
  pc_public_key: string;
  name: string;
  addresses: string[];
  server: string | null;
};

export type ExistingComputer = { pcPublicKey: string; name: string };
export type Target =
  | { kind: 'manual'; server: string; code: string }
  | ({ kind: 'scan' } & DirectTarget)
  | ({ kind: 'change' } & ExistingComputer & DirectTarget);

export function isOldToken(code: string) {
  const parsed = normalizePairingCode(code);
  return 'problem' in parsed && parsed.problem === 'old_token';
}

/** Only an already paired computer can be reached by typing a local socket address. */
export function inputTarget(address: string, code: string, existing?: ExistingComputer): Target {
  if (!existing) {
    // Older QR codes can have both an HTTP address and a long-lived token.
    if (isOldToken(code)) throw new ManualPairingError('old_token');
    return { kind: 'manual', ...parseManualPairing(address, code) };
  }

  const value = address.trim();
  const { pcPublicKey, name } = existing;
  if (isLanAddress(value)) {
    return { kind: 'change', pcPublicKey, name, addresses: [value], server: null };
  }
  // Public IPv4 servers can omit https:// too. Reject ambiguous leading zeros before URL
  // can reinterpret a mistyped local socket as a different address.
  if (/^\d+(?:\.\d+){3}:\d+$/.test(value) && /(?:^|[.:])0\d/.test(value)) {
    throw new ManualPairingError('invalid_address');
  }
  const server = normalizeServerAddress(value);
  if ('problem' in server) throw new ManualPairingError(server.problem);
  return { kind: 'change', pcPublicKey, name, addresses: [], server: server.base };
}

/** One per page. Retries, including after editing the server, keep the same redemption secret. */
export class PairingSession {
  private manual?: ManualPairing;
  private key?: Promise<Uint8Array>;
  private possiblyUsedCode?: string;

  codeMayBeUsed(input: string) {
    const parsed = normalizePairingCode(input);
    return 'code' in parsed && parsed.code === this.possiblyUsedCode;
  }

  async verify(
    target: Target, signal: AbortSignal, onStage: (stage: ManualPairingStage) => void,
  ): Promise<VerifiedDirect> {
    this.key ??= getPhoneKey().catch((error) => {
      this.key = undefined;
      throw error;
    });
    const key = await this.key;
    if (signal.aborted) throw new ManualPairingError('cancelled');

    // Both services check direct authorization and /api/meta. Even a late success hands us
    // ownership of a live connection. Close it before returning anything to the page.
    if (target.kind === 'manual') {
      const pairing = this.manual ??= new ManualPairing(key);
      const cancel = () => pairing.cancel();
      signal.addEventListener('abort', cancel);
      try {
        const result = await pairing.connect(target.server, target.code, (stage) => {
          if (stage === 'redeeming' || stage === 'connecting') this.possiblyUsedCode = target.code;
          if (!signal.aborted) onStage(stage);
        });
        result.connection.close();
        return {
          pc_public_key: result.pcPublicKey,
          name: result.name || result.hostname,
          addresses: result.addresses,
          server: result.server,
        };
      } catch (error) {
        if (error instanceof ManualPairingError) {
          this.possiblyUsedCode = error.codeMayBeUsed ? target.code : undefined;
        }
        throw error;
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    }

    onStage('connecting');
    const result = await openDirect(target, key, signal);
    result.connection.close();
    return {
      pc_public_key: target.pcPublicKey,
      name: target.kind === 'change' ? target.name : result.hostname,
      // Editing changes just the verified endpoint. An empty list on an
      // HTTPS edit lets the registry retain the saved LAN addresses.
      addresses: target.kind === 'change' ? target.addresses : result.addresses,
      server: target.server,
    };
  }
}

export function connectionFailure(error: unknown, target: Target): {
  message: string; retry: boolean; clearCode?: boolean;
} {
  if (error instanceof ManualPairingError) {
    return { message: error.message, retry: error.action === 'retry', clearCode: error.action === 'new_code' };
  }
  if (error instanceof DirectError) {
    const changing = target.kind === 'change';
    switch (error.code) {
      case 'phone_authorization_required':
      case 'direct_authorization_required':
        return { retry: false, message: changing
          ? 'This phone is not authorized for a direct connection. Pair it with the computer again.'
          : 'Generate a new QR code on the computer and scan it again.' };
      case 'computer_key_changed':
      case 'handshake_failed':
        return { retry: false, message: changing
          ? 'This address does not match the saved computer. Check the address or pair again.'
          : 'This computer does not match the QR code. Check the computer and scan again.' };
      case 'app_update_required':
        return { retry: false, message: 'Update the app to connect to this computer.' };
      case 'websocket_unavailable':
        return { retry: true, message: new ManualPairingError('websocket_unavailable').message };
    }
    if (error.authenticated) {
      return { retry: true, message: 'The computer authorized this phone, but verification could not finish. Try again.' };
    }
  }
  return { retry: true, message: 'Could not connect. Check the address and your network, then try again.' };
}
