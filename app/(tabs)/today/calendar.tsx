/** The computer's calendar: what is coming up, by the day, the week or the month. */
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, withTiming, ZoomIn, ZoomOut } from 'react-native-reanimated';
import { router } from 'expo-router';
import { useTabBarHeight } from '../../../components/layout/GlassTabBar';
import { BarButton, BarGroup, TOP_BAR } from '../../../components/layout/Page';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { LoadError } from '../../../components/ui/LoadError';
import { Tap, useGlide, useSpots } from '../../../components/ui/motion';
import { IconButton } from '../../../components/ui/quiet';
import { Sheet } from '../../../components/ui/Sheet';
import { BoneRows } from '../../../components/ui/skeleton';
import { Agenda } from '../../../components/calendar/Agenda';
import { Composer } from '../../../components/calendar/Composer';
import { NOW, useItems } from '../../../components/calendar/look';
import { MonthGrid } from '../../../components/calendar/MonthGrid';
import { Places } from '../../../components/calendar/Places';
import { Strip } from '../../../components/calendar/Strip';
import { TimeGrid } from '../../../components/calendar/TimeGrid';
import { type Day, at, dayInMonth, formatDay, today, yearOf } from '../../../lib/calendar/dates';
import { useCalendarSync } from '../../../hooks/useCalendarSync';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { useCalendarStore, type CalendarView } from '../../../stores/calendarStore';

const VIEWS: { view: CalendarView; label: string; icon: IconName }[] = [
  { view: 'agenda', label: 'Agenda', icon: 'view_agenda' },
  { view: 'day', label: 'Day', icon: 'calendar_view_day' },
  { view: 'week', label: 'Week', icon: 'calendar_view_week' },
  { view: 'month', label: 'Month', icon: 'calendar_month' },
];

/** An hour from the next half hour, today, or in the morning of another day. */
function soon(day: Day): Date {
  if (day !== today()) return at(day, 540);
  const start = new Date();
  start.setMinutes(start.getMinutes() < 30 ? 30 : 60, 0, 0);
  return start;
}

const create = (start: Date) =>
  router.push({ pathname: '/(tabs)/today/event-editor', params: { start: start.toISOString().replace('.000', '') } });

/** One of the ways to look at the calendar. */
function Views({ onPick }: { onPick: (view: CalendarView) => void }) {
  const colors = useThemeColors();
  const wide = useWide();
  const chosen = useCalendarStore((s) => s.view);
  const { spots, measure } = useSpots<CalendarView>();
  const marker = useGlide(spots[chosen]);
  return (
    <View className={`flex-row rounded-2xl bg-surface-muted dark:bg-dark-surface-muted ${wide ? 'mx-4' : 'mx-gutter mb-2 mt-1'}`} style={{ padding: 4 }}>
      <Animated.View
        style={[
          {
            position: 'absolute', left: 0, top: 4, bottom: 4, borderRadius: 12, backgroundColor: colors.glass.thumb,
            shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2,
          },
          marker,
        ]}
      />
      {VIEWS.map(({ view, label, icon }) => {
        const on = view === chosen;
        const name = view === 'week' && !wide ? '3 Days' : label;
        return (
          <Tap
            key={view}
            onLayout={measure(view)}
            onPress={() => onPick(view)}
            className={`flex-1 items-center justify-center ${wide ? 'h-8' : 'gap-1 py-2.5'}`}
            accessibilityRole="tab"
            accessibilityLabel={name}
            accessibilityState={{ selected: on }}
          >
            {!wide && <Icon name={icon} size={22} color={on ? colors.ink.primary : colors.ink.tertiary} />}
            <Text className="text-[13px] font-medium" style={{ color: on ? colors.ink.primary : colors.ink.tertiary }}>{name}</Text>
          </Tap>
        );
      })}
    </View>
  );
}

