import { create } from 'zustand';
import {
  getPairing,
  getSelectedComputer,
  removeComputerState,
  removePairing,
  savePairing,
  saveSelectedComputer,
  setComputerScope,
} from '../services/tokenStorage';
import {
  exchangeToken,
  getMeta,
  normalizeBaseUrl,
  resetAppViews,
  setCloudComputer,
  setPairing,
  type ComputerMeta,
} from '../services/api';
import * as cloud from '../services/cloud';
import type { CloudAccount, CloudComputer } from '../services/cloud';
import { useChatStore } from './chatStore';
import { useCalendarStore } from './calendarStore';
import { useNoteStore } from './noteStore';
import { useTodoStore } from './todoStore';
import { useWorkspaceStore } from './workspaceStore';
import { useAgentStore } from './agentStore';
import { closeAgentChat } from '../services/agentChat';

/**
 * The selected Yu computer: on the local network (`id` is its address) or
 * bound to the Yu account (`id` is its device id).
 */
export interface Computer {
  id: string;
  kind: 'lan' | 'cloud';
  baseUrl: string;
  hostname: string;
  model: string;
  provider: string;
  version: string;
}

interface AuthState {
  computer: Computer | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  account: CloudAccount | null;
  computers: CloudComputer[];
  /** Address of the stored LAN pairing, which stays available beside cloud computers. */
  lanAddress: string | null;

  pair: (address: string, code: string) => Promise<Computer>;
  disconnect: () => Promise<void>;
  restoreToken: () => Promise<void>;

