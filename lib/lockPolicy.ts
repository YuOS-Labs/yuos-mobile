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
 * Decide whether the app should require biometric auth right now.
 *
 * @param input.enabled            User has enabled biometric lock.
 * @param input.timeoutMs          User-selected timeout in ms.
 * @param input.lastBackgroundedAt Timestamp (ms) the app last entered background;
 *                                 null means "never seen" (e.g. first launch).
 * @param input.now                Current time in ms.
 * @param input.isColdStart        True if this is the first decision of the
 *                                 process (vs a runtime AppState transition).
 */
export function shouldRequireAuth(input: {
  enabled: boolean;
  timeoutMs: number;
  lastBackgroundedAt: number | null;
  now: number;
  isColdStart: boolean;
}): boolean {
  const { enabled, timeoutMs, lastBackgroundedAt, now, isColdStart } = input;

  if (!enabled) return false;

  if (lastBackgroundedAt === null) {
    // Cold start: fail closed. A stolen device shouldn't bypass by simply
    // force-killing the app before the first background timestamp lands.
    if (isColdStart) return true;
    // Runtime with no timestamp means "the app has never been backgrounded
    // in this session" — typically a transient AppState flicker (Control
    // Center, the Face ID system overlay itself, banners). Do NOT lock;
    // we have no evidence the user actually left the app.
    return false;
  }

  const elapsed = Math.max(0, now - lastBackgroundedAt);

  // Runtime AppState transition: enforce a small minimum to avoid prompting
  // on transient flicker (Control Center, banners) when timeout is 0.
  if (!isColdStart && elapsed < MIN_BACKGROUND_FOR_AUTH_MS) return false;

  return elapsed >= timeoutMs;
}
