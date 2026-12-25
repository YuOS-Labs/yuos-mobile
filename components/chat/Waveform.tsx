import { memo, useEffect } from 'react';
import { View } from 'react-native';
import ReAnimated, {
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { DURATION } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';

const BARS = 44;
const BAR = 3;
const GAP = 3;
const HEIGHT = 28;
/** How long one bar takes to make way for the next. */
const STEP_MS = 70;

function Bar({ index, levels, color }: { index: number; levels: SharedValue<number[]>; color: string }) {
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: 0.12 + 0.88 * levels.value[index] }] }));
  return <ReAnimated.View style={[{ width: BAR, height: HEIGHT, borderRadius: BAR / 2, backgroundColor: color }, style]} />;
}

/** What the microphone hears, running from right to left. */
export const Waveform = memo(function Waveform({ volume }: { volume: number }) {
  const colors = useThemeColors();
  const level = useSharedValue(0);
  const levels = useSharedValue<number[]>(Array(BARS).fill(0));
  const slide = useSharedValue(0);
  useEffect(() => {
    level.value = withTiming(volume, { duration: DURATION.instant });
  }, [volume, level]);
  useFrameCallback(({ timeSincePreviousFrame }) => {
    const next = slide.value + (timeSincePreviousFrame ?? 0) / STEP_MS;
    if (next >= 1) levels.value = [...levels.value.slice(1), level.value];
    slide.value = next % 1;
  });
  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: -slide.value * (BAR + GAP) }] }));
  return (
    <View style={{ flex: 1, height: HEIGHT, overflow: 'hidden' }}>
      <ReAnimated.View style={[{ position: 'absolute', right: -(BAR + GAP), flexDirection: 'row', gap: GAP }, strip]}>
        {Array.from({ length: BARS }, (_, i) => (
          <Bar key={i} index={i} levels={levels} color={colors.ink.primary} />
        ))}
      </ReAnimated.View>
    </View>
  );
});
