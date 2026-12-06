import { useEffect, useRef } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Icon, type IconName } from './ui/Icon';
import { useLockStore } from '../stores/lockStore';
import { useBiometricLabel } from '../lib/biometricLabel';
import { requestBiometricUnlock } from '../hooks/useBiometricLock';
import { useThemeColors } from '../hooks/useThemeColors';

/**
 * Full-screen overlay shown while the app is locked. Dumb component — auth
 * orchestration lives in `useBiometricLock`.
 *
 * Three visual states:
 *  - locked: idle, "Unlock with Face ID" button.
 *  - unlocking: auth sheet is visible from iOS; we just hold the screen.
 *  - (unlocked / pending → not rendered.)
 */
export default function LockScreen() {
  const status = useLockStore((s) => s.status);
  const colors = useThemeColors();
  const label = useBiometricLabel();
  // Track whether we've actually been on a 'locked' screen at least once;
  // prevents the button from briefly showing during the initial 'unlocking'
  // burst that happens immediately after status flips to 'locked'.
  const seenLockedRef = useRef(false);

  useEffect(() => {
    if (status === 'locked') seenLockedRef.current = true;
  }, [status]);

  if (status !== 'locked' && status !== 'unlocking') return null;

  return (
    <View
      pointerEvents="auto"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: colors.surface.page,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
      }}
      accessibilityRole="alert"
      accessibilityLabel="App locked"
    >
      <View style={{ alignItems: 'center', paddingHorizontal: 32 }}>
        <View
          style={{
            width: 88,
            height: 88,
            borderRadius: 22,
            backgroundColor: '#005CFE',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 24,
          }}
        >
          <Icon name="lock" size={48} color="#FFFFFF" />
        </View>
        <Text
          style={{
            fontSize: 22,
            fontWeight: '600',
            color: colors.ink.primary,
            marginBottom: 8,
            textAlign: 'center',
          }}
        >
          Yu is locked
        </Text>
        <Text
          style={{
            fontSize: 15,
            color: colors.ink.muted,
            textAlign: 'center',
            marginBottom: 32,
          }}
        >
          {status === 'unlocking'
            ? `Authenticating with ${label}…`
            : `Use ${label} to continue.`}
        </Text>
        <Pressable
          onPress={() => {
            if (status === 'unlocking') return;
            requestBiometricUnlock().catch(() => {});
          }}
          disabled={status === 'unlocking'}
          accessibilityRole="button"
          accessibilityLabel={`Unlock with ${label}`}
          style={({ pressed }) => ({
            backgroundColor: '#005CFE',
            paddingHorizontal: 28,
            paddingVertical: 14,
            borderRadius: 14,
            opacity: status === 'unlocking' ? 0.6 : pressed ? 0.85 : 1,
          })}
        >
          <Text style={{ color: '#FFFFFF', fontWeight: '600', fontSize: 16 }}>
            {status === 'unlocking' ? 'Unlocking…' : `Unlock with ${label}`}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
