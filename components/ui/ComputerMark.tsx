import { useEffect } from 'react';
import ReAnimated, { useAnimatedProps, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { EASING, SPRING } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';

const AnimatedPath = ReAnimated.createAnimatedComponent(Path);
const AnimatedCircle = ReAnimated.createAnimatedComponent(Circle);

const SCREEN = { d: 'M13 44V19a6 6 0 0 1 6-6h26a6 6 0 0 1 6 6v25', length: 95 };
const FOOT = { d: 'M5 51h54', length: 54 };

/** A computer that draws itself, and then lights up if it is `online`. */
export function ComputerMark({ size, online }: { size: number; online?: boolean }) {
  const { ink, status, surface } = useThemeColors();
  const drawn = useSharedValue(0);
  const lit = useSharedValue(0);
  useEffect(() => {
    drawn.value = withTiming(1, { duration: 700, easing: EASING.out });
  }, [drawn]);
  useEffect(() => {
    lit.value = online === undefined ? 0 : withDelay(380, withSpring(1, SPRING.pop));
  }, [online, lit]);
  const screen = useAnimatedProps(() => ({ strokeDashoffset: SCREEN.length * (1 - drawn.value) }));
  const foot = useAnimatedProps(() => ({ strokeDashoffset: FOOT.length * (1 - drawn.value) }));
  const light = useAnimatedProps(() => ({ r: 9 * Math.max(0, lit.value) }));
  const line = { stroke: ink.primary, strokeWidth: 4, strokeLinecap: 'round' } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
      <AnimatedPath {...line} d={SCREEN.d} strokeDasharray={[SCREEN.length, SCREEN.length]} animatedProps={screen} />
      <AnimatedPath {...line} d={FOOT.d} strokeDasharray={[FOOT.length, FOOT.length]} animatedProps={foot} />
      <AnimatedCircle
        cx={53}
        cy={49}
        fill={online ? status.success : ink.muted}
        stroke={surface.page}
        strokeWidth={5}
        animatedProps={light}
      />
    </Svg>
  );
}
