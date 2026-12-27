import { useEffect } from 'react';
import { Alert } from 'react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { relayErrorMessage } from '../../services/api';
import { RelayError } from '../../services/relay/transport';
import { useAuthStore } from '../../stores/authStore';

async function openRequests(device: unknown) {
  const { computer, selectComputer } = useAuthStore.getState();
  if (typeof device === 'string' && device !== computer?.id) {
    try {
      await selectComputer(device);
    } catch (e) {
      const name = useAuthStore.getState().computers.find((c) => c.id === device)?.name ?? 'Computer';
      Alert.alert(name, e instanceof RelayError ? relayErrorMessage(e) : e instanceof Error ? e.message : String(e));
      return;
    }
    if (useAuthStore.getState().computer?.id !== device) return;
  }
  router.push('/(tabs)/today/tasks');
}

/** Opens the waiting requests when an approval notification is tapped. */
export function ApprovalTaps() {
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    const data = response?.notification.request.content.data;
    if (typeof data?.kind !== 'string' || !data.kind.endsWith('.waiting')) return;
    Notifications.clearLastNotificationResponse();
    void openRequests(data.device_id);
  }, [response]);

  return null;
}
