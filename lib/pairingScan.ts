import { parsePairingClaim } from './pairingClaim';

type PairingScan =
  | { kind: 'direct'; pcPublicKey: string; secret: string; addresses: string[] }
  | { kind: 'update' }
  | { kind: 'lan'; url: string; code: string }
  | { kind: 'cloud'; pairingId: string };

function lan(url: unknown, code: unknown): PairingScan | null {
  if (typeof url !== 'string' || typeof code !== 'string' || !code.trim()) return null;
  // Match parsePairingAddress without loading the API client and cloud state on scan.
  const value = url.trim();
  if (!/^https?:\/\/[^/\\\s]/i.test(value) || /[?#]/.test(value)) return null;
  const parsed = new URL(value);
  if (parsed.username || parsed.password) return null;
  return { kind: 'lan', url, code };
}

function field(params: URLSearchParams, name: string) {
  const values = params.getAll(name);
  return values.length === 1 ? values[0] : '';
}

const directPrefix = 'yuos://lan?';
// As in pairingClaim, 32 bytes leave two unused bits in the last base64url character.
const keyPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

/** `IPv4:port` with a private or link-local address. */
export function isLanAddress(address: string) {
  const parts = address.split(':');
  if (parts.length !== 2) return false;
  const [ip, port] = parts;
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) return false;

  const octets = ip.split('.');
  if (octets.length !== 4 || !octets.every((n) => /^(0|[1-9]\d{0,2})$/.test(n) && Number(n) <= 255)) return false;
  const [first, second] = octets.map(Number);
  return first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254);
}

function direct(raw: string): PairingScan | null {
  // The prefix and literal query alphabet are ASCII, so each character is one UTF-8 byte.
  if (raw.length > 512) return null;
  const query = raw.slice(directPrefix.length);
  if (/[^A-Za-z0-9_.,:=&-]/.test(query) || query.split('&').length !== 4) return null;
  const params = new URLSearchParams(query);
  const version = field(params, 'v');
  const pcPublicKey = field(params, 'k');
  const secret = field(params, 't');
  const addresses = field(params, 'a').split(',');
  if (!/^[1-9]\d*$/.test(version) || !keyPattern.test(pcPublicKey) || !keyPattern.test(secret)) return null;
  if (addresses.length > 4 || !addresses.every(isLanAddress)) return null;
  if (version !== '1') return { kind: 'update' };
  return { kind: 'direct', pcPublicKey, secret, addresses };
}

export function parsePairingScan(raw: string): PairingScan | null {
  try {
    if (raw.startsWith(directPrefix)) return direct(raw);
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
