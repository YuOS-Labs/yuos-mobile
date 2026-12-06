import { View, Platform, StyleSheet, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { useColorScheme } from 'nativewind';
import { useThemeColors } from '../../hooks/useThemeColors';

/**
 * The frosted pane used by the floating tab pill and the chat composer.
 *
 * Glass only reads as glass when there is something moving behind it, so
 * both consumers are positioned absolutely over a scroll view rather than
 * laid out below it. Blur alone is not enough: the pane also needs a
 * translucent body and a 1px light edge, otherwise it flattens into the
 * page on light backgrounds.
 *
 * Android's BlurView is expensive and inconsistent across OEMs, so there we
 * fall back to a near-opaque body — the shape and elevation still read.
 */
export function GlassPane({
  children,
  radius = 0,
  style,
  intensity = 26,
  /** Composer needs a touch more opacity than the tab pill. */
  tone = 'pane',
}: {
  children?: React.ReactNode;
  radius?: number;
  style?: ViewStyle;
  intensity?: number;
  tone?: 'pane' | 'composer';
}) {
  const colors = useThemeColors();
  const { colorScheme } = useColorScheme();
  const isDark = colorScheme === 'dark';

  const body = tone === 'composer' ? colors.glass.composer : colors.glass.pane;
  const canBlur = Platform.OS === 'ios';

  return (
    <View
      style={[
        { borderRadius: radius, overflow: 'hidden' },
        !canBlur && { backgroundColor: isDark ? '#141417' : '#FFFFFF' },
        style,
      ]}
    >
      {canBlur ? (
        <BlurView
          intensity={intensity}
          tint={isDark ? 'systemThickMaterialDark' : 'systemThickMaterialLight'}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {canBlur ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: body }]} />
      ) : null}
      {children}
    </View>
  );
}

/**
 * Soft scrim under a floating pane so content doesn't run hard into the
 * home indicator. Sits behind the pane, never over it.
 */
export function GlassScrim({ height = 44 }: { height?: number }) {
  const { colorScheme } = useColorScheme();
  const base = colorScheme === 'dark' ? '12,12,14' : '255,255,255';

  // A three-stop ramp built from stacked views — cheaper than pulling in a
  // gradient just for a fade, and it renders identically on both platforms.
  const stops = [0, 0.28, 0.62, 0.88];
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height }}
    >
      {stops.map((opacity, i) => (
        <View
          key={i}
          style={{ flex: 1, backgroundColor: `rgba(${base},${opacity})` }}
        />
      ))}
    </View>
  );
}
