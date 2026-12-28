import { parsePairingAddress } from '../services/api';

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
    if (raw.startsWith('yuos://bind?')) {
      const query = raw.slice('yuos://bind?'.length);
      // The claim service reads only the part between the first two question marks.
      if (/[?#]/.test(query)) return null;
      const params = new URLSearchParams(query);
      const pairingId = field(params, 'p');
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(pairingId) || !field(params, 'k').trim() || !field(params, 't').trim()) return null;
      return { kind: 'cloud', pairingId };
    }
    const value = JSON.parse(raw);
    return lan(value?.url, value?.code);
  } catch {
    return null;
  }
}
