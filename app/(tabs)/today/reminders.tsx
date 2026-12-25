/** The tasks of the computer's calendar that will remind of themselves. */
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import ReAnimated, { FadeOut } from 'react-native-reanimated';
import { Check } from '../../../components/calendar/Blocks';
import { TodoSheet } from '../../../components/calendar/TodoSheet';
import { Page } from '../../../components/layout/Page';
import { LoadError } from '../../../components/ui/LoadError';
import { MOVE, Tap, rise } from '../../../components/ui/motion';
import { Empty, Hairline } from '../../../components/ui/quiet';
import { BoneRows } from '../../../components/ui/skeleton';
import { DURATION } from '../../../constants/motion';
import { useCalendarSync } from '../../../hooks/useCalendarSync';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { dayOf, formatTime, nearDay } from '../../../lib/calendar/dates';
import { COLORS } from '../../../lib/calendar/items';
import { reminderTimes } from '../../../lib/reminders';
import { useCalendarStore } from '../../../stores/calendarStore';

export default function RemindersScreen() {
  useCalendarSync();
  const colors = useThemeColors();
  const { version, error, todos, lists, refresh } = useCalendarStore();
  const [open, setOpen] = useState<string | null>(null);
  const pull = () => refresh().catch(() => {});

  const reminders = useMemo(() => todos
    .filter((todo) => !todo.completed && todo.due && todo.reminders.length > 0)
    .map((todo) => {
      const times = reminderTimes(todo);
      return { todo, at: times.find((time) => time.getTime() > Date.now()) ?? times[times.length - 1] };
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime()), [todos]);

  return (
    <>
      <Page
        title="Reminders"
        back="/(tabs)/today"
        onRefresh={pull}
        list={{
          data: reminders,
          keyExtractor: ({ todo }) => todo.id,
          itemLayoutAnimation: MOVE,
          renderItem: ({ item: { todo, at }, index }) => (
            <ReAnimated.View entering={rise(index)} exiting={FadeOut.duration(DURATION.fast)}>
              {index > 0 && <Hairline />}
              <Tap onPress={() => setOpen(todo.id)} scaleTo={0.98} className="min-h-[60px] flex-row items-center gap-3.5 px-gutter">
                <Check id={todo.id} done={todo.completed} color={lists.find((list) => list.id === todo.list)?.color ?? COLORS[10]} />
                <Text numberOfLines={1} className="flex-1 text-[16px] tracking-[-0.01em] text-ink-primary dark:text-dark-ink-primary">{todo.title}</Text>
                <View className="items-end">
                  <Text className="text-[14px] font-semibold" style={{ color: at.getTime() > Date.now() ? colors.ink.primary : colors.ink.muted }}>{formatTime(at)}</Text>
                  <Text className="text-[12px]" style={{ color: colors.ink.tertiary }}>{nearDay(dayOf(at))}</Text>
                </View>
              </Tap>
            </ReAnimated.View>
          ),
        }}
      >
        {!version ? (
          error ? <LoadError subject="your reminders" message={error} onRetry={pull} /> : <BoneRows />
        ) : !reminders.length && <Empty icon="alarm">No reminders</Empty>}
      </Page>
      <TodoSheet id={open} onClose={() => setOpen(null)} />
    </>
  );
}
