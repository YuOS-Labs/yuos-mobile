import type { Pairing } from './tokenStorage';

// Metro resolves webPairing.web.ts in the browser. Native requests always use a pc: id.
export function setBrowserPairing(_next: Pairing | null) {}
export function getPairingState(): Pairing | null { return null; }

export function parsePairingAddress(_address: string): { baseUrl: string; requiresConfirmation: boolean } {
  throw new Error('Use a QR code or a 12-character pairing code.');
}

export async function exchangeToken(_baseUrl: string, _code: string): Promise<Pairing> {
  throw new Error('Use a QR code or a 12-character pairing code.');
}

export async function getAccess(_forceRefresh = false): Promise<{ baseUrl: string; token: string }> {
  throw new Error('Not connected to a computer');
}
