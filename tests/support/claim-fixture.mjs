// What the claim suites share about the records of M6.
import crypto from 'node:crypto';

/**
 * The phone's stable id of a computer, written a second time: `pc:` and the first 32 hex
 * characters of the SHA-256 of its raw public key. The cloud's device id is not this id.
 */
export const pcIdOf = (publicKey) => `pc:${crypto.createHash('sha256').update(Buffer.from(publicKey, 'base64url')).digest('hex').slice(0, 32)}`;
