/**
 * Calendar Events API — local events from the Calendar app on the paired computer.
 */
import { appCall } from './api';

export interface CalendarEvent {
  id: string;
  title: string;
  description?: string | null;
  start_at: string;        // ISO 8601
  end_at: string;          // ISO 8601
  all_day: boolean;
  location?: string | null;
  color?: string;
  reminder_minutes: number[];
  source: 'local';
}

export interface EventCreatePayload {
  title: string;
  start_at: string;
  end_at: string;
  all_day?: boolean;
  description?: string;
  location?: string;
}

export type EventUpdatePayload = Partial<EventCreatePayload>;

interface YuEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  description?: string;
  location?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const localDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const dateToIso = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toISOString();
};

function toEvent(e: YuEvent): CalendarEvent {
  const allDay = e.start.length === 10;
  return {
    id: e.id,
    title: e.title,
    description: e.description || null,
    location: e.location || null,
    start_at: allDay ? dateToIso(e.start) : e.start,
    end_at: allDay ? dateToIso(e.end) : e.end,
    all_day: allDay,
    reminder_minutes: [],
    source: 'local',
  };
}

function toArgs(data: EventUpdatePayload): Record<string, unknown> {
  const args: Record<string, unknown> = { provider: 'local' };
  if (data.title !== undefined) args.title = data.title;
  if (data.description !== undefined) args.description = data.description;
  if (data.location !== undefined) args.location = data.location;
  if (data.start_at) args.start = data.all_day ? localDate(data.start_at) : data.start_at;
  if (data.end_at) args.end = data.all_day ? localDate(data.end_at) : data.end_at;
  return args;
}

export async function getEvents(start?: string, end?: string) {
  const now = Date.now();
  const resp = await appCall<{ events: YuEvent[] }>('calendar', 'calendar.list', {
    provider: 'local',
    from: start ?? new Date(now - 31 * 864e5).toISOString(),
    to: end ?? new Date(now + 92 * 864e5).toISOString(),
  });
  return { events: resp.events.map(toEvent) };
}

export async function createEvent(data: EventCreatePayload) {
  const resp = await appCall<{ event: YuEvent }>('calendar', 'calendar.create', toArgs(data));
  return { event: toEvent(resp.event) };
}

export async function updateEvent(id: string, data: EventUpdatePayload) {
  await appCall('calendar', 'calendar.update', { id, ...toArgs(data) });
}

export async function deleteEvent(id: string) {
  await appCall('calendar', 'calendar.delete', { provider: 'local', id });
}
