/** The moving parts every screen is built from. */
import { memo, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import ReAnimated, {
  Easing,
  LayoutAnimationConfig,
  LinearTransition,
  cancelAnimation,
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import MaskedView from '@react-native-masked-view/masked-view';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Path } from 'react-native-svg';
import { cssInterop } from 'nativewind';
import { DURATION, EASING, SPRING } from '../../constants/motion';
import { usePressAnimation, type HapticStyle } from '../../hooks/usePressAnimation';
import { useThemeColors } from '../../hooks/useThemeColors';
import { Icon, type IconName } from './Icon';

const AnimatedPressable = ReAnimated.createAnimatedComponent(Pressable);
const AnimatedPath = ReAnimated.createAnimatedComponent(Path);
const AnimatedCircle = ReAnimated.createAnimatedComponent(Circle);

/** How what stays makes room for what comes and goes. */
export const MOVE = LinearTransition.duration(DURATION.slow).easing(EASING.out);

/** Entering animation: rises into place, each `index` a beat after the one before. */
export function rise(index = 0, from = 12) {
  const delay = Math.min(index, 12) * 38;
  return () => {
    'worklet';
    return {
      initialValues: { opacity: 0, transform: [{ translateY: from }] },
      animations: {
        opacity: withDelay(delay, withTiming(1, { duration: DURATION.slow, easing: EASING.out })),
        transform: [{ translateY: withDelay(delay, withSpring(0, SPRING.default)) }],
      },
    };
  };
}

/** Entering animation: grows into place from just under its size. */
export function pop(delay = 0) {
  return () => {
    'worklet';
    return {
      initialValues: { opacity: 0, transform: [{ scale: 0.5 }] },
      animations: {
        opacity: withDelay(delay, withTiming(1, { duration: DURATION.fast })),
        transform: [{ scale: withDelay(delay, withSpring(1, SPRING.pop)) }],
      },
    };
  };
}

/** Exiting animation: shrinks away where it stands. */
export const shrink = () => {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ scale: 1 }] },
    animations: {
      opacity: withTiming(0, { duration: DURATION.fast }),
      transform: [{ scale: withTiming(0.6, { duration: DURATION.fast, easing: EASING.standard }) }],
    },
  };
};

/** Entering animation of a card: comes forward from just below its place. */
export const arrive = () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 20 }, { scale: 0.94 }] },
    animations: {
      opacity: withTiming(1, { duration: DURATION.base }),
      transform: [{ translateY: withSpring(0, SPRING.default) }, { scale: withSpring(1, SPRING.default) }],
    },
  };
};

/** Exiting animation of a card. */
export const depart = () => {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ scale: 1 }] },
    animations: {
      opacity: withTiming(0, { duration: DURATION.fast }),
      transform: [{ scale: withTiming(0.94, { duration: DURATION.base, easing: EASING.standard }) }],
    },
  };
};

type Exiting = ComponentProps<typeof ReAnimated.View>['exiting'];

export function Appear({
  index,
  from,
  exiting,
  style,
  children,
}: {
  index?: number;
  from?: number;
  exiting?: Exiting;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  return (
    <ReAnimated.View entering={rise(index, from)} exiting={exiting} style={style}>
      {children}
    </ReAnimated.View>
  );
}

/** A Pressable that gives under the finger. */
export function Tap({
  scaleTo = 0.95,
  haptic = 'light',
  style,
  onPressIn,
  onPressOut,
  ...props
}: Omit<PressableProps, 'style'> & {
  scaleTo?: number;
  haptic?: HapticStyle;
  className?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const press = usePressAnimation({ scaleTo, haptic, disabled: !!props.disabled });
  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...props}
      onPressIn={(e: GestureResponderEvent) => {
        press.onPressIn(e);
        onPressIn?.(e);
      }}
      onPressOut={(e: GestureResponderEvent) => {
        press.onPressOut(e);
        onPressOut?.(e);
      }}
      style={[style, press.animatedStyle]}
    />
  );
}
// Not on AnimatedPressable: it would flatten the animated style into the rest and lose both.
cssInterop(Tap, { className: 'style' });

