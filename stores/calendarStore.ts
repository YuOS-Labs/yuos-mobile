/**
 * calendarStore — the computer's events, tasks, calendars and the Workspaces they belong to.
 * The computer holds the only copy; `useCalendarSync` keeps this one current.
 */
import { create } from 'zustand';
import { type Day, isoDay, monthOf, monthStart, today } from '../lib/calendar/dates';
import {
  calendarCall,
  listEvents,
  listTodos,
  listWorkspaces,
  readCalendar,
  type CalendarEvent,
  type CalendarList,
  type CalendarSettings,
  type CalendarWorkspace,
  type Scope,
  type Todo,
} from '../services/calendarApi';

export type CalendarView = 'agenda' | 'day' | 'week' | 'month';

interface CalendarState {
  /** 0 until the first refresh. */
  version: number;
  lists: CalendarList[];
  settings: CalendarSettings;
  /** Those from `read[0]` until `read[1]`. */
  events: CalendarEvent[];
  read: [Day, Day];
  todos: Todo[];
  workspaces: CalendarWorkspace[];
  /** Why nothing could be read yet. */
  error: string | null;

  day: Day;
  view: CalendarView;

  reset: () => void;
  refresh: () => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  show: (day: Day, view?: CalendarView) => void;

  /** Creates an event, or changes `before`. */
  saveEvent: (change: Record<string, unknown>, before?: CalendarEvent, scope?: Scope) => Promise<CalendarEvent>;
  deleteEvent: (event: CalendarEvent, scope?: Scope) => Promise<void>;
  /** Creates a task, or changes the one with this id. */
  saveTodo: (change: Partial<Todo>, id?: string) => Promise<Todo>;
  completeTodo: (id: string, completed: boolean) => Promise<void>;
  deleteTodo: (id: string) => Promise<void>;
  setVisible: (list: string, visible: boolean) => Promise<void>;
  link: (id: string, task: boolean, workspace: string, linked: boolean) => Promise<void>;
}

const EMPTY = {
  version: 0,
  lists: [],
  settings: { calendar: '', reminders: [10], week_start: 6 },
  events: [],
  read: [0, 0] as [Day, Day],
  todos: [],
  workspaces: [],
  error: null,
};

/** The days worth having around one: its month, the one before and the two after, and all from there to today. */
const around = (day: Day): [Day, Day] => {
  const [month, now] = [monthOf(day), monthOf(today())];
  return [monthStart(Math.min(month, now) - 1) - 7, monthStart(Math.max(month, now) + 3) + 7];
};

export const useCalendarStore = create<CalendarState>((set, get) => {
  let turn = 0;

  /** Reads events and tasks again; when another reading has begun meanwhile, that one counts. */
  const read = async (days: [Day, Day], more: Partial<CalendarState>) => {
    const mine = ++turn;
    const [{ events }, { tasks }] = await Promise.all([listEvents(isoDay(days[0]), isoDay(days[1])), listTodos()]);
    if (mine === turn) set({ ...more, events, todos: tasks, read: days, error: null });
  };

  /** Reads what a change made of things; also when it failed, as it may have been shown already. */
  const done = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } finally {
      await get().refresh().catch(() => {});
    }
  };

  return {
    ...EMPTY,
    day: today(),
    view: 'agenda',

    reset: () => {
      turn += 1;
      set(EMPTY);
    },

    refresh: async () => {
      try {
        const overview = await readCalendar(get().version);
        if (!('unchanged' in overview)) await read(around(get().day), overview);
      } catch (e) {
        if (!get().version) set({ error: e instanceof Error ? e.message : String(e) });
        throw e;
      }
    },

    refreshWorkspaces: async () => set({ workspaces: (await listWorkspaces()).workspaces }),

    show: (day, view = get().view) => {
      set({ day, view });
      const [from, to] = [monthStart(monthOf(day)) - 7, monthStart(monthOf(day) + 1) + 14];
      if (get().version && (from < get().read[0] || to > get().read[1])) read(around(day), {}).catch(() => {});
    },

    saveEvent: async (change, before, scope) => {
      const { event } = await done(before
        ? calendarCall<{ event: CalendarEvent }>('update', { ...change, id: before.id, occurrence: before.occurrence, scope })
        : calendarCall<{ event: CalendarEvent }>('create', change));
      return event;
    },

    deleteEvent: async ({ id, occurrence }, scope) => {
      await done(calendarCall('delete', { id, occurrence, scope }));
    },

    saveTodo: async (change, id) => {
      set((s) => ({ todos: s.todos.map((todo) => (todo.id === id ? { ...todo, ...change } : todo)) }));
      const { due, reminders, ...rest } = change;
      const { task } = await done(calendarCall<{ task: Todo }>(id ? 'task_update' : 'task_create', {
        ...rest,
        ...(due !== undefined && { due: due ?? '' }),
        ...(reminders && { reminders: reminders.join(',') }),
        id,
      }));
      return task;
    },

    completeTodo: async (id, completed) => {
      const completed_at = completed ? new Date().toISOString() : null;
      set((s) => ({ todos: s.todos.map((todo) => (todo.id === id ? { ...todo, completed, completed_at } : todo)) }));
      await done(calendarCall('task_complete', { id, completed }));
    },

    deleteTodo: async (id) => {
      set((s) => ({ todos: s.todos.filter((todo) => todo.id !== id) }));
      await done(calendarCall('task_delete', { id }));
    },

    setVisible: async (id, visible) => {
      set((s) => ({ lists: s.lists.map((list) => (list.id === id ? { ...list, visible } : list)) }));
      await done(calendarCall('list_save', { id, visible }));
    },

    link: async (id, task, workspace, linked) => {
      const { workspace: updated } = await calendarCall<{ workspace: CalendarWorkspace }>(
        'workspace_set', { id, task, workspace, linked },
      );
      set((s) => ({
        workspaces: [...s.workspaces.filter((w) => w.id !== updated.id), updated]
          .sort((a, b) => a.name.localeCompare(b.name)),
      }));
    },
  };
});
