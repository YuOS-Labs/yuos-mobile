// In-memory stand-in for expo-file-system's File / Directory / Paths. Paths are
// joined with the library's own code (src/pathUtilities), so a file name that
// would leave its folder on a phone leaves it here too.
import { PathUtilities } from '../../node_modules/expo-file-system/src/pathUtilities/index.ts';

/** uri -> bytes for files, uri -> null for directories. */
export const disk = new Map();
export const CACHE = 'file:///data/user/0/os.yu.mobile/cache/';
export const DOCUMENT = 'file:///data/user/0/os.yu.mobile/files/';
/** For tests: empties the disk, leaving the two app folders every phone has. */
export function reset() {
  disk.clear();
  disk.set(CACHE, null);
  disk.set(DOCUMENT, null);
}
reset();

const uriOf = (part) => (typeof part === 'string' ? part : part.uri);
const withSlash = (uri) => (uri.endsWith('/') ? uri : `${uri}/`);
const parentOf = (uri) => new Directory(uri.replace(/\/+$/, '').replace(/[^/]*$/, ''));
const nameOf = (uri) => decodeURIComponent(uri.replace(/\/+$/, '').split('/').pop());

export class Directory {
  constructor(...parts) { this.uri = withSlash(PathUtilities.join(...parts.map(uriOf))); }
  get name() { return nameOf(this.uri); }
  get exists() { return disk.get(this.uri) === null; }
  get parentDirectory() { return parentOf(this.uri); }
  create(options = {}) {
    if (this.exists) {
      if (options.idempotent) return;
      throw new Error('Directory already exists');
    }
    const parent = this.parentDirectory;
    if (!parent.exists) {
      if (!options.intermediates || parent.uri === this.uri) throw new Error(`No such directory: ${parent.uri}`);
      parent.create({ intermediates: true });
    }
    disk.set(this.uri, null);
  }
  delete() { for (const uri of [...disk.keys()]) if (uri.startsWith(this.uri)) disk.delete(uri); }
  list() {
    const names = new Set();
    for (const uri of disk.keys()) {
      if (uri !== this.uri && uri.startsWith(this.uri)) names.add(uri.slice(this.uri.length).split('/')[0]);
    }
    return [...names].map((name) => {
      const child = this.uri + name;
      return disk.get(`${child}/`) === null ? new Directory(child) : new File(child);
    });
  }
}

class Handle {
  constructor(uri) { this.uri = uri; this.offset = 0; }
  get size() { return disk.get(this.uri).length; }
  readBytes(length) {
    const bytes = disk.get(this.uri).slice(this.offset, this.offset + length);
    this.offset += bytes.length;
    return bytes;
  }
  writeBytes(bytes) {
    const old = disk.get(this.uri);
    const next = new Uint8Array(Math.max(old.length, this.offset + bytes.length));
    next.set(old);
    next.set(bytes, this.offset);
    disk.set(this.uri, next);
    this.offset += bytes.length;
  }
  close() {}
}

export class File {
  constructor(...parts) { this.uri = PathUtilities.join(...parts.map(uriOf)); }
  get name() { return nameOf(this.uri); }
  get exists() { return disk.get(this.uri) instanceof Uint8Array; }
  get size() { return this.exists ? disk.get(this.uri).length : 0; }
  get parentDirectory() { return parentOf(this.uri); }
  create() {
    if (this.exists) throw new Error('File already exists');
    if (disk.get(this.uri) === null || disk.get(`${this.uri}/`) === null) throw new Error(`Is a directory: ${this.uri}`);
    if (!this.parentDirectory.exists) throw new Error(`No such directory: ${this.parentDirectory.uri}`);
    disk.set(this.uri, new Uint8Array(0));
  }
  delete() { disk.delete(this.uri); }
  open() {
    if (!this.exists) throw new Error('File does not exist');
    return new Handle(this.uri);
  }
  bytes() { return disk.get(this.uri); }
}

export class Paths extends PathUtilities {
  static get cache() { return new Directory(CACHE); }
  static get document() { return new Directory(DOCUMENT); }
}
