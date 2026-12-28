import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { relayErrorMessage } from '../../services/api';
import { RelayError } from '../../services/relay/transport';
import { useLockStore } from '../../stores/lockStore';
import { useAuthStore } from '../../stores/authStore';

async function selectTarget(device: unknown) {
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
  return useAuthStore.getState().computer?.id;
}

/** Opens the waiting requests when an approval notification is tapped. */
export function ApprovalTaps({ inAuth = false }: { inAuth?: boolean } = {}) {
  const status = useLockStore((s) => s.status);
  const hasSession = useAuthStore((s) => s.isAuthenticated || !!s.account);
  const computerId = useAuthStore((s) => s.computer?.id);
  const restoring = useAuthStore((s) => s.isLoading);
  const response = Notifications.useLastNotificationResponse();
  const [target, setTarget] = useState<string>();

  useEffect(() => {
    const data = response?.notification.request.content.data;
    if (typeof data?.kind !== 'string' || !data.kind.endsWith('.waiting')) return;
    // Expo keeps the latest tap until consumed. Drop it when the session ends.
    if (!hasSession) {
      if (!restoring) Notifications.clearLastNotificationResponse();
      return;
    }
    if (status !== 'unlocked' || useLockStore.getState().status !== 'unlocked') return;
    if (typeof data.device_id !== 'string' && !computerId) return;
    Notifications.clearLastNotificationResponse();
    const { account, isAuthenticated } = useAuthStore.getState();
    if (!account && !isAuthenticated) return;
    void selectTarget(data.device_id).then(setTarget);
  }, [response, status, hasSession, restoring, computerId]);

  // AuthGate replaces the computer list with tabs after selection. Wait for
  // that redirect so it cannot overwrite the notification's destination.
  useEffect(() => {
    if (!target) return;
    if (!hasSession || useAuthStore.getState().computer?.id !== target) {
      setTarget(undefined);
      return;
    }
    if (inAuth || status !== 'unlocked' || useLockStore.getState().status !== 'unlocked') return;
    setTarget(undefined);
    router.push('/(tabs)/today/tasks');
  }, [target, inAuth, status, hasSession, computerId]);

  return null;
}
