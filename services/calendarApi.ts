/**
 * Calendar API — events, tasks and calendars from the Calendar app on the paired computer.
 */
import { appCall } from './api';

export interface CalendarList {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  writable: boolean;
  provider: 'local' | 'google' | 'outlook' | 'caldav' | 'feed';
}

export type Reply = 'accepted' | 'tentative' | 'declined';

export interface Guest {
  email: string;
  name?: string;
  response: '' | Reply;
  organizer?: boolean;
  /** The owner. */
  self?: boolean;
}

export interface CalendarEvent {
  id: string;
  title: string;
  /** With an offset, or a date for a whole day. */
  start: string;
  /** For whole days, the day after the last one. */
  end: string;
  /** Id of its calendar. */
  calendar: string;
  description?: string;
  location?: string;
  /** Link of its video call or page. */
  url?: string;
  color?: string;
  /** An iCalendar RRULE. */
  repeat?: string;
  /** Set on every occurrence of a repeating event: when it would start. */
  occurrence?: string;
  /** It repeats, and only its calendar online knows how. */
  series?: boolean;
  reminders?: number[];
  guests?: Guest[];
  /** The owner's own answer, when they are a guest. */
  response?: 'unanswered' | Reply;
  /** Link to its video call. */
  join?: string;
}

/** How much of a repeating event a change is for. */
export type Scope = 'this' | 'following' | 'all';

export interface Todo {
  id: string;
  title: string;
  notes: string;
  /** Id of its calendar. */
  list: string;
  /** With an offset, or a date alone. */
  due: string | null;
  minutes: number;
  completed: boolean;
  completed_at: string | null;
  priority: 'high' | 'normal' | 'low';
  /** Planned for today. */
  today: boolean;
  /** Id of the task it is a part of. */
  parent: string;
  /** Minutes before it is due. */
  reminders: number[];
}

/** A Workspace of the computer and the ids of what is in it. */
export interface CalendarWorkspace {
  id: string;
  name: string;
  events: string[];
  tasks: string[];
}

export interface CalendarSettings {
  /** Id of the calendar new things go to. */
  calendar: string;
  reminders: number[];
  /** 0 is Monday. */
  week_start: number;
}

export interface CalendarOverview {
  version: number;
  lists: CalendarList[];
  settings: CalendarSettings;
}

/** Something Yu proposes; it is done by calling its tool. */
export interface Proposal {
  tool: string;
  args: Record<string, unknown>;
  event?: CalendarEvent;
  before?: CalendarEvent & Todo;
}

export interface Answer {
  id: string;
  status: 'thinking' | 'done' | 'denied' | 'failed';
  text?: string;
  error?: string;
  changes?: Proposal[];
}

export interface Said {
  who: 'owner' | 'yu';
  text: string;
}

type Args = Record<string, unknown>;

export const calendarCall = <T = unknown>(tool: string, args: Args = {}) =>
  appCall<T>('calendar', `calendar.${tool}`, args);

/** With the version it last returned, it only says whether anything changed. */
export const readCalendar = (version: number) =>
  calendarCall<CalendarOverview | { unchanged: true }>('lists', { version });

export const listEvents = (from: string, to: string) => calendarCall<{ events: CalendarEvent[] }>('list', { from, to });

export const listTodos = () => calendarCall<{ tasks: Todo[] }>('tasks', { view: 'all' });

export const listWorkspaces = () => calendarCall<{ workspaces: CalendarWorkspace[] }>('workspaces');

export const createWorkspace = (name: string) => calendarCall<{ workspace: CalendarWorkspace }>('workspace_create', { name });

export const askYu = (args: { prompt?: string; id?: string; history?: Said[]; view?: string }) =>
  calendarCall<Answer>('ask', args);
