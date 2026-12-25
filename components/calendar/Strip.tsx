/** The days to pick from: a week, or its whole month when it is open. */
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, runOnJS, useAnimatedStyle, withSpring, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { type Day, addMonths, dayInMonth, formatDay, longDay, monthOf, monthStart, today, weekStart } from '../../lib/calendar/dates';
import type { Item } from '../../lib/calendar/items';
import { EASING, SPRING } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useCalendarStore } from '../../stores/calendarStore';
import { NOW } from './look';
import { Pager } from './Pager';

const ROW = 46;
const MARK = 34;
/** Ten years either way. */
const [WEEKS, MONTHS] = [1041, 241];

export const useFirstWeekday = () => useCalendarStore((s) => (s.settings.week_start + 1) % 7);

/** The letters over a week. */
export function WeekLetters({ width }: { width?: number }) {
  const first = useFirstWeekday();
  const colors = useThemeColors();
  return (
    <View className="flex-row" style={{ width }}>
      {Array.from({ length: 7 }, (_, index) => (
        <Text key={index} className="flex-1 text-center text-[11px] font-semibold" style={{ color: colors.ink.muted }}>
          {formatDay(3 + first + index, { weekday: 'narrow' })}
        </Text>
      ))}
    </View>
  );
}

/** The mark on the chosen day; it glides to the next one. */
function Mark({ column, row, cell, isToday }: { column: number; row: number; cell: number; isToday: boolean }) {
  const colors = useThemeColors();
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: withSpring(column * cell + (cell - MARK) / 2, SPRING.default) },
      { translateY: withSpring(row * ROW, SPRING.default) },
    ],
    backgroundColor: isToday ? NOW : colors.glass.solid,
  }), [column, row, cell, isToday, colors]);
  return <Animated.View style={[{ position: 'absolute', width: MARK, height: MARK, borderRadius: MARK / 2 }, style]} />;
}

function Days({
  first,
  rows,
  month,
  cell,
  dots,
}: {
  first: Day;
  rows: number;
  /** Days outside it are faint. */
  month?: number;
  cell: number;
  dots: Map<Day, string[]>;
}) {
  const colors = useThemeColors();
  const chosen = useCalendarStore((s) => s.day);
  const show = useCalendarStore((s) => s.show);
  const at = chosen - first;
  const now = today();
  return (
    <View>
      {at >= 0 && at < rows * 7 && (month === undefined || monthOf(chosen) === month) && (
        <Mark column={at % 7} row={Math.floor(at / 7)} cell={cell} isToday={chosen === now} />
      )}
      {Array.from({ length: rows }, (_, row) => (
        <View key={row} className="flex-row">
          {Array.from({ length: 7 }, (_, column) => {
            const day = first + row * 7 + column;
            const outside = month !== undefined && monthOf(day) !== month;
            const color = day === chosen && !outside ? colors.ink.inverse
              : day === now ? NOW : outside ? colors.ink.faint : colors.ink.primary;
            return (
              <Pressable
                key={column}
                onPress={() => {
                  Haptics.selectionAsync();
                  show(day);
                }}
                accessibilityRole="button"
                accessibilityLabel={longDay(day)}
                accessibilityState={{ selected: day === chosen }}
                style={{ width: cell, height: ROW, alignItems: 'center' }}
              >
                <Text
                  style={{ height: MARK, lineHeight: MARK, fontSize: 16, fontWeight: day === chosen || day === now ? '700' : '500', letterSpacing: -0.3, color }}
                >
                  {dayInMonth(day)}
                </Text>
                <View className="mt-[3px] flex-row gap-[3px]" style={{ opacity: outside ? 0.35 : 1 }}>
                  {dots.get(day)?.map((dot) => <View key={dot} className="h-1 w-1 rounded-full" style={{ backgroundColor: dot }} />)}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function Strip({ items, open, onOpen }: { items: Item[]; open: boolean; onOpen?: (open: boolean) => void }) {
  const colors = useThemeColors();
  const day = useCalendarStore((s) => s.day);
  const show = useCalendarStore((s) => s.show);
  const first = useFirstWeekday();
  const [width, setWidth] = useState(0);
  const cell = width / 7;

  /** The colours of each day, three at most. */
  const dots = useMemo(() => {
    const days = new Map<Day, string[]>();
    for (const { first: from, last, color } of items) {
      for (let on = from; on <= Math.min(last, from + 60); on += 1) {
        const known = days.get(on) ?? [];
        if (known.length < 3 && !known.includes(color)) days.set(on, [...known, color]);
      }
    }
    return days;
  }, [items]);

  const week = weekStart(today(), first) - ((WEEKS - 1) / 2) * 7;
  const month = monthOf(today()) - (MONTHS - 1) / 2;
  const height = useAnimatedStyle(() => ({ height: withTiming(open ? ROW * 6 : ROW, { duration: 280, easing: EASING.standard }) }), [open]);
  const pull = Gesture.Pan()
    .enabled(!!onOpen)
    .activeOffsetY([-12, 12])
    .failOffsetX([-16, 16])
    .onEnd(({ translationY }) => {
      if (onOpen) runOnJS(onOpen)(translationY > 0);
    });

  return (
    <GestureDetector gesture={pull}>
      <View className="px-4 pt-1" onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width - 32)}>
        <View className="mb-1.5"><WeekLetters /></View>
        <Animated.View style={[{ overflow: 'hidden' }, height]}>
          {width > 0 && (
            <Animated.View key={open ? 'month' : 'week'} entering={FadeIn.duration(200)} exiting={FadeOut.duration(120)} style={{ position: 'absolute', height: ROW * 6, width }}>
              {open ? (
                <Pager width={width} page={monthOf(day) - month} count={MONTHS} onPage={(page) => show(addMonths(day, month + page - monthOf(day)))}>
                  {(page) => <Days first={weekStart(monthStart(month + page), first)} rows={6} month={month + page} cell={cell} dots={dots} />}
                </Pager>
              ) : (
                <Pager width={width} page={(weekStart(day, first) - week) / 7} count={WEEKS} onPage={(page) => show(day + week + page * 7 - weekStart(day, first))}>
                  {(page) => <Days first={week + page * 7} rows={1} cell={cell} dots={dots} />}
                </Pager>
              )}
            </Animated.View>
          )}
        </Animated.View>
        {onOpen && (
          <Pressable onPress={() => onOpen(!open)} hitSlop={6} className="items-center pb-2 pt-1" accessibilityRole="button" accessibilityLabel={open ? 'Show the week' : 'Show the month'}>
            <View className="h-1 w-8 rounded-full" style={{ backgroundColor: colors.border.strong }} />
          </Pressable>
        )}
      </View>
    </GestureDetector>
  );
}
