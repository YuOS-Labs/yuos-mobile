/** Days and times. A day is a number, so that weeks and months are plain arithmetic. */

/** Days since 1 January 1970, on the calendar on the wall. */
export type Day = number;

const DAY = 864e5;

export const dayOf = (at: Date): Day => Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / DAY;
export const parseDay = (iso: string): Day => Date.parse(iso.slice(0, 10)) / DAY;
export const isoDay = (day: Day): string => new Date(day * DAY).toISOString().slice(0, 10);
export const today = (): Day => dayOf(new Date());

/** The moment a clock on the wall shows `minutes` past midnight on `day`. */
export function at(day: Day, minutes = 0): Date {
  const utc = new Date(day * DAY);
  return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate(), 0, minutes);
}

export const minutesOf = (at: Date): number => at.getHours() * 60 + at.getMinutes();
export const weekday = (day: Day): number => new Date(day * DAY).getUTCDay();
export const dayInMonth = (day: Day): number => new Date(day * DAY).getUTCDate();

/** Months since January of the year 0. */
export const monthOf = (day: Day): number => {
  const utc = new Date(day * DAY);
  return utc.getUTCFullYear() * 12 + utc.getUTCMonth();
};
export const monthStart = (month: number): Day => Date.UTC(Math.floor(month / 12), month % 12, 1) / DAY;
export const yearOf = (day: Day): number => new Date(day * DAY).getUTCFullYear();

/** `first` is the day of the week that weeks begin on; 0 is Sunday. */
export const weekStart = (day: Day, first: number): Day => day - ((weekday(day) - first + 7) % 7);

/** The same day in another month, or that month's last. */
export function addMonths(day: Day, months: number): Day {
  const month = monthOf(day) + months;
  return Math.min(monthStart(month) + dayInMonth(day) - 1, monthStart(month + 1) - 1);
}

const formats = new Map<string, Intl.DateTimeFormat>();

function format(value: Date, options: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(options);
  let known = formats.get(key);
  if (!known) {
    known = new Intl.DateTimeFormat(undefined, options);
    formats.set(key, known);
  }
  return known.format(value);
}

export const formatDay = (day: Day, options: Intl.DateTimeFormatOptions): string =>
  format(new Date(day * DAY), { ...options, timeZone: 'UTC' });

const year = (day: Day) => (yearOf(day) === yearOf(today()) ? {} : { year: 'numeric' as const });

/** `Friday, December 25`, with the year when it isn't this one. */
export const longDay = (day: Day): string =>
  formatDay(day, { weekday: 'long', month: 'long', day: 'numeric', ...year(day) });

/** `Fri, Dec 25`. */
export const shortDay = (day: Day): string =>
  formatDay(day, { weekday: 'short', month: 'short', day: 'numeric', ...year(day) });

/** `Today`, `Tomorrow`, or the date. */
export function nearDay(day: Day): string {
  const days = day - today();
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days === -1 ? 'Yesterday' : shortDay(day);
}

/** Whether the phone counts hours to 24. */
const TO_24 = format(new Date(2026, 0, 1, 15), { hour: 'numeric' }).includes('15');

/** `2:30 PM` or `14:30`. */
export const formatTime = (at: Date): string => format(at, { hour: 'numeric', minute: '2-digit' });

/** `2 PM`, `2:30 PM` or `14:30`: as short as it can be read. */
export const briefTime = (at: Date): string =>
  at.getMinutes() || TO_24 ? formatTime(at) : format(at, { hour: 'numeric' });

/** `2:30 – 4 PM`: what both ends share is said once. */
export function timeRange(start: Date, end: Date): string {
  const [from, to] = [briefTime(start), briefTime(end)];
  const half = from.slice(-3);
  return `${!TO_24 && to.endsWith(half) ? from.slice(0, -3) : from} – ${to}`;
}
