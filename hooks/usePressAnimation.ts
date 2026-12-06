import { useCallback } from 'react';
import { Platform, type GestureResponderEvent } from 'react-native';
import { useSharedValue, useAnimatedStyle, withSpring } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { SPRING, PRESS_SCALE } from '../constants/motion';

export type HapticStyle = 'light' | 'medium' | 'heavy' | 'none';

const IMPACT_MAP = {
  light: Haptics.ImpactFeedbackStyle.Light,
  medium: Haptics.ImpactFeedbackStyle.Medium,
  heavy: Haptics.ImpactFeedbackStyle.Heavy,
} as const;

interface Options {
  /** Scale applied while pressed. Defaults to `PRESS_SCALE`. */
  scaleTo?: number;
  /** Haptic fired on press-in. Defaults to `'light'`. */
  haptic?: HapticStyle;
  disabled?: boolean;
}

/**
 * Shared press feedback: a firm spring scale plus a haptic tick on press-in.
 *
 * Haptics are fired on press-*in* (not on press) so the response is felt
 * before any JS work happens — this is what makes a tap feel immediate.
 */
export function usePressAnimation({
  scaleTo = PRESS_SCALE,
  haptic = 'light',
  disabled = false,
}: Options = {}) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const onPressIn = useCallback(
    (_e?: GestureResponderEvent) => {
      if (disabled) return;
      scale.value = withSpring(scaleTo, SPRING.press);
      if (haptic !== 'none' && Platform.OS !== 'web') {
        Haptics.impactAsync(IMPACT_MAP[haptic]).catch(() => {});
      }
    },
    [disabled, haptic, scale, scaleTo],
  );

  const onPressOut = useCallback(
    (_e?: GestureResponderEvent) => {
      if (disabled) return;
      scale.value = withSpring(1, SPRING.press);
    },
    [disabled, scale],
  );

  return { animatedStyle, onPressIn, onPressOut, scale };
}

/** Fire-and-forget success/warning/error notification haptics. */
export const notify = {
  success: () =>
    Platform.OS !== 'web' &&
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  warning: () =>
    Platform.OS !== 'web' &&
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {}),
  error: () =>
    Platform.OS !== 'web' &&
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}),
};
