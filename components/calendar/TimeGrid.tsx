/** One day or a few of them, hour by hour. */
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Tap } from '../ui/motion';
import { type Day, at, briefTime, dayInMonth, formatDay, formatTime, minutesOf, today, weekStart } from '../../lib/calendar/dates';
import { type Item, dayBars, dayBlocks } from '../../lib/calendar/items';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useCalendarStore } from '../../stores/calendarStore';
import { EventBlock } from './Blocks';
import { NOW } from './look';
import { Pager } from './Pager';
import { useFirstWeekday } from './Strip';

const HOUR = 62;
const GUTTER = 48;
const BAR = 24;
/** Ten years either way, by the day. */
const DAYS = 7301;

/** The time now, checked every half minute. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function TimeGrid({
  items,
  days,
  width,
  bottom,
  onNew,
}: {
  items: Item[];
  days: number;
  width: number;
  bottom: number;
  onNew: (start: Date) => void;
}) {
  const day = useCalendarStore((s) => s.day);
  const show = useCalendarStore((s) => s.show);
  const first = useFirstWeekday();
  /** All pages stand at the same hour. */
  const height = useRef(Math.max(0, new Date().getHours() - 2) * HOUR);
  const pages = useRef(new Map<number, ScrollView>()).current;

  const count = Math.floor(DAYS / days);
  const middle = Math.floor(count / 2);
  const start = days === 7 ? weekStart(today(), first) : today();
  const page = middle + Math.floor((day - start) / days);

  return (
    <Pager key={days} width={width} page={page} count={count} onPage={(next) => show(start + (next - middle) * days)}>
      {(number) => (
        <Page
          first={start + (number - middle) * days}
          days={days}
          width={width}
          items={items}
          bottom={bottom}
          onNew={onNew}
          scroll={(view) => {
            if (view) pages.set(number, view);
            else pages.delete(number);
          }}
          onReady={() => pages.get(number)?.scrollTo({ y: height.current, animated: false })}
          onScrolled={(y) => {
            height.current = y;
            for (const [other, view] of pages) if (other !== number) view.scrollTo({ y, animated: false });
          }}
        />
      )}
    </Pager>
  );
}

function Page({
  first,
  days,
  width,
  items,
  bottom,
  onNew,
  scroll,
  onReady,
  onScrolled,
}: {
  first: Day;
  days: number;
  width: number;
  items: Item[];
  bottom: number;
  onNew: (start: Date) => void;
  scroll: (view: ScrollView | null) => void;
  /** It is there and can be scrolled. */
  onReady: () => void;
  onScrolled: (y: number) => void;
}) {
  const colors = useThemeColors();
  const show = useCalendarStore((s) => s.show);
  const now = useNow();
  const small = days > 1;
  const column = (width - GUTTER - 10) / days;
  const here = today() - first;
  const bars = dayBars(items.filter((item) => item.allDay), first, days);
  const lanes = Math.max(0, ...bars.map((bar) => bar.lane + 1));
  const top = (minutesOf(now) / 60) * HOUR;

  return (
    <View className="flex-1">
      {small && (
        <View className="flex-row pb-1.5" style={{ paddingLeft: GUTTER }}>
          {Array.from({ length: days }, (_, index) => (
            <Tap key={index} onPress={() => show(first + index, 'day')} className="items-center" style={{ width: column }}>
              <Text className="text-[10.5px] font-semibold uppercase tracking-[0.05em]" style={{ color: index === here ? NOW : colors.ink.tertiary }}>
                {formatDay(first + index, { weekday: 'short' })}
              </Text>
              <Text className="text-[20px] font-semibold tracking-[-0.04em]" style={{ lineHeight: 25, color: index === here ? NOW : colors.ink.primary }}>
                {dayInMonth(first + index)}
              </Text>
            </Tap>
          ))}
        </View>
      )}
      {lanes > 0 && (
        <View style={{ marginLeft: GUTTER, height: lanes * BAR + 5 }}>
          {bars.map((bar) => (
            <EventBlock
              key={bar.item.key}
              item={bar.item}
              lines={1}
              small
              style={{ position: 'absolute', left: bar.from * column + 1, top: bar.lane * BAR, width: bar.length * column - 3, height: BAR - 3 }}
            />
          ))}
        </View>
      )}
      <View className="h-px bg-glass-hairline dark:bg-dark-glass-hairline" />
      <ScrollView
        ref={scroll}
        onContentSizeChange={onReady}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: 10, paddingBottom: bottom }}
        onScrollEndDrag={({ nativeEvent }) => onScrolled(nativeEvent.contentOffset.y)}
        onMomentumScrollEnd={({ nativeEvent }) => onScrolled(nativeEvent.contentOffset.y)}
      >
        <View style={{ height: HOUR * 24 }}>
          {Array.from({ length: 24 }, (_, hour) => (
            <View key={hour} style={{ position: 'absolute', top: hour * HOUR, left: 0, right: 0, flexDirection: 'row' }}>
              <Text
                className="text-[10.5px] font-medium"
                style={{ width: GUTTER - 8, textAlign: 'right', marginTop: -7, color: colors.ink.muted, opacity: hour === 0 || (here >= 0 && here < days && Math.abs(top - hour * HOUR) < 12) ? 0 : 1 }}
              >
                {briefTime(at(first, hour * 60))}
              </Text>
              <View className="ml-2 h-px flex-1 bg-glass-hairline dark:bg-dark-glass-hairline" />
            </View>
          ))}
          {Array.from({ length: days }, (_, index) => (
            <Pressable
              key={index}
              onPress={({ nativeEvent }) => onNew(at(first + index, Math.floor(nativeEvent.locationY / (HOUR / 2)) * 30))}
              accessibilityLabel="New event"
              className={index ? 'border-l border-glass-hairline-soft dark:border-dark-glass-hairline-soft' : ''}
              style={{ position: 'absolute', top: 0, bottom: 0, left: GUTTER + index * column, width: column }}
            />
          ))}
          {Array.from({ length: days }, (_, index) => dayBlocks(items, first + index).map(({ item, from, to, column: at, columns }) => {
            const height = ((to - from) / 60) * HOUR - 2;
            return (
              <EventBlock
                key={`${item.key} ${index}`}
                item={item}
                small={small || columns > 2}
                lines={height < (small ? 30 : 44) ? 1 : height < 50 ? 2 : 3}
                style={{
                  position: 'absolute',
                  top: (from / 60) * HOUR + 1,
                  height,
                  left: GUTTER + index * column + (at * column) / columns + 1,
                  width: column / columns - 3,
                }}
              />
            );
          }))}
          {here >= 0 && here < days && (
            <View pointerEvents="none" style={{ position: 'absolute', top: top - 8, left: 0, right: 10, height: 16, flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ width: GUTTER - 8, textAlign: 'right', fontSize: 10.5, fontWeight: '700', color: NOW }} numberOfLines={1}>
                {formatTime(now).replace(/\s?[AP]M$/i, '')}
              </Text>
              <View style={{ width: here * column + 8 }} />
              <View className="h-2 w-2 rounded-full" style={{ backgroundColor: NOW, marginLeft: -4 }} />
              <View style={{ width: column - 4, height: 1.5, backgroundColor: NOW }} />
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
