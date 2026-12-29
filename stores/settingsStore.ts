import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import { DEFAULT_LOCK_TIMEOUT_MS, LOCK_TIMEOUT_OPTIONS } from '../lib/lockPolicy';

export type ColorSchemePreference = 'light' | 'dark' | 'system';

const COLOR_SCHEME_KEY = 'yu_color_scheme';
const BIOMETRIC_KEY = 'yu_biometric_enabled';
const BIOMETRIC_TIMEOUT_KEY = 'yu_biometric_lock_timeout_ms';

interface LoadSettingsOptions {
  userId?: string | null;
}

interface SettingsState {
  speechLanguage: string;
  colorScheme: ColorSchemePreference;
  biometricEnabled: boolean;
  biometricLockTimeoutMs: number;
  lockRead: 'pending' | 'ready' | 'failed';
  isLoading: boolean;
  isSettingsModalOpen: boolean;

  loadSettings: (options?: LoadSettingsOptions) => Promise<void>;
  setSpeechLanguage: (lang: string) => void;
  setColorScheme: (scheme: ColorSchemePreference) => Promise<void>;
  setBiometricEnabled: (enabled: boolean) => Promise<void>;
  setBiometricLockTimeoutMs: (ms: number) => Promise<void>;
  openSettingsModal: () => void;
  closeSettingsModal: () => void;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  speechLanguage: 'auto',
  colorScheme: 'system',
  biometricEnabled: false,
  biometricLockTimeoutMs: DEFAULT_LOCK_TIMEOUT_MS,
  lockRead: 'pending',
  isLoading: false,
  isSettingsModalOpen: false,

  openSettingsModal: () => set({ isSettingsModalOpen: true }),
  closeSettingsModal: () => set({ isSettingsModalOpen: false }),

  loadSettings: async () => {
    set({ isLoading: true });
    try {
      const [savedScheme, biometricValue, timeoutValue] = await Promise.all([
        SecureStore.getItemAsync(COLOR_SCHEME_KEY),
        SecureStore.getItemAsync(BIOMETRIC_KEY),
        SecureStore.getItemAsync(BIOMETRIC_TIMEOUT_KEY),
      ]);

      let parsedTimeout: number | null = null;
      if (timeoutValue !== null) {
        const n = Number(timeoutValue);
        if (Number.isFinite(n) && LOCK_TIMEOUT_OPTIONS.some((o) => o.ms === n)) {
          parsedTimeout = n;
        }
      }

      set({
        ...(savedScheme ? { colorScheme: savedScheme as ColorSchemePreference } : {}),
        // Only a successful explicit disable can turn off an enabled lock.
        biometricEnabled: get().biometricEnabled || biometricValue === 'true',
        biometricLockTimeoutMs: parsedTimeout ?? DEFAULT_LOCK_TIMEOUT_MS,
        lockRead: 'ready',
      });
    } catch {
      set({ lockRead: 'failed' });
    } finally {
      set({ isLoading: false });
    }
  },

  setSpeechLanguage: (lang) => {
    set({ speechLanguage: lang });
  },

  setColorScheme: async (scheme) => {
    set({ colorScheme: scheme });
    await SecureStore.setItemAsync(COLOR_SCHEME_KEY, scheme);
  },

  setBiometricEnabled: async (enabled) => {
    await SecureStore.setItemAsync(BIOMETRIC_KEY, String(enabled));
    set({ biometricEnabled: enabled });
  },

  setBiometricLockTimeoutMs: async (ms) => {
    await SecureStore.setItemAsync(BIOMETRIC_TIMEOUT_KEY, String(ms));
    set({ biometricLockTimeoutMs: ms });
  },
}));
