import { create } from 'zustand';
import { Platform } from 'react-native';
import {
  getPairing,
  getSelectedComputer,
  removePairing,
  savePairing,
  saveSelectedComputer,
  setComputerScope,
} from '../services/tokenStorage';
import {
  getMeta,
  getPairingState,
  resetAppViews,
  setApprovalVersion,
  setCloudComputer,
  setPairing,
  type ComputerMeta,
} from '../services/api';
import { exchangeToken, parsePairingAddress } from '../services/webPairing';
import * as cloud from '../services/cloud';
import type { CloudAccount, CloudComputer, Device, DirectComputer } from '../services/cloud';
import { RelayError, type RelayConnection } from '../services/relay/transport';
import { useLockStore } from './lockStore';
import { useChatStore } from './chatStore';
import { useCalendarStore } from './calendarStore';
import { useNoteStore } from './noteStore';
import { useWorkspaceStore } from './workspaceStore';
import { useAgentStore } from './agentStore';
import { closeAgentChat } from '../services/agentChat';

/**
 * Native computers use the encrypted API client ('cloud') with a stable pc: id
 * on both channels. The browser's in-memory manual pairing still uses 'lan'.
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
  otherBindings: Device[];
  legacyPairingRemoved: boolean;
  bindingNotice: 'removed' | 'rebound' | null;
  /** Browser-only manual pairing. */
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
  addDirectComputer: (input: DirectComputer, verified?: RelayConnection) => Promise<CloudComputer>;
  removeComputer: (id: string) => Promise<void>;
  removeDirectComputer: (id: string) => Promise<void>;
  removeOtherBinding: (deviceId: string) => Promise<void>;
  selectComputer: (id: string, expectedDeviceId?: string) => Promise<void>;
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

function usableComputer(computers: CloudComputer[], id: string | null, account: CloudAccount | null) {
  return computers.find((c) => c.id === id && (c.direct || (account && c.cloud?.scanned
    && !c.cloud.keyChanged && (c.cloud.authorized || c.cloud.bindSecret))));
}

