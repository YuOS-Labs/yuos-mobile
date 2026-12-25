function midnight(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Whole days from today: 1 is tomorrow, -1 is yesterday. */
export function dayOffset(date: Date): number {
  return Math.round((midnight(date) - midnight(new Date())) / 86_400_000);
}

export function clock(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** A day by its name while it is near, by its date after that. */
export function dayName(date: Date): string {
  const offset = dayOffset(date);
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Tomorrow';
  if (offset === -1) return 'Yesterday';
  if (Math.abs(offset) < 7) return date.toLocaleDateString(undefined, { weekday: 'long' });
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}

/** When something in a list last changed: the time today, the day before that. */
export function when(date: Date): string {
  return dayOffset(date) === 0 ? clock(date) : dayName(date);
}
