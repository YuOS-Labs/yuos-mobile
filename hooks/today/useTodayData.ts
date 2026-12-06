/**
 * useTodayData — today's snapshot for the Today dashboard, built from the
 * calendar and todo stores (both backed by the computer's Calendar app).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useCalendarStore } from '../../stores/calendarStore';
import { useTodoStore } from '../../stores/todoStore';
import { reminderTimes } from '../../lib/reminders';
import type { CalendarEvent } from '../../services/calendarApi';
import type { Todo } from '../../services/todoApi';

export interface UpcomingReminder {
  todo: Todo;
  at: Date;
}

export function refreshTodayData() {
  return Promise.all([
    useCalendarStore.getState().fetchEvents(),
    useTodoStore.getState().fetchTodos(),
  ]);
}

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Events that haven't ended yet and start within the next 3 days. */
export function upcomingEvents(events: CalendarEvent[]): CalendarEvent[] {
  const now = Date.now();
  const horizon = startOfToday().getTime() + 3 * 86400000;
  return events
    .filter((e) => new Date(e.end_at).getTime() > now && new Date(e.start_at).getTime() < horizon)
    .sort((a, b) => a.start_at.localeCompare(b.start_at));
}

export default function useTodayData() {
  const events = useCalendarStore((s) => s.events);
  const eventsError = useCalendarStore((s) => s.error);
  const eventsFetched = useCalendarStore((s) => s.lastFetched);
  const todos = useTodoStore((s) => s.todos);
  const todosError = useTodoStore((s) => s.error);
  const todosFetched = useTodoStore((s) => s.lastFetched);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    if (!eventsFetched || !todosFetched) refreshTodayData();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    await refreshTodayData();
    setIsRefreshing(false);
  }, []);

  const pendingTodos = useMemo(() => todos.filter((t) => !t.is_completed), [todos]);

  const reminders = useMemo(() => {
    const end = startOfToday().getTime() + 86400000;
    const now = Date.now();
    return pendingTodos
      .flatMap((todo) => reminderTimes(todo).map((at) => ({ todo, at })))
      .filter((r) => r.at.getTime() > now && r.at.getTime() < end)
      .sort((a, b) => a.at.getTime() - b.at.getTime());
  }, [pendingTodos]);

  return {
    events: useMemo(() => upcomingEvents(events), [events]),
    todos: pendingTodos,
    reminders,
    isLoading: (!eventsFetched && !eventsError) || (!todosFetched && !todosError),
    error: eventsError || todosError,
    isRefreshing,
    refresh,
  };
}
