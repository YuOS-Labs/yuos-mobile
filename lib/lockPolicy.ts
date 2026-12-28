/**
 * Pure policy for the biometric app lock. No side effects, no platform calls —
 * tested directly. Used by hooks/useBiometricLock.
 */

export const LOCK_TIMEOUT_OPTIONS = [
  { ms: 0, label: 'Immediately' },
  { ms: 10 * 60 * 1000, label: 'After 10 minutes' },
  { ms: 30 * 60 * 1000, label: 'After 30 minutes' },
  { ms: 60 * 60 * 1000, label: 'After 1 hour' },
  { ms: 4 * 60 * 60 * 1000, label: 'After 4 hours' },
] as const;

export const DEFAULT_LOCK_TIMEOUT_MS = 0;

/**
 * Smallest background interval that will trigger a lock prompt even when the
 * timeout is "Immediately". This guards against transient AppState changes
 * (Control Center pull-down, banner notifications) that fire active→inactive→
 * active without the user actually leaving the app.
 */
export const MIN_BACKGROUND_FOR_AUTH_MS = 800;

export function labelForTimeoutMs(ms: number): string {
  const match = LOCK_TIMEOUT_OPTIONS.find((o) => o.ms === ms);
  return match ? match.label : 'Immediately';
}

/**
 * Decide whether the app should require device authentication right now.
 *
 * @param input.enabled            User has enabled biometric lock.
 * @param input.timeoutMs          User-selected timeout in ms.
 * @param input.lastBackgroundedAt Wall time (ms) when the app entered background,
 *                                 or null if there is no record.
 * @param input.now                Current wall time in ms.
 * @param input.isColdStart        A new process always requires auth if enabled.
 * @param input.monotonicElapsedMs Time away measured in this process, if available.
 */
export function shouldRequireAuth(input: {
  enabled: boolean;
  timeoutMs: number;
  lastBackgroundedAt: number | null;
  now: number;
  isColdStart: boolean;
  monotonicElapsedMs?: number;
}): boolean {
  const { enabled, timeoutMs, lastBackgroundedAt, now, isColdStart } = input;

  if (!enabled) return false;
  // A new process cannot verify elapsed time against a user-settable clock.
  if (isColdStart) return true;
  if (lastBackgroundedAt === null) return false;
  if (now < lastBackgroundedAt) return true;

  // Wall time can be set back, and the monotonic clock can pause during sleep.
  const elapsed = Math.max(now - lastBackgroundedAt, input.monotonicElapsedMs ?? 0);

  // Runtime AppState transition: enforce a small minimum to avoid prompting
  // on transient flicker (Control Center, banners) when timeout is 0.
  if (elapsed < MIN_BACKGROUND_FOR_AUTH_MS) return false;

  return elapsed >= timeoutMs;
}
