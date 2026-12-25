import { useCallback, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import ReAnimated from 'react-native-reanimated';
import { router, useFocusEffect, type Href } from 'expo-router';
import { EventBlock, TodoLine } from '../../../components/calendar/Blocks';
import { NOW, useItems } from '../../../components/calendar/look';
import { useNow } from '../../../components/calendar/TimeGrid';
import { Page } from '../../../components/layout/Page';
import { DayLine } from '../../../components/today/DayLine';
import { LoadError } from '../../../components/ui/LoadError';
import type { IconName } from '../../../components/ui/Icon';
import { Appear, MOVE, Tap, Ticker, rise, shrink } from '../../../components/ui/motion';
import { ListRow, RowGroup } from '../../../components/ui/quiet';
import { Bone, Shimmer } from '../../../components/ui/skeleton';
import useTodayData from '../../../hooks/today/useTodayData';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { dayInMonth, formatDay, formatTime, isoDay, nearDay, today } from '../../../lib/calendar/dates';
import { type Item, inOrder, todoItem } from '../../../lib/calendar/items';
import { listTasks, type AgentTask } from '../../../services/api';
import type { Todo } from '../../../services/calendarApi';
import { useCalendarStore } from '../../../stores/calendarStore';
import { useNoteStore } from '../../../stores/noteStore';
import CalendarScreen from './calendar';

const open = (page: string) => router.push(`/(tabs)/today/${page}` as Href);

/** The way to a page, with the one thing worth knowing about it. */
function Link({ icon, title, page, value }: { icon: IconName; title: string; page: string; value?: ReactNode }) {
  return (
    <ListRow
      icon={icon}
      title={title}
      onPress={() => open(page)}
      right={typeof value === 'string'
        ? <Text className="ml-4 max-w-[60%] text-[15px] text-ink-tertiary dark:text-dark-ink-tertiary" numberOfLines={1}>{value}</Text>
        : value || null}
    />
  );
}

/** A tablet lists these pages in its rail and starts on the calendar. */
export default function TodayScreen() {
  return useWide() ? <CalendarScreen /> : <TodayHome />;
}

function TodayHome() {
  const colors = useThemeColors();
  const now = useNow();
  const { events, todos, reminders, isLoading, error, refresh, isRefreshing } = useTodayData();
  const items = useItems();
  const { todos: all, lists, show } = useCalendarStore();
  const note = useNoteStore((s) => s.notes[0]);
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  /** What is ticked off from then on stays in the list, crossed out. */
  const [opened] = useState(() => Date.now());

  useFocusEffect(useCallback(() => {
    useNoteStore.getState().refresh().catch(() => {});
    listTasks().then((answer) => setTasks(answer.tasks)).catch(() => {});
  }, []));

  const planned = (todo: Todo): Item | null => {
    const item = todoItem(todo, lists);
    return todo.today && (item?.first ?? Infinity) > today() ? todoItem({ ...todo, due: isoDay(today()) }, lists) : item;
  };
  const left = [
    ...events.filter((event) => event.first <= today() && event.end > now),
    ...all
      .filter((todo) => !todo.parent && (!todo.completed || Date.parse(todo.completed_at!) > opened))
      .map(planned)
      .filter((item) => item !== null && item.first <= today()) as Item[],
  ].sort(inOrder);
  const next = events.find((event) => event.first > today());
  const weekday = formatDay(today(), { weekday: 'long' });
  const count = (status: string) => tasks.filter((task) => task.status === status).length;
  const agents = count('waiting_approval')
    ? `${count('waiting_approval')} waiting for you`
    : count('running') ? `${count('running')} running` : '';

  return (
    <Page
      title={`${weekday} ${dayInMonth(today())}`}
      heading={<>{weekday} <Text style={{ color: NOW }}>{dayInMonth(today())}</Text></>}
      onRefresh={refresh}
    >
      {isLoading ? (
        <Shimmer>
          <View style={{ paddingHorizontal: 26, paddingTop: 10, gap: 6 }}>
            <View style={{ marginBottom: 36 }}><Bone width="100%" height={40} radius={12} /></View>
            <Bone width="100%" height={54} radius={12} />
            <Bone width="100%" height={54} radius={12} />
          </View>
        </Shimmer>
      ) : error ? (
        <LoadError subject="your calendar" message={error} onRetry={refresh} retrying={isRefreshing} />
      ) : (
        <View style={{ paddingHorizontal: 26, paddingTop: 10 }}>
          <Tap
            onPress={() => { show(today(), 'day'); open('calendar'); }}
            scaleTo={0.985}
            accessibilityLabel="Today by the hour"
          >
            <DayLine items={items} now={now} />
          </Tap>
          <View style={{ gap: 6, marginTop: 14 }}>
            {left.map((item, index) => (
              <ReAnimated.View
                key={item.key}
                entering={rise(index + 2)}
                exiting={shrink}
                layout={MOVE}
                style={{ height: item.todo ? 38 : item.allDay ? 36 : 54, flexDirection: 'row', alignItems: 'center' }}
              >
                {item.todo
                  ? <TodoLine item={item} />
                  : <EventBlock item={item} lines={item.allDay ? 1 : 2} style={{ flex: 1, alignSelf: 'stretch' }} />}
              </ReAnimated.View>
            ))}
            {!left.length && (
              <Appear index={2}>
                <Text className="py-2 text-[17px] text-ink-tertiary dark:text-dark-ink-tertiary">Nothing left today</Text>
              </Appear>
            )}
          </View>
        </View>
      )}

      <ReAnimated.View layout={MOVE}>
        <RowGroup className="mt-5">
          <Link icon="event" title="Calendar" page="calendar" value={next && `${next.title}, ${nearDay(next.first)}`} />
          <Link
            icon="check_circle"
            title="To-Do"
            page="todos"
            value={todos.length > 0 && <Ticker value={todos.length} size={15} color={colors.ink.tertiary} weight="500" />}
          />
          <Link icon="sticky_note_2" title="Notes" page="notes" value={note?.title} />
          <Link icon="alarm" title="Reminders" page="reminders" value={reminders[0] && formatTime(reminders[0].at)} />
          <Link icon="bolt" title="Agent Tasks" page="tasks" value={agents} />
        </RowGroup>
      </ReAnimated.View>
    </Page>
  );
}
