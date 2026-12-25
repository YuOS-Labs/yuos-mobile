/** Today's snapshot for the Today dashboard, from the computer's Calendar app. */
import { useMemo, useState } from 'react';
import { useItems } from '../../components/calendar/look';
import { at, today } from '../../lib/calendar/dates';
import type { Item } from '../../lib/calendar/items';
import { reminderTimes } from '../../lib/reminders';
import type { Todo } from '../../services/calendarApi';
import { useCalendarStore } from '../../stores/calendarStore';
import { useCalendarSync } from '../useCalendarSync';

export interface UpcomingReminder {
  todo: Todo;
  at: Date;
}

/** Events that haven't ended yet and start within the next 3 days. */
function upcoming(items: Item[]): Item[] {
  const now = new Date();
  const horizon = at(today() + 3);
  return items
    .filter(({ event, start, end }) => event && event.response !== 'declined' && end > now && start < horizon)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

export default function useTodayData() {
  useCalendarSync();
  const { version, error, todos: all, refresh } = useCalendarStore();
  const items = useItems();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const todos = useMemo(() => all.filter((todo) => !todo.completed && !todo.parent), [all]);

  const reminders = useMemo(() => {
    const [now, end] = [new Date(), at(today() + 1)];
    return all
      .filter((todo) => !todo.completed)
      .flatMap((todo): UpcomingReminder[] => reminderTimes(todo).map((time) => ({ todo, at: time })))
      .filter((reminder) => reminder.at > now && reminder.at < end)
      .sort((a, b) => a.at.getTime() - b.at.getTime());
  }, [all]);

  return {
    events: useMemo(() => upcoming(items), [items]),
    todos,
    reminders,
    isLoading: !version && !error,
    error,
    isRefreshing,
    refresh: async () => {
      setIsRefreshing(true);
      await refresh().catch(() => {});
      setIsRefreshing(false);
    },
  };
}
