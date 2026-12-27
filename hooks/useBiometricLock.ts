import { useEffect, useRef } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { useSettingsStore } from '../stores/settingsStore';
import { useAuthStore } from '../stores/authStore';
import { useLockStore } from '../stores/lockStore';
import { shouldRequireAuth } from '../lib/lockPolicy';
import { detectBiometricLabel } from '../lib/biometricLabel';

const LAST_BACKGROUND_KEY = 'yu_lock_last_backgrounded_at';

// A return that requires fresh auth can precede the previous prompt's result.
// Both the hook and the imperative retry must reject that stale result.
let authGeneration = 0;

function userScopedKey(base: string, userId: string): string {
  return `${base}_${userId.replace(/[^A-Za-z0-9._-]/g, '_')}`;
}

/**
 * Persistent wall time of the last background transition. This record alone
 * cannot establish how long the app was away across a process restart.
 *
 * Stored via SecureStore for parity with other settings; the timestamp
 * isn't sensitive but using the same store keeps the API surface small.
 */
async function readLastBackgroundedAt(userId: string): Promise<number | null> {
  try {
    const raw = await SecureStore.getItemAsync(userScopedKey(LAST_BACKGROUND_KEY, userId));
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

async function writeLastBackgroundedAt(userId: string, ms: number): Promise<void> {
  try {
    await SecureStore.setItemAsync(userScopedKey(LAST_BACKGROUND_KEY, userId), String(ms));
  } catch {
    /* best-effort */
  }
}

async function clearLastBackgroundedAt(userId?: string | null): Promise<void> {
  try {
    if (userId) {
      await SecureStore.deleteItemAsync(userScopedKey(LAST_BACKGROUND_KEY, userId));
    }
    await SecureStore.deleteItemAsync(LAST_BACKGROUND_KEY);
  } catch {
    /* best-effort */
  }
}

/**
 * Let the system ask for the device passcode when biometrics are unavailable.
 * Without a screen lock, authentication fails and the app stays locked.
 */
async function runAuthPrompt(): Promise<boolean> {
  if (Platform.OS === 'web') return true;
  try {
    const [hasHardware, isEnrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    const label = hasHardware && isEnrolled ? await detectBiometricLabel() : null;
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: label ? `Unlock Yu with ${label}` : 'Unlock Yu',
      fallbackLabel: 'Use Passcode',
      disableDeviceFallback: false,
    });
    return Boolean(result?.success);
  } catch {
    return false;
  }
}

/**
 * Drives the biometric app lock. Owns all auth attempts (single driver) and
 * the lock state machine in `useLockStore`. The dumb `<AuthLockOverlay />`
 * just reads `status` and calls `requestUnlock()`.
 *
 * Mounted once from the AuthGate.
 *
 * Apple-recommended lifecycle mapping (UIKit → React Native AppState):
 *   willResignActive       ↔ AppState 'inactive'
 *     → show privacy shield, do NOT touch auth state.
 *       (Triggered by Face ID overlay itself, Control Center, banners.)
 *   didEnterBackground     ↔ AppState 'background'
 *     → record timestamp; mark "we really went away".
 *   didBecomeActive        ↔ AppState 'active'
 *     → remove privacy shield. Only evaluate the lock policy if we passed
 *       through 'background' since the last 'active'. Otherwise this is just
 *       a transient flicker (Face ID overlay, Control Center) and we must
 *       NOT re-prompt — that's the loop bug.
 */
export function useBiometricLock() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isAuthLoading = useAuthStore((s) => s.isLoading);
  const userId = useAuthStore((s) => s.computer?.id ?? null);
  const settingsLoading = useSettingsStore((s) => s.isLoading);
  const settingsUserId = useSettingsStore((s) => s.settingsUserId);

  // Keep both readings together. The monotonic clock is local to this process.
  const lastBgRef = useRef<{ wall: number; monotonic: number } | null>(null);
  const backgroundAtPromptRef = useRef<typeof lastBgRef.current>(null);
  // True iff AppState has passed through 'background' since the last 'active'.
  // The Face ID system overlay produces active→inactive→active and NEVER
  // 'background'; gating policy evaluation on this flag is what stops the
  // re-prompt loop. This is the React Native equivalent of Apple's pattern
  // of resetting `isAuthenticated` only in `applicationDidEnterBackground`.
  const wentBackgroundRef = useRef(false);
  // Guards re-entrant auth attempts (multiple AppState 'active' fires in
  // quick succession during transient interactions).
  const authInFlightRef = useRef(false);
  // Tracks whether we've already auto-prompted for the current lock session.
  // Reset whenever status transitions to 'unlocked' so the next lock prompts
  // fresh; prevents tight loops on repeated auth failure.
  const promptedThisSessionRef = useRef(false);

  // ─── Bootstrap: decide initial lock state once auth + settings ready ───
  useEffect(() => {
    if (Platform.OS === 'web') {
      useLockStore.getState().setStatus('unlocked');
      return;
    }
    if (isAuthLoading || settingsLoading) return;

    let cancelled = false;
    (async () => {
      const { biometricEnabled, biometricLockTimeoutMs, settingsUserId: loadedSettingsUserId } = useSettingsStore.getState();

      // Not signed in → no lock needed; let the auth flow run.
      if (!isAuthenticated) {
        if (!cancelled) useLockStore.getState().setStatus('unlocked');
        return;
      }

      // Stay pending until we know whether this computer requires a lock.
      if (!userId || loadedSettingsUserId !== userId) return;

      if (!biometricEnabled) {
        if (!cancelled) useLockStore.getState().setStatus('unlocked');
        return;
      }

      const persisted = await readLastBackgroundedAt(userId);

      const lock = shouldRequireAuth({
        enabled: true,
        timeoutMs: biometricLockTimeoutMs,
        lastBackgroundedAt: persisted,
        now: Date.now(),
        isColdStart: true,
      });

      if (cancelled) return;
      if (lock) {
        useLockStore.getState().setStatus('locked');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, isAuthLoading, settingsLoading, userId, settingsUserId]);

  // ─── Reset lock when biometric is disabled or user logs out ───
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const unsub = useSettingsStore.subscribe((state, prev) => {
      if (prev.biometricEnabled && !state.biometricEnabled) {
        useLockStore.getState().reset();
        lastBgRef.current = null;
        wentBackgroundRef.current = false;
        clearLastBackgroundedAt(useAuthStore.getState().computer?.id);
      }
    });
    return unsub;
  }, []);

  // Reset lock state ONLY when the user actually logs out (true → false
  // transition). Using subscribe instead of a useEffect avoids firing on
  // the initial render where `isAuthenticated` is `false` simply because
  // auth restore hasn't completed yet — that previously flipped the lock
  // status from 'pending' to 'unlocked' before the bootstrap could run,
  // which in turn caused the splash screen to hide too early.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const unsub = useAuthStore.subscribe((state, prev) => {
      if (prev.isAuthenticated && !state.isAuthenticated) {
        useLockStore.getState().reset();
        lastBgRef.current = null;
        wentBackgroundRef.current = false;
        clearLastBackgroundedAt(prev.computer?.id);
      }
    });
    return unsub;
  }, []);

  // ─── AppState listener (Apple-recommended lifecycle pattern) ───
  useEffect(() => {
    if (Platform.OS === 'web') return;

    const onChange = async (state: AppStateStatus) => {
      // Re-read settings on every transition — closures would go stale when
      // the user changes settings while the listener is attached.
      const { biometricEnabled, biometricLockTimeoutMs, settingsUserId: loadedSettingsUserId } = useSettingsStore.getState();
      const { isAuthenticated: authed, computer: user } = useAuthStore.getState();
      const lockStore = useLockStore.getState();

      if (!authed) return;
      if (!user?.id || loadedSettingsUserId !== user.id) return;

      // willResignActive equivalent: privacy shield up, but DO NOT mutate
      // the lock state machine. This is what Face ID's own overlay triggers.
      if (state === 'inactive') {
        if (biometricEnabled) lockStore.setPrivacyShield(true);
        return;
      }

      // didEnterBackground equivalent: real backgrounding. Record timestamp
      // and mark that we've actually left, so the next 'active' will
      // re-evaluate the lock policy.
      if (state === 'background') {
        if (biometricEnabled) lockStore.setPrivacyShield(true);
        const ts = Date.now();
        lastBgRef.current = { wall: ts, monotonic: performance.now() };
        wentBackgroundRef.current = true;
        writeLastBackgroundedAt(user.id, ts);
        return;
      }

      // didBecomeActive equivalent.
      if (state === 'active') {
        lockStore.setPrivacyShield(false);
        if (!biometricEnabled) return;

        // Pure flicker (active→inactive→active) — Face ID overlay, Control
        // Center, banners. No policy evaluation; the lock state machine is
        // unchanged.
        if (!wentBackgroundRef.current) return;

        wentBackgroundRef.current = false;

        const background = lastBgRef.current;
        const lock = shouldRequireAuth({
          enabled: true,
          timeoutMs: biometricLockTimeoutMs,
          lastBackgroundedAt: background?.wall ?? null,
          monotonicElapsedMs: background ? performance.now() - background.monotonic : undefined,
          now: Date.now(),
          isColdStart: false,
        });

        const currentStatus = useLockStore.getState().status;
        if (lock && currentStatus === 'unlocked') {
          useLockStore.getState().setStatus('locked');
        } else if (lock && currentStatus === 'unlocking' && background !== backgroundAtPromptRef.current) {
          authGeneration++;
        }
      }
    };

    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, []);

  // ─── Auto-prompt when locked ───
  useEffect(() => {
    if (Platform.OS === 'web') return;

    const unsub = useLockStore.subscribe(async (state, prev) => {
      // Snapshot once for either prompt. Privacy shield changes also notify us.
      if (state.status === 'unlocking') {
        if (prev.status !== 'unlocking') backgroundAtPromptRef.current = lastBgRef.current;
        return;
      }
      if (prev.status === 'unlocking') {
        // A new background event replaces the object, even at the same time.
        if (state.status === 'unlocked' && lastBgRef.current === backgroundAtPromptRef.current) {
          lastBgRef.current = null;
          wentBackgroundRef.current = false;
        }
        backgroundAtPromptRef.current = null;
      }
      if (state.status === 'unlocked') {
        // Fresh session next time we lock.
        promptedThisSessionRef.current = false;
        return;
      }
      if (state.status !== 'locked') return;
      if (promptedThisSessionRef.current) return;
      if (authInFlightRef.current) return;

      const activeUserId = useAuthStore.getState().computer?.id ?? null;
      const currentSettings = useSettingsStore.getState();
      if (
        !activeUserId ||
        currentSettings.settingsUserId !== activeUserId ||
        !currentSettings.biometricEnabled
      ) {
        return;
      }

      promptedThisSessionRef.current = true;
      authInFlightRef.current = true;
      const generation = authGeneration;
      useLockStore.getState().setStatus('unlocking');

      const ok = await runAuthPrompt();
      authInFlightRef.current = false;

      // Re-check: user may have toggled biometric off in the meantime.
      const { biometricEnabled, settingsUserId: loadedSettingsUserId } = useSettingsStore.getState();
      if (!activeUserId || loadedSettingsUserId !== activeUserId) {
        authInFlightRef.current = false;
        return;
      }
      if (!biometricEnabled) {
        clearLastBackgroundedAt(activeUserId);
        useLockStore.getState().setStatus('unlocked');
        return;
      }

      if (ok && generation === authGeneration) {
        clearLastBackgroundedAt(activeUserId);
        useLockStore.getState().setStatus('unlocked');
      } else {
        useLockStore.getState().setStatus('locked');
      }
    });
    return unsub;
  }, []);
}

/**
 * Imperative unlock used by the LockScreen "Try Again" button (after a failed
 * auto-prompt) and by the enable-biometrics flow in Settings.
 */
export async function requestBiometricUnlock(): Promise<boolean> {
  if (useLockStore.getState().status === 'unlocking') return false;
  const generation = authGeneration;
  useLockStore.getState().setStatus('unlocking');
  const ok = await runAuthPrompt();
  const { biometricEnabled } = useSettingsStore.getState();
  const activeUserId = useAuthStore.getState().computer?.id ?? null;
  if (!biometricEnabled) {
    await clearLastBackgroundedAt(activeUserId);
    useLockStore.getState().setStatus('unlocked');
    return true;
  }
  if (ok) await clearLastBackgroundedAt(activeUserId);
  const unlocked = ok && generation === authGeneration;
  useLockStore.getState().setStatus(unlocked ? 'unlocked' : 'locked');
  return unlocked;
}

/**
 * Standalone biometric prompt used when toggling the lock ON in Settings.
 * Doesn't touch the lock state machine — it's a one-off proof-of-presence.
 */
export async function attemptBiometricAuth(): Promise<boolean> {
  return runAuthPrompt();
}
