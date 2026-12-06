import { Skeleton } from '../ui/skeleton';

/**
 * Web placeholder skeleton for the chat view — shows 3 fake message bubbles
 * with varying widths to indicate loading state.
 */
export function ChatSkeleton() {
  return (
    <div className="px-3 py-4 flex flex-col gap-3">
      {/* Fake assistant message (left-aligned, wider) */}
      <div className="self-start w-3/4 flex flex-col gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-[85%]" />
        <Skeleton className="h-4 w-[60%]" />
      </div>

      {/* Fake user message (right-aligned, shorter) */}
      <div className="self-end w-[55%] flex flex-col gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-[70%]" />
      </div>

      {/* Fake assistant message (left-aligned, medium) */}
      <div className="self-start w-[65%] flex flex-col gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-[90%]" />
      </div>
    </div>
  );
}
