/**
 * calendarStore — Zustand store for calendar events with optimistic UI.
 *
 * Manages events from the computer's Calendar app, selected date, and view mode.
 */
import { create } from 'zustand';
import {
  getEvents,
  createEvent as apiCreateEvent,
  updateEvent as apiUpdateEvent,
  deleteEvent as apiDeleteEvent,
  type CalendarEvent,
  type EventCreatePayload,
  type EventUpdatePayload,
} from '../services/calendarApi';

export type CalendarViewMode = 'month' | 'week' | 'day';

interface CalendarState {
  events: CalendarEvent[];
  selectedDate: string;      // YYYY-MM-DD
  viewMode: CalendarViewMode;
  isLoading: boolean;
  error: string | null;
  lastFetched: number | null;

  setSelectedDate: (date: string) => void;
  setViewMode: (mode: CalendarViewMode) => void;

  fetchEvents: (start?: string, end?: string) => Promise<void>;
  createEvent: (data: EventCreatePayload) => Promise<CalendarEvent>;
  updateEvent: (id: string, data: EventUpdatePayload) => Promise<void>;
  deleteEvent: (id: string) => Promise<void>;

  getEventsForDate: (date: string) => CalendarEvent[];
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const useCalendarStore = create<CalendarState>((set, get) => ({
  events: [],
  selectedDate: today(),
  viewMode: 'month',
  isLoading: false,
  error: null,
  lastFetched: null,

  setSelectedDate: (date) => set({ selectedDate: date }),
  setViewMode: (mode) => set({ viewMode: mode }),

  fetchEvents: async (start, end) => {
    set({ isLoading: true, error: null });
    try {
      const resp = await getEvents(start, end);
      set({ events: resp.events, isLoading: false, lastFetched: Date.now() });
    } catch (e: any) {
      set({ isLoading: false, error: e.message || 'Failed to fetch events' });
    }
  },

  createEvent: async (data) => {
    const tempId = `temp_${Date.now()}`;
    const optimistic: CalendarEvent = {
      id: tempId,
      ...data,
      all_day: data.all_day ?? false,
      reminder_minutes: [],
      source: 'local',
    };
    set((s) => ({ events: [...s.events, optimistic].sort((a, b) => a.start_at.localeCompare(b.start_at)) }));

    try {
      const resp = await apiCreateEvent(data);
      set((s) => ({
        events: s.events.map((ev) => (ev.id === tempId ? resp.event : ev)),
      }));
      return resp.event;
    } catch (err) {
      set((s) => ({ events: s.events.filter((ev) => ev.id !== tempId) }));
      throw err;
    }
  },

  updateEvent: async (id, data) => {
    const prev = get().events.find((ev) => ev.id === id);
    if (!prev) {
      throw new Error('Event not found');
    }

    set((s) => ({
      events: s.events.map((ev) => (ev.id === id ? { ...ev, ...data } : ev)),
    }));

    try {
      await apiUpdateEvent(id, data);
    } catch (err) {
      set((s) => ({
        events: s.events.map((ev) => (ev.id === id ? prev : ev)),
      }));
      throw err;
    }
  },

  deleteEvent: async (id) => {
    const prev = get().events.find((ev) => ev.id === id);
    set((s) => ({ events: s.events.filter((ev) => ev.id !== id) }));

    try {
      await apiDeleteEvent(id);
    } catch (err) {
      if (prev) set((s) => ({ events: [...s.events, prev] }));
      throw err;
    }
  },

  getEventsForDate: (date) => {
    return get().events.filter((ev) => {
      const startDay = toLocalDateStr(new Date(ev.start_at));
      let endDay = toLocalDateStr(new Date(ev.end_at));
      // Treat end at exact local midnight as exclusive (iCal convention)
      if (endDay > startDay) {
        const endLocal = new Date(ev.end_at);
        if (
          endLocal.getHours() === 0 &&
          endLocal.getMinutes() === 0 &&
          endLocal.getSeconds() === 0 &&
          endLocal.getMilliseconds() === 0
        ) {
          const [y, m, d] = endDay.split('-').map(Number);
          const prev = new Date(y, m - 1, d - 1);
          endDay = toLocalDateStr(prev);
        }
      }
      return date >= startDay && date <= endDay;
    });
  },
}));

function toLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
