import { useState } from 'react';
import { Text, View, type LayoutChangeEvent } from 'react-native';
import ReAnimated from 'react-native-reanimated';
import { router } from 'expo-router';
import { StackActions } from '@react-navigation/native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '../../hooks/useThemeColors';
import { Tap, useGlide, useSpots } from '../ui/motion';
import { TabIcon, useTodayCount, type TabItem } from './GlassTabBar';
import { useOpenPage } from './SplitView';

const CHAT: TabItem = { name: 'index', label: 'Chat', icon: 'chat_bubble', activeIcon: 'chat_bubble.fill' };
const SETTINGS: TabItem = { name: 'settings', label: 'Settings', icon: 'settings', activeIcon: 'settings.fill' };

const PAGES = [
  { name: 'calendar', label: 'Calendar', icon: 'event', activeIcon: 'event.fill' },
  { name: 'todos', label: 'To-Do', icon: 'check_circle', activeIcon: 'check_circle.fill' },
  { name: 'notes', label: 'Notes', icon: 'sticky_note_2', activeIcon: 'sticky_note_2.fill' },
  { name: 'reminders', label: 'Reminders', icon: 'alarm', activeIcon: 'alarm.fill' },
  { name: 'tasks', label: 'Agent Tasks', icon: 'bolt', activeIcon: 'bolt.fill' },
] as const;

export const RAIL_WIDTH = 80;

/** The page in PAGES that each page opened from it belongs to. */
const PARENT: Record<string, string> = { note: 'notes', 'event-editor': 'calendar' };

function RailTab({ item, focused, badge, onLayout, onPress }: {
  item: TabItem;
  focused: boolean;
  badge?: number;
  onLayout: (e: LayoutChangeEvent) => void;
  onPress: () => void;
}) {
  const colors = useThemeColors();
  const [taps, setTaps] = useState(0);
  return (
    <View onLayout={onLayout}>
      <Tap
        haptic={focused ? 'none' : 'light'}
        scaleTo={0.92}
        onPress={() => {
          setTaps(taps + 1);
          onPress();
        }}
        accessibilityState={{ selected: focused }}
        accessibilityLabel={item.label}
        testID={`tab-${item.name}`}
        style={{ height: 58, alignItems: 'center', justifyContent: 'center', gap: 5 }}
      >
        <TabIcon item={item} focused={focused} bounce={taps} badge={badge} />
        <Text
          style={{ fontSize: 10, fontWeight: focused ? '600' : '500', color: focused ? colors.ink.primary : colors.ink.tertiary }}
          numberOfLines={1}
        >
          {item.label}
        </Text>
      </Tap>
    </View>
  );
}

/**
 * The tabs of a tablet, down its left edge. The pages a phone gathers under
 * Today each have their own place here.
 */
export function Rail({ state, navigation }: BottomTabBarProps) {
  const badge = useTodayCount();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { spots, measure } = useSpots<string>('y');
  const tab = state.routes[state.index].name;
  const today = state.routes.find((route) => route.name === 'today')!;
  const open = useOpenPage('today') ?? 'calendar';
  const page = PARENT[open] ?? open;
  const marker = useGlide(spots[tab === 'today' ? page : tab], 'y');

  const openPage = (name: (typeof PAGES)[number]['name']) => {
    // Coming back from another tab, the page is as it was left.
    if (tab !== 'today' && name === page && today.state) {
      navigation.navigate('today');
      return;
    }
    if (today.state?.index) navigation.dispatch({ ...StackActions.popToTop(), target: today.state.key });
    router.push(`/(tabs)/today/${name}`, { withAnchor: true });
  };

  return (
    <View
      className="border-r border-glass-hairline bg-surface-page dark:border-dark-glass-hairline dark:bg-dark-surface-page"
      style={{
        width: RAIL_WIDTH + insets.left,
        paddingLeft: insets.left,
        paddingTop: insets.top + 4,
        paddingBottom: insets.bottom + 8,
      }}
    >
      <ReAnimated.View
        style={[
          { position: 'absolute', left: insets.left + 7, width: RAIL_WIDTH - 14, top: 0, borderRadius: 18, backgroundColor: `${colors.ink.primary}0F` },
          marker,
        ]}
      />
      <RailTab item={CHAT} focused={tab === 'index'} onLayout={measure('index')} onPress={() => navigation.navigate('index')} />
      {PAGES.map((item) => (
        <RailTab
          key={item.name}
          item={item}
          focused={tab === 'today' && page === item.name}
          badge={item.name === 'calendar' ? badge : 0}
          onLayout={measure(item.name)}
          onPress={() => openPage(item.name)}
        />
      ))}
      <View className="flex-1" />
      <RailTab item={SETTINGS} focused={tab === 'settings'} onLayout={measure('settings')} onPress={() => navigation.navigate('settings')} />
    </View>
  );
}
