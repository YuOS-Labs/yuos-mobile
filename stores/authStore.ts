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
  getPairingState,
  parsePairingAddress,
  resetAppViews,
  setApprovalVersion,
  setCloudComputer,
  setPairing,
  type ComputerMeta,
} from '../services/api';
import * as cloud from '../services/cloud';
import type { CloudAccount, CloudComputer } from '../services/cloud';
import { RelayError } from '../services/relay/transport';
import { useChatStore } from './chatStore';
import { useCalendarStore } from './calendarStore';
import { useNoteStore } from './noteStore';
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
  features?: ComputerMeta['features'];
}

interface AuthState {
  computer: Computer | null;
  activation: number;
  isAuthenticated: boolean;
  isLoading: boolean;
  account: CloudAccount | null;
  computers: CloudComputer[];
  /** Address of the stored LAN pairing, which stays available beside cloud computers. */
  lanAddress: string | null;

  pair: (address: string, code: string, options?: { allowInsecureHttp?: boolean }) => Promise<Computer>;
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
  return { ...computer, hostname, model: meta.model, provider: meta.provider, version: meta.version, features: meta.features };
}

function lanComputer(baseUrl: string): Computer {
  return { id: baseUrl, kind: 'lan', baseUrl, hostname: new URL(baseUrl).hostname, model: '', provider: '', version: '' };
}

function cloudComputer(c: CloudComputer): Computer {
  return { id: c.id, kind: 'cloud', baseUrl: '', hostname: c.name, model: '', provider: '', version: '' };
}

function usableComputer(computers: CloudComputer[], id: string | null) {
  return computers.find((c) => c.id === id && c.scanned === true && !c.keyChanged);
}

