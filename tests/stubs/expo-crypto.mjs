import crypto from 'node:crypto';
export const getRandomBytes = (n) => new Uint8Array(crypto.randomBytes(n));
export const randomUUID = () => crypto.randomUUID();
