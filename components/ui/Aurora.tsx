import { memo, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import ReAnimated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useColorScheme } from 'nativewind';

/** Left and top are the resting centre as parts of the box; `drift` is how far it wanders. */
const LIGHTS = [
  { color: '#2E7BFF', size: 460, left: 0.12, top: 0.18, drift: [54, 34], seconds: 9 },
  { color: '#64D2FF', size: 400, left: 0.86, top: 0.1, drift: [-60, 46], seconds: 11 },
  { color: '#9D8CFF', size: 420, left: 0.6, top: 0.62, drift: [-44, -52], seconds: 13 },
] as const;

function Light({ light, index, strength }: { light: (typeof LIGHTS)[number]; index: number; strength: number }) {
  const at = useSharedValue(0);
  useEffect(() => {
    at.value = withRepeat(withTiming(1, { duration: light.seconds * 1000, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [at, light.seconds]);
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(at.value, [0, 1], [-light.drift[0], light.drift[0]]) },
      { translateY: interpolate(at.value, [0, 1], [-light.drift[1], light.drift[1]]) },
      { scale: interpolate(at.value, [0, 1], [0.92, 1.16]) },
    ],
  }));
  return (
    <ReAnimated.View
      style={[
        {
          position: 'absolute',
          left: `${light.left * 100}%`,
          top: `${light.top * 100}%`,
          width: light.size,
          height: light.size,
          marginLeft: -light.size / 2,
          marginTop: -light.size / 2,
        },
        style,
      ]}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id={`light${index}`} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={light.color} stopOpacity={strength} />
            <Stop offset="0.55" stopColor={light.color} stopOpacity={strength * 0.32} />
            <Stop offset="1" stopColor={light.color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#light${index})`} />
      </Svg>
    </ReAnimated.View>
  );
}

/** Soft light drifting behind a page that has little else on it. */
export const Aurora = memo(function Aurora() {
  const dark = useColorScheme().colorScheme === 'dark';
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {LIGHTS.map((light, i) => (
        <Light key={i} light={light} index={i} strength={dark ? 0.26 : 0.2} />
      ))}
    </View>
  );
});
