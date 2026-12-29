/**
 * Resumable file transfers with the selected computer, in 1 MiB chunks over
 * the same channel as every other request (Wi-Fi, local network or relay).
 * An interrupted transfer continues from the last byte the other side has.
 */
import { Alert, Platform, Share } from 'react-native';
import { create } from 'zustand';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { Directory, File } from 'expo-file-system';
import { downloadDirectory } from './transferCache';
import { type ComputerMeta, ComputerChangedError, requestsForCurrentComputer } from './api';
import TransferDigest, { type Sha256 } from '../modules/transfer-digest';
import { useToastStore } from '../stores/toastStore';

const MIB = 1024 * 1024;
const CHUNK = MIB;
const ATTEMPTS = 8;

interface UploadStatus {
  offset: number;
  size: number;
  path?: string;
}

interface FileStat {
  state: 'ready';
  path: string;
  sha256: string;
  name: string;
  size: number;
  modified?: number | null;
}

/** Errors worth retrying: no answer, a stale offset, or a server failure. */
function transientUpload(err: unknown): boolean {
  if (err instanceof ComputerChangedError) return false;
  const status = (err as { status?: number }).status;
  return status === undefined || status === 409 || status >= 500;
}

function transientDownload(err: unknown): boolean {
  if (!(err instanceof Error) || err instanceof ComputerChangedError || err instanceof SyntaxError || err.name === 'AbortError') return false;
  const { status, relayCode } = err as Error & { status?: number; relayCode?: string };
  if (status !== undefined) return [408, 500, 502, 503, 504].includes(status);
  if (relayCode !== undefined) return ['network', 'request_timeout', 'device_offline'].includes(relayCode);
  // Fetch and untyped connection errors have no HTTP status.
  return /^(network request (failed|timed out)|failed to fetch|fetch failed)\.?$/i.test(err.message)
    || /\bconnection\b.*\b(lost|reset|timed out)\b/i.test(err.message);
}

function confirmDownload(size: number): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert('Download large file?', `This file is ${(size / MIB).toFixed(1)} MiB.`, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Download', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

function wait(attempt: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.min(500 * 2 ** attempt, 15_000)));
}

function abortError(): Error {
  return Object.assign(new Error('Aborted'), { name: 'AbortError' });
}

async function retry<T>(run: () => Promise<T>, transient: (err: unknown) => boolean, signal?: AbortSignal): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    if (signal?.aborted) throw abortError();
    try {
      return await run();
    } catch (err) {
      if (!transient(err) || attempt >= ATTEMPTS) throw err;
      await wait(attempt);
    }
  }
}