export const useAuthStore = create<AuthState>((set, get) => {
  /** Points every API client and per-computer store at `computer`. */
  const activate = (computer: Computer | null) => {
    setCloudComputer(computer?.kind === 'cloud' ? computer.id : null);
    setApprovalVersion(computer?.features?.approval_statement);
    setComputerScope(computer?.kind === 'cloud' ? computer.id : null);
    resetAppViews();
    useChatStore.getState().resetForAuthChange();
    useCalendarStore.getState().reset();
    useNoteStore.getState().reset();
    useWorkspaceStore.setState({ workspaces: [], sessions: null, workspaceId: null });
    closeAgentChat();
    useAgentStore.getState().reset();
    // Reopening the same computer also clears its views.
    set((s) => ({ computer, isAuthenticated: !!computer, activation: computer ? s.activation + 1 : s.activation }));
  };

  const applyRefreshedComputers = (computers: CloudComputer[]) => {
    set({ computers });
    const current = get().computer;
    if (current?.kind === 'cloud' && !usableComputer(computers, current.id)) activate(null);
  };

  const loadMeta = async () => {
    const current = get().computer;
    if (!current) return;
    try {
      const meta = await getMeta();
      if (get().computer === current) {
        // A card may already have started the follow-up read while this request was in flight.
        if (meta.features?.approval_statement !== undefined) setApprovalVersion(meta.features.approval_statement);
        set({ computer: withMeta(current, meta) });
      }
    } catch {
      // The computer may be offline; keep the selection.
    }
  };

  const acceptAccount = async (account: CloudAccount) => {
    set({ account });
    cloud.registerPush(account).catch((e) => console.warn('[push] register failed', e));
    await get().refreshComputers();
  };

  const signOuts = new Map<CloudAccount | null, Promise<void>>();
  const selectionWrites = new Set<Promise<void>>();

  const finishSignOut = async () => {
    // Stop pending selections before clearing the last id they could have written.
    applyRefreshedComputers([]);
    const pending = selectionWrites.size > 0;
    if (pending) await Promise.allSettled(selectionWrites);
    if (get().computer?.kind !== 'lan') await saveSelectedComputer(null);
    else if (pending) await saveSelectedComputer('lan');
    if (get().computer?.kind === 'cloud') activate(null);
    set({ account: null, computers: [] });
  };

  const checkSelection = (id: string) => {
    const chosen = get().computers.find((c) => c.id === id);
    if (chosen?.keyChanged) throw new RelayError('computer_key_changed');
    if (chosen && chosen.scanned !== true) throw new RelayError('phone_authorization_required');
    return chosen;
  };

  return {
    computer: null,
    activation: 0,
    isAuthenticated: false,
    isLoading: true,
    account: null,
    computers: [],
    lanAddress: null,

    pair: async (address, code, options) => {
      const { baseUrl, requiresConfirmation } = parsePairingAddress(address);
      if (requiresConfirmation && options?.allowInsecureHttp !== true) {
        throw new Error('Confirm the unencrypted connection before pairing.');
      }
      const pairing = await exchangeToken(baseUrl, code.trim());
      const previous = getPairingState();
      setPairing(pairing);
      setCloudComputer(null);
      try {
        const computer = withMeta(lanComputer(baseUrl), await getMeta());
        const selected = await getSelectedComputer();
        await saveSelectedComputer('lan');
        try {
          await savePairing(pairing, previous);
        } catch (err) {
          await saveSelectedComputer(selected);
          throw err;
        }
        activate(computer);
        set({ lanAddress: baseUrl });
        return computer;
      } catch (err) {
        setPairing(previous);
        const current = get().computer;
        setCloudComputer(current?.kind === 'cloud' ? current.id : null);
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
        await removePairing(current.baseUrl);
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
      const chosen = account ? usableComputer(computers, selected) : undefined;
      if (chosen) activate(cloudComputer(chosen));
      else if (pairing && (selected === 'lan' || !account)) activate(lanComputer(pairing.baseUrl));
      else if (get().computer) activate(null);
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

    signOut: () => {
      const account = get().account;
      const pending = signOuts.get(account);
      if (pending) return pending;
      const isCurrent = () => get().account === account;
      // Register before changing state so a concurrent 401 joins this sign-out.
      const operation = Promise.resolve().then(async () => {
        if (!isCurrent()) return;
        if (get().computer?.kind === 'cloud') {
          activate(null);
          await saveSelectedComputer(null);
        }
        if (account && isCurrent()) await cloud.signOut(account, isCurrent);
        if (isCurrent()) await finishSignOut();
      }).finally(() => signOuts.delete(account));
      signOuts.set(account, operation);
      return operation;
    },

    deleteAccount: async () => {
      const account = get().account;
      if (!account) return;
      const isCurrent = () => get().account === account;
      try {
        await cloud.deleteAccount(account, isCurrent);
      } catch (err) {
        if (!isCurrent()) return;
        throw err;
      }
      if (isCurrent()) await finishSignOut();
    },

    refreshComputers: async () => {
      const account = get().account;
      if (!account) return;
      let computers: CloudComputer[];
      try {
        computers = await cloud.refreshComputers(account);
      } catch (err) {
        if (get().account !== account) return;
        if (err instanceof cloud.CloudError && err.status === 401) {
          await get().signOut();
          return;
        }
        // A key change can be known in memory even if the keychain write failed.
        const local = await cloud.getComputers().catch(() => null);
        if (get().account !== account) return;
        if (local) applyRefreshedComputers(local);
        throw err;
      }
      if (get().account === account) applyRefreshedComputers(computers);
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
      const account = get().account;
      try {
        await cloud.connectComputer(id);
      } finally {
        // A refresh or sign-out may have replaced the list during this read.
        const previous = get().computers;
        const computers = await cloud.getComputers();
        if (get().account === account && get().computers === previous) set({ computers });
      }
      if (get().account !== account || !checkSelection(id)) return;
      const write = saveSelectedComputer(id);
      selectionWrites.add(write);
      try {
        await write;
      } finally {
        selectionWrites.delete(write);
      }
      if (get().account !== account) return;
      const chosen = checkSelection(id);
      if (!chosen) return;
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
