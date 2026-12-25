import { memo, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import ReAnimated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Rect } from 'react-native-svg';
import { DURATION } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';

const AnimatedRect = ReAnimated.createAnimatedComponent(Rect);

const WIDTH = 2;
/** The beam is brightest at its head: each layer is a shorter part of the rim than the last. */
const LAYERS = [
  { part: 0.38, opacity: 0.25 },
  { part: 0.24, opacity: 0.45 },
  { part: 0.1, opacity: 1 },
] as const;

function Layer({ layer, box, radius, at }: {
  layer: (typeof LAYERS)[number];
  box: { width: number; height: number };
  radius: number;
  at: SharedValue<number>;
}) {
  const color = useThemeColors().primary[500];
  const width = box.width - WIDTH;
  const height = box.height - WIDTH;
  const r = Math.min(radius, box.height / 2) - WIDTH / 2;
  const rim = 2 * (width + height) - 8 * r + 2 * Math.PI * r;
  const length = rim * layer.part;
  const props = useAnimatedProps(() => ({ strokeDashoffset: length - at.value * rim }));
  return (
    <AnimatedRect
      x={WIDTH / 2}
      y={WIDTH / 2}
      width={width}
      height={height}
      rx={r}
      fill="none"
      stroke={color}
      strokeWidth={WIDTH}
      strokeOpacity={layer.opacity}
      strokeLinecap="round"
      strokeDasharray={[length, rim - length]}
      animatedProps={props}
    />
  );
}

/** Light running along the rim of its parent while something is under way. */
export const Beam = memo(function Beam({ on, radius }: { on: boolean; radius: number }) {
  const [box, setBox] = useState<{ width: number; height: number }>();
  const at = useSharedValue(0);
  const shown = useSharedValue(0);
  useEffect(() => {
    if (!on) return;
    shown.value = withTiming(1, { duration: DURATION.slow });
    at.value = 0;
    at.value = withRepeat(withTiming(1, { duration: 2600, easing: Easing.linear }), -1);
    return () => {
      shown.value = withTiming(0, { duration: DURATION.slow });
      at.value = withTiming(at.value + 0.12, { duration: DURATION.slow });
    };
  }, [on, at, shown]);
  const style = useAnimatedStyle(() => ({ opacity: shown.value }));
  return (
    <ReAnimated.View
      pointerEvents="none"
      onLayout={(e) => setBox(e.nativeEvent.layout)}
      style={[StyleSheet.absoluteFill, style]}
    >
      {!!box?.width && !!box.height && (
        <Svg width={box.width} height={box.height}>
          {LAYERS.map((layer, i) => (
            <Layer key={i} layer={layer} box={box} radius={radius} at={at} />
          ))}
        </Svg>
      )}
    </ReAnimated.View>
  );
});
