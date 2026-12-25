import { Text } from 'react-native';
import { clock, dayName } from '../../lib/when';

export function DateSeparator({ date }: { date: string }) {
  const day = new Date(date);
  return (
    <Text className="my-5 text-center text-row-sub text-ink-muted dark:text-dark-ink-muted">
      {dayName(day)} {clock(day)}
    </Text>
  );
}
