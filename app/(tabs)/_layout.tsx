import { useEffect } from 'react';
import { Animated, Easing, Platform, View, useWindowDimensions } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { Tabs } from 'expo-router';
import { useItems } from '../../components/calendar/look';
import { DURATION } from '../../constants/motion';
import { today } from '../../lib/calendar/dates';
import { useCalendarStore } from '../../stores/calendarStore';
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
  const { width } = useWindowDimensions();
  const still = useReducedMotion() || wide;
  const computerId = useAuthStore((s) => s.computer?.id);
  const todayBadgeCount = useItems().filter(({ event, first, last }) => event && first <= today() && last >= today()).length;

  // Prefetch Today data shortly after launch or a computer switch so the chat history request goes first.
  useEffect(() => {
    const timer = setTimeout(() => { useCalendarStore.getState().refresh().catch(() => {}); }, 150);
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
          // A page slides in from the side its button is on. It must not fade: that would take the glass off it.
          // The delay starts the slide a tick later, once the page coming in is there to be seen.
          transitionSpec: still ? undefined : { animation: 'timing', config: { delay: 1, duration: DURATION.slow, easing: Easing.bezier(0.22, 1, 0.36, 1) } },
          sceneStyleInterpolator: ({ current }) => ({
            sceneStyle: { transform: [{ translateX: Animated.multiply(current.progress, width) }] },
          }),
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
