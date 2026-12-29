// Stands in for the native modules that the app looks up through `expo`. A phone in these tests
// has none until a test puts one into `modules`, so a lookup gives null, as it does on the web.
import { createHash } from 'node:crypto';

/** Module name -> native module. */
export const modules = new Map();
export const requireOptionalNativeModule = (name) => modules.get(name) ?? null;
export function requireNativeModule(name) {
  const found = requireOptionalNativeModule(name);
  if (!found) throw new Error(`Cannot find native module '${name}'`);
  return found;
}

/** One entry for each Sha256 made: { chunks, digests, released }. `chunks` are copies of what `update` was given. */
export const hashers = [];
/** Called before the native code does its work; may throw as the native code would, or (`digest`) return another result. */
export const hooks = { construct: null, update: null, digest: null };

/** The TransferDigest module: only a hash. It knows nothing of files, requests or expected values. */
export const TransferDigest = {
  Sha256: class Sha256 {
    #hash = createHash('sha256');
    #record = { chunks: [], digests: 0, released: 0 };
    constructor() {
      hooks.construct?.();
      hashers.push(this.#record);
    }
    #use() {
      // As with every SharedObject: after release() there is no native object behind this one.
      if (this.#record.released) throw new Error('The native Sha256 object was already released');
    }
    update(bytes) {
      this.#use();
      if (!(bytes instanceof Uint8Array)) throw new TypeError('update() takes a Uint8Array');
      hooks.update?.(this.#record, bytes);
      this.#record.chunks.push(Buffer.from(bytes));
      this.#hash.update(bytes);
    }
    digest() {
      this.#use();
      this.#record.digests++;
      const replaced = hooks.digest?.(this.#record);
      return replaced ?? this.#hash.digest('hex');
    }
    release() { this.#record.released++; }
  },
};

export function reset() {
  modules.clear();
  hashers.length = 0;
  Object.assign(hooks, { construct: null, update: null, digest: null });
}
