/** When an event is: its days and times, each picked with the phone's own picker. */
import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useColorScheme } from 'nativewind';
import { Icon } from '../ui/Icon';
import { Tap } from '../ui/motion';
import { at, dayOf, formatTime, isoDay, minutesOf, parseDay, shortDay } from '../../lib/calendar/dates';
import { useThemeColors } from '../../hooks/useThemeColors';
import { NOW } from './look';

type Mode = 'date' | 'time';

/** Opens the picker of the phone: a dialog on Android, in place on an iPhone. */
export function usePicker() {
  const { colorScheme } = useColorScheme();
  const [open, setOpen] = useState<{ key: string; mode: Mode; value: Date; onPick: (date: Date) => void } | null>(null);
  const pick = (key: string, mode: Mode, value: Date, onPick: (date: Date) => void) => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({ mode, value, onChange: (event, date) => { if (event.type === 'set' && date) onPick(date); } });
    } else {
      setOpen(open?.key === key ? null : { key, mode, value, onPick });
    }
  };
  const picker = open && (
    <Animated.View key={open.key} entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)} style={{ alignItems: 'center', paddingHorizontal: 12, paddingBottom: 8 }}>
      <DateTimePicker
        mode={open.mode}
        value={open.value}
        display={open.mode === 'date' ? 'inline' : 'spinner'}
        minuteInterval={5}
        accentColor={NOW}
        themeVariant={colorScheme === 'dark' ? 'dark' : 'light'}
        onChange={(_, date) => {
          if (!date) return;
          setOpen({ ...open, value: date });
          open.onPick(date);
        }}
      />
    </Animated.View>
  );
  return { pick, picker, close: () => setOpen(null), key: open?.key };
}

const stamp = (time: Date) => time.toISOString().replace('.000', '');
/** That day at that time. */
const join = (day: Date, time: Date) => at(dayOf(day), minutesOf(time));

export function When({
  start,
  end,
  fixed,
  onChange,
}: {
  /** As in an event: with an offset, or dates of whole days. */
  start: string;
  end: string;
  fixed: boolean;
  onChange: (start: string, end: string) => void;
}) {
  const colors = useThemeColors();
  const { pick, picker, close, key } = usePicker();
  const whole = start.length === 10;
  const from = whole ? at(parseDay(start)) : new Date(start);
  // The last day of whole ones, not the one after it.
  const to = whole ? at(parseDay(end) - 1) : new Date(end);

  const put = (first: Date, last: Date) => {
    if (whole) onChange(isoDay(dayOf(first)), isoDay(Math.max(dayOf(first), dayOf(last)) + 1));
    else onChange(stamp(first), stamp(last > first ? last : new Date(first.getTime() + 36e5)));
  };
  /** Moving the start takes the end along. */
  const move = (first: Date) => put(first, whole
    ? at(dayOf(to) + dayOf(first) - dayOf(from))
    : new Date(to.getTime() + first.getTime() - from.getTime()));
  const toggle = () => {
    close();
    if (whole) onChange(stamp(at(dayOf(from), 540)), stamp(at(dayOf(to), 600)));
    else onChange(isoDay(dayOf(from)), isoDay(dayOf(new Date(to.getTime() - 1)) + 1));
  };

  const field = (name: string, text: string, big: boolean, value: Date, onPick: (date: Date) => void) => (
    <Tap
      disabled={fixed}
      onPress={() => pick(name, big && !whole ? 'time' : 'date', value, onPick)}
      hitSlop={4}
      className="self-start rounded-lg"
      accessibilityLabel={`${name}, ${text}`}
    >
      <Text
        className={big ? 'text-[23px] font-semibold tracking-[-0.04em]' : 'text-[13.5px] font-medium'}
        style={{ color: key === name ? NOW : big ? colors.ink.primary : colors.ink.tertiary }}
      >
        {text}
      </Text>
    </Tap>
  );

  return (
    <Animated.View layout={LinearTransition.duration(200)}>
      <View className="flex-row items-center px-gutter pb-4 pt-2">
        <View className="flex-1">
          {!whole && field('Start day', shortDay(dayOf(from)), false, from, (day) => move(join(day, from)))}
          {field('Start', whole ? shortDay(dayOf(from)) : formatTime(from), true, from, (time) => move(whole ? time : join(from, time)))}
        </View>
        <Icon name="chevron_right" size={24} color={colors.ink.faint} />
        <View className="flex-1 pl-4">
          {!whole && field('End day', shortDay(dayOf(to)), false, to, (day) => put(from, join(day, to)))}
          {field('End', whole ? shortDay(dayOf(to)) : formatTime(to), true, to, (time) => put(from, whole ? time : join(to, time)))}
        </View>
        {!fixed && (
          <Tap
            onPress={toggle}
            className="h-8 justify-center rounded-full px-3"
            style={{ backgroundColor: whole ? colors.glass.solid : colors.surface.muted }}
            accessibilityRole="switch"
            accessibilityState={{ checked: whole }}
          >
            <Text className="text-[13px] font-medium" style={{ color: whole ? colors.ink.inverse : colors.ink.secondary }}>All day</Text>
          </Tap>
        )}
      </View>
      {picker}
    </Animated.View>
  );
}
