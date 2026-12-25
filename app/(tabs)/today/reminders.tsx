/** The tasks of the computer's calendar that will remind of themselves. */
import { useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useTabBarClearance } from '../../../components/layout/GlassTabBar';
import { Icon } from '../../../components/ui/Icon';
import { Tap } from '../../../components/ui/motion';
import { Hairline, IconButton } from '../../../components/ui/quiet';
import { TodayLoadError } from '../../../components/today';
import { Check } from '../../../components/calendar/Blocks';
import { TodoSheet } from '../../../components/calendar/TodoSheet';
import { dayOf, formatTime, nearDay } from '../../../lib/calendar/dates';
import { COLORS } from '../../../lib/calendar/items';
import { reminderTimes } from '../../../lib/reminders';
import { useCalendarSync } from '../../../hooks/useCalendarSync';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { useCalendarStore } from '../../../stores/calendarStore';

export default function RemindersScreen() {
  useCalendarSync();
  const wide = useWide();
  const colors = useThemeColors();
  const clearance = useTabBarClearance();
  const { version, error, todos, lists, refresh } = useCalendarStore();
  const [open, setOpen] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const reminders = useMemo(() => todos
    .filter((todo) => !todo.completed && todo.due && todo.reminders.length > 0)
    .map((todo) => {
      const times = reminderTimes(todo);
      return { todo, at: times.find((time) => time.getTime() > Date.now()) ?? times[times.length - 1] };
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime()), [todos]);

  const pull = async () => {
    setRefreshing(true);
    await refresh().catch(() => {});
    setRefreshing(false);
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page" edges={['top', 'left', 'right']}>
      <View className="w-full max-w-column flex-1 self-center">
        {!wide && <View className="px-gutter pt-0.5"><IconButton icon="arrow_back" onPress={() => router.back()} label="Go back" /></View>}
        <Text className="px-gutter pb-3 pt-1 text-screen text-ink-primary dark:text-dark-ink-primary">Reminders</Text>
        {!version ? (
          error
            ? <TodayLoadError subject="your reminders" message={error} onRetry={pull} retrying={refreshing} />
            : <ActivityIndicator className="mt-24" size="large" color={colors.ink.tertiary} />
        ) : (
          <ScrollView
            contentContainerStyle={{ paddingBottom: clearance }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pull} tintColor={colors.ink.tertiary} />}
          >
            {!reminders.length && (
              <View className="items-center pt-28">
                <Icon name="alarm" size={44} color={colors.ink.faint} />
                <Text className="mt-3 text-[16px] text-ink-tertiary dark:text-dark-ink-tertiary">No reminders</Text>
              </View>
            )}
            {reminders.map(({ todo, at }, index) => (
              <View key={todo.id}>
                {index > 0 && <Hairline />}
                <Tap onPress={() => setOpen(todo.id)} scaleTo={0.98} className="min-h-[60px] flex-row items-center gap-3.5 px-gutter">
                  <Check id={todo.id} done={todo.completed} color={lists.find((list) => list.id === todo.list)?.color ?? COLORS[10]} />
                  <Text numberOfLines={1} className="flex-1 text-[16px] text-ink-primary dark:text-dark-ink-primary">{todo.title}</Text>
                  <View className="items-end">
                    <Text className="text-[14px] font-semibold" style={{ color: at.getTime() > Date.now() ? colors.ink.primary : colors.ink.muted }}>{formatTime(at)}</Text>
                    <Text className="text-[12px]" style={{ color: colors.ink.tertiary }}>{nearDay(dayOf(at))}</Text>
                  </View>
                </Tap>
              </View>
            ))}
          </ScrollView>
        )}
      </View>
      <TodoSheet id={open} onClose={() => setOpen(null)} />
    </SafeAreaView>
  );
}
