import type { Todo } from '../services/calendarApi';
import { at, parseDay } from './calendar/dates';

/** Reminder fire times of a task (due minus each offset), sorted ascending. */
export function reminderTimes({ due, reminders }: Todo): Date[] {
  if (!due) return [];
  const time = (due.length === 10 ? at(parseDay(due)) : new Date(due)).getTime();
  return reminders.map((minutes) => new Date(time - minutes * 60000)).sort((a, b) => a.getTime() - b.getTime());
}
