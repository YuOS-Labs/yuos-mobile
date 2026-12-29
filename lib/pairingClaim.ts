const prefix = 'yuos://bind?';
// For 32 bytes, the last base64url character has two unused bits. Both must be zero.
const keyPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

/** Validate the same fields before showing the confirmation and before sending a claim. */
export function parsePairingClaim(raw: string) {
  if (!raw.startsWith(prefix)) return null;
  const query = raw.slice(prefix.length);
  if (/[?#]/.test(query)) return null;

  const params = new URLSearchParams(query);
  const p = params.getAll('p');
  const k = params.getAll('k');
  const t = params.getAll('t');
  if (p.length !== 1 || k.length !== 1 || t.length !== 1) return null;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(p[0]) || !keyPattern.test(k[0]) || !keyPattern.test(t[0])) return null;
  return { pairingId: p[0], pcPublicKey: k[0], secret: t[0] };
}
