/**
 * TodayBriefingCard — summary at the top of the Today dashboard: schedule,
 * reminders and pending to-dos. Each row opens its detail page.
 */
import { useMemo } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Icon, type IconName } from '../ui/Icon';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../../hooks/useThemeColors';
import type { CalendarEvent } from '../../services/calendarApi';
import type { Todo } from '../../services/todoApi';
import type { UpcomingReminder } from '../../hooks/today/useTodayData';

export interface TodayBriefingCardProps {
  events: CalendarEvent[];
  todos: Todo[];
  reminders: UpcomingReminder[];
}

interface BriefingRow {
  key: string;
  icon: IconName;
  iconColor: string;
  title: string;
  subtitle: string;
  onPress: () => void;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

const truncate = (s: string, n = 28) => (s.length > n ? s.slice(0, n) + '…' : s);
const formatTime = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function dayOffset(iso: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const day = new Date(iso);
  day.setHours(0, 0, 0, 0);
  return Math.round((day.getTime() - today.getTime()) / 86400000);
}

function dayLabel(offset: number): string {
  if (offset <= 0) return 'today';
  if (offset === 1) return 'tomorrow';
  return `in ${offset} days`;
}

function BriefingRowView({ row, isLast }: { row: BriefingRow; isLast: boolean }) {
  const colors = useThemeColors();
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        row.onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${row.title}. ${row.subtitle}`}
      className={`flex-row items-center py-2.5 ${
        isLast ? '' : 'border-b border-border-subtle dark:border-dark-border-subtle'
      } active:opacity-70`}
    >
      <View
        className="h-8 w-8 items-center justify-center rounded-lg mr-3"
        style={{ backgroundColor: row.iconColor + '18' }}
      >
        <Icon name={row.icon} size={16} color={row.iconColor} />
      </View>

      <View className="flex-1 mr-2">
        <Text className="text-body-medium text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
          {row.title}
        </Text>
        <Text className="text-caption text-ink-secondary dark:text-dark-ink-secondary mt-0.5" numberOfLines={1}>
          {row.subtitle}
        </Text>
      </View>

      <Icon name="chevron_right" size={18} color={colors.ink.muted} />
    </Pressable>
  );
}

export default function TodayBriefingCard({ events, todos, reminders }: TodayBriefingCardProps) {
  const dateStr = useMemo(
    () => new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }),
    [],
  );

  const rows: BriefingRow[] = [];
  const openCalendar = () => router.push('/(tabs)/today/calendar' as any);
  const todaysEvents = events.filter((e) => dayOffset(e.start_at) <= 0);

  if (events.length === 0) {
    rows.push({ key: 'schedule', icon: 'event', iconColor: '#059669', title: 'No events scheduled', subtitle: 'Tap to view your calendar', onPress: openCalendar });
  } else if (todaysEvents.length > 0) {
    const lead = todaysEvents[0];
    const time = lead.all_day ? 'all day' : `at ${formatTime(new Date(lead.start_at))}`;
    const more = events.length - 1;
    rows.push({
      key: 'schedule',
      icon: 'event',
      iconColor: '#059669',
      title: `${todaysEvents.length} event${todaysEvents.length === 1 ? '' : 's'} today`,
      subtitle: `${truncate(lead.title)} ${time}${more > 0 ? ` · +${more} more` : ''}`,
      onPress: openCalendar,
    });
  } else {
    const lead = events[0];
    const more = events.length - 1;
    rows.push({
      key: 'schedule',
      icon: 'event',
      iconColor: '#059669',
      title: 'Nothing today',
      subtitle: `Next: ${truncate(lead.title)} ${dayLabel(dayOffset(lead.start_at))}${more > 0 ? ` · +${more} more` : ''}`,
      onPress: openCalendar,
    });
  }

  if (reminders.length > 0) {
    const first = reminders[0];
    const more = reminders.length - 1;
    rows.push({
      key: 'reminders',
      icon: 'alarm',
      iconColor: '#8B5CF6',
      title: `${reminders.length} reminder${reminders.length === 1 ? '' : 's'} today`,
      subtitle: `${truncate(first.todo.title)} at ${formatTime(first.at)}${more > 0 ? ` · +${more} more` : ''}`,
      onPress: () => router.push('/(tabs)/today/reminders' as any),
    });
  }

  if (todos.length > 0) {
    const d = new Date();
    const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const dueToday = todos.filter((t) => t.due_date === todayStr).length;
    rows.push({
      key: 'todos',
      icon: 'check_circle',
      iconColor: '#3B82F6',
      title: `${todos.length} task${todos.length === 1 ? '' : 's'} pending`,
      subtitle: dueToday > 0 ? `${dueToday} due today · ${todos.length - dueToday} more pending` : 'Tap to plan your day',
      onPress: () => router.push('/(tabs)/today/todos' as any),
    });
  }

  return (
    <View
      className="mx-gutter border-b border-glass-hairline pb-4 pt-2 dark:border-dark-glass-hairline"
      accessibilityLabel="Today briefing"
    >
      <View className="mb-3">
        <Text className="text-label uppercase text-glass-label dark:text-dark-glass-label">Today · {dateStr}</Text>
        <Text className="mt-1 text-screen text-ink-primary dark:text-dark-ink-primary">{getGreeting()}</Text>
      </View>
      <View>
        {rows.map((row, i) => (
          <BriefingRowView key={row.key} row={row} isLast={i === rows.length - 1} />
        ))}
      </View>
    </View>
  );
}
