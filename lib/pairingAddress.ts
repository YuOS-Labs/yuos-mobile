export type AddressProblem = 'http_address' | 'invalid_address';

const MAX_BYTES = 2048;

/**
 * Normalizes the server address typed by the user to `https://host[:port][/path]`, without a trailing
 * slash. The checks run on the text because URL silently repairs malformed input.
 */
export function normalizeServerAddress(input: string): { base: string } | { problem: AddressProblem } {
  const invalid = { problem: 'invalid_address' } as const;
  const text = input.trim();
  if (/^http:/i.test(text)) return { problem: 'http_address' };
  const address = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  if (/[\s\\?#\x00-\x1f\x7f]|%(?![\da-f]{2})/i.test(address)) return invalid;

  const authority = /^https:\/\/([^/]+)/i.exec(address)?.[1] ?? '';
  const match = /^(?:\[[\da-f:.]+\]|[^[\]:@%]+)(?::(\d{1,5}))?$/i.exec(authority);
  if (!match) return invalid;
  if (match[1] !== undefined && (Number(match[1]) < 1 || Number(match[1]) > 65535)) return invalid;

  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return invalid;
  }
  if (url.protocol !== 'https:' || !url.hostname) return invalid;
  const base = `https://${url.host}${url.pathname}`.replace(/\/+$/, '');
  if (new TextEncoder().encode(base).length > MAX_BYTES) return invalid;
  return { base };
}
