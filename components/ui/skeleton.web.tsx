interface SkeletonProps {
  className?: string;
}

/**
 * Web skeleton with a CSS shimmer animation.
 * Uses a gradient overlay that slides left-to-right for a shimmer effect.
 */
export function Skeleton({ className = '' }: SkeletonProps) {
  return (
    <div
      className={`relative overflow-hidden rounded-md bg-surface-muted dark:bg-dark-surface-muted ${className}`}
    >
      <div className="absolute inset-0 animate-shimmer bg-gradient-to-r from-transparent via-white/40 dark:via-white/10 to-transparent" />
    </div>
  );
}
