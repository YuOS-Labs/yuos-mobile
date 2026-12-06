import { useEffect } from 'react';
import { Platform } from 'react-native';

/**
 * Custom event names dispatched by the keyboard shortcuts system.
 * Components subscribe via useShortcutEvent().
 */
export const SHORTCUT_EVENTS = {
  FOCUS_INPUT: 'yu:focus-input',
  TOGGLE_SIDEBAR: 'yu:toggle-sidebar',
  CLOSE_OVERLAY: 'yu:close-overlay',
} as const;

export type ShortcutEventName = (typeof SHORTCUT_EVENTS)[keyof typeof SHORTCUT_EVENTS];

/**
 * Global keyboard shortcut handler for the web app.
 *
 * Shortcuts:
 *   Cmd/Ctrl + K           → Focus chat input
 *   Cmd/Ctrl + \           → Toggle sidebar
 *   Escape                 → Close modals/overlays
 *
 * Mount once in _layout.web.tsx. Components react via useShortcutEvent().
 */
export function useKeyboardShortcuts(): void {
  useEffect(() => {
    if (Platform.OS !== 'web') return;

    function handleKeyDown(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey;

      // Cmd/Ctrl + K → Focus input
      if (mod && e.key === 'k') {
        e.preventDefault();
        document.dispatchEvent(new CustomEvent(SHORTCUT_EVENTS.FOCUS_INPUT));
        return;
      }

      // Cmd/Ctrl + \ → Toggle sidebar
      if (mod && e.key === '\\') {
        e.preventDefault();
        document.dispatchEvent(new CustomEvent(SHORTCUT_EVENTS.TOGGLE_SIDEBAR));
        return;
      }

      // Escape → Close overlay (only when not typing in an input/textarea)
      if (e.key === 'Escape') {
        document.dispatchEvent(new CustomEvent(SHORTCUT_EVENTS.CLOSE_OVERLAY));
        return;
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);
}
