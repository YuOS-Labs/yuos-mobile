import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View, Text, ScrollView, Pressable, ActivityIndicator,
  RefreshControl, Animated, Easing, useWindowDimensions, type DimensionValue,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTabBarClearance } from '../../../components/layout/GlassTabBar';
import { RAIL_WIDTH } from '../../../components/layout/Rail';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { router } from 'expo-router';
import { MenuView } from '@react-native-menu/menu';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { TodayLoadError } from '../../../components/today';
import { useCalendarStore, type CalendarViewMode } from '../../../stores/calendarStore';
import type { CalendarEvent } from '../../../services/calendarApi';

// ─── Constants ───────────────────────────────────────────────────────────────

const HOUR_HEIGHT = 60;
const TOTAL_HOURS = 24;
/** Month cells at least this wide list their events instead of dots. */
const EVENT_CELL_WIDTH = 88;
const EVENT_LINE_HEIGHT = 18;
/** A month at least this wide has the selected day's events beside it. */
const AGENDA_MIN_WIDTH = 1000;
const AGENDA_WIDTH = 320;
const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const DAY_LABELS_FULL = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;
const MONTH_NAMES_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

// ─── Date helpers ────────────────────────────────────────────────────────────

function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function isSameDay(a: string, b: string): boolean {
  return a === b;
}

function todayStr(): string {
  return toDateStr(new Date());
}

