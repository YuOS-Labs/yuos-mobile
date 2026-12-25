/** The tasks in the computer's calendar, by calendar and Workspace. */
import { useMemo, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import ReAnimated, { FadeOut } from 'react-native-reanimated';
import { useLocalSearchParams } from 'expo-router';
import { Check, showError } from '../../../components/calendar/Blocks';
import { NOW } from '../../../components/calendar/look';
import { TodoSheet } from '../../../components/calendar/TodoSheet';
import { useTabBarHeight } from '../../../components/layout/GlassTabBar';
import { Page } from '../../../components/layout/Page';
import { Glass } from '../../../components/ui/Glass';
import { Icon } from '../../../components/ui/Icon';
import { LoadError } from '../../../components/ui/LoadError';
import { Chips, MOVE, Tap, Turn, pop, rise, shrink, type Choice } from '../../../components/ui/motion';
import { Empty } from '../../../components/ui/quiet';
import { BoneRows } from '../../../components/ui/skeleton';
import { DURATION } from '../../../constants/motion';
import { useCalendarSync } from '../../../hooks/useCalendarSync';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { briefTime, nearDay, today } from '../../../lib/calendar/dates';
import { COLORS, todoItem } from '../../../lib/calendar/items';
import type { Todo } from '../../../services/calendarApi';
import { useCalendarStore } from '../../../stores/calendarStore';

type Row = { id: string; title: string; count: number } | { id: string; todo: Todo; order: number };

const COMPOSER = 50;

/** When it is due, and whether that has passed. */
function dueOf(todo: Todo): { text: string; late: boolean } | null {
  if (!todo.due) return null;
  const whole = todo.due.length === 10;
  // As its own day, not moved to today like an overdue one in the calendar.
  const item = todoItem({ ...todo, completed: true }, [])!;
  const late = !todo.completed && (whole ? item.first < today() : item.start.getTime() < Date.now());
  return { text: whole ? nearDay(item.first) : item.first === today() ? briefTime(item.start) : `${nearDay(item.first)}, ${briefTime(item.start)}`, late };
}

export default function TodosScreen() {
  useCalendarSync();
  const colors = useThemeColors();
  const tabs = useTabBarHeight();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { version, error, todos, lists, workspaces, settings, refresh, saveTodo, link } = useCalendarStore();
  /** `all`, or the `list:` or `workspace:` shown. */
  const [place, setPlace] = useState('all');
  const [open, setOpen] = useState<string | null>(id ?? null);
  const [done, setDone] = useState(false);
  const [text, setText] = useState('');

  const [kind, placeId] = [place.slice(0, place.indexOf(':')), place.slice(place.indexOf(':') + 1)];
  const places: Choice[] = [
    { key: 'all', label: 'All' },
    ...lists.filter((list) => list.visible && list.provider !== 'feed').map((list) => ({ key: `list:${list.id}`, label: list.name, dot: list.color })),
    ...workspaces.map((one): Choice => ({ key: `workspace:${one.id}`, label: one.name, icon: 'stacks' })),
  ];

  const rows = useMemo(() => {
    const members = workspaces.find((one) => one.id === placeId)?.tasks ?? [];
    const shown = todos.filter((todo) => !todo.parent
      && (place === 'all' || (kind === 'list' ? todo.list === placeId : members.includes(todo.id))));
    const left = shown.filter((todo) => !todo.completed);
    const day = (todo: Todo) => todoItem(todo, [])?.first ?? Infinity;
    const now = (todo: Todo) => todo.today || day(todo) <= today();
    return [
      { title: 'Today', data: left.filter(now) },
      { title: 'Coming up', data: left.filter((todo) => !now(todo) && todo.due) },
      { title: 'Anytime', data: left.filter((todo) => !now(todo) && !todo.due) },
      { title: 'Done', data: shown.filter((todo) => todo.completed) },
    ].filter(({ data }) => data.length).flatMap(({ title, data }): Row[] => [
      { id: title, title, count: data.length },
      ...(title === 'Done' && !done ? [] : data.map((todo, order) => ({ id: todo.id, todo, order }))),
    ]);
  }, [todos, workspaces, place, done]);

  const pull = () => refresh().catch(() => {});
  const add = async () => {
    const title = text.trim();
    if (!title) return;
    setText('');
    try {
      const todo = await saveTodo({ title, list: kind === 'list' ? placeId : settings.calendar });
      if (kind === 'workspace') await link(todo.id, true, placeId, true);
    } catch (e) {
      setText(title);
      showError(e);
    }
  };

  const task = (todo: Todo) => {
    const due = dueOf(todo);
    const steps = todos.filter((one) => one.parent === todo.id);
    const more = [steps.length > 0 && `${steps.filter((one) => one.completed).length}/${steps.length}`, todo.notes].filter(Boolean).join(' · ');
    return (
      <Tap onPress={() => setOpen(todo.id)} scaleTo={0.98} className="min-h-[52px] flex-row items-center gap-3.5 px-gutter py-2">
        <Check id={todo.id} done={todo.completed} color={lists.find((list) => list.id === todo.list)?.color ?? COLORS[10]} />
        <View className="min-w-0 flex-1" style={{ opacity: todo.completed ? 0.5 : 1 }}>
          <Text numberOfLines={2} className="text-[16px] tracking-[-0.01em] text-ink-primary dark:text-dark-ink-primary" style={{ textDecorationLine: todo.completed ? 'line-through' : 'none' }}>
            {todo.title}
          </Text>
          {(due || !!more) && (
            <Text numberOfLines={1} className="mt-px text-[13px] text-ink-tertiary dark:text-dark-ink-tertiary">
              {due && <Text style={due.late ? { color: NOW } : undefined}>{due.text}</Text>}
              {due && more ? ` · ${more}` : more}
            </Text>
          )}
        </View>
        {todo.priority === 'high' && !todo.completed && <Icon name="push_pin" size={17} color={NOW} />}
      </Tap>
    );
  };

  return (
    <>
      <Page
        title="To-Do"
        back="/(tabs)/today"
        onRefresh={pull}
        list={{
          data: rows,
          keyExtractor: (row) => row.id,
          itemLayoutAnimation: MOVE,
          renderItem: ({ item }) => (
            <ReAnimated.View entering={rise('todo' in item ? item.order : 0)} exiting={FadeOut.duration(DURATION.fast)}>
              {'todo' in item ? task(item.todo) : (
                <Tap onPress={() => setDone(!done)} disabled={item.id !== 'Done'} scaleTo={0.98} className="flex-row items-center gap-2 px-gutter pb-1 pt-6">
                  <Text className="text-[20px] font-bold tracking-[-0.025em] text-ink-primary dark:text-dark-ink-primary">{item.title}</Text>
                  <Text className="text-[16px] font-medium" style={{ color: colors.ink.muted }}>{item.count}</Text>
                  {item.id === 'Done' && <Turn on={done} turn={180}><Icon name="expand_more" size={20} color={colors.ink.muted} /></Turn>}
                </Tap>
              )}
            </ReAnimated.View>
          ),
        }}
        footer={!!version && (
          <KeyboardStickyView offset={{ opened: tabs + 4 }} style={{ position: 'absolute', left: 16, right: 16, bottom: tabs + 12 }}>
            <View className="w-full max-w-column self-center">
              <Glass radius={COMPOSER / 2}>
                <View className="flex-row items-center gap-2.5 pl-4 pr-2" style={{ height: COMPOSER }}>
                  <Icon name="add" size={22} color={NOW} />
                  <TextInput
                    value={text}
                    onChangeText={setText}
                    onSubmitEditing={add}
                    submitBehavior="submit"
                    returnKeyType="done"
                    placeholder="New task"
                    placeholderTextColor={colors.ink.tertiary}
                    className="flex-1 self-stretch text-[15.5px] text-ink-primary dark:text-dark-ink-primary"
                    accessibilityLabel="New task"
                  />
                  {!!text.trim() && (
                    <ReAnimated.View entering={pop()} exiting={shrink}>
                      <Tap onPress={add} className="h-9 w-9 items-center justify-center rounded-full" style={{ backgroundColor: colors.glass.solid }} accessibilityLabel="Add">
                        <Icon name="arrow_upward" size={20} color={colors.ink.inverse} />
                      </Tap>
                    </ReAnimated.View>
                  )}
                </View>
              </Glass>
            </View>
          </KeyboardStickyView>
        )}
      >
        {!version ? (
          error ? <LoadError subject="your tasks" message={error} onRetry={pull} /> : <BoneRows />
        ) : (
          <>
            {places.length > 2 && <Chips options={places} value={place} onChange={setPlace} fill={colors.glass.solid} ink={colors.ink.inverse} />}
            {!rows.length && <Empty icon="check_circle">Nothing to do</Empty>}
          </>
        )}
      </Page>
      <TodoSheet id={open} onClose={() => setOpen(null)} />
    </>
  );
}
