/**
 * TodaySkeleton — Shimmer loading state for the Today dashboard.
 *
 * Shows placeholder cards that animate while data loads.
 */
import { View } from 'react-native';
import { useEffect } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  interpolate,
} from 'react-native-reanimated';

function ShimmerBlock({ className }: { className: string }) {
  const shimmerX = useSharedValue(0);

  useEffect(() => {
    shimmerX.value = withRepeat(withTiming(1, { duration: 1200 }), -1, false);
  }, []);

  const shimmerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(shimmerX.value, [0, 1], [-200, 200]) }],
  }));

  return (
    <View className={className} style={{ overflow: 'hidden' }}>
      <Animated.View style={[shimmerStyle, { position: 'absolute', top: 0, bottom: 0, width: 200 }]}>
        <LinearGradient
          colors={['transparent', 'rgba(255,255,255,0.3)', 'transparent']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={{ flex: 1 }}
        />
      </Animated.View>
    </View>
  );
}

function SkeletonPriorityCard() {
  return (
    <View className="w-[120px] min-h-[80px] rounded-xl border border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised p-3">
      <ShimmerBlock className="h-4 w-4 rounded bg-surface-sunken dark:bg-dark-surface-sunken" />
      <ShimmerBlock className="mt-2 h-5 w-16 rounded bg-surface-sunken dark:bg-dark-surface-sunken" />
      <ShimmerBlock className="mt-1 h-3 w-12 rounded bg-surface-sunken dark:bg-dark-surface-sunken" />
    </View>
  );
}

function SkeletonServiceCard() {
  return (
    <View className="mx-4 mb-3 rounded-2xl border border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised p-4">
      {/* Header */}
      <View className="flex-row items-center mb-3">
        <ShimmerBlock className="h-8 w-8 rounded-lg bg-surface-sunken dark:bg-dark-surface-sunken mr-2.5" />
        <ShimmerBlock className="h-4 w-24 rounded bg-surface-sunken dark:bg-dark-surface-sunken" />
      </View>
      {/* Content lines */}
      <ShimmerBlock className="h-4 w-full rounded bg-surface-sunken dark:bg-dark-surface-sunken mb-2" />
      <ShimmerBlock className="h-4 w-3/4 rounded bg-surface-sunken dark:bg-dark-surface-sunken mb-2" />
      <ShimmerBlock className="h-3 w-1/2 rounded bg-surface-sunken dark:bg-dark-surface-sunken" />
    </View>
  );
}

export default function TodaySkeleton() {
  return (
    <View>
      {/* Priority row skeleton */}
      <View className="flex-row gap-2.5 px-4 pt-5 pb-1">
        <SkeletonPriorityCard />
        <SkeletonPriorityCard />
        <SkeletonPriorityCard />
      </View>

      {/* Service card skeletons */}
      <View className="mt-3">
        <SkeletonServiceCard />
        <SkeletonServiceCard />
      </View>
    </View>
  );
}