/** Swaps its content whenever `id` changes: the old shrinks away, or leaves by `exiting`, as the new pops in. */
export function Swap({ id, exiting = shrink, children }: {
  id: string;
  exiting?: Exiting;
  children: ReactNode;
}) {
  return (
    <LayoutAnimationConfig skipEntering>
      <ReAnimated.View key={id} entering={pop()} exiting={exiting}>
        {children}
      </ReAnimated.View>
    </LayoutAnimationConfig>
  );
}

const rollIn = () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 9 }] },
    animations: {
      opacity: withTiming(1, { duration: DURATION.slow, easing: EASING.out }),
      transform: [{ translateY: withSpring(0, SPRING.default) }],
    },
  };
};
const rollOut = () => {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ translateY: 0 }] },
    animations: {
      opacity: withTiming(0, { duration: DURATION.fast }),
      transform: [{ translateY: withTiming(-9, { duration: DURATION.base, easing: EASING.standard }) }],
    },
  };
};

/** A line of text that rolls up to its next wording. */
export function Roll({ id, children }: { id: string; children: ReactNode }) {
  return (
    <LayoutAnimationConfig skipEntering>
      <ReAnimated.View key={id} entering={rollIn} exiting={rollOut}>
        {children}
      </ReAnimated.View>
    </LayoutAnimationConfig>
  );
}

type Spot = { at: number; size: number };

/**
 * Style for a marker that glides to the chosen item. Its leading edge runs
 * ahead of its trailing one, so it stretches on the way and settles.
 */
export function useGlide(spot: Spot | undefined, axis: 'x' | 'y' = 'x') {
  const start = useSharedValue(0);
  const end = useSharedValue(0);
  const last = useRef<number>(undefined);
  const at = spot?.at;
  const size = spot?.size;

  useEffect(() => {
    if (at === undefined || size === undefined) return;
    if (last.current === undefined) {
      start.value = at;
      end.value = at + size;
    } else {
      const forward = at > last.current;
      start.value = withSpring(at, forward ? SPRING.trail : SPRING.lead);
      end.value = withSpring(at + size, forward ? SPRING.lead : SPRING.trail);
    }
    last.current = at;
  }, [at, size, start, end]);

  return useAnimatedStyle(() => {
    const length = Math.max(0, end.value - start.value);
    return axis === 'x'
      ? { width: length, transform: [{ translateX: start.value }] }
      : { height: length, transform: [{ translateY: start.value }] };
  });
}

/** Where each item of a row or column sits, for `useGlide`. */
export function useSpots<K extends string | number>(axis: 'x' | 'y' = 'x') {
  const [spots, setSpots] = useState<Partial<Record<K, Spot>>>({});
  const measure = (key: K) => (e: LayoutChangeEvent) => {
    const { x, y, width, height } = e.nativeEvent.layout;
    const spot = axis === 'x' ? { at: x, size: width } : { at: y, size: height };
    setSpots((all) => (all[key]?.at === spot.at && all[key]?.size === spot.size ? all : { ...all, [key]: spot }));
  };
  return { spots, measure };
}