export default function CalendarScreen() {
  useCalendarSync();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const colors = useThemeColors();
  const tabs = useTabBarHeight();
  const { version, error, day, view, workspaces, show, refresh } = useCalendarStore();
  const all = useItems();
  const [workspace, setWorkspace] = useState('');
  const [month, setMonth] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const place = workspaces.find((one) => one.id === workspace);
  const items = useMemo(
    () => (place ? all.filter(({ event, todo }) => (event ? place.events.includes(event.id) : place.tasks.includes(todo!.id))) : all),
    [all, place],
  );
  const dated = view === 'agenda' || view === 'day';
  const pull = async () => {
    setRefreshing(true);
    await refresh().catch(() => {});
    setRefreshing(false);
  };
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: withTiming(month ? '180deg' : '0deg', { duration: 240 }) }] }), [month]);
  const composer = tabs + 12;
  const bottom = composer + 66;
  const { width, height } = size;

  return (
    <View className="flex-1 bg-surface-page dark:bg-dark-surface-page" style={{ paddingTop: insets.top }}>
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View className="flex-1 flex-row">
          {wide && (
            <View className="border-r border-glass-hairline dark:border-dark-glass-hairline" style={{ width: 300 }}>
              <View className="justify-center" style={{ height: TOP_BAR }}><Views onPick={(next) => show(day, next)} /></View>
              <Strip items={items} open />
              <ScrollView showsVerticalScrollIndicator={false}><Places workspace={workspace} onWorkspace={setWorkspace} /></ScrollView>
            </View>
          )}
          <View className="flex-1">
            <View className="flex-row items-center" style={{ height: TOP_BAR, paddingHorizontal: 16, gap: 10 }}>
              {!wide && <BarButton icon="chevron_left" size={28} label="Back" onPress={() => router.back()} />}
              <Tap
                onPress={() => setMonth(!month)}
                disabled={wide || !dated}
                className="flex-row items-center"
                accessibilityLabel={month ? 'Show the week' : 'Show the month'}
              >
                <Animated.View key={formatDay(day, { month: 'long', year: 'numeric' })} entering={FadeIn.duration(220)}>
                  <Text className="text-[25px] font-bold tracking-[-0.035em] text-ink-primary dark:text-dark-ink-primary">
                    {formatDay(day, { month: 'long' })}
                    {yearOf(day) !== yearOf(today()) && <Text style={{ color: colors.ink.muted }}> {yearOf(day)}</Text>}
                  </Text>
                </Animated.View>
                {!wide && dated && <Animated.View style={chevron}><Icon name="expand_more" size={24} color={colors.ink.muted} /></Animated.View>}
              </Tap>
              <View className="flex-1" />
              {day !== today() && (
                <Animated.View entering={ZoomIn.springify().damping(16)} exiting={ZoomOut.duration(120)}>
                  <Tap onPress={() => show(today())} hitSlop={8} className="h-[27px] w-[27px] items-center justify-center rounded-lg" style={{ borderWidth: 1.6, borderColor: NOW }} accessibilityLabel="Today">
                    <Text className="text-[13px] font-bold tracking-[-0.03em]" style={{ color: NOW }}>{dayInMonth(today())}</Text>
                  </Tap>
                </Animated.View>
              )}
              <BarGroup>
                {!wide && <IconButton icon={VIEWS.find((one) => one.view === view)!.icon} label="View" size={23} onPress={() => setChoosing(true)} />}
                <IconButton icon="add" label="New event" size={26} tint={NOW} onPress={() => create(soon(day))} />
              </BarGroup>
            </View>

            {!version ? (
              error
                ? <LoadError subject="your calendar" message={error} onRetry={pull} retrying={refreshing} />
                : <BoneRows />
            ) : (
              <>
                {!wide && dated && <Strip items={items} open={month} onOpen={setMonth} />}
                <View className="flex-1" onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}>
                  {width > 0 && (
                    <Animated.View key={view} entering={FadeIn.duration(220)} exiting={FadeOut.duration(100)} style={{ position: 'absolute', inset: 0 }}>
                      {view === 'agenda' && <Agenda items={items} height={height} bottom={bottom} refreshing={refreshing} onRefresh={pull} onNew={(on) => create(soon(on))} />}
                      {view === 'day' && <TimeGrid items={items} days={1} width={width} bottom={bottom} onNew={create} />}
                      {view === 'week' && <TimeGrid items={items} days={wide ? 7 : 3} width={width} bottom={bottom} onNew={create} />}
                      {view === 'month' && <MonthGrid items={items} width={width} height={height - bottom + 8} onDay={(on) => show(on, wide ? 'day' : 'agenda')} />}
                    </Animated.View>
                  )}
                </View>
              </>
            )}
            {!!version && <Composer bottom={composer} />}
          </View>
        </View>
      </KeyboardAvoidingView>

      <Sheet open={choosing} onClose={() => setChoosing(false)}>
        <Views onPick={(next) => { show(day, next); setChoosing(false); }} />
        <Places workspace={workspace} onWorkspace={setWorkspace} />
      </Sheet>
    </View>
  );
}
