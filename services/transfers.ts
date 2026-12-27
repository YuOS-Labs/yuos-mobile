/**
 * Resumable file transfers with the selected computer, in 1 MiB chunks over
 * the same channel as every other request (Wi-Fi, local network or relay).
 * An interrupted transfer continues from the last byte the other side has.
 */
import { Share } from 'react-native';
import { create } from 'zustand';
import { Directory, File, Paths } from 'expo-file-system';
import { ComputerChangedError, requestsForCurrentComputer } from './api';
import { useToastStore } from '../stores/toastStore';

const CHUNK = 1024 * 1024;
const ATTEMPTS = 8;

interface UploadStatus {
  offset: number;
  size: number;
  path?: string;
}

interface FileStat {
  name: string;
  size: number;
  modified?: number | null;
}

/** Errors worth retrying: no answer, a stale offset, or a server failure. */
function transient(err: unknown): boolean {
  if (err instanceof ComputerChangedError) return false;
  const status = (err as { status?: number }).status;
  return status === undefined || status === 409 || status >= 500;
}

function wait(attempt: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.min(500 * 2 ** attempt, 15_000)));
}

function abortError(): Error {
  return Object.assign(new Error('Aborted'), { name: 'AbortError' });
}

async function retry<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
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
    signal,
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
        if (!transient(err) || ++failures >= ATTEMPTS) throw err;
        await wait(failures);
        status = await retry(() => request<UploadStatus>(`/api/transfers/uploads/${id}`), signal);
      }
    }
    return status.path;
  } finally {
    handle.close();
  }
}

function hash(text: string): string {
  let value = 5381;
  for (let i = 0; i < text.length; i++) value = ((value * 33) ^ text.charCodeAt(i)) >>> 0;
  return value.toString(16);
}

/** Fetches a computer file into the cache, continuing a partial copy; resolves with its local URI. */
async function downloadFile(path: string, onProgress: (fraction: number) => void): Promise<string> {
  const { request, requestBytes } = requestsForCurrentComputer();
  const query = `path=${encodeURIComponent(path)}`;
  const stat = await retry(() => request<FileStat>(`/api/transfers/file/stat?${query}`));
  const dir = new Directory(Paths.cache, 'transfers', hash(`${path}|${stat.size}|${stat.modified}`));
  dir.create({ idempotent: true, intermediates: true });
  // Keep the computer's file name from directing writes outside this transfer folder.
  const name = stat.name.split(/[\\/]/).pop();
  const file = new File(dir, !name || name === '.' || name === '..' ? 'download' : name);
  if (!file.exists) file.create();
  const handle = file.open();
  try {
    let offset = handle.size ?? 0;
    while (offset < stat.size) {
      onProgress(offset / stat.size);
      const bytes = await retry(() => requestBytes(`/api/transfers/file?${query}&offset=${offset}&length=${CHUNK}`));
      if (!bytes.length) throw new Error('The file changed on your computer.');
      handle.offset = offset;
      handle.writeBytes(bytes);
      offset += bytes.length;
    }
  } finally {
    handle.close();
  }
  return file.uri;
}

interface Download {
  progress: number;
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
    const current = get().downloads[path];
    if (current && !current.done && !current.error) return;
    const update = (download: Download) => set((s) => ({ downloads: { ...s.downloads, [path]: download } }));
    update({ progress: 0 });
    try {
      const uri = await downloadFile(path, (progress) => update({ progress }));
      update({ progress: 1, done: true });
      await Share.share({ url: uri });
    } catch (err) {
      update({ progress: 0, error: true });
      useToastStore.getState().show(err instanceof Error ? err.message : String(err), 'error');
    }
  },
}));
