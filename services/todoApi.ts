/**
 * Todos API — tasks from the Calendar app on the paired computer.
 */
import { appCall } from './api';

export interface TodoList {
  id: string;
  name: string;
  color: string;
}

export interface Todo {
  id: string;
  title: string;
  notes?: string | null;
  due_date?: string | null;   // YYYY-MM-DD
  due_time?: string | null;   // HH:MM
  priority: number;           // 0 normal, 1 low, 3 high
  is_completed: boolean;
  completed_at?: string | null;
  list_id?: string | null;
  reminders: number[];        // minutes before due
  created_at?: string;
}

export interface TodoCreatePayload {
  title: string;
  notes?: string;
  due_date?: string;
  due_time?: string;
  priority?: number;
  list_id?: string;
}

export interface TodoUpdatePayload {
  title?: string;
  notes?: string | null;
  due_date?: string | null;
  due_time?: string | null;
  priority?: number;
  list_id?: string | null;
}

interface YuTask {
  id: string;
  title: string;
  notes?: string;
  list?: string;
  due?: string | null;
  completed: boolean;
  completed_at?: string | null;
  priority: 'high' | 'normal' | 'low';
  reminders?: number[];
}

const pad = (n: number) => String(n).padStart(2, '0');

function splitDue(due?: string | null): { due_date: string | null; due_time: string | null } {
  if (!due) return { due_date: null, due_time: null };
  if (due.length === 10) return { due_date: due, due_time: null };
  const d = new Date(due);
  return {
    due_date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    due_time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

function joinDue(date?: string | null, time?: string | null): string | undefined {
  if (!date) return undefined;
  return time ? new Date(`${date}T${time}:00`).toISOString() : date;
}

function toTodo(t: YuTask): Todo {
  return {
    id: t.id,
    title: t.title,
    notes: t.notes || null,
    ...splitDue(t.due),
    priority: t.priority === 'high' ? 3 : t.priority === 'low' ? 1 : 0,
    is_completed: t.completed,
    completed_at: t.completed_at ?? null,
    list_id: t.list || null,
    reminders: t.reminders ?? [],
  };
}

function toArgs(data: TodoUpdatePayload): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  if (data.title !== undefined) args.title = data.title;
  if (data.notes !== undefined) args.notes = data.notes ?? '';
  const due = joinDue(data.due_date, data.due_time);
  if (due) args.due = due;
  if (data.priority !== undefined) {
    args.priority = data.priority >= 3 ? 'high' : data.priority === 1 ? 'low' : 'normal';
  }
  if (data.list_id) args.list = data.list_id;
  return args;
}

export async function getTodoLists() {
  const resp = await appCall<{ lists: TodoList[] }>('calendar', 'calendar.lists');
  return { lists: resp.lists };
}

export async function getTodos() {
  const [open, done] = await Promise.all([
    appCall<{ tasks: YuTask[] }>('calendar', 'calendar.tasks', { view: 'all' }),
    appCall<{ tasks: YuTask[] }>('calendar', 'calendar.tasks', { view: 'completed' }),
  ]);
  const seen = new Set<string>();
  const todos = [...open.tasks, ...done.tasks]
    .filter((t) => !seen.has(t.id) && seen.add(t.id))
    .map(toTodo);
  return { todos };
}

export async function createTodo(data: TodoCreatePayload) {
  const resp = await appCall<{ task: YuTask }>('calendar', 'calendar.task_create', toArgs(data));
  return { todo: toTodo(resp.task) };
}

export async function updateTodo(id: string, data: TodoUpdatePayload) {
  const resp = await appCall<{ task: YuTask }>('calendar', 'calendar.task_update', { id, ...toArgs(data) });
  return { todo: toTodo(resp.task) };
}

export async function deleteTodo(id: string) {
  await appCall('calendar', 'calendar.task_delete', { id, permanent: false });
}

export async function toggleTodo(id: string, completed: boolean) {
  const resp = await appCall<{ task: YuTask }>('calendar', 'calendar.task_complete', { id, completed });
  return { todo: toTodo(resp.task) };
}
