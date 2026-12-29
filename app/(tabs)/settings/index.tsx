import { Text } from 'react-native';
import Constants from 'expo-constants';
import { Page } from '../../../components/layout/Page';
import { openPage, useOpenPage } from '../../../components/layout/SplitView';
import { ComputerMark } from '../../../components/ui/ComputerMark';
import { Segmented } from '../../../components/ui/motion';
import { ListRow, RowGroup } from '../../../components/ui/quiet';
import { useWide } from '../../../hooks/useWide';
import { securityTitle, useBiometricLabel } from '../../../lib/biometricLabel';
import { useAuthStore } from '../../../stores/authStore';
import { CLOUD_SERVER } from '../../../services/cloud';
import { useSettingsStore } from '../../../stores/settingsStore';
import NotificationsScreen from './notifications';

const THEMES = [
  { key: 'light', label: 'Light', icon: 'light_mode' },
  { key: 'dark', label: 'Dark', icon: 'dark_mode' },
  { key: 'system', label: 'Same as this phone', icon: 'smartphone' },
] as const;

/** Beside the list, its first page is open until another is chosen. */
export default function SettingsScreen() {
  return useWide() ? <NotificationsScreen /> : <SettingsHome />;
}

export function SettingsHome() {
  const wide = useWide();
  const open = useOpenPage('settings') ?? 'notifications';
  /** What a row that opens `page` needs. */
  const link = (page: 'notifications' | 'security' | 'permissions' | 'privacy' | 'help' | 'computers' | 'account') => ({
    onPress: () => openPage(`/(tabs)/settings/${page}`),
    selected: wide ? page === open : undefined,
  });
  const { computer, account } = useAuthStore();
  const { colorScheme, setColorScheme } = useSettingsStore();
  const biometrics = useBiometricLabel();

  return (
    <Page title="Settings">
      {computer && (
        <RowGroup>
          <ListRow
            big
            strokeIcon={<ComputerMark size={34} />}
            title={computer.hostname || computer.baseUrl}
            subtitle="Manage computers"
            {...link('computers')}
          />
        </RowGroup>
      )}
      <RowGroup index={1} className="mt-5">
        <ListRow icon="notifications" title="Notifications" {...link('notifications')} />
        <ListRow
          icon="palette"
          title="Appearance"
          right={<Segmented options={THEMES} value={colorScheme} onChange={setColorScheme} />}
        />
      </RowGroup>
      <RowGroup index={3} className="mt-7">
        <ListRow icon="lock" title={securityTitle(biometrics)} {...link('security')} />
        <ListRow icon="verified_user" title="Permissions" {...link('permissions')} />
        <ListRow icon="shield" title="Privacy & Data" {...link('privacy')} />
      </RowGroup>
      <RowGroup index={6} className="mt-7">
        <ListRow icon="help" title="Help & Support" {...link('help')} />
        {!!CLOUD_SERVER && <ListRow icon="person" title={account?.email ?? 'Sign in to Yu'} {...link('account')} />}
      </RowGroup>
      <Text className="mt-9 text-center text-caption text-ink-muted dark:text-dark-ink-muted">
        Yu v{Constants.expoConfig?.version}
      </Text>
    </Page>
  );
}
