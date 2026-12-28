import { useRef } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import ReAnimated, { withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DURATION, EASING } from '../constants/motion';
import { requestBiometricUnlock } from '../hooks/useBiometricLock';
import { useThemeColors } from '../hooks/useThemeColors';
import * as Notifications from 'expo-notifications';
import { useAuthStore } from '../stores/authStore';
import { useSettingsStore } from '../stores/settingsStore';
import { removePairing } from '../services/tokenStorage';
import { setPairing } from '../services/api';
import { useLockStore } from '../stores/lockStore';
import { Button } from './ui/button';
import { YuMark } from './ui/YuMark';

/** Gives way to the app behind it as if one walked through. */
const open = () => {
  'worklet';
  const timing = { duration: DURATION.slow, easing: EASING.standard };
  return {
    initialValues: { opacity: 1, transform: [{ scale: 1 }] },
    animations: { opacity: withTiming(0, timing), transform: [{ scale: withTiming(1.12, timing) }] },
  };
};

/** Covers the app while it is locked. `useBiometricLock` does the asking. */
export default function LockScreen() {
  const status = useLockStore((s) => s.status);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const signOutState = useLockStore((s) => s.signOutState);
  const readFailed = useSettingsStore((s) => s.lockRead === 'failed');
  const disconnectingLan = useRef(false);
  if (status !== 'locked' && status !== 'unlocking') return null;

  const signOut = async () => {
    const lock = useLockStore.getState();
    if (lock.status !== 'locked' || lock.signOutState === 'busy') return;
    useLockStore.setState({ signOutState: 'busy' });
    try {
      Notifications.clearLastNotificationResponse();
      const auth = useAuthStore.getState();
      if (auth.computer?.kind === 'lan') {
        disconnectingLan.current = true;
        await auth.disconnect();
        disconnectingLan.current = false;
      } else if (disconnectingLan.current) {
        // disconnect() clears the current computer before its storage writes.
        // On retry it can no longer tell that it was disconnecting LAN.
        await auth.disconnect();
        await removePairing();
        setPairing(null);
        useAuthStore.setState({ lanAddress: null });
        disconnectingLan.current = false;
      }
      if (auth.account || auth.computer?.kind === 'cloud') await auth.signOut();
      const remaining = useAuthStore.getState();
      if (remaining.account || remaining.isAuthenticated) throw new Error('Session still active');
      Notifications.clearLastNotificationResponse();
      lock.reset();
    } catch {
      useLockStore.setState({ signOutState: 'failed' });
      Alert.alert('Could not sign out', 'Tap Sign out to try again.');
    }
  };

  const confirmSignOut = () => Alert.alert('Sign out of Yu?', 'This will disconnect the current computer and keep your App Lock settings.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: signOut },
  ]);

  const unlocking = status === 'unlocking';
  return (
    <ReAnimated.View
      exiting={open}
      style={[StyleSheet.absoluteFill, { zIndex: 9999, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface.page }]}
      accessibilityRole="alert"
      accessibilityLabel="App locked"
    >
      <YuMark size={72} thinking={unlocking} />
      <View style={{ position: 'absolute', bottom: insets.bottom + 20, width: '100%', maxWidth: 400, paddingHorizontal: 26 }}>
        {readFailed && (
          <Text style={{ color: colors.ink.primary, textAlign: 'center', marginBottom: 16 }}>
            Could not read App Lock settings. Tap Unlock to try again.
          </Text>
        )}
        <Button className="h-[52px]" loading={unlocking} disabled={signOutState !== 'idle'} onPress={requestBiometricUnlock}>
          Unlock
        </Button>
        <Button variant="ghost" loading={signOutState === 'busy'} disabled={unlocking} onPress={confirmSignOut}>
          Sign out
        </Button>
      </View>
    </ReAnimated.View>
  );
}
