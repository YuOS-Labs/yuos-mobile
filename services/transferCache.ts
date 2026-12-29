import { Directory, Paths } from 'expo-file-system';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

function hash(value: string) {
  return bytesToHex(sha256(utf8ToBytes(value)));
}

// Keep the full transfer hash and record its owner on disk, including for partial files.
// requestsForCurrentComputer captures the stable pc:id or legacy cloud:id / lan:baseUrl.
export function downloadDirectory(computer: string, key: string) {
  return new Directory(Paths.cache, 'transfers', hash(key), hash(computer));
}

export function clearDownloads(computer: string) {
  const root = new Directory(Paths.cache, 'transfers');
  if (!root.exists) return;
  const owner = hash(computer);
  for (const entry of root.list()) {
    if (!(entry instanceof Directory) || !/^[0-9a-f]{64}$/.test(entry.name)) continue;
    const directory = new Directory(entry, owner);
    if (!directory.exists) continue;
    directory.delete();
    if (entry.list().length === 0) entry.delete();
  }
}