function visibleComputers(computers: CloudComputer[], account: CloudAccount | null) {
  // An account read may be unavailable, or this build may have cloud access disabled.
  // Leave the stored channels intact and only offer direct computers in that case.
  return account ? computers : computers.filter((c) => c.direct).map((c) => ({
    ...c, cloud: null, online: false, authorized: true, keyChanged: undefined, bindSecret: undefined,
  }));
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

  let selectionVersion = 0;
  let selecting: string | null = null;
  let selectionWrites = Promise.resolve();
  const persistSelection = (id: string | null, version: number) => {
    const write = selectionWrites.then(async () => {
      if (version !== selectionVersion) return;
      await saveSelectedComputer(id);
      // A newer selection may have started while this write was in Keychain.
      // Keep the last active computer if that new handshake ultimately fails.
      if (version !== selectionVersion) await saveSelectedComputer(get().computer?.id ?? null);
    });
    selectionWrites = write.catch(() => {});
    return write;
  };

  const beginSelection = (id: string | null) => {
    if (selecting && selecting !== id && selecting !== get().computer?.id) cloud.closeRelay(selecting);
    selecting = id;
    return ++selectionVersion;
  };

  const syncComputers = async (fromList = false) => {
    const { account } = get();
    const computers = visibleComputers(await cloud.getComputers(), account);
    if (get().account !== account) return;
    const otherBindings = account ? cloud.getOtherBindings() : [];
    const removed = fromList && get().computers.find((b) =>
      b.cloud && !computers.some((c) => c.id === b.id && c.cloud));
    if (removed) {
      const rebound = otherBindings.some((d) => d.pc_public_key === removed.pc_public_key);
      set({ bindingNotice: rebound ? 'rebound' : 'removed' });
    }
    set({ computers, otherBindings });
    const current = get().computer;
    if (current?.kind !== 'cloud') return;
    const chosen = usableComputer(computers, current.id, account);
    if (!chosen) {
      activate(null);
      if (!selecting || selecting === current.id) await persistSelection(null, beginSelection(null));
    } else if (current.hostname !== chosen.name) {
      set({ computer: { ...current, hostname: chosen.name } });
    }
  };

  cloud.onBindingsChanged(() => { syncComputers().catch(() => {}); });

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
    beginSelection(null);
    set({ account, otherBindings: [], bindingNotice: null });
    await syncComputers();
    if (get().account !== account) return;
    cloud.registerPush(account).catch(() => {});
    await get().refreshComputers();
  };

  const signOuts = new Map<CloudAccount | null, Promise<void>>();

  const finishSignOut = async () => {
    beginSelection(null);
    set({ account: null, otherBindings: [], bindingNotice: null });
    await selectionWrites;
    if (get().account) return;
    await syncComputers();
    // The lock screen must leave no active computer behind, even a direct one.
    if (useLockStore.getState().signOutState === 'busy' && !get().account) await get().disconnect();
  };

  const checkSelection = (id: string, expectedDeviceId?: string) => {
    const { computers, account } = get();
    const chosen = usableComputer(computers, id, account);
    // A tap is tied to one cloud binding. The same pc: id may still have a
    // working direct channel after this binding was removed or replaced.
    if (expectedDeviceId !== undefined && (!account || chosen?.cloud?.device_id !== expectedDeviceId
      || chosen.cloud.keyChanged || !chosen.cloud.authorized)) {
      throw new RelayError('phone_authorization_required');
    }
    if (chosen) return chosen;
    if (computers.find((c) => c.id === id)?.cloud?.keyChanged) throw new RelayError('computer_key_changed');
    throw new RelayError('phone_authorization_required');
  };

  return {
    computer: null,
    activation: 0,
    isAuthenticated: false,
    isLoading: true,
    account: null,
    computers: [],
    otherBindings: [],
    legacyPairingRemoved: false,
    bindingNotice: null,
    lanAddress: null,

    pair: async (address, code, options) => {
      if (Platform.OS !== 'web') throw new Error('Generate a new 12-character pairing code on the computer.');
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

    /** Disconnecting an encrypted computer keeps both of its saved channels. */
    disconnect: async () => {
      const version = beginSelection(null);
      const current = get().computer;
      if (current?.kind === 'cloud') cloud.closeRelay(current.id);
      activate(null);
      await persistSelection(null, version);
      if (current?.kind === 'lan') {
        setPairing(null);
        set({ lanAddress: null });
        await removePairing(current.baseUrl);
      }
    },

    restoreToken: async () => {
      const version = beginSelection(null);
      if (Platform.OS === 'web') {
        const pairing = await getPairing().catch(() => null);
        if (version !== selectionVersion) return;
        setPairing(pairing);
        if (pairing) activate(lanComputer(pairing.baseUrl));
        else if (get().computer) activate(null);
        set({ isLoading: false, lanAddress: pairing?.baseUrl ?? null });
        loadMeta();
        return;
      }
      setPairing(null);
      let legacyPairingRemoved = false;
      const [savedAccount, savedComputers, selected] = await Promise.all([
        cloud.CLOUD_SERVER ? cloud.getAccount().catch(() => undefined) : undefined,
        cloud.getComputers().catch(() => undefined),
        getSelectedComputer().catch(() => null),
        getPairing(() => { legacyPairingRemoved = true; }).catch(() => null),
      ]);
      if (version !== selectionVersion) return;
      const account = savedAccount ?? null;
      const computers = visibleComputers(savedComputers ?? [], account);
      set({ account, computers, legacyPairingRemoved, lanAddress: null });
      // Only a previously selected, locally claimed entry may translate a legacy id.
      const legacy = selected && selected !== 'lan' && !selected.startsWith('pc:')
        ? computers.find((c) => c.cloud?.device_id === selected) : undefined;
      const chosen = usableComputer(computers, legacy?.id ?? selected, account);
      if (chosen) activate(cloudComputer(chosen));
      else if (get().computer) activate(null);
      // A failed Keychain read cannot establish that the saved selection is obsolete.
      if (savedAccount !== undefined && savedComputers !== undefined && selected && selected !== chosen?.id) {
        persistSelection(chosen?.id ?? null, version).catch(() => {});
      }
      set({ isLoading: false });
      loadMeta();
      if (account) {
        get().refreshComputers().catch(() => {});
        cloud.registerPush(account).catch(() => {});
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
        beginSelection(null);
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
      if (!account) return syncComputers();
      try {
        await cloud.refreshComputers(account);
      } catch (err) {
        if (get().account !== account) return;
        if (err instanceof cloud.CloudError && err.status === 401) {
          await get().signOut();
          return;
        }
        // A key change can be known in memory even if the keychain write failed.
        await syncComputers().catch(() => {});
        throw err;
      }
      if (get().account === account) await syncComputers(true);
    },

    addComputer: async (qr) => {
      const account = get().account;
      if (!account) throw new Error('Sign in to add a computer.');
      const added = await cloud.claimComputer(account, qr);
      if (get().account === account) set({ bindingNotice: null });
      await syncComputers();
      if (get().account !== account) throw new Error('The account has changed.');
      return added;
    },

    addDirectComputer: async (input, verified) => {
      const added = await cloud.saveDirectComputer(input, verified);
      await syncComputers();
      return added;
    },

    removeComputer: async (id) => {
      const account = get().account;
      if (!account) return;
      await cloud.removeComputer(account, id);
      await syncComputers();
    },

    removeDirectComputer: async (id) => {
      await cloud.removeDirectComputer(id);
      await syncComputers();
    },

    removeOtherBinding: async (deviceId) => {
      const account = get().account;
      if (!account) return;
      await cloud.removeOtherBinding(account, deviceId);
      await syncComputers();
    },

    selectComputer: async (id, expectedDeviceId) => {
      checkSelection(id, expectedDeviceId);
      const version = beginSelection(id);
      try {
        try {
          await cloud.connectComputer(id);
        } finally {
          if (version === selectionVersion) await syncComputers();
        }
        if (version !== selectionVersion) return;
        checkSelection(id, expectedDeviceId);
        await persistSelection(id, version);
        if (version !== selectionVersion) return;
        let chosen: CloudComputer;
        try {
          chosen = checkSelection(id, expectedDeviceId);
        } catch (error) {
          // A claim can disappear while Keychain is writing the notification's selection.
          await persistSelection(get().computer?.id ?? null, version);
          throw error;
        }
        // Opening the current computer again also resets its pages. Its details stay until they are read again.
        const current = get().computer;
        activate(current?.id === id ? { ...current, hostname: chosen.name } : cloudComputer(chosen));
        loadMeta();
      } finally {
        if (version === selectionVersion) selecting = null;
      }
    },

    selectLan: async () => {
      if (Platform.OS !== 'web') return;
      const address = get().lanAddress;
      if (!address) return;
      await saveSelectedComputer('lan');
      activate(lanComputer(address));
      loadMeta();
    },
  };
});
