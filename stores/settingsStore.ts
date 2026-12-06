import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import { DEFAULT_LOCK_TIMEOUT_MS, LOCK_TIMEOUT_OPTIONS } from '../lib/lockPolicy';

export type ColorSchemePreference = 'light' | 'dark' | 'system';

const COLOR_SCHEME_KEY = 'yu_color_scheme';
const BIOMETRIC_KEY = 'yu_biometric_enabled';
const BIOMETRIC_TIMEOUT_KEY = 'yu_biometric_lock_timeout_ms';

interface LoadSettingsOptions {
  userId?: string | null;
  allowLegacyBiometricFallback?: boolean;
}

function userScopedKey(base: string, userId: string): string {
  return `${base}_${userId.replace(/[^A-Za-z0-9._-]/g, "_")}`;
}

interface SettingsState {
  speechLanguage: string;
  colorScheme: ColorSchemePreference;
  biometricEnabled: boolean;
  biometricLockTimeoutMs: number;
  settingsUserId: string | null;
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
  settingsUserId: null,
  isLoading: false,
  isSettingsModalOpen: false,

  openSettingsModal: () => set({ isSettingsModalOpen: true }),
  closeSettingsModal: () => set({ isSettingsModalOpen: false }),

  loadSettings: async (options) => {
    set({ isLoading: true });
    const userId = options && 'userId' in options
      ? options.userId ?? null
      : get().settingsUserId;
    try {
      const biometricKey = userId ? userScopedKey(BIOMETRIC_KEY, userId) : null;
      const biometricTimeoutKey = userId ? userScopedKey(BIOMETRIC_TIMEOUT_KEY, userId) : null;

      const [savedScheme, savedBiometric, savedTimeout] = await Promise.all([
        SecureStore.getItemAsync(COLOR_SCHEME_KEY),
        biometricKey ? SecureStore.getItemAsync(biometricKey) : Promise.resolve(null),
        biometricTimeoutKey ? SecureStore.getItemAsync(biometricTimeoutKey) : Promise.resolve(null),
      ]);

      let biometricValue = savedBiometric;
      let timeoutValue = savedTimeout;

      if (
        userId &&
        options?.allowLegacyBiometricFallback &&
        (biometricValue === null || timeoutValue === null)
      ) {
        const [legacyBiometric, legacyTimeout] = await Promise.all([
          SecureStore.getItemAsync(BIOMETRIC_KEY),
          SecureStore.getItemAsync(BIOMETRIC_TIMEOUT_KEY),
        ]);

        if (legacyBiometric !== null) {
          biometricValue = legacyBiometric;
          await SecureStore.setItemAsync(userScopedKey(BIOMETRIC_KEY, userId), legacyBiometric);
          await SecureStore.deleteItemAsync(BIOMETRIC_KEY);
        }

        if (legacyTimeout !== null && timeoutValue === null) {
          timeoutValue = legacyTimeout;
          await SecureStore.setItemAsync(userScopedKey(BIOMETRIC_TIMEOUT_KEY, userId), legacyTimeout);
          await SecureStore.deleteItemAsync(BIOMETRIC_TIMEOUT_KEY);
        }
      }

      let parsedTimeout: number | null = null;
      if (timeoutValue !== null) {
        const n = Number(timeoutValue);
        if (Number.isFinite(n) && LOCK_TIMEOUT_OPTIONS.some((o) => o.ms === n)) {
          parsedTimeout = n;
        }
      }

      set({
        ...(savedScheme ? { colorScheme: savedScheme as ColorSchemePreference } : {}),
        biometricEnabled: userId ? biometricValue === 'true' : false,
        biometricLockTimeoutMs: parsedTimeout ?? DEFAULT_LOCK_TIMEOUT_MS,
        settingsUserId: userId,
      });

    } catch {
      set({
        biometricEnabled: false,
        biometricLockTimeoutMs: DEFAULT_LOCK_TIMEOUT_MS,
        settingsUserId: userId,
      });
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
    const userId = get().settingsUserId;
    if (!userId) {
      throw new Error('Cannot update App Lock before the user session is loaded.');
    }
    set({ biometricEnabled: enabled, settingsUserId: userId });
    await SecureStore.setItemAsync(userScopedKey(BIOMETRIC_KEY, userId), String(enabled));
  },

  setBiometricLockTimeoutMs: async (ms) => {
    const userId = get().settingsUserId;
    if (!userId) {
      throw new Error('Cannot update App Lock before the user session is loaded.');
    }
    set({ biometricLockTimeoutMs: ms, settingsUserId: userId });
    await SecureStore.setItemAsync(userScopedKey(BIOMETRIC_TIMEOUT_KEY, userId), String(ms));
  },

}));
