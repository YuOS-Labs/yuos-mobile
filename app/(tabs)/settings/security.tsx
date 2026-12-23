import { useEffect, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  Switch,
  Alert,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as LocalAuthentication from 'expo-local-authentication';
import { unlockMethod, useApprovalsStore } from '../../../stores/approvalsStore';
import { useSettingsStore } from '../../../stores/settingsStore';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { useBiometricLabel } from '../../../lib/biometricLabel';
import { LOCK_TIMEOUT_OPTIONS, labelForTimeoutMs } from '../../../lib/lockPolicy';
import { attemptBiometricAuth } from '../../../hooks/useBiometricLock';

export default function SecurityScreen() {
  const wide = useWide();
  const colors = useThemeColors();
  const label = useBiometricLabel();

  const biometricEnabled = useSettingsStore((s) => s.biometricEnabled);
  const setBiometricEnabled = useSettingsStore((s) => s.setBiometricEnabled);
  const lockTimeoutMs = useSettingsStore((s) => s.biometricLockTimeoutMs);
  const setLockTimeoutMs = useSettingsStore((s) => s.setBiometricLockTimeoutMs);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [showTimeoutPicker, setShowTimeoutPicker] = useState(false);

  const approver = useApprovalsStore((s) => s.phone);
  const { loadPhone, enroll, turnOff } = useApprovalsStore.getState();

  useEffect(() => { loadPhone().catch(() => {}); }, [loadPhone]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    (async () => {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      setBiometricAvailable(hasHardware && isEnrolled);
    })();
  }, []);

  const handleBiometricToggle = async (value: boolean) => {
    if (Platform.OS === 'web') return;

    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();

    if (!hasHardware || !isEnrolled) {
      Alert.alert(
        'Biometrics Unavailable',
        `Please set up ${label} in your device settings to enable App Lock.`,
      );
      return;
    }

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    if (value) {
      // Require a successful auth before enabling, so a passerby can't flip
      // it on while the device is unlocked and then read messages on next launch.
      const ok = await attemptBiometricAuth();
      if (!ok) return;
    }

    await setBiometricEnabled(value);
  };

  const handlePickTimeout = async (ms: number) => {
    Haptics.selectionAsync();
    await setLockTimeoutMs(ms);
    setShowTimeoutPicker(false);
  };

  const handleApprovalsToggle = (value: boolean) => {
    if (value) return enroll();
    Alert.alert('Stop approving from this phone?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Turn off',
        style: 'destructive',
        onPress: () => turnOff().catch((e) => Alert.alert('Turn off', e.message)),
      },
    ]);
  };

  const headerTitle = label === 'Biometric Lock' ? 'App Lock' : `${label} & Passcode`;

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      {/* Header */}
      <View className="flex-row items-center gap-3 px-4 py-3">
        {!wide && (
          <Pressable
            onPress={() => router.back()}
            className="h-10 w-10 items-center justify-center rounded-full active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Icon name="arrow_back" size={24} color={colors.ink.primary} />
          </Pressable>
        )}
        <Text className="text-title font-semibold text-ink-primary dark:text-dark-ink-primary">
          {headerTitle}
        </Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        {Platform.OS === 'web' ? (
          <Text className="px-5 mt-4 text-caption text-ink-muted dark:text-dark-ink-muted">
            Security settings are only available in the mobile app.
          </Text>
        ) : (
          <>
            <View className="mx-4 mt-4 rounded-xl border border-border-subtle dark:border-dark-border bg-surface-raised dark:bg-dark-surface-raised overflow-hidden p-4">
              <View className="flex-row items-center justify-between">
                <View className="flex-1 mr-3">
                  <Text className="text-body-medium text-ink-primary dark:text-dark-ink-primary">
                    {label}
                  </Text>
                  <Text className="text-caption text-ink-muted dark:text-dark-ink-muted mt-0.5">
                    Require {label} when returning to Yu.
                  </Text>
                </View>
                <Switch
                  value={biometricEnabled}
                  onValueChange={handleBiometricToggle}
                  disabled={!biometricAvailable && !biometricEnabled}
                  trackColor={{ false: colors.border.subtle, true: colors.primary[500] }}
                />
              </View>
            </View>

            {biometricEnabled && (
              <View className="mx-4 mt-4 rounded-xl border border-border-subtle dark:border-dark-border bg-surface-raised dark:bg-dark-surface-raised overflow-hidden">
                <Pressable
                  onPress={() => setShowTimeoutPicker((v) => !v)}
                  accessibilityRole="button"
                  accessibilityLabel="Choose lock-after timeout"
                  className="flex-row items-center justify-between p-4 active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
                >
                  <View className="flex-1 mr-3">
                    <Text className="text-body-medium text-ink-primary dark:text-dark-ink-primary">
                      Require Unlock
                    </Text>
                    <Text className="text-caption text-ink-muted dark:text-dark-ink-muted mt-0.5">
                      How long Yu can remain in the background before {label} is required again.
                    </Text>
                  </View>
                  <View className="flex-row items-center">
                    <Text className="text-body-medium text-ink-secondary dark:text-dark-ink-secondary mr-1">
                      {labelForTimeoutMs(lockTimeoutMs)}
                    </Text>
                    <Icon
                      name={showTimeoutPicker ? 'expand_less' : 'chevron_right'}
                      size={20}
                      color={colors.ink.muted}
                    />
                  </View>
                </Pressable>

                {showTimeoutPicker && (
                  <View className="border-t border-border-subtle dark:border-dark-border">
                    {LOCK_TIMEOUT_OPTIONS.map((opt) => {
                      const selected = opt.ms === lockTimeoutMs;
                      return (
                        <Pressable
                          key={opt.ms}
                          onPress={() => handlePickTimeout(opt.ms)}
                          accessibilityRole="button"
                          accessibilityLabel={opt.label}
                          accessibilityState={{ selected }}
                          className="flex-row items-center justify-between px-4 py-3 active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
                        >
                          <Text className="text-body-medium text-ink-primary dark:text-dark-ink-primary">
                            {opt.label}
                          </Text>
                          {selected && (
                            <Icon name="check" size={20} color={colors.primary[500]} />
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            )}

            <View className="mx-4 mt-4 flex-row items-center justify-between rounded-xl border border-border-subtle dark:border-dark-border bg-surface-raised dark:bg-dark-surface-raised p-4">
              <Text className="mr-3 flex-1 text-body-medium text-ink-primary dark:text-dark-ink-primary">
                Approve requests from this phone
              </Text>
              <Switch
                value={!!approver}
                onValueChange={handleApprovalsToggle}
                disabled={approver === undefined || (!approver && !unlockMethod())}
                trackColor={{ false: colors.border.subtle, true: colors.primary[500] }}
              />
            </View>

            <Text className="px-5 mt-4 text-caption text-ink-muted dark:text-dark-ink-muted">
              When locked, Yu hides all content until you authenticate. Your passcode is accepted as a fallback if {label} fails.
            </Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
