import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { relayErrorMessage } from '../../services/api';
import { getComputers, type CloudComputer } from '../../services/cloud';
import { RelayError } from '../../services/relay/transport';
import { useLockStore } from '../../stores/lockStore';
import { useAuthStore } from '../../stores/authStore';

type Target = { id: string; deviceId: string };

function sender(computers: CloudComputer[], deviceId: string) {
  return computers.find(({ cloud }) => cloud?.device_id === deviceId && cloud.authorized && !cloud.keyChanged);
}

/** The computer bound under this cloud device id, whether or not it may be used. */
function boundId(computers: CloudComputer[], deviceId: string) {
  return computers.find(({ cloud }) => cloud?.device_id === deviceId)?.id;
}

function alertNotAuthorized() {
  Alert.alert('Computer', 'This phone is not authorized on this computer yet.');
}

/** Only this phone's current cloud claim can identify the destination. */
async function selectTarget(deviceId: unknown, current: () => boolean): Promise<Target | undefined> {
  if (typeof deviceId !== 'string' || !deviceId.trim()) return;
  const { account, computers, selectComputer } = useAuthStore.getState();
  const match = sender(computers, deviceId);
  if (!account) return;
  const bound = boundId(computers, deviceId);
  const saved = await getComputers().catch(() => undefined);
  const auth = useAuthStore.getState();
  if (!saved || !current() || auth.account !== account || useLockStore.getState().status !== 'unlocked') return;
  // A tap on a binding that has since been removed or replaced says nothing about its successor.
  if (boundId(auth.computers, deviceId) !== bound || boundId(saved, deviceId) !== bound) return;
  if (!sender(saved, deviceId)) {
    // Say why, in the app's own words: nothing from the notification is shown.
    const changed = saved.find(({ cloud }) => cloud?.device_id === deviceId && cloud.keyChanged);
    if (changed) Alert.alert(changed.name, relayErrorMessage(new RelayError('computer_key_changed')));
    // A claim that was usable at the tap and has since been removed or replaced ends the tap quietly.
    else if (!match) alertNotAuthorized();
    return;
  }
  if (!match || sender(saved, deviceId)?.id !== match.id || sender(auth.computers, deviceId)?.id !== match.id) return;
  if (auth.computer?.id !== match.id) {
    try {
      await selectComputer(match.id, deviceId);
    } catch (e) {
      if (current() && useLockStore.getState().status === 'unlocked' && useAuthStore.getState().account === account) {
        if (e instanceof RelayError && e.code === 'phone_authorization_required') alertNotAuthorized();
        else Alert.alert(match.name, e instanceof RelayError ? relayErrorMessage(e) : 'Could not open this computer.');
      }
      return;
    }
  }
  if (useAuthStore.getState().account !== account) return;
  return { id: match.id, deviceId };
}

/** Opens the waiting requests when an approval notification is tapped. */
export function ApprovalTaps({ inAuth = false }: { inAuth?: boolean } = {}) {
  const status = useLockStore((s) => s.status);
  const account = useAuthStore((s) => s.account);
  const computerId = useAuthStore((s) => s.computer?.id);
  const restoring = useAuthStore((s) => s.isLoading);
  const response = Notifications.useLastNotificationResponse();
  const [target, setTarget] = useState<Target>();
  const latest = useRef(0);

  useEffect(() => {
    const data = response?.notification.request.content.data;
    if (typeof data?.kind !== 'string' || !data.kind.endsWith('.waiting')) return;
    // Expo keeps the latest tap until consumed. Drop it when the session ends.
    if (!account) {
      if (!restoring) Notifications.clearLastNotificationResponse();
      return;
    }
    if (status !== 'unlocked' || useLockStore.getState().status !== 'unlocked') return;
    Notifications.clearLastNotificationResponse();
    const tap = ++latest.current;
    setTarget(undefined);
    const current = () => latest.current === tap;
    void selectTarget(data.device_id, current).then((next) => {
      if (current()) setTarget(next);
    });
  }, [response, status, account, restoring]);

  // AuthGate replaces the computer list with tabs after selection. Wait for
  // that redirect so it cannot overwrite the notification's destination.
  useEffect(() => {
    if (!target) return;
    if (!account || useAuthStore.getState().computer?.id !== target.id) {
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
      const auth = useAuthStore.getState();
      if (auth.account !== account || auth.computer?.id !== target.id
          || sender(computers, target.deviceId)?.id !== target.id
          || sender(auth.computers, target.deviceId)?.id !== target.id) return;
      router.push('/(tabs)/today/tasks');
    });
    return () => { stale = true; };
  }, [target, inAuth, status, account, computerId]);

  return null;
}
