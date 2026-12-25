import { Alert, Text } from 'react-native';
import { router } from 'expo-router';
import { Page } from '../../../components/layout/Page';
import { SignIn } from '../../../components/SignIn';
import { ListRow, RowGroup } from '../../../components/ui/quiet';
import { useWide } from '../../../hooks/useWide';
import { useAuthStore } from '../../../stores/authStore';

export default function AccountScreen() {
  const { account, signOut, deleteAccount } = useAuthStore();
  const wide = useWide();
  if (!account) {
    return <SignIn back={wide ? undefined : '/(tabs)/settings'} onSignedIn={() => router.replace('/(tabs)/settings/computers')} />;
  }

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

  return (
    <Page title="Account" back="/(tabs)/settings">
      <RowGroup>
        <ListRow
          big
          strokeIcon={
            <Text className="text-[24px] font-bold text-ink-primary dark:text-dark-ink-primary">
              {account.email[0].toUpperCase()}
            </Text>
          }
          title={account.email}
        />
      </RowGroup>
      <RowGroup index={1} className="mt-5">
        <ListRow icon="logout" title="Sign out" right={null} onPress={confirmSignOut} />
        <ListRow icon="delete" title="Delete account" destructive right={null} onPress={confirmDelete} />
      </RowGroup>
    </Page>
  );
}
