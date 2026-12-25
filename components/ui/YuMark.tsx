import { memo, useEffect } from 'react';
import ReAnimated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { DURATION, EASING, SPRING } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';

const AnimatedPath = ReAnimated.createAnimatedComponent(Path);
const AnimatedCircle = ReAnimated.createAnimatedComponent(Circle);

/** The strokes of assets/logo.svg, each from its foot to its head. */
const STROKES = [
  { d: 'M7.524 53.369L30.873 9.456', width: 7.049, length: 49.74 },
  { d: 'M23.972 53.369L39.048 25.016', width: 6.657, length: 32.12 },
  { d: 'M39.636 53.369L49.197 35.389', width: 6.266, length: 20.37 },
] as const;
const DOT = { x: 56.084, y: 54.152, r: 3.916 };

/** How far into its dip a part is, 0 to 1; each part follows the one before it. */
function wave(clock: number, index: number) {
  'worklet';
  const phase = (clock - index * 0.13 + 1) % 1;
  return phase < 0.55 ? Math.sin((phase / 0.55) * Math.PI) : 0;
}

function Stroke({ index, delay, color, clock, busy }: {
  index: number;
  delay: number;
  color: string;
  clock: SharedValue<number>;
  busy: SharedValue<number>;
}) {
  const { d, width, length } = STROKES[index];
  const drawn = useSharedValue(delay < 0 ? 1 : 0);
  useEffect(() => {
    if (delay >= 0) drawn.value = withDelay(delay + index * 90, withTiming(1, { duration: 620, easing: EASING.out }));
  }, [delay, index, drawn]);
  const props = useAnimatedProps(() => {
    const shown = drawn.value * (1 - 0.62 * busy.value * wave(clock.value, index));
    // A round cap would still show at zero length.
    return { strokeDashoffset: (length + width) * (1 - shown), strokeOpacity: shown > 0.01 ? 1 : 0 };
  });
  return (
    <AnimatedPath
      d={d}
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeDasharray={[length, length + width * 2]}
      animatedProps={props}
    />
  );
}

/**
 * The Yu logo. With `draw` it writes itself and drops its dot, `delay` ms after
 * it appears; while `thinking` a wave runs through it.
 */
export const YuMark = memo(function YuMark({
  size,
  draw,
  delay = 0,
  thinking = false,
}: {
  size: number;
  draw?: boolean;
  delay?: number;
  thinking?: boolean;
}) {
  const colors = useThemeColors();
  const clock = useSharedValue(0);
  const busy = useSharedValue(0);
  const dropped = useSharedValue(draw ? 0 : 1);

  useEffect(() => {
    if (draw) dropped.value = withDelay(delay + 430, withSpring(1, SPRING.pop));
  }, [draw, delay, dropped]);

  useEffect(() => {
    busy.value = withTiming(thinking ? 1 : 0, { duration: DURATION.slow });
    if (!thinking) return;
    clock.value = 0;
    clock.value = withRepeat(withTiming(1, { duration: 1350, easing: Easing.linear }), -1);
    return () => cancelAnimation(clock);
  }, [thinking, busy, clock]);

  const dot = useAnimatedProps(() => ({
    cy: DOT.y - 26 * (1 - dropped.value) - 11 * busy.value * wave(clock.value, 3),
    r: DOT.r * Math.max(0, dropped.value),
  }));

  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
      {STROKES.map((_, i) => (
        <Stroke key={i} index={i} delay={draw ? delay : -1} color={colors.ink.primary} clock={clock} busy={busy} />
      ))}
      <AnimatedCircle cx={DOT.x} fill={colors.primary[500]} animatedProps={dot} />
    </Svg>
  );
});
