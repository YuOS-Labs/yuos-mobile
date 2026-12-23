import { View } from 'react-native';
import { router } from 'expo-router';
import { StackActions } from '@react-navigation/native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TabItem } from './GlassTabBar';
import { useOpenPage } from './SplitView';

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

/**
 * The tabs of a tablet, down its left edge. The pages a phone gathers under
 * Today each have their own place here.
 */
export function Rail({ state, navigation, badge }: BottomTabBarProps & { badge: number }) {
  const insets = useSafeAreaInsets();
  const tab = state.routes[state.index].name;
  const today = state.routes.find((route) => route.name === 'today')!;
  const open = useOpenPage('today') ?? 'calendar';
  const page = PARENT[open] ?? open;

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
      <TabItem
        name="index"
        label="Chat"
        icon="chat_bubble"
        activeIcon="chat_bubble.fill"
        focused={tab === 'index'}
        onPress={() => navigation.navigate('index')}
      />
      {PAGES.map((item) => (
        <TabItem
          key={item.name}
          {...item}
          focused={tab === 'today' && page === item.name}
          badge={item.name === 'calendar' ? badge : 0}
          onPress={() => openPage(item.name)}
        />
      ))}
      <View className="flex-1" />
      <TabItem
        name="settings"
        label="Settings"
        icon="settings"
        activeIcon="settings.fill"
        focused={tab === 'settings'}
        onPress={() => navigation.navigate('settings')}
      />
    </View>
  );
}
