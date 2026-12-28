import { useEffect } from 'react';
import { Alert, Switch, Text, View } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { MenuView } from '@react-native-menu/menu';
import { Page } from '../../../components/layout/Page';
import { Icon } from '../../../components/ui/Icon';
import { Collapse } from '../../../components/ui/motion';
import { Hairline, ListRow, RowGroup } from '../../../components/ui/quiet';
import { attemptBiometricAuth } from '../../../hooks/useBiometricLock';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { securityTitle, useBiometricLabel } from '../../../lib/biometricLabel';
import { LOCK_TIMEOUT_OPTIONS, labelForTimeoutMs } from '../../../lib/lockPolicy';
import { unlockMethod, useApprovalsStore } from '../../../stores/approvalsStore';
import { useSettingsStore } from '../../../stores/settingsStore';

export default function SecurityScreen() {
  const colors = useThemeColors();
  const label = useBiometricLabel();
  const { biometricEnabled, setBiometricEnabled, biometricLockTimeoutMs, setBiometricLockTimeoutMs } = useSettingsStore();
  const approver = useApprovalsStore((s) => s.phone);
  const { loadPhone, enroll, turnOff } = useApprovalsStore.getState();

  useEffect(() => { loadPhone().catch(() => {}); }, [loadPhone]);

  const reportFailure = () => Alert.alert('App Lock', 'Could not save your settings. Please try again.');

  const setLock = async (on: boolean) => {
    if (on) {
      if ((await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) {
        return Alert.alert('Screen Lock Unavailable', 'Please set up a passcode in your device settings to enable App Lock.');
      }
      // A passer-by must not be able to switch it on.
      if (!(await attemptBiometricAuth())) return;
    }
    await setBiometricEnabled(on);
  };

  const setApprover = (on: boolean) => {
    if (on) return enroll();
    Alert.alert('Stop approving from this phone?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Turn off',
        style: 'destructive',
        onPress: () => turnOff().catch((e) => Alert.alert('Turn off', e.message)),
      },
    ]);
  };

  const track = { false: colors.border.subtle, true: colors.primary[500] };
  return (
    <Page title={securityTitle(label)} back="/(tabs)/settings">
      <RowGroup>
        <View>
          <ListRow
            icon="lock"
            title="Lock Yu"
            right={
              <Switch value={biometricEnabled} onValueChange={(on) => setLock(on).catch(reportFailure)} trackColor={track} accessibilityLabel="Lock Yu" />
            }
          />
          <Collapse open={biometricEnabled}>
            <Hairline />
            <MenuView
              actions={LOCK_TIMEOUT_OPTIONS.map(({ ms, label: title }) => ({
                id: String(ms),
                title,
                state: ms === biometricLockTimeoutMs ? 'on' : 'off',
              }))}
              onPressAction={({ nativeEvent }) => setBiometricLockTimeoutMs(Number(nativeEvent.event)).catch(reportFailure)}
            >
              <ListRow
                title="Require unlock"
                right={
                  <View className="flex-row items-center gap-1">
                    <Text className="text-row text-ink-tertiary dark:text-dark-ink-tertiary">
                      {labelForTimeoutMs(biometricLockTimeoutMs)}
                    </Text>
                    <Icon name="expand_more" size={18} color={colors.ink.muted} />
                  </View>
                }
              />
            </MenuView>
          </Collapse>
        </View>
        <ListRow
          icon="approval"
          title="Approve from this phone"
          right={
            <Switch
              value={!!approver}
              onValueChange={setApprover}
              disabled={approver === undefined || (!approver && !unlockMethod())}
              trackColor={track}
              accessibilityLabel="Approve from this phone"
            />
          }
        />
      </RowGroup>
    </Page>
  );
}
