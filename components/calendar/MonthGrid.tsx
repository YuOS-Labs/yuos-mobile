/** Whole months, with what is on in them. */
import { Pressable, Text, View } from 'react-native';
import { addMonths, dayInMonth, monthOf, monthStart, today, weekStart } from '../../lib/calendar/dates';
import { type Item, dayBars } from '../../lib/calendar/items';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useCalendarStore } from '../../stores/calendarStore';
import { NOW, useTint } from './look';
import { Pager } from './Pager';
import { useFirstWeekday, WeekLetters } from './Strip';

const MONTHS = 241;
const NUMBER = 27;

export function MonthGrid({ items, width, height, onDay }: { items: Item[]; width: number; height: number; onDay: (day: number) => void }) {
  const colors = useThemeColors();
  const tint = useTint();
  const day = useCalendarStore((s) => s.day);
  const show = useCalendarStore((s) => s.show);
  const first = useFirstWeekday();
  const start = monthOf(today()) - (MONTHS - 1) / 2;
  const [cell, now] = [width / 7, today()];
  const roomy = cell > 80;
  const LINE = roomy ? 20 : 15;

  return (
    <View className="flex-1">
      <View className="border-b border-glass-hairline pb-1.5 dark:border-dark-glass-hairline"><WeekLetters /></View>
      <Pager width={width} page={monthOf(day) - start} count={MONTHS} onPage={(page) => show(addMonths(day, start + page - monthOf(day)))}>
        {(page) => {
          const month = start + page;
          const from = weekStart(monthStart(month), first);
          const rows = Math.ceil((monthStart(month + 1) - from) / 7);
          const row = (height - 24) / rows;
          const lines = Math.max(1, Math.floor((row - NUMBER - 2) / LINE));
          return Array.from({ length: rows }, (_, week) => {
            const bars = dayBars(items, from + week * 7, 7);
            /** How many of a day's bars don't fit. */
            const more = Array.from({ length: 7 }, (_, column) => {
              const here = bars.filter((bar) => bar.from <= column && bar.from + bar.length > column);
              return here.some((bar) => bar.lane >= lines) ? here.filter((bar) => bar.lane >= lines - 1).length : 0;
            });
            return (
              <View key={week} className="border-b border-glass-hairline dark:border-dark-glass-hairline" style={{ height: row, overflow: 'hidden' }}>
                <View className="absolute inset-0 flex-row">
                  {Array.from({ length: 7 }, (_, column) => {
                    const on = from + week * 7 + column;
                    const outside = monthOf(on) !== month;
                    return (
                      <Pressable key={column} onPress={() => onDay(on)} accessibilityRole="button" className="flex-1 items-center pt-1 active:bg-surface-sunken dark:active:bg-dark-surface-sunken">
                        <View style={{ height: 21, minWidth: 21, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: on === now ? NOW : 'transparent' }}>
                          <Text style={{ fontSize: 12.5, fontWeight: on === now ? '700' : '500', color: on === now ? '#FFFFFF' : outside ? colors.ink.muted : colors.ink.primary }}>
                            {dayInMonth(on)}
                          </Text>
                        </View>
                        {more[column] > 0 && (
                          <Text style={{ position: 'absolute', top: NUMBER + (lines - 1) * LINE + 1, fontSize: 9.5, fontWeight: '600', color: colors.ink.tertiary }}>+{more[column]}</Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
                {bars.filter((bar) => bar.lane < lines && !(bar.lane === lines - 1 && more.slice(bar.from, bar.from + bar.length).some(Boolean))).map((bar) => {
                  const { fill, ink } = tint(bar.item.color);
                  const timed = !bar.item.allDay;
                  return (
                    <View
                      key={bar.item.key}
                      pointerEvents="none"
                      style={{
                        position: 'absolute', top: NUMBER + bar.lane * LINE, left: bar.from * cell + 1.5, width: bar.length * cell - 3, height: LINE - 2,
                        borderRadius: timed ? 0 : 4, overflow: 'hidden', justifyContent: 'center', paddingHorizontal: 3,
                        backgroundColor: timed ? 'transparent' : fill,
                        borderLeftWidth: timed ? 2 : 0, borderLeftColor: bar.item.color,
                        opacity: bar.item.todo?.completed || bar.item.event?.response === 'declined' ? 0.5 : 1,
                      }}
                    >
                      <Text numberOfLines={1} ellipsizeMode="clip" style={{ fontSize: roomy ? 11.5 : 9.5, lineHeight: LINE - 2, fontWeight: '600', letterSpacing: -0.2, color: ink }}>
                        {bar.item.title || 'New event'}
                      </Text>
                    </View>
                  );
                })}
              </View>
            );
          });
        }}
      </Pager>
    </View>
  );
}
