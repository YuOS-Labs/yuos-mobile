/** How an event repeats: its iCalendar rule, taken apart, put together, and in words. */
import { type Day, dayInMonth, dayOf, formatDay, monthOf, monthStart, parseDay, shortDay, weekday } from './dates';

const NAMES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

interface Rule {
  freq: string;
  interval: number;
  /** Weekdays from 0, Sunday. */
  days: number[];
  /** On which one of those in the month; -1 is the last. */
  nth: number | null;
  until: Day | null;
  count: number;
}

/** The day a series ends on; with a time that is given in UTC. */
function lastDay(until: string): Day {
  const [, year, month, day, time] = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d\d\d))?/.exec(until) ?? [];
  if (!time) return parseDay(`${year}-${month}-${day}`);
  return dayOf(new Date(Date.UTC(+year, +month - 1, +day, +time.slice(0, 2), +time.slice(2))));
}

/** Takes a rule apart, unless there is more to it than can be said here. */
function readRule(text: string): Rule | null {
  const { FREQ: freq, INTERVAL, BYDAY, UNTIL, COUNT, WKST: _, BYMONTH: month = '', BYMONTHDAY: date = '', ...rest } =
    Object.fromEntries(text.split(';').map((part) => part.split('=') as [string, string]));
  const days = (BYDAY ?? '').split(',').filter(Boolean);
  const nths = new Set(days.map((day) => Number(day.slice(0, -2))));
  const [nth] = nths;
  const plain = freq === 'WEEKLY' ? !nth : !days.length || (freq === 'MONTHLY' && nths.size === 1 && nth !== 0);
  if (!plain || Object.keys(rest).length || /[,-]/.test(month + date)) return null;
  return {
    freq,
    interval: Number(INTERVAL ?? 1),
    days: days.map((day) => NAMES.indexOf(day.slice(-2))),
    nth: nth || null,
    until: UNTIL ? lastDay(UNTIL) : null,
    count: Number(COUNT) || 0,
  };
}

const weekdayName = (day: number, width: 'short' | 'long'): string => formatDay(3 + day, { weekday: width });
const nthName = (nth: number): string => ['first', 'second', 'third', 'fourth'][nth - 1] ?? 'last';

/** Which Friday of the month a day is: 1 to 4, or -1 for the last. */
function nthOf(day: Day): number {
  const nth = Math.ceil(dayInMonth(day) / 7);
  return nth > 4 || day + 7 >= monthStart(monthOf(day) + 1) ? -1 : nth;
}

/** The rules offered for an event that starts on `day`. */
export function usualRules(day: Day): string[] {
  const name = NAMES[weekday(day)];
  const working = weekday(day) > 0 && weekday(day) < 6;
  return [
    'FREQ=DAILY',
    ...(working ? ['FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'] : []),
    `FREQ=WEEKLY;BYDAY=${name}`,
    `FREQ=WEEKLY;INTERVAL=2;BYDAY=${name}`,
    'FREQ=MONTHLY',
    `FREQ=MONTHLY;BYDAY=${nthOf(day)}${name}`,
    'FREQ=YEARLY',
  ];
}

export function sayRule(text: string, start: Day): string {
  const rule = readRule(text);
  if (!rule) return 'Repeats';
  const { freq, interval, days, nth, until, count } = rule;
  const names = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((day) => weekdayName(day, 'short')).join(', ');
  const every = (unit: string) => (interval > 1 ? `Every ${interval} ${unit}s` : `Every ${unit}`);
  const said = ({
    DAILY: () => every('day'),
    WEEKLY: () => {
      if (days.length === 5 && !days.includes(0) && !days.includes(6) && interval === 1) return 'Every weekday';
      return `${every('week')} on ${names || weekdayName(weekday(start), 'short')}`;
    },
    MONTHLY: () =>
      `${every('month')} on ${nth && days.length ? `the ${nthName(nth)} ${days.length > 1 ? names : weekdayName(days[0], 'long')}` : `day ${dayInMonth(start)}`}`,
    YEARLY: () => `${every('year')} on ${formatDay(start, { month: 'long', day: 'numeric' })}`,
  } as Record<string, () => string>)[freq]?.() ?? 'Repeats';
  if (count) return `${said}, ${count} times`;
  return until ? `${said}, until ${shortDay(until)}` : said;
}
