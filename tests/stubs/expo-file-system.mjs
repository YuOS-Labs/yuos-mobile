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
function makeParents(directory) {
  if (directory.exists) return;
  const parent = directory.parentDirectory;
  if (parent.uri === directory.uri) throw new Error(`Cannot create ${directory.uri}`);
  makeParents(parent);
  disk.set(directory.uri, null);
}

export class Directory {
  constructor(...parts) { this.uri = withSlash(PathUtilities.join(...parts.map(uriOf))); }
  get name() { return nameOf(this.uri); }
  get exists() { return disk.get(this.uri) === null; }
  get parentDirectory() { return parentOf(this.uri); }
  /** Options as in expo-file-system 19: intermediates, overwrite, idempotent. */
  create(options = {}) {
    if (disk.get(this.uri.slice(0, -1)) instanceof Uint8Array) throw new Error(`A file is in the way: ${this.uri}`);
    if (this.exists) {
      if (options.overwrite) this.delete();
      else if (options.idempotent) return;
      else throw new Error('Directory already exists');
    }
    if (!this.parentDirectory.exists) {
      if (!options.intermediates) throw new Error(`No such directory: ${this.parentDirectory.uri}`);
      makeParents(this.parentDirectory);
    }
    disk.set(this.uri, null);
  }
  delete() {
    for (const uri of [...disk.keys()]) if (uri.startsWith(this.uri)) disk.delete(uri);
  }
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
  /** Options as in expo-file-system 19: intermediates, overwrite. */
  create(options = {}) {
    if (this.uri.endsWith('/') || disk.get(`${this.uri}/`) === null) throw new Error(`Is a directory: ${this.uri}`);
    if (this.exists && !options.overwrite) throw new Error('File already exists');
    if (!this.parentDirectory.exists) {
      if (!options.intermediates) throw new Error(`No such directory: ${this.parentDirectory.uri}`);
      makeParents(this.parentDirectory);
    }
    disk.set(this.uri, new Uint8Array(0));
  }
  delete() { disk.delete(this.uri); }
  open() {
    if (!this.exists) throw new Error('File does not exist');
    return new Handle(this.uri);
  }
  bytes() { return disk.get(this.uri); }
  bytesSync() { return disk.get(this.uri); }
  /** As in expo-file-system 19: into a folder or to a file, and never over a file that is there. */
  move(destination) {
    if (!this.exists) throw new Error(`No such file: ${this.uri}`);
    const target = destination instanceof Directory ? new File(destination, this.name) : destination;
    if (!target.parentDirectory.exists) throw new Error(`No such directory: ${target.parentDirectory.uri}`);
    if (target.exists || disk.get(`${target.uri}/`) === null) throw new Error(`Already exists: ${target.uri}`);
    const bytes = disk.get(this.uri);
    disk.delete(this.uri);
    disk.set(target.uri, bytes);
    this.uri = target.uri;
  }
  rename(name) {
    if (!name || name === '.' || name === '..' || /[\/\\]/.test(name)) throw new Error(`Not a file name: ${name}`);
    this.move(new File(this.parentDirectory, name));
  }
}

export class Paths extends PathUtilities {
  static get cache() { return new Directory(CACHE); }
  static get document() { return new Directory(DOCUMENT); }
}
