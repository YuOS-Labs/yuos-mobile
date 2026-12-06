import { View, Text } from 'react-native';
import { cn } from '../../lib/utils';
import type { ExecutionMeta } from '../../types';

interface Props {
  meta: ExecutionMeta;
  className?: string;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const seconds = (ms / 1000).toFixed(1);
  return `${seconds}s`;
}

export function ExecutionFooter({ meta, className }: Props) {
  const parts: string[] = [];

  if (meta.durationMs) {
    parts.push(formatDuration(meta.durationMs));
  }
  if (meta.toolCallsCount && meta.toolCallsCount > 0) {
    parts.push(
      `${meta.toolCallsCount} tool${meta.toolCallsCount > 1 ? 's' : ''}`,
    );
  }
  if (meta.turns && meta.turns > 1) {
    parts.push(`${meta.turns} turns`);
  }

  if (parts.length === 0) return null;

  return (
    <View className={cn('flex-row items-center gap-1.5', className)}>
      <Text className="text-[10px] text-ink-tertiary dark:text-dark-ink-tertiary">
        {parts.join(' · ')}
      </Text>
    </View>
  );
}
