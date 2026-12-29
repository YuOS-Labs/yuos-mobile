import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { relayErrorMessage } from '../../services/api';
import { getComputers } from '../../services/cloud';
import { RelayError } from '../../services/relay/transport';
import { useLockStore } from '../../stores/lockStore';
import { useAuthStore } from '../../stores/authStore';

/** Makes the notification's computer current. Never falls back to the one in use. */
async function selectTarget(device: unknown) {
  if (typeof device !== 'string' || !device.trim()) return;
  const { computer, computers, selectComputer } = useAuthStore.getState();
  if (!computers.some((c) => c.id === device)) {
    Alert.alert('Computer', relayErrorMessage(new RelayError('phone_authorization_required')));
    return;
  }
  if (device !== computer?.id) {
    try {
      await selectComputer(device);
    } catch (e) {
      const name = useAuthStore.getState().computers.find((c) => c.id === device)?.name ?? 'Computer';
      Alert.alert(name, e instanceof RelayError ? relayErrorMessage(e) : e instanceof Error ? e.message : String(e));
      return;
    }
    if (useAuthStore.getState().computer?.id !== device) return;
  }
  return device;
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
    Notifications.clearLastNotificationResponse();
    const { account, isAuthenticated } = useAuthStore.getState();
    if (!account && !isAuthenticated) return;
    void selectTarget(data.device_id).then(setTarget);
  }, [response, status, hasSession, restoring]);

  // AuthGate replaces the computer list with tabs after selection. Wait for
  // that redirect so it cannot overwrite the notification's destination.
  useEffect(() => {
    if (!target) return;
    if (!hasSession || useAuthStore.getState().computer?.id !== target) {
      setTarget(undefined);
      return;
    }
    if (inAuth || status !== 'unlocked' || useLockStore.getState().status !== 'unlocked') return;
    // The computer may have been removed since the tap. The stored list changes first;
    // the store follows only after the rest of the computer's data is cleared.
    let stale = false;
    void getComputers().catch(() => []).then((computers) => {
      // A lock runs this effect again after the unlock.
      if (stale || useLockStore.getState().status !== 'unlocked') return;
      setTarget(undefined);
      if (useAuthStore.getState().computer?.id !== target || !computers.some((c) => c.id === target)) return;
      router.push('/(tabs)/today/tasks');
    });
    return () => { stale = true; };
  }, [target, inAuth, status, hasSession, computerId]);

  return null;
}
