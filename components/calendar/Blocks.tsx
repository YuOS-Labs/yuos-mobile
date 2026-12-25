/** Events and tasks as they look in every view. */
import { memo } from 'react';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Tap, Tick, pop } from '../ui/motion';
import { type Item } from '../../lib/calendar/items';
import { briefTime, timeRange } from '../../lib/calendar/dates';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useCalendarStore } from '../../stores/calendarStore';
import { useToastStore } from '../../stores/toastStore';
import { useTint } from './look';

export const showError = (e: unknown) =>
  useToastStore.getState().show(e instanceof Error ? e.message : String(e), 'error');

export function openItem({ event, todo }: Item) {
  if (event) {
    router.push({ pathname: '/(tabs)/today/event-editor', params: { id: event.id, occurrence: event.occurrence ?? '' } });
  } else {
    router.push({ pathname: '/(tabs)/today/todos', params: { id: todo!.id } });
  }
}

/** The colour of a calendar, in front of its name. */
export const Dot = ({ color }: { color?: string }) => (
  <View className="mx-[5px] h-3 w-3 rounded-[4px]" style={{ backgroundColor: color }} />
);

/** A round box to tick a task off in. */
export function Check({ id, done, color, size = 22 }: { id: string; done: boolean; color: string; size?: number }) {
  return (
    <Tap
      onPress={() => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        useCalendarStore.getState().completeTodo(id, !done).catch(showError);
      }}
      hitSlop={12}
      scaleTo={0.84}
      haptic="none"
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done }}
      accessibilityLabel="Done"
      style={{ width: size, height: size, borderRadius: size, borderWidth: 1.6, borderColor: color, alignItems: 'center', justifyContent: 'center' }}
    >
      {done && (
        <Animated.View
          entering={pop()}
          style={{ position: 'absolute', inset: -1.6, borderRadius: size, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}
        >
          <Tick size={size * 0.78} color="#FFFFFF" delay={60} />
        </Animated.View>
      )}
    </Tap>
  );
}

/**
 * An event in its colour. `lines` is how much of it there is room for: only
 * its title, its time as well, or also its place.
 */
export const EventBlock = memo(function EventBlock({
  item,
  lines,
  small,
  style,
}: {
  item: Item;
  lines: number;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { fill, ink } = useTint()(item.color);
  const { event, todo } = item;
  const declined = event?.response === 'declined';
  const waiting = event?.response === 'unanswered' || event?.response === 'tentative';
  const past = item.end.getTime() < Date.now() || todo?.completed;
  const when = item.allDay ? '' : todo ? briefTime(item.start) : timeRange(item.start, item.end);
  return (
    <Tap
      onPress={() => openItem(item)}
      scaleTo={0.98}
      accessibilityLabel={`${item.title || 'New event'}${when && `, ${when}`}`}
     
      style={[
        {
          flexDirection: 'row',
          borderRadius: small ? 7 : 12,
          overflow: 'hidden',
          backgroundColor: declined || waiting ? undefined : fill,
          borderWidth: declined || waiting ? 1.2 : 0,
          borderStyle: waiting ? 'dashed' : 'solid',
          borderColor: waiting ? item.color : fill,
          opacity: past ? 0.55 : 1,
        },
        style,
      ]}
    >
      {!item.allDay && (
        <View style={{ width: 3, borderRadius: 3, marginVertical: small ? 3 : 7, marginLeft: small ? 3 : 7, backgroundColor: item.color }} />
      )}
      <View style={{ flex: 1, justifyContent: lines === 1 ? 'center' : 'flex-start', paddingHorizontal: small ? 4 : 10, paddingVertical: lines === 1 ? 0 : small ? 2 : 7 }}>
        <Text
          numberOfLines={small && lines > 2 ? 2 : 1}
          style={{
            color: ink,
            fontSize: small ? 11 : 15,
            lineHeight: small ? 13.5 : 20,
            fontWeight: '600',
            letterSpacing: -0.15,
            textDecorationLine: declined || todo?.completed ? 'line-through' : 'none',
          }}
        >
          {item.title || 'New event'}
        </Text>
        {lines > 1 && (
          <Text numberOfLines={1} style={{ color: ink, opacity: 0.78, fontSize: small ? 10 : 12.5, lineHeight: small ? 13 : 17 }}>
            {[when, !small && event?.location].filter(Boolean).join(' · ')}
          </Text>
        )}
      </View>
    </Tap>
  );
});

/** A task on its day. */
export function TodoLine({ item }: { item: Item }) {
  const colors = useThemeColors();
  const todo = item.todo!;
  return (
    <Tap
      onPress={() => openItem(item)}
      scaleTo={0.98}
      className="flex-1 flex-row items-center gap-3"
      style={{ paddingLeft: 7, opacity: todo.completed ? 0.5 : 1 }}
    >
      <Check id={todo.id} done={todo.completed} color={item.color} size={20} />
      <Text
        numberOfLines={1}
        className="flex-1 text-[15px] tracking-[-0.01em] text-ink-primary dark:text-dark-ink-primary"
        style={{ textDecorationLine: todo.completed ? 'line-through' : 'none' }}
      >
        {item.title}
      </Text>
      {!item.allDay && <Text style={{ color: colors.ink.tertiary, fontSize: 12.5 }}>{briefTime(item.start)}</Text>}
    </Tap>
  );
}