/** Sends a local file to the computer's Downloads folder; resolves with its path there. */
export async function uploadFile(
  uri: string,
  name: string,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<string> {
  const { request, requestBytes } = requestsForCurrentComputer();
  const file = new File(uri);
  const size = file.size;
  const { id } = await retry(
    () => request<{ id: string }>('/api/transfers/uploads', { method: 'POST', body: JSON.stringify({ name, size }) }),
    transientUpload, signal,
  );
  const handle = file.open();
  try {
    let status: UploadStatus = { offset: 0, size };
    let failures = 0;
    while (!status.path) {
      if (signal.aborted) throw abortError();
      onProgress(size ? status.offset / size : 0);
      try {
        handle.offset = status.offset;
        const chunk = handle.readBytes(Math.min(CHUNK, size - status.offset));
        const reply = await requestBytes(`/api/transfers/uploads/${id}?offset=${status.offset}`, { method: 'PUT', body: chunk });
        status = JSON.parse(new TextDecoder().decode(reply));
        failures = 0;
      } catch (err) {
        if (!transientUpload(err) || ++failures >= ATTEMPTS) throw err;
        await wait(failures);
        status = await retry(() => request<UploadStatus>(`/api/transfers/uploads/${id}`), transientUpload, signal);
      }
    }
    return status.path;
  } finally {
    handle.close();
  }
}

type Target = ReturnType<typeof requestsForCurrentComputer>;

async function readStat(target: Target, path: string, check: () => void): Promise<FileStat> {
  const url = '/api/transfers/file/stat?path=' + encodeURIComponent(path) + '&digest=1';
  for (;;) {
    const stat = await retry(() => {
      check();
      return target.request<FileStat | { state: 'hashing' }>(url);
    }, transientDownload);
    check();
    if (stat?.state === 'hashing') {
      await new Promise<void>((resolve) => setTimeout(resolve, 1000));
      continue;
    }
    if (stat?.state !== 'ready' || typeof stat.path !== 'string' || !stat.path ||
        typeof stat.name !== 'string' || !Number.isSafeInteger(stat.size) || stat.size < 0 ||
        typeof stat.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(stat.sha256)) {
      throw new Error('Invalid file details from your computer.');
    }
    return stat;
  }
}

function createDownloadHash(): Sha256 {
  // Only an absent module or the web uses JS. Native failures must stop the download.
  if (Platform.OS !== 'web' && TransferDigest !== null) return new TransferDigest.Sha256();
  const hash = sha256.create();
  return {
    update: (bytes) => hash.update(bytes),
    digest: () => bytesToHex(hash.digest()),
    release: () => hash.destroy(),
  };
}

// Rebuild the incremental hash without loading a large cached file into memory.
async function hashLocal(file: File, size: number, hash: Sha256, check: () => void) {
  const handle = file.open();
  try {
    let offset = 0;
    while (offset < size) {
      const bytes = handle.readBytes(Math.min(CHUNK, size - offset));
      if (!bytes.length) throw new Error('Could not read the cached file.');
      hash.update(bytes);
      offset += bytes.length;
      if (offset < size) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        check();
      }
    }
  } finally {
    handle.close();
  }
}

async function fillPart(
  target: Target, stat: FileStat, part: File, check: () => void, onProgress: (fraction: number) => void,
): Promise<boolean> {
  if (!part.exists) part.create();
  let offset = part.size;
  if (offset > stat.size) return false;
  const hash = createDownloadHash();
  try {
    await hashLocal(part, offset, hash, check);
    check();
    const query = 'path=' + encodeURIComponent(stat.path) + '&sha256=' + stat.sha256;
    const handle = part.open();
    try {
      while (offset < stat.size) {
        onProgress(offset / stat.size);
        const bytes = await retry(() => {
          check();
          return target.requestBytes('/api/transfers/file?' + query + '&offset=' + offset + '&length=' + CHUNK);
        }, transientDownload);
        check();
        if (!bytes.length || bytes.length > Math.min(CHUNK, stat.size - offset)) return false;
        handle.offset = offset;
        handle.writeBytes(bytes);
        hash.update(bytes);
        offset += bytes.length;
      }
    } finally {
      handle.close();
    }
    return part.size === stat.size && hash.digest() === stat.sha256;
  } finally {
    hash.release();
  }
}

// Different links can resolve to the same staging file. Only one active
// download may write it, even when the cards have different paths.
const writers = new Map<string, () => boolean>();

