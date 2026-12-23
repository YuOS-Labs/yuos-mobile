import {
  View,
  Text,
  ScrollView,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useAuthStore } from '../../../stores/authStore';
import { SettingsIdentityHeader } from '../../../components/settings/SettingsIdentityHeader';
import {
  ScreenHeader,
  SectionLabel,
  ListRow,
  RowGroup,
} from '../../../components/ui/quiet';
import { useTabBarClearance } from '../../../components/layout/GlassTabBar';
import { openPage, useOpenPage } from '../../../components/layout/SplitView';
import { getSettingsIdentityPresentation } from '../../../lib/settingsIdentityPresentation';
import { useBiometricLabel } from '../../../lib/biometricLabel';
import { useWide } from '../../../hooks/useWide';
import NotificationsScreen from './notifications';

/** Beside the list, its first page is open until another is chosen. */
export default function MeScreen() {
  return useWide() ? <NotificationsScreen /> : <SettingsHome />;
}

export function SettingsHome() {
  const wide = useWide();
  const clearance = useTabBarClearance();
  const open = useOpenPage('settings') ?? 'notifications';
  /** What a row that opens `page` needs. */
  const link = (page: 'notifications' | 'appearance' | 'permissions' | 'privacy' | 'security' | 'help' | 'computers' | 'account') => ({
    onPress: () => openPage(`/(tabs)/settings/${page}`),
    selected: wide ? page === open : undefined,
  });
  const { computer, account, disconnect, signOut, deleteAccount } = useAuthStore();
  const biometricLabel = useBiometricLabel();

  const handleDisconnect = () => {
    Alert.alert('Disconnect', 'Disconnect this phone from your computer?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: disconnect },
    ]);
  };

  const confirmSignOut = () => {
    Alert.alert('Sign out?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: signOut },
    ]);
  };

  const confirmDelete = () => {
    Alert.alert('Delete account?', 'Your computers will be unlinked from this account.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => deleteAccount().catch((e) => Alert.alert('Delete account', e instanceof Error ? e.message : String(e))),
      },
    ]);
  };

  const appVersion = Constants.expoConfig?.version || '1.0.0';

  const identity = getSettingsIdentityPresentation(computer);

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <ScreenHeader title="Me" />

      <ScrollView
        contentContainerStyle={{ paddingBottom: clearance }}
        showsVerticalScrollIndicator={false}
      >
        {/* ─── Computer ─── */}
        <View className="border-b border-glass-hairline dark:border-dark-glass-hairline">
          <View className="px-gutter pb-5 pt-1">
            <SettingsIdentityHeader
              displayName={identity.displayName}
              statusLabel={identity.statusLabel}
              connected={!!computer}
            />

          </View>
        </View>

        {/* ─── PREFERENCES ─── */}
        <SectionLabel>Preferences</SectionLabel>
        <RowGroup>
          <ListRow
            icon="notifications"
            title="Notifications"
            {...link('notifications')}
          />
          <ListRow
            icon="palette"
            title="Appearance"
            {...link('appearance')}
          />
          <ListRow
            icon="verified_user"
            title="Permissions"
            {...link('permissions')}
          />
        </RowGroup>

        {/* ─── PRIVACY ─── */}
        <SectionLabel>Privacy</SectionLabel>
        <RowGroup>
          <ListRow
            icon="shield"
            title="Privacy & Data"
            {...link('privacy')}
          />
        </RowGroup>

        {/* ─── SECURITY ─── */}
        <SectionLabel>Security</SectionLabel>
        <RowGroup>
          <ListRow
            icon="lock"
            title={biometricLabel === 'Biometric Lock' ? 'App Lock' : biometricLabel}
            {...link('security')}
          />
        </RowGroup>

        {/* ─── SUPPORT ─── */}
        <SectionLabel>Support</SectionLabel>
        <RowGroup>
          <ListRow
            icon="help"
            title="Help & Support"
            {...link('help')}
          />
        </RowGroup>

        <SectionLabel>Computer</SectionLabel>
        <RowGroup>
          {account ? (
            <ListRow
              icon="computer"
              title="Computers"
              subtitle={computer?.hostname}
              {...link('computers')}
            />
          ) : null}
          {computer?.kind === 'lan' ? (
            <ListRow icon="link_off" title="Disconnect" destructive onPress={handleDisconnect} />
          ) : null}
        </RowGroup>

        <SectionLabel>Account</SectionLabel>
        <RowGroup>
          {account ? (
            <>
              <ListRow icon="person" title={account.email} />
              <ListRow icon="logout" title="Sign out" onPress={confirmSignOut} />
              <ListRow icon="delete" title="Delete account" destructive onPress={confirmDelete} />
            </>
          ) : (
            <ListRow icon="person" title="Sign in to Yu" {...link('account')} />
          )}
        </RowGroup>

        {/* Version footer */}
        <Text className="mb-4 mt-8 text-center text-caption text-ink-muted dark:text-dark-ink-muted">
          Yu v{appVersion}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}



