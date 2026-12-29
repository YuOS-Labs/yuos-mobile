import { requireOptionalNativeModule } from 'expo';

/** One synchronous digest per download or cached file. Expo SharedObject supplies release(). */
export interface Sha256 {
  update(bytes: Uint8Array): void;
  digest(): string;
  release(): void;
}

interface TransferDigestModule {
  Sha256: new () => Sha256;
}

export default requireOptionalNativeModule<TransferDigestModule>('TransferDigest');
