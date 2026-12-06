import { View, Text } from 'react-native';

interface Props {
  date: string; // ISO string
}

function formatDateLabel(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.floor(
    (today.getTime() - target.getTime()) / 86400000,
  );

  const timeLabel = date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

  let dayLabel: string;
  if (diffDays === 0) {
    dayLabel = 'Today';
  } else if (diffDays === 1) {
    dayLabel = 'Yesterday';
  } else if (diffDays < 7) {
    dayLabel = date.toLocaleDateString(undefined, { weekday: 'long' });
  } else {
    dayLabel = date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
    });
  }

  return `${dayLabel} ${timeLabel}`;
}

export function DateSeparator({ date }: Props) {
  return (
    <View className="my-5 flex-row items-center justify-center px-4">
      <View className="flex-1 h-px max-w-[80px] bg-border-subtle dark:bg-dark-border-subtle" />
      <Text className="mx-3 text-caption font-medium text-ink-muted dark:text-dark-ink-muted">
        {formatDateLabel(date)}
      </Text>
      <View className="flex-1 h-px max-w-[80px] bg-border-subtle dark:bg-dark-border-subtle" />
    </View>
  );
}
