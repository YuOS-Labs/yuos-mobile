import { create } from 'zustand';
import { getPairing, removePairing, savePairing } from '../services/tokenStorage';
import {
  exchangeToken,
  getMeta,
  normalizeBaseUrl,
  resetAppViews,
  setPairing,
  type ComputerMeta,
} from '../services/api';
import { useChatStore } from './chatStore';

/** The paired Yu computer. `id` is its address, which identifies it locally. */
export interface Computer {
  id: string;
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

  pair: (address: string, code: string) => Promise<Computer>;
  disconnect: () => Promise<void>;
  restoreToken: () => Promise<void>;
}

function toComputer(baseUrl: string, meta: ComputerMeta): Computer {
  return {
    id: baseUrl,
    baseUrl,
    hostname: meta.hostname,
    model: meta.model,
    provider: meta.provider,
    version: meta.version,
  };
}

export const useAuthStore = create<AuthState>((set) => ({
  computer: null,
  isAuthenticated: false,
  isLoading: true,

  pair: async (address: string, code: string) => {
    const baseUrl = normalizeBaseUrl(address);
    const pairing = await exchangeToken(baseUrl, code.trim());
    setPairing(pairing);
    try {
      const computer = toComputer(baseUrl, await getMeta());
      await savePairing(pairing);
      resetAppViews();
      useChatStore.getState().resetForAuthChange();
      set({ computer, isAuthenticated: true });
      return computer;
    } catch (err) {
      setPairing(null);
      throw err;
    }
  },

  disconnect: async () => {
    setPairing(null);
    resetAppViews();
    useChatStore.getState().resetForAuthChange();
    set({ computer: null, isAuthenticated: false });
    await removePairing();
  },

  restoreToken: async () => {
    const pairing = await getPairing().catch(() => null);
    if (!pairing) {
      set({ isLoading: false });
      return;
    }
    setPairing(pairing);
    const computer: Computer = {
      id: pairing.baseUrl,
      baseUrl: pairing.baseUrl,
      hostname: new URL(pairing.baseUrl).hostname,
      model: '',
      provider: '',
      version: '',
    };
    set({ computer, isAuthenticated: true, isLoading: false });
    try {
      set({ computer: toComputer(pairing.baseUrl, await getMeta()) });
    } catch {
      // The computer may be offline; keep the stored pairing.
    }
  },
}));
