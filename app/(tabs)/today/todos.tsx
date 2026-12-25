/** The tasks in the computer's calendar, by calendar and Workspace. */
import { useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { Tap } from '../../../components/ui/motion';
import { Glass } from '../../../components/ui/Glass';
import { IconButton } from '../../../components/ui/quiet';
import { useTabBarHeight } from '../../../components/layout/GlassTabBar';
import { TodayLoadError } from '../../../components/today';
import { Check, showError } from '../../../components/calendar/Blocks';
import { useKeyboardOpen } from '../../../components/calendar/Composer';
import { NOW } from '../../../components/calendar/look';
import { TodoSheet } from '../../../components/calendar/TodoSheet';
import { briefTime, nearDay, today } from '../../../lib/calendar/dates';
import { COLORS, todoItem } from '../../../lib/calendar/items';
import type { Todo } from '../../../services/calendarApi';
import { useCalendarSync } from '../../../hooks/useCalendarSync';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { useCalendarStore } from '../../../stores/calendarStore';

type Place = { kind: 'all' | 'list' | 'workspace'; id: string };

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
  const wide = useWide();
  const colors = useThemeColors();
  const tabs = useTabBarHeight();
  const keyboard = useKeyboardOpen();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { version, error, todos, lists, workspaces, settings, refresh, saveTodo, link } = useCalendarStore();
  const [place, setPlace] = useState<Place>({ kind: 'all', id: '' });
  const [open, setOpen] = useState<string | null>(id ?? null);
  const [done, setDone] = useState(false);
  const [text, setText] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const groups = useMemo(() => {
    const members = workspaces.find((one) => one.id === place.id)?.tasks ?? [];
    const shown = todos.filter((todo) => !todo.parent
      && (place.kind === 'all' || (place.kind === 'list' ? todo.list === place.id : members.includes(todo.id))));
    const left = shown.filter((todo) => !todo.completed);
    const day = (todo: Todo) => todoItem(todo, [])?.first ?? Infinity;
    const now = (todo: Todo) => todo.today || day(todo) <= today();
    return [
      { title: 'Today', data: left.filter(now) },
      { title: 'Coming up', data: left.filter((todo) => !now(todo) && todo.due) },
      { title: 'Anytime', data: left.filter((todo) => !now(todo) && !todo.due) },
      { title: 'Done', data: shown.filter((todo) => todo.completed) },
    ].filter((group) => group.data.length);
  }, [todos, workspaces, place]);

  const pull = async () => {
    setRefreshing(true);
    await refresh().catch(() => {});
    setRefreshing(false);
  };
  const add = async () => {
    const title = text.trim();
    if (!title) return;
    setText('');
    try {
      const todo = await saveTodo({ title, list: place.kind === 'list' ? place.id : settings.calendar });
      if (place.kind === 'workspace') await link(todo.id, true, place.id, true);
    } catch (e) {
      setText(title);
      showError(e);
    }
  };

  const chip = (kind: Place['kind'], key: string, label: string, icon?: IconName, dot?: string) => {
    const on = place.kind === kind && place.id === key;
    return (
      <Tap
        key={kind + key}
        onPress={() => setPlace({ kind, id: key })}
        className="h-8 flex-row items-center gap-1.5 rounded-full px-3"
        style={{ backgroundColor: on ? colors.glass.solid : colors.surface.muted }}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
      >
        {icon && <Icon name={icon} size={16} color={on ? colors.ink.inverse : colors.ink.tertiary} />}
        {dot && <View className="h-2 w-2 rounded-full" style={{ backgroundColor: dot }} />}
        <Text className="text-[13px] font-medium" style={{ color: on ? colors.ink.inverse : colors.ink.secondary }}>{label}</Text>
      </Tap>
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page" edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View className="w-full max-w-column flex-1 self-center">
          {!wide && <View className="px-gutter pt-0.5"><IconButton icon="arrow_back" onPress={() => router.back()} label="Go back" /></View>}
          <Text className="px-gutter pb-3 pt-1 text-screen text-ink-primary dark:text-dark-ink-primary">To-Do</Text>
          {!version ? (
            error
              ? <TodayLoadError subject="your tasks" message={error} onRetry={pull} retrying={refreshing} />
              : <ActivityIndicator className="mt-24" size="large" color={colors.ink.tertiary} />
          ) : (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: tabs + 80 }}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pull} tintColor={colors.ink.tertiary} />}
            >
              {lists.length + workspaces.length > 1 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-gutter">
                  {chip('all', '', 'All')}
                  {lists.filter((list) => list.visible && list.provider !== 'feed').map((list) => chip('list', list.id, list.name, undefined, list.color))}
                  {workspaces.map((one) => chip('workspace', one.id, one.name, 'stacks'))}
                </ScrollView>
              )}
              {!groups.length && (
                <Animated.View entering={FadeIn.duration(240)} style={{ alignItems: 'center', paddingTop: 112 }}>
                  <Icon name="check_circle" size={44} color={colors.ink.faint} />
                  <Text className="mt-3 text-[16px] text-ink-tertiary dark:text-dark-ink-tertiary">Nothing to do</Text>
                </Animated.View>
              )}
              {groups.map(({ title, data }) => {
                const closed = title === 'Done' && !done;
                return (
                  <Animated.View key={title} layout={LinearTransition.duration(220)}>
                    <Tap onPress={() => setDone(!done)} disabled={title !== 'Done'} scaleTo={0.98} className="flex-row items-center gap-2 px-gutter pb-1 pt-7">
                      <Text className="text-[17px] font-bold tracking-[-0.02em] text-ink-primary dark:text-dark-ink-primary">{title}</Text>
                      <Text className="text-[15px] font-medium" style={{ color: colors.ink.muted }}>{data.length}</Text>
                      {title === 'Done' && <Icon name={done ? 'expand_less' : 'expand_more'} size={20} color={colors.ink.muted} />}
                    </Tap>
                    {!closed && data.map((todo) => {
                      const due = dueOf(todo);
                      const steps = todos.filter((one) => one.parent === todo.id);
                      const more = [steps.length > 0 && `${steps.filter((one) => one.completed).length}/${steps.length}`, todo.notes].filter(Boolean).join(' · ');
                      const color = lists.find((list) => list.id === todo.list)?.color ?? COLORS[10];
                      return (
                        <Animated.View key={todo.id} entering={FadeIn.duration(200)} exiting={FadeOut.duration(160)} layout={LinearTransition.duration(220)}>
                          <Tap onPress={() => setOpen(todo.id)} scaleTo={0.98} className="min-h-[52px] flex-row items-center gap-3.5 px-gutter py-2">
                            <Check id={todo.id} done={todo.completed} color={color} />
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
                        </Animated.View>
                      );
                    })}
                  </Animated.View>
                );
              })}
            </ScrollView>
          )}
          {!!version && (
            <View className="absolute" style={{ left: 16, right: 16, bottom: keyboard ? 8 : tabs + 12 }}>
              <Glass radius={26}>
                <View className="h-[50px] flex-row items-center gap-2.5 pl-4 pr-2">
                  <Icon name="add" size={22} color={NOW} />
                  <TextInput
                    value={text}
                    onChangeText={setText}
                    onSubmitEditing={add}
                    submitBehavior="submit"
                    returnKeyType="done"
                    placeholder="New task"
                    placeholderTextColor={colors.ink.tertiary}
                    className="flex-1 text-[15.5px] text-ink-primary dark:text-dark-ink-primary"
                    accessibilityLabel="New task"
                  />
                  {!!text.trim() && (
                    <Animated.View entering={FadeIn.duration(120)}>
                      <Tap onPress={add} className="h-9 w-9 items-center justify-center rounded-full" style={{ backgroundColor: colors.glass.solid }} accessibilityLabel="Add">
                        <Icon name="arrow_upward" size={20} color={colors.ink.inverse} />
                      </Tap>
                    </Animated.View>
                  )}
                </View>
              </Glass>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
      <TodoSheet id={open} onClose={() => setOpen(null)} />
    </SafeAreaView>
  );
}
