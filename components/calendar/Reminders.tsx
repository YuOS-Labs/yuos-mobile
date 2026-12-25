/** When something announces itself: in words, and to choose from. */
import { SheetRow } from '../ui/Sheet';
import { at, formatTime } from '../../lib/calendar/dates';

/** On whole days the minutes count back from midnight. */
function say(minutes: number, whole: boolean): string {
  if (whole) {
    const days = Math.ceil(minutes / 1440);
    const time = formatTime(at(0, ((-minutes % 1440) + 1440) % 1440));
    return `${days <= 0 ? 'On the day' : days === 1 ? 'The day before' : `${days} days before`}, ${time}`;
  }
  if (minutes === 0) return 'At the start';
  if (minutes < 60) return `${minutes} min before`;
  if (minutes < 1440) return `${Math.round(minutes / 6) / 10} h before`;
  return minutes < 2880 ? 'The day before' : `${Math.round(minutes / 1440)} days before`;
}

export const sayReminders = (reminders: number[], whole: boolean): string =>
  reminders.map((minutes) => say(minutes, whole)).join(' · ') || 'Reminder';

export function Reminders({ chosen, whole, onChange }: { chosen: number[]; whole: boolean; onChange: (reminders: number[]) => void }) {
  const usual = whole ? [-540, 900, 2340, 9540] : [0, 5, 10, 15, 30, 60, 120, 1440];
  return [...new Set([...chosen, ...usual])].sort((a, b) => a - b).map((minutes) => {
    const on = chosen.includes(minutes);
    return (
      <SheetRow
        key={minutes}
        label={say(minutes, whole)}
        selected={on}
        onPress={() => onChange(on ? chosen.filter((other) => other !== minutes) : [...chosen, minutes].sort((a, b) => a - b))}
      />
    );
  });
}
