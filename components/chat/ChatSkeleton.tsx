import { View } from 'react-native';
import { Bone, Shimmer } from '../ui/skeleton';

/** A conversation on its way. */
export function ChatSkeleton() {
  return (
    <Shimmer>
      <View className="w-full max-w-column gap-7 self-center px-gutter py-4">
        <View className="items-end">
          <Bone width="56%" height={42} radius={21} />
        </View>
        <View className="gap-3">
          <Bone width="92%" />
          <Bone width="84%" />
          <Bone width="58%" />
        </View>
        <View className="items-end">
          <Bone width="40%" height={42} radius={21} />
        </View>
        <View className="gap-3">
          <Bone width="88%" />
          <Bone width="95%" />
          <Bone width="72%" />
          <Bone width="34%" />
        </View>
      </View>
    </Shimmer>
  );
}