  signIn: (email: string, password: string) => Promise<void>;
  beginSignUp: (email: string, password: string) => Promise<void>;
  verifyEmail: (email: string, code: string) => Promise<void>;
  resendVerification: (email: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  resetPassword: (email: string, code: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  refreshComputers: () => Promise<void>;
  addComputer: (qr: string) => Promise<CloudComputer>;
  removeComputer: (id: string) => Promise<void>;
  selectComputer: (id: string) => Promise<void>;
  selectLan: () => Promise<void>;
}

function withMeta(computer: Computer, meta: ComputerMeta): Computer {
  // A cloud computer keeps the name it was bound with, which the Computers list also shows.
  const hostname = computer.kind === 'cloud' ? computer.hostname : meta.hostname;
  return { ...computer, hostname, model: meta.model, provider: meta.provider, version: meta.version };
}

function lanComputer(baseUrl: string): Computer {
  return { id: baseUrl, kind: 'lan', baseUrl, hostname: new URL(baseUrl).hostname, model: '', provider: '', version: '' };
}

function cloudComputer(c: CloudComputer): Computer {
  return { id: c.id, kind: 'cloud', baseUrl: '', hostname: c.name, model: '', provider: '', version: '' };
}

export const useAuthStore = create<AuthState>((set, get) => {
  /** Points every API client and per-computer store at `computer`. */
  const activate = (computer: Computer | null) => {
    setCloudComputer(computer?.kind === 'cloud' ? computer.id : null);
    setComputerScope(computer?.kind === 'cloud' ? computer.id : null);
    resetAppViews();
    useChatStore.getState().resetForAuthChange();
    useCalendarStore.setState({ events: [] });
    useTodoStore.setState({ todos: [] });
    useNoteStore.getState().reset();
    useWorkspaceStore.setState({ workspaces: [], sessions: null, workspaceId: null });
    closeAgentChat();
    useAgentStore.getState().reset();
    set({ computer, isAuthenticated: !!computer });
  };

  const loadMeta = async () => {
    const current = get().computer;
    if (!current) return;
    try {
      const meta = await getMeta();
      if (get().computer?.id === current.id) set({ computer: withMeta(current, meta) });
    } catch {
      // The computer may be offline; keep the selection.
    }
  };

  const acceptAccount = async (account: CloudAccount) => {
    set({ account });
    cloud.registerPush(account).catch((e) => console.warn('[push] register failed', e));
    await get().refreshComputers();
  };

  return {
    computer: null,
    isAuthenticated: false,
    isLoading: true,
    account: null,
    computers: [],
    lanAddress: null,

    pair: async (address: string, code: string) => {
      const baseUrl = normalizeBaseUrl(address);
      const pairing = await exchangeToken(baseUrl, code.trim());
      setPairing(pairing);
      setCloudComputer(null);
      try {
        const computer = withMeta(lanComputer(baseUrl), await getMeta());
        await savePairing(pairing);
        await saveSelectedComputer('lan');
        activate(computer);
        set({ lanAddress: baseUrl });
        return computer;
      } catch (err) {
        setPairing(null);
        throw err;
      }
    },

    /** Leaves the current computer: forgets a LAN pairing, or returns to the computer list. */
    disconnect: async () => {
      const current = get().computer;
      activate(null);
      await saveSelectedComputer(null);
      if (current?.kind === 'lan') {
        setPairing(null);
        set({ lanAddress: null });
        await removePairing();
      }
    },

    restoreToken: async () => {
      const [pairing, account, computers, selected] = await Promise.all([
        getPairing().catch(() => null),
        cloud.getAccount().catch(() => null),
        cloud.getComputers().catch(() => []),
        getSelectedComputer().catch(() => null),
      ]);
      if (pairing) setPairing(pairing);
      set({ account, computers });
      const chosen = account ? computers.find((c) => c.id === selected) : undefined;
      if (chosen) activate(cloudComputer(chosen));
      else if (pairing && (selected === 'lan' || !account)) activate(lanComputer(pairing.baseUrl));
      set({ isLoading: false, lanAddress: pairing?.baseUrl ?? null });
      loadMeta();
      if (account) {
        get().refreshComputers().catch(() => {});
        cloud.registerPush(account).catch((e) => console.warn('[push] register failed', e));
      }
    },

    signIn: async (email, password) => acceptAccount(await cloud.signIn(email, password)),
    beginSignUp: async (email, password) => cloud.beginSignUp(email, password),
    verifyEmail: async (email, code) => acceptAccount(await cloud.verifyEmail(email, code)),
    resendVerification: async (email) => cloud.resendVerification(email),
    requestPasswordReset: async (email) => cloud.requestPasswordReset(email),
    resetPassword: async (email, code, password) => cloud.resetPassword(email, code, password),

    signOut: async () => {
      const account = get().account;
      if (get().computer?.kind === 'cloud') {
        activate(null);
        await saveSelectedComputer(null);
      }
      if (account) await cloud.signOut(account);
      set({ account: null, computers: [] });
    },

    deleteAccount: async () => {
      const account = get().account;
      if (!account) return;
      await cloud.deleteAccount(account);
      if (get().computer?.kind === 'cloud') {
        activate(null);
        await saveSelectedComputer(null);
      }
      set({ account: null, computers: [] });
    },

    refreshComputers: async () => {
      const account = get().account;
      if (!account) return;
      try {
        set({ computers: await cloud.refreshComputers(account) });
      } catch (err) {
        if (err instanceof cloud.CloudError && err.status === 401) {
          await get().signOut();
          return;
        }
        throw err;
      }
    },

    addComputer: async (qr) => {
      const account = get().account;
      if (!account) throw new Error('Sign in to add a computer.');
      const added = await cloud.claimComputer(account, qr);
      set({ computers: await cloud.getComputers() });
      return added;
    },

    removeComputer: async (id) => {
      const account = get().account;
      if (!account) return;
      await cloud.removeComputer(account, id);
      await removeComputerState(id);
      if (get().computer?.id === id) {
        activate(null);
        await saveSelectedComputer(null);
      }
      set({ computers: await cloud.getComputers() });
    },

    selectComputer: async (id) => {
      try {
        await cloud.connectComputer(id);
      } finally {
        set({ computers: await cloud.getComputers() });
      }
      const chosen = get().computers.find((c) => c.id === id);
      if (!chosen) return;
      await saveSelectedComputer(id);
      activate(cloudComputer(chosen));
      loadMeta();
    },

    selectLan: async () => {
      const address = get().lanAddress;
      if (!address) return;
      await saveSelectedComputer('lan');
      activate(lanComputer(address));
      loadMeta();
    },
  };
});
