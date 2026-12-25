import { memo, useEffect, useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import ReAnimated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DURATION, SPRING } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useWide } from '../../hooks/useWide';
import { today } from '../../lib/calendar/dates';
import { useItems } from '../calendar/look';
import { Edge, Glass } from '../ui/Glass';
import { Icon, type IconName } from '../ui/Icon';
import { Tap, pop, shrink, useGlide } from '../ui/motion';
import { DRAWER, drawer } from './drawer';

/**
 * The tabs of a phone: a small glass pill hovering over the page. The tab in
 * front opens up to show its name. A tablet has the `Rail` instead.
 *
 * Pages reach the bottom of the screen and add `useTabBarClearance()` after
 * their content, so it passes beneath the pill.
 */

const PILL = 54;
/** From the pill to the bottom of the screen. */
const LIFT = 26;
const PAD = 5;
/** Width of a closed tab, and what opening one adds to it. */
const SLOT = 60;
const OPEN = 56;
const ICON = 22;
const GAP = 7;

/** Space the tabs take at the bottom of the screen; the rail leaves only the system's own. */
export function useTabBarHeight(): number {
  const { bottom } = useSafeAreaInsets();
  return useWide() ? bottom : PILL + LIFT;
}

/** What a page adds after its content so the last of it clears the pill. */
export function useTabBarClearance(): number {
  return useTabBarHeight() + 20;
}

const TABS = [
  { name: 'index', label: 'Chat', icon: 'chat_bubble', activeIcon: 'chat_bubble.fill' },
  { name: 'today', label: 'Today', icon: 'today', activeIcon: 'today.fill' },
  { name: 'settings', label: 'Settings', icon: 'settings', activeIcon: 'settings.fill' },
] as const;

/** How many events today has. The bars read it themselves: rendering the navigator would cut its slide short. */
export function useTodayCount(): number {
  return useItems().filter(({ event, first, last }) => event && first <= today() && last >= today()).length;
}

export type TabItem = { name: string; label: string; icon: IconName; activeIcon: IconName };

/** A tab's icon. It fills in when its tab comes to the front, and bounces when `bounce` changes. */
export function TabIcon({ item, focused, bounce, badge = 0 }: { item: TabItem; focused: boolean; bounce: number; badge?: number }) {
  const colors = useThemeColors();
  const on = useSharedValue(focused ? 1 : 0);
  const scale = useSharedValue(1);
  useEffect(() => {
    on.value = withTiming(focused ? 1 : 0, { duration: DURATION.fast });
  }, [focused, on]);
  useEffect(() => {
    if (bounce) scale.value = withSequence(withTiming(0.74, { duration: DURATION.instant }), withSpring(1, SPRING.pop));
  }, [bounce, scale]);
  const box = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const filled = useAnimatedStyle(() => ({ opacity: on.value }));
  const outline = useAnimatedStyle(() => ({ opacity: 1 - on.value }));

  return (
    <ReAnimated.View style={[{ width: ICON, height: ICON }, box]}>
      <ReAnimated.View style={[{ position: 'absolute' }, outline]}>
        <Icon name={item.icon} size={ICON} color={colors.ink.tertiary} />
      </ReAnimated.View>
      <ReAnimated.View style={[{ position: 'absolute' }, filled]}>
        <Icon name={item.activeIcon} size={ICON} color={colors.ink.primary} />
      </ReAnimated.View>
      {badge > 0 && !focused && (
        <ReAnimated.View
          testID="tab-badge"
          entering={pop(200)}
          exiting={shrink}
          style={{
            position: 'absolute',
            top: -6,
            left: 13,
            minWidth: 17,
            height: 17,
            paddingHorizontal: 4,
            borderRadius: 9,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.primary[500],
          }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '700' }}>{badge > 99 ? '99+' : badge}</Text>
        </ReAnimated.View>
      )}
    </ReAnimated.View>
  );
}

