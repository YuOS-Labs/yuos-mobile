/** What goes where: events and tasks as things on days, side by side when they overlap. */
import type { CalendarEvent, CalendarList, Todo } from '../../services/calendarApi';
import { type Day, at, dayOf, minutesOf, parseDay, today } from './dates';

export const COLORS = [
  '#4c7dff', '#0091ff', '#12a594', '#30a46c', '#f5a623', '#f76b15', '#e5484d', '#f26d78', '#a855f7', '#8b8df2', '#8b8d98',
];

/** An event or a task that has a place in time. */
export interface Item {
  key: string;
  title: string;
  color: string;
  /** On whole days, above the hours. */
  allDay: boolean;
  start: Date;
  end: Date;
  first: Day;
  last: Day;
  event?: CalendarEvent;
  todo?: Todo;
}

const DAY = 864e5;

export const eventKey = (event: CalendarEvent): string => `${event.id} ${event.occurrence ?? ''}`;

export function eventItem(event: CalendarEvent, lists: CalendarList[]): Item {
  const whole = event.start.length === 10;
  const start = whole ? at(parseDay(event.start)) : new Date(event.start);
  const end = whole ? at(parseDay(event.end)) : new Date(event.end);
  const first = dayOf(start);
  return {
    key: eventKey(event),
    title: event.title,
    color: event.color || lists.find((list) => list.id === event.calendar)?.color || COLORS[0],
    allDay: whole || end.getTime() - start.getTime() >= DAY,
    start,
    end,
    first,
    // One that ends at midnight isn't on the next day.
    last: Math.max(first, dayOf(new Date(end.getTime() - 1))),
    event,
  };
}

/** A task shows on the day it is due, and one that is overdue shows today. */
export function todoItem(todo: Todo, lists: CalendarList[]): Item | null {
  if (!todo.due) return null;
  const whole = todo.due.length === 10;
  const due = whole ? at(parseDay(todo.due)) : new Date(todo.due);
  const day = whole && !todo.completed ? Math.max(dayOf(due), today()) : dayOf(due);
  return {
    key: `todo ${todo.id}`,
    title: todo.title,
    color: lists.find((list) => list.id === todo.list)?.color ?? COLORS[10],
    allDay: whole,
    start: whole ? at(day) : due,
    end: whole ? at(day + 1) : new Date(due.getTime() + (todo.minutes || 30) * 6e4),
    first: day,
    last: day,
    todo,
  };
}

/** Whole days first, then as they begin. */
export const inOrder = (a: Item, b: Item): number =>
  Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime() || (a.key < b.key ? -1 : 1);

/** A piece of an item on one day, in minutes past midnight, with its share of the width. */
export interface Block {
  item: Item;
  from: number;
  to: number;
  column: number;
  columns: number;
}

/** Lays out what happens on one day: overlapping blocks share the width. */
export function dayBlocks(items: Item[], day: Day): Block[] {
  const blocks: Block[] = items
    .filter((item) => !item.allDay && item.first <= day && item.last >= day)
    .map((item) => {
      const from = item.first === day ? minutesOf(item.start) : 0;
      const to = dayOf(item.end) === day ? minutesOf(item.end) : 1440;
      return { item, from, to: Math.max(to, from + 25), column: 0, columns: 1 };
    })
    .sort((a, b) => a.from - b.from || b.to - a.to || (a.item.key < b.item.key ? -1 : 1));

  let group: Block[] = [];
  let ending = 0;
  const settle = () => {
    const columns = Math.max(0, ...group.map((block) => block.column)) + 1;
    for (const block of group) block.columns = columns;
    group = [];
  };
  for (const block of blocks) {
    if (block.from >= ending) settle();
    const taken = new Set(group.filter((other) => other.to > block.from).map((other) => other.column));
    while (taken.has(block.column)) block.column += 1;
    group.push(block);
    ending = Math.max(ending, block.to);
  }
  settle();
  return blocks;
}

/** A bar over one or more days. */
export interface Bar {
  item: Item;
  /** Days from the first one shown. */
  from: number;
  length: number;
  lane: number;
}

/** Puts bars in lanes, long ones on top, so that none cover each other. */
export function dayBars(items: Item[], first: Day, days: number): Bar[] {
  const bars = items
    .filter((item) => item.first < first + days && item.last >= first)
    .map((item) => {
      const from = Math.max(item.first, first) - first;
      const to = Math.min(item.last, first + days - 1) - first;
      return { item, from, length: to - from + 1, lane: 0 };
    })
    .sort((a, b) =>
      Number(b.item.last > b.item.first) - Number(a.item.last > a.item.first) || inOrder(a.item, b.item));
  const lanes: boolean[][] = [];
  for (const bar of bars) {
    const covered = Array.from({ length: bar.length }, (_, index) => bar.from + index);
    while (covered.some((day) => lanes[bar.lane]?.[day])) bar.lane += 1;
    for (const day of covered) (lanes[bar.lane] ??= [])[day] = true;
  }
  return bars;
}
