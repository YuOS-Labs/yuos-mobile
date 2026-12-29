import { parsePairingAddress } from '../services/api';
import { parsePairingClaim } from './pairingClaim';

type PairingScan =
  | { kind: 'lan'; url: string; code: string }
  | { kind: 'cloud'; pairingId: string };

function lan(url: unknown, code: unknown): PairingScan | null {
  if (typeof url !== 'string' || typeof code !== 'string' || !code.trim()) return null;
  parsePairingAddress(url);
  return { kind: 'lan', url, code };
}

function field(params: URLSearchParams, name: string) {
  const values = params.getAll(name);
  return values.length === 1 ? values[0] : '';
}

export function parsePairingScan(raw: string): PairingScan | null {
  try {
    if (raw.startsWith('yuos://pair?')) {
      const params = new URLSearchParams(raw.slice('yuos://pair?'.length));
      return lan(field(params, 'url'), field(params, 'code'));
    }
    const claim = parsePairingClaim(raw);
    if (claim) return { kind: 'cloud', pairingId: claim.pairingId };
    const value = JSON.parse(raw);
    return lan(value?.url, value?.code);
  } catch {
    return null;
  }
}