function PillTab({ item, index, active, badge, onPress }: {
  item: TabItem;
  index: number;
  active: number;
  badge: number;
  onPress: () => void;
}) {
  const colors = useThemeColors();
  const focused = index === active;
  const [labelWidth, setLabelWidth] = useState(0);
  const [taps, setTaps] = useState(0);
  const on = useSharedValue(focused ? 1 : 0);
  const shift = useSharedValue(index > active ? OPEN : 0);
  useEffect(() => {
    on.value = withSpring(focused ? 1 : 0, SPRING.default);
    shift.value = withSpring(index > active ? OPEN : 0, SPRING.trail);
  }, [focused, index, active, on, shift]);

  const place = useAnimatedStyle(() => ({ transform: [{ translateX: shift.value }] }));
  const icon = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(on.value, [0, 1], [(SLOT - ICON) / 2, (SLOT + OPEN - ICON - GAP - labelWidth) / 2]) }],
  }));
  const label = useAnimatedStyle(() => ({
    opacity: interpolate(on.value, [0.3, 1], [0, 1]),
    transform: [
      { translateX: ICON + GAP - (1 - on.value) * 10 },
      { scale: interpolate(on.value, [0, 1], [0.8, 1]) },
    ],
  }));

  return (
    <ReAnimated.View style={[{ position: 'absolute', left: PAD + index * SLOT, top: 0, bottom: 0, width: SLOT }, place]}>
      <Tap
        haptic={focused ? 'none' : 'light'}
        scaleTo={0.92}
        onPress={() => {
          setTaps(taps + 1);
          onPress();
        }}
        hitSlop={focused ? { right: OPEN } : undefined}
        accessibilityState={{ selected: focused }}
        accessibilityLabel={item.label}
        testID={`tab-${item.name}`}
        style={{ flex: 1, justifyContent: 'center' }}
      >
        <ReAnimated.View style={[{ flexDirection: 'row', alignItems: 'center' }, icon]}>
          <TabIcon item={item} focused={focused} bounce={taps} badge={badge} />
          <ReAnimated.Text
            onLayout={(e) => setLabelWidth(e.nativeEvent.layout.width)}
            numberOfLines={1}
            style={[
              { position: 'absolute', left: 0, fontSize: 14.5, fontWeight: '600', letterSpacing: -0.2, transformOrigin: 'left', color: colors.ink.primary },
              label,
            ]}
          >
            {item.label}
          </ReAnimated.Text>
        </ReAnimated.View>
      </Tap>
    </ReAnimated.View>
  );
}

function GlassTabBarBase({ state, navigation }: BottomTabBarProps) {
  const badge = useTodayCount();
  const colors = useThemeColors();
  const { width } = useWindowDimensions();
  const active = TABS.findIndex((tab) => tab.name === state.routes[state.index].name);
  const marker = useGlide({ at: PAD + active * SLOT, size: SLOT + OPEN });

  // A note is a full page to write on; its formatting bar takes this place.
  const nested = state.routes[state.index].state;
  const away = nested?.routes[nested.index ?? 0]?.name === 'note';
  const lowered = useSharedValue(away ? 1 : 0);
  useEffect(() => {
    lowered.value = withSpring(away ? 1 : 0, SPRING.default);
  }, [away, lowered]);
  const place = useAnimatedStyle(() => ({
    transform: [{ translateX: drawer.value * width * DRAWER }, { translateY: lowered.value * (PILL + LIFT + 30) }],
  }));

  return (
    <ReAnimated.View
      pointerEvents={away ? 'none' : 'box-none'}
      style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, height: PILL + LIFT, alignItems: 'center' }, place]}
    >
      {active > 0 && <Edge side="bottom" height={PILL + LIFT + 34} />}
      <Glass radius={PILL / 2} interactive style={{ width: PAD * 2 + SLOT * 3 + OPEN, height: PILL }}>
        <ReAnimated.View
          style={[
            { position: 'absolute', left: 0, top: PAD, bottom: PAD, borderRadius: PILL / 2 - PAD, backgroundColor: `${colors.ink.primary}12` },
            marker,
          ]}
        />
        {TABS.map((item, index) => (
          <PillTab
            key={item.name}
            item={item}
            index={index}
            active={active}
            badge={item.name === 'today' ? badge : 0}
            onPress={() => {
              const route = state.routes.find((r) => r.name === item.name)!;
              const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (index !== active && !event.defaultPrevented) navigation.navigate(item.name as never);
            }}
          />
        ))}
      </Glass>
    </ReAnimated.View>
  );
}

export const GlassTabBar = memo(GlassTabBarBase);