function addDays(dateStr: string, days: number): string {
  const d = parseDate(dateStr);
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

/** Get start of week (Sunday) for a given date string. */
function getWeekStart(dateStr: string): string {
  const d = parseDate(dateStr);
  d.setDate(d.getDate() - d.getDay());
  return toDateStr(d);
}

/** Get the first day of the month. */
function getMonthStart(dateStr: string): string {
  const d = parseDate(dateStr);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

/** Get the 42-cell grid dates for a month view. */
function getMonthGridDates(dateStr: string): string[] {
  const d = parseDate(dateStr);
  const year = d.getFullYear();
  const month = d.getMonth();
  const firstOfMonth = new Date(year, month, 1);
  const startDay = firstOfMonth.getDay(); // 0 = Sunday
  const gridStart = new Date(year, month, 1 - startDay);

  const dates: string[] = [];
  for (let i = 0; i < 42; i++) {
    const day = new Date(gridStart);
    day.setDate(day.getDate() + i);
    dates.push(toDateStr(day));
  }
  return dates;
}

/** Get week dates (Sun-Sat) array. */
function getWeekDates(dateStr: string): string[] {
  const start = getWeekStart(dateStr);
  const dates: string[] = [];
  for (let i = 0; i < 7; i++) {
    dates.push(addDays(start, i));
  }
  return dates;
}

function getMonthYear(dateStr: string): { month: number; year: number } {
  const d = parseDate(dateStr);
  return { month: d.getMonth(), year: d.getFullYear() };
}

function navigateMonth(dateStr: string, direction: number): string {
  const d = parseDate(dateStr);
  d.setMonth(d.getMonth() + direction);
  return toDateStr(d);
}

function formatHour(hour: number): string {
  if (hour === 0) return '12 AM';
  if (hour < 12) return `${hour} AM`;
  if (hour === 12) return '12 PM';
  return `${hour - 12} PM`;
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    const h = d.getHours();
    const m = d.getMinutes();
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return m === 0 ? `${h12} ${ampm}` : `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
  } catch {
    return '';
  }
}

function formatTimeRange(start: string, end: string, allDay: boolean): string {
  if (allDay) return 'All day';
  return `${formatTime(start)} – ${formatTime(end)}`;
}

/** Get fractional hour from ISO string (e.g., 14:30 -> 14.5). */
function getHourFraction(iso: string): number {
  const d = new Date(iso);
  return d.getHours() + d.getMinutes() / 60;
}

/** Duration in hours between two ISO strings. */
function getDurationHours(start: string, end: string): number {
  return Math.max(0.25, (new Date(end).getTime() - new Date(start).getTime()) / 3600000);
}

/** Get the local YYYY-MM-DD that an ISO timestamp falls on. */
function eventDateStr(iso: string): string {
  return toDateStr(new Date(iso));
}

/**
 * Inclusive [startDay, endDay] (local YYYY-MM-DD) for an event.
 *
 * iCal/Google convention treats end at exactly 00:00 local as exclusive
 * (e.g. an all-day event on Mar 1 has end = Mar 2 00:00). When that's the
 * case we step the end day back by one so the event doesn't appear on a
 * day it doesn't actually cover.
 */
function eventDateRange(ev: CalendarEvent): { startDay: string; endDay: string } {
  const startDay = eventDateStr(ev.start_at);
  let endDay = eventDateStr(ev.end_at);
  if (endDay > startDay) {
    const endLocal = new Date(ev.end_at);
    if (
      endLocal.getHours() === 0 &&
      endLocal.getMinutes() === 0 &&
      endLocal.getSeconds() === 0 &&
      endLocal.getMilliseconds() === 0
    ) {
      const d = parseDate(endDay);
      d.setDate(d.getDate() - 1);
      endDay = toDateStr(d);
    }
  }
  return { startDay, endDay };
}

/** True if `date` (local YYYY-MM-DD) falls within the event's local span. */
function eventCoversDate(ev: CalendarEvent, date: string): boolean {
  const { startDay, endDay } = eventDateRange(ev);
  return date >= startDay && date <= endDay;
}

/** True if the event covers more than one local day. */
function spansMultipleDays(ev: CalendarEvent): boolean {
  const { startDay, endDay } = eventDateRange(ev);
  return startDay !== endDay;
}

/**
 * Treat events as "all-day-like" when they're explicitly all_day or when
 * they span more than one calendar day. Multi-day timed events can't be
 * meaningfully placed in a single column of the timed grid, so they're
 * surfaced in the all-day band instead.
 */
function isAllDayLike(ev: CalendarEvent): boolean {
  return ev.all_day || spansMultipleDays(ev);
}

/** Iterate inclusive YYYY-MM-DD strings between two local dates (capped). */
function eachDayBetween(startDay: string, endDay: string, maxDays = 366): string[] {
  const out: string[] = [];
  let cur = startDay;
  for (let i = 0; i < maxDays; i++) {
    out.push(cur);
    if (cur >= endDay) break;
    cur = addDays(cur, 1);
  }
  return out;
}

/** Get events covering a specific date (multi-day aware). */
function filterEventsForDate(events: CalendarEvent[], date: string): CalendarEvent[] {
  return events.filter((ev) => eventCoversDate(ev, date));
}

/** Compute fetch range for month view (month ± 1 week). */
function getMonthFetchRange(dateStr: string): [string, string] {
  const { month, year } = getMonthYear(dateStr);
  const start = new Date(year, month, 1);
  start.setDate(start.getDate() - 7);
  const end = new Date(year, month + 1, 0);
  end.setDate(end.getDate() + 7);
  return [toDateStr(start), toDateStr(end)];
}

/** Compute fetch range for week view. */
function getWeekFetchRange(dateStr: string): [string, string] {
  const weekStart = getWeekStart(dateStr);
  const weekEnd = addDays(weekStart, 6);
  return [weekStart, weekEnd];
}

/** Header title shown next to the view-mode picker (Apple Calendar style). */
function formatHeaderTitle(dateStr: string, mode: CalendarViewMode): string {
  const d = parseDate(dateStr);
  const currentYear = new Date().getFullYear();

  if (mode === 'month') {
    return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
  }

  if (mode === 'week') {
    const ws = parseDate(getWeekStart(dateStr));
    const we = parseDate(addDays(getWeekStart(dateStr), 6));
    const sameMonth = ws.getMonth() === we.getMonth() && ws.getFullYear() === we.getFullYear();
    const sameYear = ws.getFullYear() === we.getFullYear();
    const showYear = ws.getFullYear() !== currentYear || we.getFullYear() !== currentYear;

    if (sameMonth) {
      return `${MONTH_NAMES_SHORT[ws.getMonth()]} ${ws.getDate()}–${we.getDate()}${showYear ? `, ${ws.getFullYear()}` : ''}`;
    }
    if (sameYear) {
      return `${MONTH_NAMES_SHORT[ws.getMonth()]} ${ws.getDate()} – ${MONTH_NAMES_SHORT[we.getMonth()]} ${we.getDate()}${showYear ? `, ${ws.getFullYear()}` : ''}`;
    }
    return `${MONTH_NAMES_SHORT[ws.getMonth()]} ${ws.getDate()}, ${ws.getFullYear()} – ${MONTH_NAMES_SHORT[we.getMonth()]} ${we.getDate()}, ${we.getFullYear()}`;
  }

  // day view
  const showYear = d.getFullYear() !== currentYear;
  return `${MONTH_NAMES[d.getMonth()]} ${d.getDate()}${showYear ? `, ${d.getFullYear()}` : ''}`;
}

/** Column `index` of `count` equal ones, as absolute insets. */
type Column = { left: DimensionValue; right: DimensionValue };

function columnInsets(index: number, count: number): Column {
  return { left: `${(index / count) * 100}%`, right: `${((count - index - 1) / count) * 100}%` };
}

// ─── NavigationHeader ────────────────────────────────────────────────────────

function NavigationHeader({
  label,
  onPrev,
  onNext,
}: {
  label: string;
  onPrev: () => void;
  onNext: () => void;
}) {
  const colors = useThemeColors();

  return (
    <View className="flex-row items-center justify-between px-gutter py-2">
      <Pressable
        onPress={onPrev}
        hitSlop={8}
        className="h-9 w-9 items-center justify-center active:opacity-50"
        accessibilityRole="button"
        accessibilityLabel="Previous"
      >
        <Icon name="chevron_left" size={24} color={colors.ink.secondary} />
      </Pressable>
      <Text
        className="text-ink-primary dark:text-dark-ink-primary"
        style={{ fontSize: 20, fontWeight: '700', letterSpacing: -0.6 }}
      >
        {label}
      </Text>
      <Pressable
        onPress={onNext}
        hitSlop={8}
        className="h-9 w-9 items-center justify-center active:opacity-50"
        accessibilityRole="button"
        accessibilityLabel="Next"
      >
        <Icon name="chevron_right" size={24} color={colors.ink.secondary} />
      </Pressable>
    </View>
  );
}

// ─── EventListItem ───────────────────────────────────────────────────────────

function EventListItem({
  event,
  onPress,
}: {
  event: CalendarEvent;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      // An agenda row, not a card: the time sits in a left column, a 3px
      // bar carries the calendar color, and a hairline separates it from
      // the next one.
      className="mx-gutter flex-row items-start gap-3 border-b border-glass-hairline py-3 active:opacity-55 dark:border-dark-glass-hairline"
    >
      <Text
        className="w-[58px] pt-px text-[11.5px] font-semibold text-ink-tertiary dark:text-dark-ink-tertiary"
        numberOfLines={1}
      >
        {formatTimeRange(event.start_at, event.end_at, event.all_day)}
      </Text>
      <View
        style={{
          width: 3,
          alignSelf: 'stretch',
          borderRadius: 2,
          backgroundColor: event.color || '#3B82F6',
        }}
      />
      <View className="min-w-0 flex-1">
        <Text
          className="text-[14px] font-medium tracking-[-0.01em] text-ink-primary dark:text-dark-ink-primary"
          numberOfLines={1}
        >
          {event.title}
        </Text>
        {event.location ? (
          <Text
            className="mt-0.5 text-[11.5px] text-ink-tertiary dark:text-dark-ink-tertiary"
            numberOfLines={1}
          >
            {event.location}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

// ─── EventList ───────────────────────────────────────────────────────────────

function EventList({
  events,
  selectedDate,
  onEventPress,
  onCreateEvent,
}: {
  events: CalendarEvent[];
  selectedDate: string;
  onEventPress: (event: CalendarEvent) => void;
  onCreateEvent?: (date: string) => void;
}) {
  const colors = useThemeColors();
  const dayEvents = useMemo(
    () =>
      filterEventsForDate(events, selectedDate).sort((a, b) => {
        if (a.all_day && !b.all_day) return -1;
        if (!a.all_day && b.all_day) return 1;
        return a.start_at.localeCompare(b.start_at);
      }),
    [events, selectedDate],
  );

  if (dayEvents.length === 0) {
    return (
      <View className="items-center py-8 px-6">
        <Icon name="event_available" size={36} color={colors.ink.muted} />
        <Text
          className="text-ink-muted dark:text-dark-ink-muted mt-2 text-center"
          style={{ fontSize: 13 }}
        >
          No events for this day
        </Text>
        {onCreateEvent ? (
          <Pressable
            onPress={() => onCreateEvent(selectedDate)}
            hitSlop={8}
            className="mt-3 px-4 py-2 rounded-full active:opacity-80"
            style={{ backgroundColor: colors.primary[600] }}
            accessibilityRole="button"
            accessibilityLabel="Create event for this day"
          >
            <Text
              style={{
                fontSize: 13,
                fontWeight: '600',
                color: colors.ink.inverse,
              }}
            >
              Create event
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View className="mt-2 pb-4">
      {dayEvents.map((event) => (
        <EventListItem
          key={event.id}
          event={event}
          onPress={() => onEventPress(event)}
        />
      ))}
    </View>
  );
}

// ─── MonthView ───────────────────────────────────────────────────────────────

function MonthView({
  selectedDate,
  events,
  onSelectDate,
  onEventPress,
  onCreateEvent,
  onNavigate,
}: {
  selectedDate: string;
  events: CalendarEvent[];
  onSelectDate: (date: string) => void;
  onEventPress: (event: CalendarEvent) => void;
  onCreateEvent: (date: string, hour?: number) => void;
  onNavigate: (direction: number) => void;
}) {
  const colors = useThemeColors();
  const today = useMemo(todayStr, []);
  const { month, year } = useMemo(() => getMonthYear(selectedDate), [selectedDate]);
  const gridDates = useMemo(() => getMonthGridDates(selectedDate), [selectedDate]);
  const windowWidth = useWindowDimensions().width;
  const wide = useWide();
  // Right for the first frame already; `onLayout` follows any change.
  const [width, setWidth] = useState(wide ? windowWidth - RAIL_WIDTH : windowWidth);
  const beside = width >= AGENDA_MIN_WIDTH;
  const cellWidth = ((beside ? width - AGENDA_WIDTH : width) - 16) / 7; // 8px padding each side
  const listsEvents = cellWidth >= EVENT_CELL_WIDTH;
  const eventLines = Math.floor((cellWidth * 0.85 - 40) / EVENT_LINE_HEIGHT);

  // Events per date (multi-day aware), all-day ones first
  const eventsByDate = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};
    const ordered = [...events].sort(
      (a, b) => Number(isAllDayLike(b)) - Number(isAllDayLike(a)) || a.start_at.localeCompare(b.start_at),
    );
    for (const ev of ordered) {
      const { startDay, endDay } = eventDateRange(ev);
      for (const dateKey of eachDayBetween(startDay, endDay)) (map[dateKey] ??= []).push(ev);
    }
    return map;
  }, [events]);

  const label = `${MONTH_NAMES[month]} ${year}`;

  return (
    <View className={beside ? 'flex-row' : ''} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View className={beside ? 'flex-1' : ''}>
        <NavigationHeader
          label={label}
          onPrev={() => onNavigate(-1)}
          onNext={() => onNavigate(1)}
        />

        {/* Day-of-week headers */}
        <View className="flex-row px-2">
          {DAY_LABELS.map((d, i) => (
            <View key={i} style={{ flex: 1, alignItems: 'center', paddingVertical: 4 }}>
              <Text
                className="text-ink-muted dark:text-dark-ink-muted"
                style={{ fontSize: 11, fontWeight: '600' }}
              >
                {d}
              </Text>
            </View>
          ))}
        </View>

        {/* Grid */}
        <View className="px-2">
          {Array.from({ length: 6 }, (_, row) => (
            <View
              key={row}
              className={`flex-row ${listsEvents ? 'border-t border-glass-hairline-soft dark:border-dark-glass-hairline-soft' : ''}`}
            >
              {Array.from({ length: 7 }, (_, col) => {
                const idx = row * 7 + col;
                const dateStr = gridDates[idx];
                const d = parseDate(dateStr);
                const dateMonth = d.getMonth();
                const isCurrentMonth = dateMonth === month;
                const isToday = dateStr === today;
                const isSelected = dateStr === selectedDate;
                const dayEvents = eventsByDate[dateStr] ?? [];
                const shown = dayEvents.length > eventLines ? eventLines - 1 : eventLines;

                return (
                  <Pressable
                    key={dateStr}
                    onPress={() => onSelectDate(dateStr)}
                    style={{
                      flex: 1,
                      aspectRatio: 1 / 0.85,
                      alignItems: 'center',
                      justifyContent: listsEvents ? 'flex-start' : 'center',
                      paddingTop: listsEvents ? 3 : 0,
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${d.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`}
                  >
                    {/*
                      The selected day is an orange gradient pill with a glow —
                      the one saturated object on the page, so it reads as
                      "you are here" from across the screen. Today, when it
                      isn't selected, keeps a quiet brand ring instead.
                    */}
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 15,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: isSelected ? colors.primary[500] : 'transparent',
                        ...(isSelected
                          ? {
                              shadowColor: colors.primary[500],
                              shadowOpacity: 0.34,
                              shadowRadius: 9,
                              shadowOffset: { width: 0, height: 5 },
                              elevation: 5,
                            }
                          : null),
                        borderWidth: isToday && !isSelected ? 1.5 : 0,
                        borderColor: isToday && !isSelected ? colors.primary[500] : 'transparent',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 15,
                          fontWeight: isSelected || isToday ? '700' : '400',
                          letterSpacing: -0.2,
                          color: isSelected
                            ? colors.ink.inverse
                            : isToday
                              ? colors.primary[600]
                              : isCurrentMonth
                                ? colors.ink.primary
                                : colors.ink.muted,
                        }}
                      >
                        {d.getDate()}
                      </Text>
                    </View>

                    {listsEvents ? (
                      <View style={{ alignSelf: 'stretch', paddingHorizontal: 2, marginTop: 2, gap: 2 }}>
                        {dayEvents.slice(0, shown).map((ev) => (
                          <Text
                            key={ev.id}
                            numberOfLines={1}
                            style={{
                              height: EVENT_LINE_HEIGHT - 2,
                              lineHeight: EVENT_LINE_HEIGHT - 2,
                              fontSize: 11,
                              fontWeight: '500',
                              paddingHorizontal: 4,
                              borderRadius: 4,
                              overflow: 'hidden',
                              color: ev.color || '#3B82F6',
                              backgroundColor: (ev.color || '#3B82F6') + '20',
                            }}
                          >
                            {ev.title}
                          </Text>
                        ))}
                        {dayEvents.length > shown && (
                          <Text style={{ fontSize: 11, paddingHorizontal: 4, color: colors.ink.tertiary }}>
                            +{dayEvents.length - shown}
                          </Text>
                        )}
                      </View>
                    ) : dayEvents.length > 0 ? (
                      <View
                        className="flex-row"
                        style={{ gap: 2, marginTop: 2, height: 5 }}
                      >
                        {dayEvents.slice(0, 3).map((ev) => (
                          <View
                            key={ev.id}
                            style={{
                              width: 4,
                              height: 4,
                              borderRadius: 2,
                              backgroundColor: ev.color || '#3B82F6',
                            }}
                          />
                        ))}
                      </View>
                    ) : (
                      <View style={{ height: 7 }} />
                    )}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>

      </View>

      <View style={beside ? { width: AGENDA_WIDTH } : undefined}>
        {/* Divider */}
        {!beside && <View className="mx-gutter mt-1 h-px bg-glass-hairline dark:bg-dark-glass-hairline" />}

        {/* Selected date header — the same uppercase micro-label that opens
            every other section in the app. */}
        <View className="mb-1 mt-4 border-b border-glass-hairline-soft px-gutter pb-[7px] dark:border-dark-glass-hairline-soft">
          <Text className="text-label uppercase text-glass-label dark:text-dark-glass-label">
            {(() => {
              const sd = parseDate(selectedDate);
              if (selectedDate === today) return 'Today';
              return sd.toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'short',
                day: 'numeric',
              });
            })()}
          </Text>
        </View>

        {/* Events for selected date */}
        <EventList
          events={events}
          selectedDate={selectedDate}
          onEventPress={onEventPress}
          onCreateEvent={(date) => onCreateEvent(date)}
        />
      </View>
    </View>
  );
}