/** Two or more choices on one track, with a thumb that slides to the chosen one. */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { key: K; label: string; icon?: (color: string) => ReactNode }[];
  value: K;
  onChange: (key: K) => void;
}) {
  const colors = useThemeColors();
  const { spots, measure } = useSpots<K>();
  const thumb = useGlide(spots[value]);
  return (
    <View className="flex-row rounded-full bg-surface-muted p-[3px] dark:bg-dark-surface-muted" accessibilityRole="tablist">
      <ReAnimated.View
        style={[
          {
            position: 'absolute',
            top: 3,
            bottom: 3,
            left: 0,
            borderRadius: 999,
            backgroundColor: colors.glass.thumb,
            shadowColor: '#000',
            shadowOpacity: 0.1,
            shadowRadius: 4,
            shadowOffset: { width: 0, height: 1 },
          },
          thumb,
        ]}
      />
      {options.map((option) => {
        const selected = option.key === value;
        const color = selected ? colors.ink.primary : colors.ink.tertiary;
        return (
          <Tap
            key={option.key}
            onLayout={measure(option.key)}
            onPress={() => onChange(option.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            className="h-8 flex-1 flex-row items-center justify-center gap-1.5"
          >
            {option.icon?.(color)}
            <Text style={{ fontSize: 13, fontWeight: selected ? '600' : '500', color }}>{option.label}</Text>
          </Tap>
        );
      })}
    </View>
  );
}

export interface Choice<K extends string = string> {
  key: K;
  label: string;
  icon?: IconName;
  dot?: string;
  onHold?: () => void;
}

/** Choices in a row that scrolls sideways, with a pill that slides to the chosen one. */
export function Chips<K extends string>({
  options,
  value,
  onChange,
  fill,
  ink,
}: {
  options: Choice<K>[];
  value: K;
  onChange: (key: K) => void;
  /** The pill, and what is written on it. */
  fill?: string;
  ink?: string;
}) {
  const colors = useThemeColors();
  const { spots, measure } = useSpots<K>();
  const pill = useGlide(spots[value]);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 14 }}>
      <ReAnimated.View
        style={[{ position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 17, backgroundColor: fill ?? colors.surface.muted }, pill]}
      />
      {options.map((option) => {
        const selected = option.key === value;
        const color = selected ? ink ?? colors.ink.primary : colors.ink.tertiary;
        return (
          <Tap
            key={option.key}
            onLayout={measure(option.key)}
            onPress={() => onChange(option.key)}
            onLongPress={option.onHold}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            className="h-[34px] flex-row items-center gap-1.5"
            style={{ paddingHorizontal: 12 }}
          >
            {option.icon && <Icon name={option.icon} size={16} color={color} />}
            {option.dot && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: option.dot }} />}
            <Text style={{ fontSize: 14, fontWeight: '600', letterSpacing: -0.1, color }}>{option.label}</Text>
          </Tap>
        );
      })}
    </ScrollView>
  );
}

/** A number whose digits roll to their next value. */
export const Ticker = memo(function Ticker({ value, size, color, weight = '700' }: {
  value: number;
  size: number;
  color: string;
  weight?: TextStyle['fontWeight'];
}) {
  const digits = String(value).split('');
  const text: TextStyle = {
    fontSize: size,
    lineHeight: size * 1.2,
    fontWeight: weight,
    color,
    fontVariant: ['tabular-nums'],
    letterSpacing: -size * 0.02,
  };
  return (
    <View style={{ flexDirection: 'row' }} accessible accessibilityLabel={String(value)}>
      {digits.map((digit, i) => (
        // Counted from the right, so 9 → 10 adds a digit instead of moving them all.
        <Digit key={digits.length - i} digit={Number(digit)} text={text} />
      ))}
    </View>
  );
});

function Digit({ digit, text }: { digit: number; text: TextStyle }) {
  const at = useSharedValue(digit);
  useEffect(() => {
    at.value = withSpring(digit, SPRING.gentle);
  }, [digit, at]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: -at.value * text.lineHeight! }] }));
  return (
    <View style={{ height: text.lineHeight, overflow: 'hidden' }}>
      <Text style={[text, { opacity: 0 }]}>0</Text>
      <ReAnimated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0 }, style]}>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
          <Text key={n} style={[text, { textAlign: 'center' }]}>{n}</Text>
        ))}
      </ReAnimated.View>
    </View>
  );
}

/** One line of text with light passing over it, while something is under way. */
export const Shiny = memo(function Shiny({ children, style }: { children: string; style: TextStyle }) {
  const colors = useThemeColors();
  const [width, setWidth] = useState(0);
  const pass = useSharedValue(0);
  useEffect(() => {
    pass.value = withRepeat(withTiming(1, { duration: 1700, easing: Easing.inOut(Easing.quad) }), -1);
    return () => cancelAnimation(pass);
  }, [pass]);
  const band = Math.max(80, width * 0.6);
  const sweep = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(pass.value, [0, 1], [-band, width]) }],
  }));
  return (
    <MaskedView maskElement={<Text style={style} numberOfLines={1}>{children}</Text>}>
      <Text
        style={[style, { opacity: 0 }]}
        numberOfLines={1}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {children}
      </Text>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.ink.muted }]} accessible={false} />
      <ReAnimated.View style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, width: band }, sweep]}>
        <LinearGradient
          colors={[colors.ink.muted, colors.ink.primary, colors.ink.muted]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={{ flex: 1 }}
        />
      </ReAnimated.View>
    </MaskedView>
  );
});

const TICK = 'M5.5 12.6l4.3 4.3 8.9-9.4';
const TICK_LENGTH = 19.2;

