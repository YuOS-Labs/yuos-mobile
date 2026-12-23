import { View, Text, ScrollView, Pressable, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { useThemeColors } from '../../../hooks/useThemeColors';
import useTodayData from '../../../hooks/today/useTodayData';
import { TodaySkeleton, TodayLoadError, TodayBriefingCard } from '../../../components/today';
import { ScreenHeader } from '../../../components/ui/quiet';
import { useTabBarClearance } from '../../../components/layout/GlassTabBar';
import { openPage, useOpenPage } from '../../../components/layout/SplitView';
import { useWide } from '../../../hooks/useWide';
import CalendarScreen from './calendar';

const LINKS: { key: string; title: string; icon: IconName; color: string; href: string }[] = [
  { key: 'calendar', title: 'Calendar', icon: 'event', color: '#059669', href: '/(tabs)/today/calendar' },
  { key: 'todos', title: 'To-Do', icon: 'check_circle', color: '#3B82F6', href: '/(tabs)/today/todos' },
  { key: 'notes', title: 'Notes', icon: 'sticky_note_2', color: '#E3A900', href: '/(tabs)/today/notes' },
  { key: 'reminders', title: 'Reminders', icon: 'alarm', color: '#8B5CF6', href: '/(tabs)/today/reminders' },
  { key: 'tasks', title: 'Agent Tasks', icon: 'bolt', color: '#005CFE', href: '/(tabs)/today/tasks' },
];

/** Beside the list, the calendar is open until another page is chosen. */
export default function TodayScreen() {
  return useWide() ? <CalendarScreen /> : <TodayHome />;
}

export function TodayHome() {
  const colors = useThemeColors();
  const wide = useWide();
  const clearance = useTabBarClearance();
  const page = useOpenPage('today');
  const open = page === undefined || page === 'event-editor' ? 'calendar' : page;
  const { events, todos, reminders, isLoading, error, refresh, isRefreshing } = useTodayData();

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page" edges={['top', 'left', 'right']}>
      <ScreenHeader title="Today" />

      {isLoading ? (
        <TodaySkeleton />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingBottom: clearance }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} tintColor={colors.primary[500]} />}
        >
          {error ? (
            <TodayLoadError subject="your calendar" onRetry={refresh} retrying={isRefreshing} />
          ) : (
            <TodayBriefingCard events={events} todos={todos} reminders={reminders} />
          )}

          <View className="mx-gutter mt-4">
            {LINKS.map((link) => (
              <Pressable
                key={link.key}
                onPress={() => openPage(link.href as any)}
                accessibilityRole="button"
                accessibilityLabel={link.title}
                accessibilityState={wide ? { selected: link.key === open } : undefined}
                className={
                  wide
                    ? `-mx-3 flex-row items-center rounded-xl px-3 py-3 active:opacity-70 ${link.key === open ? 'bg-surface-sunken dark:bg-dark-surface-sunken' : ''}`
                    : 'flex-row items-center border-b border-border-subtle py-3 active:opacity-70 dark:border-dark-border-subtle'
                }
              >
                <View className="mr-3 h-8 w-8 items-center justify-center rounded-lg" style={{ backgroundColor: link.color + '18' }}>
                  <Icon name={link.icon} size={16} color={link.color} />
                </View>
                <Text className="flex-1 text-body-medium text-ink-primary dark:text-dark-ink-primary">{link.title}</Text>
                {!wide && <Icon name="chevron_right" size={18} color={colors.ink.muted} />}
              </Pressable>
            ))}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
