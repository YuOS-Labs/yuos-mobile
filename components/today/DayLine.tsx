/** Today from morning to night: what is on, and how far the day has come. */
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import ReAnimated, { useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { DURATION, EASING, SPRING } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { at, briefTime, minutesOf, today } from '../../lib/calendar/dates';
import { type Item, dayBlocks } from '../../lib/calendar/items';
import { NOW } from '../calendar/look';

const HEIGHT = 40;

/** Entering animation of a block: runs out from where it begins. */
function unroll(index: number) {
  const delay = 160 + index * 70;
  return () => {
    'worklet';
    return {
      initialValues: { opacity: 0, transform: [{ scaleX: 0.2 }] },
      animations: {
        opacity: withDelay(delay, withTiming(1, { duration: DURATION.fast })),
        transform: [{ scaleX: withDelay(delay, withSpring(1, SPRING.gentle)) }],
      },
    };
  };
}

export function DayLine({ items, now }: { items: Item[]; now: Date }) {
  const colors = useThemeColors();
  const minute = minutesOf(now);
  const blocks = dayBlocks(items, today());
  const from = Math.floor(Math.min(480, minute, ...blocks.map((block) => block.from)) / 60) * 60;
  const to = Math.ceil(Math.max(1320, minute, ...blocks.map((block) => block.to)) / 60) * 60;
  const place = (minutes: number) => ((minutes - from) / (to - from)) * 100;
  const hours = Array.from({ length: 8 }, (_, index) => index * 180).filter((hour) => hour > from && hour < to);

  const reached = place(minute);
  const elapsed = useSharedValue(0);
  useEffect(() => {
    elapsed.value = withTiming(reached, { duration: 900, easing: EASING.out });
  }, [reached, elapsed]);
  const past = useAnimatedStyle(() => ({ width: `${elapsed.value}%` }));

  return (
    <View>
      <View style={{ height: HEIGHT, justifyContent: 'center' }}>
        <View style={{ position: 'absolute', inset: 0, borderRadius: 12, backgroundColor: colors.surface.sunken, overflow: 'hidden' }}>
          <ReAnimated.View style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: colors.surface.muted }, past]} />
        </View>
        {blocks.map(({ item, from: start, to: end, column, columns }, index) => {
          const height = (HEIGHT - 10) / columns;
          return (
            <ReAnimated.View
              key={item.key}
              entering={unroll(index)}
              style={{
                position: 'absolute',
                left: `${place(start)}%`,
                width: `${place(end) - place(start)}%`,
                top: 5 + column * height,
                height,
                paddingRight: 1.5,
                paddingBottom: column < columns - 1 ? 1.5 : 0,
                transformOrigin: 'left',
              }}
            >
              <View style={{ flex: 1, borderRadius: 5, backgroundColor: item.color, opacity: end < minute || item.todo?.completed ? 0.35 : 1 }} />
            </ReAnimated.View>
          );
        })}
        <ReAnimated.View pointerEvents="none" style={[{ position: 'absolute', top: -4, bottom: -4, left: 0 }, past]}>
          <View style={{ position: 'absolute', right: -1, top: 0, bottom: 0, width: 2, borderRadius: 1, backgroundColor: NOW }} />
          <View style={{ position: 'absolute', right: -4, top: -3, width: 8, height: 8, borderRadius: 4, backgroundColor: NOW }} />
        </ReAnimated.View>
      </View>
      <View style={{ height: 24 }}>
        {hours.map((hour) => (
          <View key={hour} style={{ position: 'absolute', top: 8, left: `${place(hour)}%`, width: 60, marginLeft: -30, alignItems: 'center' }}>
            <Text style={{ fontSize: 11, fontWeight: '500', color: colors.ink.muted }}>{briefTime(at(today(), hour))}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
