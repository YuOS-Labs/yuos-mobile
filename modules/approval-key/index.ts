import { requireOptionalNativeModule } from 'expo';

export type UnlockMethod = 'face' | 'fingerprint' | 'passcode';

interface ApprovalKeyModule {
  method(): UnlockMethod | null;
  deviceName(): string;
  /** Returns the public key: base64url of the uncompressed P-256 point. */
  createKey(tag: string, method: UnlockMethod): Promise<string>;
  /** Signs base64url data. Rejects with code CANCELLED, AUTH_FAILED or KEY_INVALID. */
  sign(tag: string, method: UnlockMethod, data: string, reason: string): Promise<string>;
  deleteKey(tag: string): Promise<void>;
}

/** Null on the web, where a phone cannot approve requests. */
export default requireOptionalNativeModule<ApprovalKeyModule>('ApprovalKey');