/** Only a verified file can reach the share sheet. */
async function downloadFile(
  path: string, target: Target, isCurrent: () => boolean, onProgress: (fraction: number) => void,
): Promise<string | undefined> {
  const check = () => {
    if (!isCurrent()) throw abortError();
    target.checkComputer();
  };
  // Selection already queried meta. Refresh it on this pinned connection even
  // if the feature list was missing when the computer was selected.
  const meta = await retry(() => {
    check();
    return target.request<ComputerMeta>('/api/meta');
  }, transientDownload);
  check();
  if (meta?.features?.file_digest !== 1) throw new Error('Update Yu on your computer to download files.');

  let previous: File | undefined;
  let changes = 0;
  let mismatches = 0;
  let confirmed = 0;
  for (;;) {
    let claimed: string | undefined;
    try {
      const stat = await readStat(target, path, check);
      check();
      const key = JSON.stringify([target.computer, stat.path, stat.size, stat.sha256]);
      const dir = downloadDirectory(target.computer, key);
      const part = new File(dir, 'download.part');
      if (previous && previous.uri !== part.uri && !writers.has(previous.uri) && previous.exists) previous.delete();
      if (writers.get(part.uri)?.()) throw new Error('This file is already downloading.');
      writers.set(part.uri, isCurrent);
      claimed = part.uri;
      previous = part;

      const name = stat.name.split(/[\\/]/).pop();
      // Preserve the original name even on case-insensitive file systems.
      const destination = name?.toLowerCase() === 'download.part' ? new Directory(dir, 'verified') : dir;
      const file = new File(destination, !name || name === '.' || name === '..' ? 'download' : name);
      if (file.exists) {
        if (file.size === stat.size) {
          const hash = createDownloadHash();
          try {
            await hashLocal(file, stat.size, hash, check);
            check();
            if (hash.digest() === stat.sha256) return file.uri;
          } finally {
            hash.release();
          }
        }
        file.delete();
      }
      if (stat.size > 100 * MIB && stat.size > confirmed) {
        if (!(await confirmDownload(stat.size))) return;
        check();
        confirmed = stat.size;
      }
      destination.create({ idempotent: true, intermediates: true });
      for (;;) {
        const valid = await fillPart(target, stat, part, check, onProgress);
        check();
        if (valid) {
          part.move(file);
          return file.uri;
        }
        part.delete();
        if (++mismatches > 1) throw new Error('File verification failed. Please try again.');
      }
    } catch (err) {
      check();
      const response = err as { status?: number; errorCode?: string };
      if (response?.status !== 409 || response.errorCode !== 'file_changed') throw err;
      if (++changes > 3) throw new Error('The file is changing. Please try again later.');
    } finally {
      if (claimed && writers.get(claimed) === isCurrent) writers.delete(claimed);
    }
  }
}

interface Download {
  progress: number;
  computer?: string;
  done?: boolean;
  error?: boolean;
}

interface TransferState {
  downloads: Record<string, Download>;
  /** Downloads a computer file (or reuses the finished copy) and opens the share sheet. */
  open: (path: string) => Promise<void>;
}

export const useTransferStore = create<TransferState>((set, get) => ({
  downloads: {},
  open: async (path) => {
    // A replacement may itself be replaced, even by a download from the original computer.
    let current = get().downloads[path];
    const isCurrent = () => get().downloads[path] === current;
    const update = (download: Download) => {
      current = download;
      set((s) => ({ downloads: { ...s.downloads, [path]: download } }));
    };
    try {
      const target = requestsForCurrentComputer();
      if (current?.computer === target.computer && !current.done && !current.error) return;
      const onProgress = (progress: number) => update({ progress, computer: target.computer });
      onProgress(0);
      const uri = await downloadFile(path, target, isCurrent, onProgress);
      if (!isCurrent()) return;
      target.checkComputer();
      if (uri === undefined) {
        const downloads = { ...get().downloads };
        delete downloads[path];
        set({ downloads });
        return;
      }
      update({ progress: 1, done: true });
      if (Platform.OS === 'android') {
        // React Native's Android share sheet ignores the URL field.
        const { shareAsync } = await import('expo-sharing');
        target.checkComputer();
        if (isCurrent()) await shareAsync(uri);
      } else if (isCurrent()) {
        await Share.share({ url: uri });
      }
    } catch (err) {
      if (!isCurrent()) return;
      update({ progress: 0, error: true });
      const response = err as { status?: number; errorCode?: string };
      let message = err instanceof Error ? err.message : String(err);
      if (transientDownload(err) && response.status === undefined) message = 'Connect to your computer first.';
      else if (response?.status === 426 && response.errorCode === 'version_mismatch') message = 'Update Yu on your phone.';
      else if (response?.errorCode) message = 'Could not download the file.';
      useToastStore.getState().show(message, 'error');
    }
  },
}));
