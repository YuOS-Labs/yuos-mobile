import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { Tabs } from 'expo-router';
import { useCalendarStore } from '../../stores/calendarStore';
import { refreshTodayData } from '../../hooks/today/useTodayData';
import { ToastContainer } from '../../components/ui/Toast';
import { GlassTabBar } from '../../components/layout/GlassTabBar';
import { Rail } from '../../components/layout/Rail';
import { EnrollmentSheet } from '../../components/approvals/EnrollmentSheet';
import { ApprovalTaps } from '../../components/notifications/ApprovalTaps';
import { useApprovalsStore } from '../../stores/approvalsStore';
import { useAuthStore } from '../../stores/authStore';
import { useWide } from '../../hooks/useWide';

export default function AppLayout() {
  const wide = useWide();
  const events = useCalendarStore((s) => s.events);
  const todayStr = new Date().toDateString();
  const computerId = useAuthStore((s) => s.computer?.id);
  const todayBadgeCount = events.filter((e) => new Date(e.start_at).toDateString() === todayStr).length;

  // Prefetch Today data shortly after launch or a computer switch so the chat history request goes first.
  useEffect(() => {
    const timer = setTimeout(() => { refreshTodayData(); }, 150);
    return () => clearTimeout(timer);
  }, [computerId]);

  useEffect(() => { useApprovalsStore.getState().reset(); }, [computerId]);

  return (
    <View style={{ flex: 1 }}>
      <ToastContainer />
      <EnrollmentSheet />
      {Platform.OS !== 'web' && <ApprovalTaps />}
      <Tabs
        screenOptions={{
          headerShown: false,
          lazy: true,
          animation: 'shift',
          tabBarPosition: wide ? 'left' : 'bottom',
          tabBarStyle: { position: 'absolute', borderTopWidth: 0 },
        }}
        tabBar={(props) => (wide ? <Rail {...props} badge={todayBadgeCount} /> : <GlassTabBar {...props} badge={todayBadgeCount} />)}
      >
        <Tabs.Screen name="index" options={{ title: 'Chat' }} />
        <Tabs.Screen name="today" options={{ title: 'Today' }} />
        <Tabs.Screen name="settings" options={{ title: 'Me' }} />
      </Tabs>
    </View>
  );
}
