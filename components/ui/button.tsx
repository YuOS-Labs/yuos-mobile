import { ActivityIndicator, StyleSheet, Text } from 'react-native';
import ReAnimated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { DURATION } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { cn } from '../../lib/utils';
import { Tap, pop, shrink } from './motion';

export function Button({ variant = 'primary', size = 'md', wrap = false, loading = false, disabled, onPress, className, children }: {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md';
  /** Lets a long label take more lines, and the button grow with it, instead of cutting it short. */
  wrap?: boolean;
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
  className?: string;
  children: string;
}) {
  const { ink, glass, surface } = useThemeColors();
  const [fill, color] = {
    primary: [glass.solid, ink.inverse],
    secondary: [surface.muted, ink.primary],
    ghost: ['transparent', ink.tertiary],
  }[variant];
  const label = useAnimatedStyle(() => ({ opacity: withTiming(loading ? 0 : 1, { duration: DURATION.fast }) }));
  return (
    <Tap
      onPress={onPress}
      disabled={disabled || loading}
      scaleTo={0.96}
      // A wrapping button sits close under others: it must not take the taps meant for them.
      hitSlop={size === 'sm' ? (wrap ? { top: 4, bottom: 6, left: 6, right: 6 } : 6) : 0}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      className={cn(
        'items-center justify-center rounded-full',
        size === 'sm' ? 'px-4' : 'px-5',
        wrap ? (size === 'sm' ? 'min-h-9 py-1.5' : 'min-h-12 py-2') : size === 'sm' ? 'h-9' : 'h-12',
        className,
      )}
      style={{ backgroundColor: fill, opacity: disabled && !loading ? 0.4 : 1 }}
    >
      <ReAnimated.View style={label}>
        <Text
          style={{ fontSize: size === 'sm' ? 14 : 16, fontWeight: '600', letterSpacing: -0.2, color, textAlign: wrap ? 'center' : undefined }}
          numberOfLines={wrap ? undefined : 1}
        >
          {children}
        </Text>
      </ReAnimated.View>
      {loading && (
        <ReAnimated.View entering={pop()} exiting={shrink} style={[StyleSheet.absoluteFill, { justifyContent: 'center' }]}>
          <ActivityIndicator color={color} />
        </ReAnimated.View>
      )}
    </Tap>
  );
}
