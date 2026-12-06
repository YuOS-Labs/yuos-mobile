import { useEffect } from 'react';
import { Platform } from 'react-native';
import type { ShortcutEventName } from './useKeyboardShortcuts';

/**
 * Subscribe a component to a keyboard shortcut event.
 *
 * @example
 * useShortcutEvent(SHORTCUT_EVENTS.FOCUS_INPUT, () => {
 *   textareaRef.current?.focus();
 * });
 */
export function useShortcutEvent(
  eventName: ShortcutEventName,
  callback: () => void,
): void {
  useEffect(() => {
    if (Platform.OS !== 'web') return;

    const handler = () => callback();
    document.addEventListener(eventName, handler);
    return () => document.removeEventListener(eventName, handler);
  }, [eventName, callback]);
}