/** A tick that draws itself. */
export function Tick({ on = true, size, color, delay = 0 }: { on?: boolean; size: number; color: string; delay?: number }) {
  const drawn = useSharedValue(0);
  useEffect(() => {
    drawn.value = on
      ? withDelay(delay, withTiming(1, { duration: DURATION.slow, easing: EASING.out }))
      : withTiming(0, { duration: DURATION.fast });
  }, [on, delay, drawn]);
  const props = useAnimatedProps(() => ({
    strokeDashoffset: TICK_LENGTH * (1 - drawn.value),
    strokeOpacity: drawn.value > 0.02 ? 1 : 0,
  }));
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <AnimatedPath
        d={TICK}
        fill="none"
        stroke={color}
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={[TICK_LENGTH, TICK_LENGTH]}
        animatedProps={props}
      />
    </Svg>
  );
}

/** The round box of a to-do: fills with colour and draws its tick. */
export function CheckCircle({ checked, size = 22, tint }: { checked: boolean; size?: number; tint: string }) {
  const colors = useThemeColors();
  const fill = useSharedValue(checked ? 1 : 0);
  useEffect(() => {
    fill.value = checked ? withSpring(1, SPRING.pop) : withTiming(0, { duration: DURATION.fast });
  }, [checked, fill]);
  const disc = useAnimatedStyle(() => ({ opacity: Math.min(1, fill.value * 2), transform: [{ scale: fill.value }] }));
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 1.6,
        borderColor: checked ? tint : colors.ink.muted,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <ReAnimated.View style={[StyleSheet.absoluteFill, { margin: -1.6, borderRadius: size, backgroundColor: tint }, disc]} />
      <Tick on={checked} size={size * 0.78} color={colors.ink.inverse} delay={60} />
    </View>
  );
}

/** Progress from 0 to 1 as a ring. */
export function Ring({ progress, size, color, width = 2.5 }: { progress: number; size: number; color: string; width?: number }) {
  const colors = useThemeColors();
  const r = (size - width) / 2;
  const length = 2 * Math.PI * r;
  const at = useSharedValue(progress);
  useEffect(() => {
    at.value = withTiming(progress, { duration: DURATION.slow, easing: EASING.out });
  }, [progress, at]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - at.value) }));
  return (
    <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
      <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={colors.glass.track} strokeWidth={width} />
      <AnimatedCircle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeDasharray={[length, length]}
        animatedProps={props}
      />
    </Svg>
  );
}

/** Opens and closes to the height of its content. */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const [startedOpen] = useState(open);
  const [used, setUsed] = useState(open);
  if (open && !used) setUsed(true);
  const height = useSharedValue(0);
  const shown = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    shown.value = withTiming(open ? 1 : 0, { duration: DURATION.slow, easing: EASING.out });
  }, [open, shown]);
  const style = useAnimatedStyle(() => ({
    opacity: shown.value,
    // Until it is measured, what starts open keeps its natural height.
    height: startedOpen && !height.value ? undefined : height.value * shown.value,
  }));
  return (
    // 'scroll' clips like 'hidden' but lets the content be taller than the box while it is measured.
    <ReAnimated.View style={[{ overflow: 'scroll' }, style]} pointerEvents={open ? 'auto' : 'none'}>
      {used ? (
        <View
          onLayout={(e) => {
            height.value = e.nativeEvent.layout.height;
          }}
        >
          {children}
        </View>
      ) : null}
    </ReAnimated.View>
  );
}

/** Takes the height of its content, easing to each new one while the content's foot stays put. */
export function Grow({ initial, children }: { initial: number; children: ReactNode }) {
  const height = useSharedValue(initial);
  const style = useAnimatedStyle(() => ({ height: height.value }));
  return (
    <ReAnimated.View style={[{ overflow: 'hidden' }, style]}>
      <View
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}
        onLayout={(e) => {
          height.value = withSpring(e.nativeEvent.layout.height, SPRING.default);
        }}
      >
        {children}
      </View>
    </ReAnimated.View>
  );
}

/** Turns its content by `turn` degrees while `on`, for the arrow of something that opens. */
export function Turn({ on, turn = 90, children }: { on: boolean; turn?: number; children: ReactNode }) {
  const at = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    at.value = withSpring(on ? 1 : 0, SPRING.default);
  }, [on, at]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${at.value * turn}deg` }] }));
  return <ReAnimated.View style={style}>{children}</ReAnimated.View>;
}
