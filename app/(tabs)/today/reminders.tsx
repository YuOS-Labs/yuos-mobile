import { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, Pressable, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { router } from 'expo-router';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { useTodoStore } from '../../../stores/todoStore';
import TodayLoadError from '../../../components/today/TodayLoadError';
import { reminderTimes } from '../../../lib/reminders';
import type { Todo } from '../../../services/todoApi';

function formatWhen(d: Date): string {
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Today ${time}`;
  if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow ${time}`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function ReminderRow({ todo, onToggle }: { todo: Todo; onToggle: (id: string) => void }) {
  const colors = useThemeColors();
  const times = reminderTimes(todo);
  const next = times.find((t) => t.getTime() > Date.now());
  const color = next ? '#8B5CF6' : '#9CA3AF';

  return (
    <View className="mx-4 mb-3 flex-row items-center rounded-xl border border-border-subtle bg-surface-raised p-4 dark:border-dark-border-subtle dark:bg-dark-surface-raised">
      <View
        style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: color + '18', alignItems: 'center', justifyContent: 'center', marginRight: 12 }}
      >
        <Icon name="alarm" size={20} color={color} />
      </View>
      <View className="flex-1">
        <Text className="text-body-medium text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
          {todo.title}
        </Text>
        <Text className="mt-0.5 text-caption text-ink-secondary dark:text-dark-ink-secondary">
          {next ? `Next: ${formatWhen(next)}` : times.length > 0 ? `Last: ${formatWhen(times[times.length - 1])}` : 'No due date'}
        </Text>
      </View>
      <Pressable
        onPress={() => onToggle(todo.id)}
        accessibilityRole="button"
        accessibilityLabel="Mark done"
        className="h-10 w-10 items-center justify-center rounded-full active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
      >
        <Icon name="check_circle" size={22} color={colors.ink.tertiary} />
      </Pressable>
    </View>
  );
}

export default function RemindersScreen() {
  const wide = useWide();
  const colors = useThemeColors();
  const { todos, isLoading, error, fetchTodos, toggleTodo, lastFetched } = useTodoStore();
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => { fetchTodos(); }, [fetchTodos]);

  const withReminders = useMemo(
    () =>
      todos
        .filter((t) => !t.is_completed && t.reminders.length > 0)
        .sort((a, b) => (reminderTimes(a)[0]?.getTime() ?? Infinity) - (reminderTimes(b)[0]?.getTime() ?? Infinity)),
    [todos],
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchTodos();
    setRefreshing(false);
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page" edges={['top']}>
      <View className="w-full max-w-column self-center flex-row items-center gap-3 px-4 py-3">
        {!wide && (
          <Pressable
            onPress={() => router.back()}
            className="h-10 w-10 items-center justify-center rounded-full active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Icon name="arrow_back" size={24} color={colors.ink.primary} />
          </Pressable>
        )}
        <View className="flex-1">
          <Text className="text-xl font-bold text-ink-primary dark:text-dark-ink-primary">Reminders</Text>
          <Text className="text-sm text-ink-tertiary dark:text-dark-ink-tertiary">{withReminders.length} active</Text>
        </View>
      </View>

      {isLoading && !lastFetched ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={colors.ink.tertiary} />
        </View>
      ) : error ? (
        <TodayLoadError subject="reminders" onRetry={fetchTodos} retrying={isLoading} />
      ) : withReminders.length === 0 ? (
        <View className="flex-1 items-center justify-center px-8">
          <Icon name="notifications" size={48} color={colors.ink.muted} />
          <Text className="mt-4 text-center text-lg font-medium text-ink-secondary dark:text-dark-ink-secondary">No Reminders</Text>
          <Text className="mt-1 text-center text-sm text-ink-tertiary dark:text-dark-ink-tertiary">
            Ask Yu to remind you about a task in chat
          </Text>
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerClassName="w-full max-w-column self-center"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.ink.tertiary} />}
        >
          <View className="mt-2">
            {withReminders.map((todo) => (
              <ReminderRow key={todo.id} todo={todo} onToggle={toggleTodo} />
            ))}
          </View>
          <View className="h-24" />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
