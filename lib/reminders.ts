import type { Todo } from '../services/todoApi';

/** Reminder fire times of a task (due minus each offset), sorted ascending. */
export function reminderTimes(todo: Todo): Date[] {
  if (!todo.due_date) return [];
  const [y, m, d] = todo.due_date.split('-').map(Number);
  const [hh, mm] = (todo.due_time ?? '00:00').split(':').map(Number);
  const due = new Date(y, m - 1, d, hh, mm).getTime();
  return todo.reminders.map((min) => new Date(due - min * 60000)).sort((a, b) => a.getTime() - b.getTime());
}
