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
    if (!result?.success) return false;
    lastAuthenticatedAt = readClocks();
    return true;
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
  const lastBgRef = useRef<LockTimestamp | null>(null);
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
        lastBgRef.current = readClocks();
        wentBackgroundRef.current = true;
        writeLastBackgroundedAt(user.id, lastBgRef.current.wall);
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

  // ─── Auto-prompt when locked ───
  useEffect(() => {
    if (Platform.OS === 'web') return;

    const unsub = useLockStore.subscribe(async (state) => {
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

      if (ok) {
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
  useLockStore.getState().setStatus('unlocking');
  const ok = await runAuthPrompt();
  const { biometricEnabled } = useSettingsStore.getState();
  const activeUserId = useAuthStore.getState().computer?.id ?? null;
  // A return during keychain cleanup must already see the prompt's outcome.
  if (!biometricEnabled) {
    useLockStore.getState().setStatus('unlocked');
    await clearLastBackgroundedAt(activeUserId);
    return true;
  }
  useLockStore.getState().setStatus(ok ? 'unlocked' : 'locked');
  if (ok) await clearLastBackgroundedAt(activeUserId);
  return ok;
}

/**
 * Standalone biometric prompt used when toggling the lock ON in Settings.
 * Doesn't touch the lock state machine — it's a one-off proof-of-presence.
 */
export async function attemptBiometricAuth(): Promise<boolean> {
  return runAuthPrompt();
}