// ─── TimeGrid (shared by Week & Day) ─────────────────────────────────────────

function HourLabels() {
  const colors = useThemeColors();
  return (
    <View style={{ width: 48, height: TOTAL_HOURS * HOUR_HEIGHT, position: 'relative' }}>
      {Array.from({ length: TOTAL_HOURS }, (_, h) => (
        <View key={h} style={{ height: HOUR_HEIGHT, justifyContent: 'flex-start' }}>
          <Text
            style={{
              fontSize: 10,
              fontWeight: '500',
              color: colors.ink.muted,
              textAlign: 'right',
              paddingRight: 6,
              marginTop: -6,
            }}
          >
            {h > 0 ? formatHour(h) : ''}
          </Text>
        </View>
      ))}
      {/* End-of-day label at the bottom of the grid (start of next day) */}
      <Text
        style={{
          position: 'absolute',
          top: TOTAL_HOURS * HOUR_HEIGHT - 6,
          right: 0,
          paddingRight: 6,
          fontSize: 10,
          fontWeight: '500',
          color: colors.ink.muted,
          textAlign: 'right',
        }}
      >
        {formatHour(0)}
      </Text>
    </View>
  );
}

function HourLines() {
  const colors = useThemeColors();
  return (
    <>
      {Array.from({ length: TOTAL_HOURS + 1 }, (_, h) => (
        <View
          key={h}
          style={{
            position: 'absolute',
            top: h * HOUR_HEIGHT,
            left: 0,
            right: 0,
            height: 1,
            backgroundColor: colors.border.subtle,
          }}
        />
      ))}
    </>
  );
}

