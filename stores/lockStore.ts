import { create } from 'zustand';

/**
 * Tracks the runtime state of the biometric app lock.
 *
 * - `pending`: Initial bootstrap. Lock decision not yet made; root layout
 *              should not render protected content.
 * - `unlocked`: User has access.
 * - `locked`: User must authenticate to proceed.
 * - `unlocking`: Auth prompt is in flight.
 */
export type LockStatus = 'pending' | 'unlocked' | 'locked' | 'unlocking';

interface LockState {
  status: LockStatus;
  signOutState: 'idle' | 'busy' | 'failed';
  /**
   * AppState !== 'active' AND biometric is enabled.
   * Drives the privacy shield (separate from the auth lock) so the App
   * Switcher snapshot doesn't leak content.
   */
  showPrivacyShield: boolean;

  setStatus: (status: LockStatus) => void;
  setPrivacyShield: (visible: boolean) => void;
  /**
   * Convenience used on logout / when biometric is disabled. Returns the
   * store to a safe baseline.
   */
  reset: () => void;
}

export const useLockStore = create<LockState>((set) => ({
  status: 'pending',
  signOutState: 'idle',
  showPrivacyShield: false,

  setStatus: (status) => set({ status }),
  setPrivacyShield: (visible) => set({ showPrivacyShield: visible }),
  reset: () => set({ status: 'unlocked', signOutState: 'idle', showPrivacyShield: false }),
}));
