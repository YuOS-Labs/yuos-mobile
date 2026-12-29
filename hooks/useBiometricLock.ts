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

type LockTimestamp = { wall: number; monotonic: number };

// Shared by all three prompt paths and valid only in this process.
let lastAuthenticatedAt: LockTimestamp | null = null;

function readClocks(): LockTimestamp {
  return { wall: Date.now(), monotonic: performance.now() };
}

function hasSession(state = useAuthStore.getState()) {
  // The chooser exposes saved addresses and can reconnect even without a current selection.
  return state.isAuthenticated || !!state.account || state.computers.some((c) => !!c.direct);
}

async function writeLastBackgroundedAt(ms: number): Promise<void> {
  try {
    await SecureStore.setItemAsync(LAST_BACKGROUND_KEY, String(ms));
  } catch {
    /* best-effort */
  }
}

async function clearLastBackgroundedAt(): Promise<void> {
  try {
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
    if (!result?.success) return false;
    lastAuthenticatedAt = readClocks();
    return true;
  } catch {
    return false;
  }
}

/**
 * Drives the biometric app lock. Owns all auth attempts (single driver) and
 * the lock state machine in `useLockStore`. `LockScreen` calls `requestBiometricUnlock()` to retry.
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
  // Keep both readings together. The monotonic clock is local to this process.
  const lastBgRef = useRef<LockTimestamp | null>(null);
  // True iff AppState has passed through 'background' since the last 'active'.
  // The Face ID system overlay produces active→inactive→active and NEVER
  // 'background'; gating policy evaluation on this flag is what stops the
  // re-prompt loop. This is the React Native equivalent of Apple's pattern
  // of resetting `isAuthenticated` only in `applicationDidEnterBackground`.
  const wentBackgroundRef = useRef(false);

  useEffect(() => {
    const lock = useLockStore.getState();
    if (Platform.OS === 'web') {
      lock.reset();
      return;
    }

    // Only the transition into a new lock starts an automatic prompt.
    // A cancelled prompt and a failed settings read both wait for Unlock.
    const stopLock = useLockStore.subscribe((state, prev) => {
      if (state.status !== 'locked' || (prev.status !== 'pending' && prev.status !== 'unlocked')) return;
      const settings = useSettingsStore.getState();
      if (settings.lockRead === 'ready' && settings.biometricEnabled && hasSession()) {
        void requestBiometricUnlock();
      }
    });

    function decide() {
      if (useAuthStore.getState().isLoading || useLockStore.getState().signOutState !== 'idle') return;
      if (!hasSession()) {
        lock.reset();
        return;
      }
      const { lockRead, biometricEnabled } = useSettingsStore.getState();
      if (lockRead === 'failed') {
        lock.setStatus('locked');
      } else if (lockRead === 'ready' && useLockStore.getState().status === 'pending') {
        // A new process or session has no trusted elapsed time.
        lock.setStatus(biometricEnabled ? 'locked' : 'unlocked');
      }
    }

    function clearSession() {
      lastBgRef.current = null;
      wentBackgroundRef.current = false;
      lastAuthenticatedAt = null;
      void clearLastBackgroundedAt();
    }

    const stopSettings = useSettingsStore.subscribe((state, prev) => {
      if (prev.biometricEnabled && !state.biometricEnabled) {
        clearSession();
        lock.reset();
      } else if (state.lockRead !== prev.lockRead) {
        decide();
      }
    });
    const stopAuth = useAuthStore.subscribe((state, prev) => {
      const wasProtected = hasSession(prev);
      const protectedNow = hasSession(state);
      if (wasProtected && !protectedNow) clearSession();
      if (!wasProtected && protectedNow) lock.setStatus('pending');
      if (wasProtected !== protectedNow || state.isLoading !== prev.isLoading) decide();
    });
    decide();
    return () => {
      stopAuth();
      stopSettings();
      stopLock();
    };
  }, []);

  // ─── AppState listener (Apple-recommended lifecycle pattern) ───
  useEffect(() => {
    if (Platform.OS === 'web') return;

    const onChange = async (state: AppStateStatus) => {
      // Re-read settings on every transition — closures would go stale when
      // the user changes settings while the listener is attached.
      const { biometricEnabled, biometricLockTimeoutMs } = useSettingsStore.getState();
      const lockStore = useLockStore.getState();

      if (!hasSession()) return;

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
        lastBgRef.current = readClocks();
        wentBackgroundRef.current = true;
        writeLastBackgroundedAt(lastBgRef.current.wall);
        return;
      }

      // didBecomeActive equivalent.
      if (state === 'active') {
        lockStore.setPrivacyShield(false);

        // Pure flicker (active→inactive→active) — Face ID overlay, Control
        // Center, banners. No policy evaluation; the lock state machine is
        // unchanged.
        if (!wentBackgroundRef.current) return;

        wentBackgroundRef.current = false;
        // A prompt still on screen decides the outcome when its result arrives.
        if (!biometricEnabled || useLockStore.getState().status !== 'unlocked') return;

        const background = lastBgRef.current;
        if (!background) return;
        // The system passcode screen can background the app. Count only time
        // after successful authentication if it happened during this absence.
        const since = lastAuthenticatedAt && lastAuthenticatedAt.monotonic >= background.monotonic
          ? lastAuthenticatedAt
          : background;
        const lock = shouldRequireAuth({
          enabled: true,
          timeoutMs: biometricLockTimeoutMs,
          lastBackgroundedAt: since.wall,
          monotonicElapsedMs: performance.now() - since.monotonic,
          now: Date.now(),
          isColdStart: false,
        });

        if (lock) useLockStore.getState().setStatus('locked');
      }
    };

    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, []);
}

/** Both the automatic prompt and the lock screen use the same retry path. */
export async function requestBiometricUnlock(): Promise<boolean> {
  const lock = useLockStore.getState();
  if (lock.status !== 'locked' || lock.signOutState !== 'idle') return false;
  lock.setStatus('unlocking');
  if (useSettingsStore.getState().lockRead !== 'ready') {
    await useSettingsStore.getState().loadSettings();
  }
  const { lockRead, biometricEnabled } = useSettingsStore.getState();
  const ok = lockRead === 'ready' && (!biometricEnabled || await runAuthPrompt());
  // A return during keychain cleanup must already see the prompt's outcome.
  if (useLockStore.getState().status !== 'unlocking') return false;
  lock.setStatus(ok ? 'unlocked' : 'locked');
  if (ok) await clearLastBackgroundedAt();
  return ok;
}

/**
 * Standalone biometric prompt used when toggling the lock ON in Settings.
 * Doesn't touch the lock state machine — it's a one-off proof-of-presence.
 */
export async function attemptBiometricAuth(): Promise<boolean> {
  return runAuthPrompt();
}
