import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';

/**
 * Dimmed, blurred backdrop for modals and sheets.
 *
 * Render as the first child of the existing full-screen backdrop element and
 * drop that element's `bg-black/40`-style class — this fills the same space
 * and is transparent to touches, so tap-to-dismiss keeps working.
 *
 * iOS gets a real system blur. Android falls back to a plain scrim: expo-blur's
 * Android implementation renders every frame off-screen and is a common source
 * of jank on lists, which is not a trade worth making for a backdrop.
 */
export function BlurBackdrop({ intensity = 28 }: { intensity?: number }) {
  if (Platform.OS !== 'ios') {
    return (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0, 0, 0, 0.45)' }]}
      />
    );
  }

  return (
    <BlurView
      intensity={intensity}
      tint="dark"
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
    />
  );
}
