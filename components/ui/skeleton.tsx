import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import MaskedView from '@react-native-masked-view/masked-view';
import { LinearGradient } from 'expo-linear-gradient';
import ReAnimated, {
  Easing,
  FadeIn,
  FadeOut,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { DURATION } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';

const BAND = 220;

/** Stands in for content on its way: one band of light crosses all the shapes inside. */
export function Shimmer({ children }: { children: ReactNode }) {
  const colors = useThemeColors();
  const { width } = useWindowDimensions();
  const at = useSharedValue(0);
  useEffect(() => {
    at.value = withRepeat(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.quad) }), -1);
    return () => cancelAnimation(at);
  }, [at]);
  const band = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(at.value, [0, 1], [-BAND, width]) }],
  }));
  const rest = colors.surface.muted;
  return (
    <ReAnimated.View entering={FadeIn.delay(120).duration(DURATION.slow)} exiting={FadeOut.duration(DURATION.fast)}>
      <MaskedView maskElement={<View>{children}</View>}>
        {/* Sizes the masked view; only what lies over it is seen. */}
        <View style={{ opacity: 0 }}>{children}</View>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: rest }]}>
          <ReAnimated.View style={[{ position: 'absolute', top: 0, bottom: 0, width: BAND }, band]}>
            <LinearGradient
              colors={[rest, colors.surface.sunken, rest]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={{ flex: 1 }}
            />
          </ReAnimated.View>
        </View>
      </MaskedView>
    </ReAnimated.View>
  );
}

/** One line of what a `Shimmer` stands in for. */
export function Bone({ width, height = 14, radius = 7 }: { width: number | `${number}%`; height?: number; radius?: number }) {
  const { surface } = useThemeColors();
  return <View style={{ width, height, borderRadius: radius, backgroundColor: surface.muted }} />;
}

/** A list on its way. */
export function BoneRows() {
  return (
    <Shimmer>
      <View style={{ paddingHorizontal: 26, paddingTop: 14, gap: 30 }}>
        {(['62%', '78%', '46%', '70%', '54%'] as const).map((width) => (
          <View key={width} style={{ gap: 9 }}>
            <Bone width={width} height={15} />
            <Bone width="34%" height={11} />
          </View>
        ))}
      </View>
    </Shimmer>
  );
}
