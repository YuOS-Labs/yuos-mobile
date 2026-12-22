import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useAuthStore } from '../../stores/authStore';

/** Opens the waiting requests when an approval notification is tapped. */
export function ApprovalTaps() {
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    const data = response?.notification.request.content.data;
    if (typeof data?.kind !== 'string' || !data.kind.endsWith('.waiting')) return;
    Notifications.clearLastNotificationResponse();
    const { computer, selectComputer } = useAuthStore.getState();
    const device = data.device_id;
    if (typeof device === 'string' && device !== computer?.id) selectComputer(device).catch(() => {});
    router.push('/(tabs)/today/tasks');
  }, [response]);

  return null;
}