function CurrentTimeIndicator({ column }: { column: Column }) {
  const colors = useThemeColors();
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(interval);
  }, []);

  const top = (now.getHours() + now.getMinutes() / 60) * HOUR_HEIGHT;

  return (
    <>
      {/* Red dot */}
      <View
        style={{
          position: 'absolute',
          top: top - 4,
          left: column.left,
          marginLeft: -4,
          width: 8,
          height: 8,
          borderRadius: 4,
          backgroundColor: colors.status.error,
          zIndex: 20,
        }}
      />
      {/* Red line */}
      <View
        style={{
          position: 'absolute',
          top,
          ...column,
          height: 2,
          backgroundColor: colors.status.error,
          zIndex: 20,
        }}
      />
    </>
  );
}

// ─── AllDayBar ───────────────────────────────────────────────────────────────

function AllDayBar({
  events,
  onEventPress,
}: {
  events: CalendarEvent[];
  onEventPress: (event: CalendarEvent) => void;
}) {
  if (events.length === 0) return null;

  return (
    <View
      className="border-b border-border-subtle dark:border-dark-border-subtle"
      style={{ paddingHorizontal: 4, paddingVertical: 4 }}
    >
      <View className="flex-row flex-wrap" style={{ gap: 4 }}>
        {events.map((ev) => (
          <Pressable
            key={ev.id}
            onPress={() => onEventPress(ev)}
            style={{
              backgroundColor: (ev.color || '#3B82F6') + '20',
              borderLeftWidth: 3,
              borderLeftColor: ev.color || '#3B82F6',
              borderRadius: 4,
              paddingHorizontal: 6,
              paddingVertical: 3,
            }}
            accessibilityRole="button"
            accessibilityLabel={`All day event: ${ev.title}`}
          >
            <Text
              style={{
                fontSize: 11,
                fontWeight: '600',
                color: ev.color || '#3B82F6',
              }}
              numberOfLines={1}
            >
              {ev.title}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// ─── TimeBlockEvent ──────────────────────────────────────────────────────────

function TimeBlockEvent({
  event,
  column,
  onPress,
}: {
  event: CalendarEvent;
  column: Column;
  onPress: () => void;
}) {
  const topPos = getHourFraction(event.start_at) * HOUR_HEIGHT;
  const rawHeight = Math.max(getDurationHours(event.start_at, event.end_at) * HOUR_HEIGHT, 20);
  // Clamp so events that bleed past midnight don't draw past the grid.
  // (Multi-day events are normally promoted to the all-day band; this is a
  // safety net for any edge case that still hits the timed grid.)
  const maxHeight = Math.max(20, TOTAL_HOURS * HOUR_HEIGHT - topPos);
  const height = Math.min(rawHeight, maxHeight);
  const bg = event.color || '#3B82F6';

  return (
    <Pressable
      onPress={onPress}
      style={{
        position: 'absolute',
        top: topPos,
        ...column,
        marginHorizontal: 1,
        height: height - 1,
        backgroundColor: bg + '25',
        borderLeftWidth: 3,
        borderLeftColor: bg,
        borderRadius: 4,
        paddingHorizontal: 4,
        paddingVertical: 2,
        zIndex: 10,
        overflow: 'hidden',
      }}
      accessibilityRole="button"
      accessibilityLabel={`Event: ${event.title}`}
    >
      <Text
        style={{ fontSize: 11, fontWeight: '600', color: bg }}
        numberOfLines={1}
      >
        {event.title}
      </Text>
      {height > 30 && (
        <Text
          style={{ fontSize: 10, color: bg, opacity: 0.8 }}
          numberOfLines={1}
        >
          {formatTime(event.start_at)}
        </Text>
      )}
    </Pressable>
  );
}

// ─── WeekView ────────────────────────────────────────────────────────────────

function WeekView({
  selectedDate,
  events,
  onSelectDate,
  onEventPress,
  onCreateEvent,
  onNavigate,
}: {
  selectedDate: string;
  events: CalendarEvent[];
  onSelectDate: (date: string) => void;
  onEventPress: (event: CalendarEvent) => void;
  onCreateEvent: (date: string, hour?: number) => void;
  onNavigate: (direction: number) => void;
}) {
  const colors = useThemeColors();
  const scrollRef = useRef<ScrollView>(null);
  const today = useMemo(todayStr, []);
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);

  const HOUR_LABEL_WIDTH = 48;
  const clearance = useTabBarClearance();

  // Auto-scroll to ~8am on mount / when week changes
  useEffect(() => {
    const timer = setTimeout(() => {
      const now = new Date();
      const scrollHour = Math.max(now.getHours() - 2, 0);
      scrollRef.current?.scrollTo({ y: scrollHour * HOUR_HEIGHT, animated: false });
    }, 100);
    return () => clearTimeout(timer);
  }, [selectedDate]);

  // Build week range label
  const rangeLabel = useMemo(() => {
    const startD = parseDate(weekDates[0]);
    const endD = parseDate(weekDates[6]);
    const startMonth = MONTH_NAMES_SHORT[startD.getMonth()];
    const endMonth = MONTH_NAMES_SHORT[endD.getMonth()];
    if (startMonth === endMonth) {
      return `${startMonth} ${startD.getDate()} – ${endD.getDate()}`;
    }
    return `${startMonth} ${startD.getDate()} – ${endMonth} ${endD.getDate()}`;
  }, [weekDates]);

  // All-day + timed events per day (multi-day aware)
  const { allDayEvents, timedEventsByDay } = useMemo(() => {
    const allDay: CalendarEvent[] = [];
    const timed: Record<string, CalendarEvent[]> = {};
    for (const date of weekDates) timed[date] = [];

    const weekStart = weekDates[0];
    const weekEnd = weekDates[weekDates.length - 1];

    for (const ev of events) {
      const { startDay, endDay } = eventDateRange(ev);
      // Skip events fully outside the visible week
      if (endDay < weekStart || startDay > weekEnd) continue;

      if (isAllDayLike(ev)) {
        allDay.push(ev);
      } else {
        // Single-day timed event
        if (timed[startDay]) timed[startDay].push(ev);
      }
    }
    return { allDayEvents: allDay, timedEventsByDay: timed };
  }, [events, weekDates]);

  // Determine which column is today for the time indicator
  const todayColumnIndex = useMemo(
    () => weekDates.findIndex((d) => d === today),
    [weekDates, today],
  );

  const handleGridTap = useCallback(
    (dayIndex: number, y: number) => {
      const hour = Math.floor(y / HOUR_HEIGHT);
      const date = weekDates[dayIndex];
      onCreateEvent(date, hour);
    },
    [weekDates, onCreateEvent],
  );

  return (
    <View className="flex-1">
      <NavigationHeader
        label={rangeLabel}
        onPrev={() => onNavigate(-7)}
        onNext={() => onNavigate(7)}
      />

      {/* Day headers */}
      <View className="flex-row border-b border-border-subtle dark:border-dark-border-subtle">
        <View style={{ width: HOUR_LABEL_WIDTH }} />
        {weekDates.map((dateStr, i) => {
          const d = parseDate(dateStr);
          const isToday = dateStr === today;
          const isSelected = dateStr === selectedDate;
          return (
            <Pressable
              key={dateStr}
              onPress={() => onSelectDate(dateStr)}
              style={{
                flex: 1,
                alignItems: 'center',
                paddingVertical: 6,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '500',
                  color: isToday ? colors.primary[600] : colors.ink.muted,
                }}
              >
                {DAY_LABELS_FULL[i]}
              </Text>
              <View
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 13,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isToday ? colors.primary[600] : 'transparent',
                  borderWidth: isSelected && !isToday ? 1.5 : 0,
                  borderColor: colors.primary[600],
                  marginTop: 2,
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: isToday || isSelected ? '700' : '400',
                    color: isToday
                      ? colors.ink.inverse
                      : isSelected
                        ? colors.primary[600]
                        : colors.ink.primary,
                  }}
                >
                  {d.getDate()}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      {/* All-day bar */}
      {allDayEvents.length > 0 && (
        <View style={{ paddingLeft: HOUR_LABEL_WIDTH }}>
          <AllDayBar events={allDayEvents} onEventPress={onEventPress} />
        </View>
      )}

      {/* Time grid */}
      <ScrollView
        ref={scrollRef}
        className="flex-1"
        contentContainerStyle={{ paddingBottom: clearance }}
        showsVerticalScrollIndicator={false}
      >
        <View className="flex-row" style={{ height: TOTAL_HOURS * HOUR_HEIGHT }}>
          <HourLabels />
          <View style={{ flex: 1, position: 'relative' }}>
            <HourLines />

            {/* Tap targets for each column */}
            {weekDates.map((dateStr, dayIndex) => (
              <Pressable
                key={dateStr}
                onPress={(e) => handleGridTap(dayIndex, e.nativeEvent.locationY)}
                style={{
                  position: 'absolute',
                  ...columnInsets(dayIndex, 7),
                  top: 0,
                  height: TOTAL_HOURS * HOUR_HEIGHT,
                  zIndex: 1,
                }}
              />
            ))}

            {/* Render timed events */}
            {weekDates.map((dateStr, dayIndex) =>
              (timedEventsByDay[dateStr] || []).map((ev) => (
                <TimeBlockEvent
                  key={ev.id}
                  event={ev}
                  column={columnInsets(dayIndex, 7)}
                  onPress={() => onEventPress(ev)}
                />
              )),
            )}

            {/* Current time indicator */}
            {todayColumnIndex >= 0 && (
              <CurrentTimeIndicator column={columnInsets(todayColumnIndex, 7)} />
            )}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

// ─── DayView ─────────────────────────────────────────────────────────────────

function DayView({
  selectedDate,
  events,
  onEventPress,
  onCreateEvent,
  onNavigate,
}: {
  selectedDate: string;
  events: CalendarEvent[];
  onEventPress: (event: CalendarEvent) => void;
  onCreateEvent: (date: string, hour?: number) => void;
  onNavigate: (direction: number) => void;
}) {
  const colors = useThemeColors();
  const scrollRef = useRef<ScrollView>(null);
  const today = useMemo(todayStr, []);
  const isToday = selectedDate === today;
  const clearance = useTabBarClearance();

  // Auto-scroll to current time area
  useEffect(() => {
    const timer = setTimeout(() => {
      const now = new Date();
      const scrollHour = Math.max(now.getHours() - 2, 0);
      scrollRef.current?.scrollTo({ y: scrollHour * HOUR_HEIGHT, animated: false });
    }, 100);
    return () => clearTimeout(timer);
  }, [selectedDate]);

  // Build label
  const label = useMemo(() => {
    const d = parseDate(selectedDate);
    if (isToday) return 'Today';
    return d.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
  }, [selectedDate, isToday]);

  const { allDayEvents, timedEvents } = useMemo(() => {
    const dayEvents = filterEventsForDate(events, selectedDate);
    return {
      allDayEvents: dayEvents.filter((ev) => isAllDayLike(ev)),
      timedEvents: dayEvents
        .filter((ev) => !isAllDayLike(ev))
        .sort((a, b) => a.start_at.localeCompare(b.start_at)),
    };
  }, [events, selectedDate]);

  // Simple overlap layout: stack overlapping events side by side
  const positionedEvents = useMemo(() => {
    if (timedEvents.length === 0) return [];

    type Positioned = {
      event: CalendarEvent;
      column: number;
      totalColumns: number;
    };

    // Group overlapping events
    const groups: CalendarEvent[][] = [];
    let currentGroup: CalendarEvent[] = [];
    let groupEnd = 0;

    for (const ev of timedEvents) {
      const start = getHourFraction(ev.start_at);
      const end = start + getDurationHours(ev.start_at, ev.end_at);

      if (currentGroup.length === 0 || start < groupEnd) {
        currentGroup.push(ev);
        groupEnd = Math.max(groupEnd, end);
      } else {
        groups.push(currentGroup);
        currentGroup = [ev];
        groupEnd = end;
      }
    }
    if (currentGroup.length > 0) groups.push(currentGroup);

    const result: Positioned[] = [];
    for (const group of groups) {
      for (let i = 0; i < group.length; i++) {
        result.push({
          event: group[i],
          column: i,
          totalColumns: group.length,
        });
      }
    }
    return result;
  }, [timedEvents]);

  const handleTapGrid = useCallback(
    (y: number) => {
      const hour = Math.floor(y / HOUR_HEIGHT);
      onCreateEvent(selectedDate, hour);
    },
    [selectedDate, onCreateEvent],
  );

  return (
    <View className="flex-1">
      <NavigationHeader
        label={label}
        onPrev={() => onNavigate(-1)}
        onNext={() => onNavigate(1)}
      />

      {/* All-day events */}
      {allDayEvents.length > 0 && (
        <View style={{ paddingLeft: 48 }}>
          <AllDayBar events={allDayEvents} onEventPress={onEventPress} />
        </View>
      )}

      {/* Time grid */}
      <ScrollView
        ref={scrollRef}
        className="flex-1"
        contentContainerStyle={{ paddingBottom: clearance }}
        showsVerticalScrollIndicator={false}
      >
        <View className="flex-row" style={{ height: TOTAL_HOURS * HOUR_HEIGHT }}>
          <HourLabels />
          <Pressable
            onPress={(e) => handleTapGrid(e.nativeEvent.locationY)}
            style={{ flex: 1, position: 'relative' }}
          >
            <HourLines />

            {/* Render events */}
            {positionedEvents.map(({ event, column, totalColumns }) => (
              <TimeBlockEvent
                key={event.id}
                event={event}
                column={columnInsets(column, totalColumns)}
                onPress={() => onEventPress(event)}
              />
            ))}

            {/* Current time indicator */}
            {isToday && (
              <CurrentTimeIndicator column={columnInsets(0, 1)} />
            )}
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

// ─── Main Screen ─────────────────────────────────────────────────────────────

export default function CalendarScreen() {
  const wide = useWide();
  const clearance = useTabBarClearance();
  const colors = useThemeColors();
  // Selected individually: the store also holds error/lastFetched/lastSyncedAt,
  // which change on every fetch and re-rendered this whole screen (including
  // the 24-hour grid) for values it never reads.
  const events = useCalendarStore((s) => s.events);
  const selectedDate = useCalendarStore((s) => s.selectedDate);
  const viewMode = useCalendarStore((s) => s.viewMode);
  const isLoading = useCalendarStore((s) => s.isLoading);
  const error = useCalendarStore((s) => s.error);
  const setSelectedDate = useCalendarStore((s) => s.setSelectedDate);
  const setViewMode = useCalendarStore((s) => s.setViewMode);
  const fetchEvents = useCalendarStore((s) => s.fetchEvents);

  const [refreshing, setRefreshing] = useState(false);

  // ── Data fetching ──

  const loadEvents = useCallback(async () => {
    let start: string;
    let end: string;

    if (viewMode === 'month') {
      [start, end] = getMonthFetchRange(selectedDate);
    } else if (viewMode === 'week') {
      [start, end] = getWeekFetchRange(selectedDate);
    } else {
      // Day view reuses whatever's loaded, but fetch if empty
      [start, end] = getWeekFetchRange(selectedDate);
    }

    await fetchEvents(start, end);
  }, [viewMode, selectedDate, fetchEvents]);

  // Fetch on mount and when view/date changes significantly
  const lastFetchRef = useRef<string>('');
  useEffect(() => {
    const key = `${viewMode}-${viewMode === 'month' ? selectedDate.slice(0, 7) : getWeekStart(selectedDate)}`;
    if (key !== lastFetchRef.current) {
      lastFetchRef.current = key;
      loadEvents();
    }
  }, [viewMode, selectedDate, loadEvents]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadEvents();
    setRefreshing(false);
  }, [loadEvents]);

  // ── Navigation ──

  const handleMonthNavigate = useCallback(
    (direction: number) => {
      setSelectedDate(navigateMonth(selectedDate, direction));
    },
    [selectedDate, setSelectedDate],
  );

  const handleWeekNavigate = useCallback(
    (days: number) => {
      setSelectedDate(addDays(selectedDate, days));
    },
    [selectedDate, setSelectedDate],
  );

  const handleDayNavigate = useCallback(
    (days: number) => {
      setSelectedDate(addDays(selectedDate, days));
    },
    [selectedDate, setSelectedDate],
  );

  // ── Event actions ──

  const handleEventPress = useCallback((event: CalendarEvent) => {
    router.push({
      pathname: '/(tabs)/today/event-editor',
      params: { eventId: event.id },
    });
  }, []);

  const handleCreateEvent = useCallback(
    (date: string, hour?: number) => {
      router.push({
        pathname: '/(tabs)/today/event-editor',
        params: { date, ...(hour !== undefined ? { hour: String(hour) } : {}) },
      });
    },
    [],
  );

  const handleAddNew = useCallback(() => {
    router.push({
      pathname: '/(tabs)/today/event-editor',
      params: { date: selectedDate },
    });
  }, [selectedDate]);

  // Spin the refresh icon while a reload is in flight. Using JS-driven Animated so
  // the rotation interpolates with `useNativeDriver: false` doesn't matter
  // — transform rotation supports the native driver.
  const spinAnim = useRef(new Animated.Value(0)).current;
  const spinLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  useEffect(() => {
    if (refreshing) {
      spinAnim.setValue(0);
      const loop = Animated.loop(
        Animated.timing(spinAnim, {
          toValue: 1,
          duration: 1000,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
      spinLoopRef.current = loop;
      loop.start();
    } else {
      spinLoopRef.current?.stop();
      spinLoopRef.current = null;
      spinAnim.setValue(0);
    }
    return () => {
      spinLoopRef.current?.stop();
      spinLoopRef.current = null;
    };
  }, [refreshing, spinAnim]);

  const spin = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  // ── Render ──

  const renderView = useMemo(() => {
    switch (viewMode) {
      case 'month':
        return (
          <MonthView
            selectedDate={selectedDate}
            events={events}
            onSelectDate={setSelectedDate}
            onEventPress={handleEventPress}
            onCreateEvent={handleCreateEvent}
            onNavigate={handleMonthNavigate}
          />
        );
      case 'week':
        return (
          <WeekView
            selectedDate={selectedDate}
            events={events}
            onSelectDate={setSelectedDate}
            onEventPress={handleEventPress}
            onCreateEvent={handleCreateEvent}
            onNavigate={handleWeekNavigate}
          />
        );
      case 'day':
        return (
          <DayView
            selectedDate={selectedDate}
            events={events}
            onEventPress={handleEventPress}
            onCreateEvent={handleCreateEvent}
            onNavigate={handleDayNavigate}
          />
        );
    }
  }, [
    viewMode,
    selectedDate,
    events,
    setSelectedDate,
    handleEventPress,
    handleCreateEvent,
    handleMonthNavigate,
    handleWeekNavigate,
    handleDayNavigate,
  ]);

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page" edges={['top', 'left', 'right']}>
      {/* Header */}
      <View className="flex-row items-center gap-2 px-gutter py-2">
        {!wide && (
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            className="h-9 w-9 items-center justify-center active:opacity-50"
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Icon name="arrow_back" size={22} color={colors.ink.primary} />
          </Pressable>
        )}
        <View style={{ flex: 1, flexShrink: 1, minWidth: 0 }}>
          <MenuView
            title=""
            actions={[
              {
                id: 'month',
                title: 'Month',
                state: viewMode === 'month' ? 'on' : undefined,
                image: 'calendar',
              },
              {
                id: 'week',
                title: 'Week',
                state: viewMode === 'week' ? 'on' : undefined,
                image: 'calendar.day.timeline.left',
              },
              {
                id: 'day',
                title: 'Day',
                state: viewMode === 'day' ? 'on' : undefined,
                image: 'sun.max',
              },
            ]}
            onPressAction={({ nativeEvent }) => {
              const ev = nativeEvent.event;
              if (ev === 'month' || ev === 'week' || ev === 'day') {
                setViewMode(ev as CalendarViewMode);
              }
            }}
            shouldOpenOnLongPress={false}
          >
            <Pressable
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`${formatHeaderTitle(selectedDate, viewMode)}, tap to change view`}
              accessibilityHint="Switch between month, week, and day view"
            >
              <View className="flex-row items-center">
                <Text
                  numberOfLines={1}
                  className="text-ink-primary dark:text-dark-ink-primary"
                  style={{ fontSize: 17, fontWeight: '600', letterSpacing: -0.34, flexShrink: 1 }}
                >
                  {formatHeaderTitle(selectedDate, viewMode)}
                </Text>
                <Icon
                  name="expand_more"
                  size={22}
                  color={colors.ink.tertiary}
                  style={{ marginLeft: 2 }}
                />
              </View>
            </Pressable>
          </MenuView>
        </View>
        <Pressable
          onPress={handleRefresh}
          disabled={refreshing}
          hitSlop={10}
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          accessibilityRole="button"
          accessibilityLabel="Refresh events"
          accessibilityHint="Reload events from your computer"
          accessibilityState={{ busy: refreshing }}
        >
          <Animated.View style={{ transform: [{ rotate: spin }] }}>
            <Icon
              name="sync"
              size={22}
              color={refreshing ? colors.ink.muted : colors.ink.secondary}
            />
          </Animated.View>
        </Pressable>
        <Pressable
          onPress={handleAddNew}
          hitSlop={10}
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: colors.primary[600],
            alignItems: 'center',
            justifyContent: 'center',
          }}
          accessibilityRole="button"
          accessibilityLabel="Create event"
          accessibilityHint="Open the event editor to add a new event"
        >
          <Icon name="add" size={24} color={colors.ink.inverse} />
        </Pressable>
      </View>

      {/* Loading overlay for initial load */}
      {isLoading && events.length === 0 ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={colors.ink.tertiary} />
        </View>
      ) : error && events.length === 0 ? (
        <TodayLoadError subject="events" message={error} onRetry={handleRefresh} retrying={refreshing} />
      ) : viewMode === 'month' ? (
        <ScrollView
          className="flex-1"
          // Runs to the bottom of the device so the agenda passes beneath the
          // floating tab pill.
          contentContainerStyle={{ paddingBottom: clearance }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={colors.ink.tertiary}
            />
          }
        >
          {renderView}
          <View className="h-24" />
        </ScrollView>
      ) : (
        <View className="flex-1">
          {renderView}
        </View>
      )}
    </SafeAreaView>
  );
}
