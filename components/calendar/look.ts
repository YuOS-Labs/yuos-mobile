import { useMemo } from 'react';
import { useColorScheme } from 'nativewind';
import { type Item, eventItem, todoItem } from '../../lib/calendar/items';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useCalendarStore } from '../../stores/calendarStore';

/** The Calendar accent, the same as on the computer. */
export const NOW = '#FF5A3C';

const parts = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));

/** `share` of one colour in another. */
function mix(color: string, into: string, share: number): string {
  const [a, b] = [parts(color), parts(into)];
  return `rgb(${a.map((value, index) => Math.round(value * share + b[index] * (1 - share))).join(', ')})`;
}

/** What is painted in the colour of an event: its background, and the words on it. */
export function useTint() {
  const { colorScheme } = useColorScheme();
  const { surface, ink } = useThemeColors();
  const dark = colorScheme === 'dark';
  return (color: string) => ({
    fill: mix(color, surface.page, dark ? 0.24 : 0.13),
    ink: mix(color, ink.primary, dark ? 0.5 : 0.62),
  });
}

/** Everything in the calendars that are switched on. */
export function useItems(): Item[] {
  const events = useCalendarStore((s) => s.events);
  const todos = useCalendarStore((s) => s.todos);
  const lists = useCalendarStore((s) => s.lists);
  return useMemo(() => {
    const shown = new Set(lists.filter((list) => list.visible).map((list) => list.id));
    return [
      ...events.filter((event) => shown.has(event.calendar)).map((event) => eventItem(event, lists)),
      ...todos.filter((todo) => shown.has(todo.list)).map((todo) => todoItem(todo, lists)),
    ].filter((item) => item !== null);
  }, [events, todos, lists]);
}
