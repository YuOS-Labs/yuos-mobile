/** What is coming up, one day after the other. */
import { useEffect, useMemo, useRef } from 'react';
import { FlatList, RefreshControl, Text, View } from 'react-native';
import { Tap } from '../ui/motion';
import { type Day, dayInMonth, formatDay, monthOf, monthStart, today, yearOf } from '../../lib/calendar/dates';
import { type Item, inOrder } from '../../lib/calendar/items';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useCalendarStore } from '../../stores/calendarStore';
import { EventBlock, TodoLine } from './Blocks';
import { NOW } from './look';

/** What takes how much room; the list can go straight to a day because it knows. */
const HEIGHT = { event: 54, allDay: 34, todo: 36, now: 14, empty: 36 };
const [GAP, SPACE, MONTH] = [6, 18, 58];

type Row = { kind: 'event' | 'allDay' | 'todo'; item: Item } | { kind: 'now' | 'empty' };

interface Group {
  day: Day;
  rows: Row[];
  /** It is the first one of its month. */
  opens: boolean;
  top: number;
  height: number;
}

function rowsOf(items: Item[], isToday: boolean): Row[] {
  const rows: Row[] = [...items].sort(inOrder).map((item) => ({ kind: item.todo ? 'todo' : item.allDay ? 'allDay' : 'event', item }));
  if (!rows.length) return [{ kind: 'empty' }];
  const next = rows.findIndex((row) => 'item' in row && !row.item.allDay && row.item.start.getTime() > Date.now());
  if (isToday && next > 0) rows.splice(next, 0, { kind: 'now' });
  return rows;
}

export function Agenda({
  items,
  height,
  bottom,
  refreshing,
  onRefresh,
  onNew,
}: {
  items: Item[];
  height: number;
  /** Room for what floats over the end of the list. */
  bottom: number;
  refreshing: boolean;
  onRefresh: () => void;
  onNew: (day: Day) => void;
}) {
  const colors = useThemeColors();
  const day = useCalendarStore((s) => s.day);
  const read = useCalendarStore((s) => s.read);
  const show = useCalendarStore((s) => s.show);
  const list = useRef<FlatList<Group>>(null);
  /** The day the list itself was moved to. */
  const reached = useRef<Day | null>(null);
  const dragging = useRef(false);

  const groups = useMemo(() => {
    const days = new Map<Day, Item[]>([[today(), []], [day, []]]);
    for (const item of items) {
      for (let on = Math.max(item.first, read[0]); on <= Math.min(item.last, read[1] - 1); on += 1) {
        days.set(on, [...(days.get(on) ?? []), item]);
      }
    }
    let top = 0;
    return [...days].sort(([a], [b]) => a - b).map(([on, items], index, all): Group => {
      const rows = rowsOf(items, on === today());
      const opens = index > 0 && monthOf(on) !== monthOf(all[index - 1][0]);
      const height = rows.reduce((sum, row) => sum + HEIGHT[row.kind] + GAP, -GAP) + SPACE + (opens ? MONTH : 0);
      top += height;
      return { day: on, rows, opens, top: top - height, height };
    });
  }, [items, read, day]);

  const start = (group: Group) => group.top + (group.opens ? MONTH : 0);
  const place = groups.findIndex((group) => group.day === day);
  const last = groups[groups.length - 1];
  /** What lets even the last day come to the top. */
  const end = height - (last.top + last.height - start(last));
  useEffect(() => {
    if (reached.current !== day) list.current?.scrollToOffset({ offset: start(groups[place]), animated: reached.current !== null });
    reached.current = day;
  }, [day]);

  return (
    <FlatList
      ref={list}
      data={groups}
      keyExtractor={(group) => String(group.day)}
      getItemLayout={(_, index) => ({ length: groups[index].height, offset: groups[index].top, index })}
      initialScrollIndex={place}
      maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
      showsVerticalScrollIndicator={false}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: Math.max(bottom, end) }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.ink.tertiary} />}
      scrollEventThrottle={32}
      onScrollBeginDrag={() => { dragging.current = true; }}
      onScroll={({ nativeEvent }) => {
        if (!dragging.current) return;
        const at = nativeEvent.contentOffset.y;
        const top = groups.findLast((group) => group.top <= at + 8) ?? groups[0];
        if (top.day === reached.current) return;
        reached.current = top.day;
        show(top.day);
      }}
      onMomentumScrollEnd={() => { dragging.current = false; }}
      renderItem={({ item: { day: on, rows, opens, height } }) => {
        const isToday = on === today();
        const color = isToday ? NOW : on < today() ? colors.ink.muted : colors.ink.primary;
        return (
          // Room above each day, not above the list: what stands in for the days not drawn yet must end where
          // the first day on screen begins, or the list holds on to it and jumps once they are drawn.
          <View style={{ height, paddingTop: 10 }}>
            {opens && (
              <Text className="px-5 pt-4 text-[22px] font-bold tracking-[-0.03em] text-ink-primary dark:text-dark-ink-primary" style={{ height: MONTH }}>
                {formatDay(monthStart(monthOf(on)), { month: 'long', ...(yearOf(on) !== yearOf(today()) && { year: 'numeric' }) })}
              </Text>
            )}
            <View className="flex-row px-4">
              <View className="w-[46px] items-center">
                <Text className="text-[10.5px] font-semibold uppercase tracking-[0.05em]" style={{ color: isToday ? NOW : colors.ink.tertiary }}>
                  {formatDay(on, { weekday: 'short' })}
                </Text>
                <Text className="text-[22px] font-semibold tracking-[-0.04em]" style={{ color, lineHeight: 27 }}>{dayInMonth(on)}</Text>
              </View>
              <View className="flex-1 pl-2" style={{ gap: GAP }}>
                {rows.map((row) => (
                  <View key={'item' in row ? row.item.key : row.kind} style={{ height: HEIGHT[row.kind], flexDirection: 'row', alignItems: 'center' }}>
                    {(row.kind === 'event' || row.kind === 'allDay') && (
                      <EventBlock item={row.item} lines={row.kind === 'event' ? 2 : 1} style={{ flex: 1, alignSelf: 'stretch', minHeight: 34 }} />
                    )}
                    {row.kind === 'todo' && <TodoLine item={row.item} />}
                    {row.kind === 'now' && (
                      <>
                        <View className="h-2 w-2 rounded-full" style={{ backgroundColor: NOW, marginLeft: -4 }} />
                        <View className="h-[1.5px] flex-1 rounded-full" style={{ backgroundColor: NOW }} />
                      </>
                    )}
                    {row.kind === 'empty' && (
                      <Tap onPress={() => onNew(on)} scaleTo={0.98} className="flex-1 justify-center" style={{ height: HEIGHT.empty }}>
                        <Text className="text-[15px]" style={{ color: colors.ink.muted }}>Nothing planned</Text>
                      </Tap>
                    )}
                  </View>
                ))}
              </View>
            </View>
          </View>
        );
      }}
    />
  );
}
