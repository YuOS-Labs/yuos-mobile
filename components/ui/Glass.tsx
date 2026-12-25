import { type ReactNode } from 'react';
import { Platform, StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import MaskedView from '@react-native-masked-view/masked-view';
import { useColorScheme } from 'nativewind';
import { useThemeColors } from '../../hooks/useThemeColors';
import { withAlpha } from '../../lib/color';

const LIQUID = isLiquidGlassAvailable();

/**
 * What everything that floats over a page is made of: Liquid Glass where the
 * system has it, a frosted pane elsewhere. Glass stops drawing under a view
 * whose opacity changes, so bring it in and out by moving or scaling it.
 */
export function Glass({
  radius,
  interactive,
  style,
  children,
}: {
  radius: number;
  /** The glass itself answers to touch. */
  interactive?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const colors = useThemeColors();
  const dark = useColorScheme().colorScheme === 'dark';
  if (LIQUID) {
    return (
      <GlassView
        glassEffectStyle="regular"
        colorScheme={dark ? 'dark' : 'light'}
        isInteractive={interactive}
        style={[{ borderRadius: radius }, style]}
      >
        {children}
      </GlassView>
    );
  }
  return (
    <View
      style={[
        {
          borderRadius: radius,
          shadowColor: '#14141E',
          shadowOpacity: 0.12,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 6 },
          elevation: 6,
        },
        style,
      ]}
    >
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: radius,
            overflow: 'hidden',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.glass.paneEdge,
            backgroundColor: Platform.OS === 'ios' ? undefined : colors.surface.raised,
          },
        ]}
      >
        {Platform.OS === 'ios' && (
          <>
            <BlurView
              intensity={30}
              tint={dark ? 'systemThickMaterialDark' : 'systemThickMaterialLight'}
              style={StyleSheet.absoluteFill}
            />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.glass.pane }]} />
          </>
        )}
      </View>
      {children}
    </View>
  );
}

/** A solid card that lies over the page. */
export function Raised({ radius, style, children }: { radius: number; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const colors = useThemeColors();
  const dark = useColorScheme().colorScheme === 'dark';
  return (
    <View
      style={[
        {
          borderRadius: radius,
          borderCurve: 'continuous',
          backgroundColor: colors.surface.raised,
          borderWidth: dark ? StyleSheet.hairlineWidth : 0,
          borderColor: colors.border.strong,
          shadowColor: '#14141E',
          shadowOpacity: 0.13,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 6 },
          elevation: 6,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Melts the page into its background at an edge, under whatever floats there. */
export function Edge({ side, height }: { side: 'top' | 'bottom'; height: DimensionValue }) {
  const colors = useThemeColors();
  const dark = useColorScheme().colorScheme === 'dark';
  const page = colors.surface.page;
  const top = side === 'top';
  return (
    <View
      pointerEvents="none"
      style={[{ position: 'absolute', left: 0, right: 0, height }, top ? { top: 0 } : { bottom: 0 }]}
    >
      {Platform.OS === 'ios' && (
        <MaskedView
          style={StyleSheet.absoluteFill}
          maskElement={
            <LinearGradient
              colors={top ? ['#000', '#000', 'transparent'] : ['transparent', '#000', '#000']}
              locations={top ? [0, 0.45, 1] : [0, 0.55, 1]}
              style={{ flex: 1 }}
            />
          }
        >
          <BlurView intensity={18} tint={dark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
        </MaskedView>
      )}
      <LinearGradient
        colors={top ? [withAlpha(page, 1), withAlpha(page, 0.95), withAlpha(page, 0)] : [withAlpha(page, 0), withAlpha(page, 0.8), withAlpha(page, 0.95)]}
        locations={top ? [0, 0.7, 1] : [0, 0.5, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}
