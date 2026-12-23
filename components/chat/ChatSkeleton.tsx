import { View } from 'react-native';
import { Skeleton } from '../ui/skeleton';

/**
 * Placeholder skeleton for the chat view — shows 3 fake message bubbles
 * with varying widths to indicate loading state.
 */
export function ChatSkeleton() {
  return (
    <View className="w-full max-w-chat-max-width self-center px-3 py-4 gap-3">
      {/* Fake assistant message (left-aligned, wider) */}
      <View className="self-start w-[75%] gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-[85%]" />
        <Skeleton className="h-4 w-[60%]" />
      </View>

      {/* Fake user message (right-aligned, shorter) */}
      <View className="self-end w-[55%] gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-[70%]" />
      </View>

      {/* Fake assistant message (left-aligned, medium) */}
      <View className="self-start w-[65%] gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-[90%]" />
      </View>
    </View>
  );
}
