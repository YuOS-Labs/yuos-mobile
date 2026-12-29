import { useCallback } from 'react';
import { Alert, Text } from 'react-native';
import { Redirect, router, useFocusEffect, useSegments } from 'expo-router';
import { BarButton, Page } from '../../../components/layout/Page';
import { OtherBindings } from '../../../components/OtherBindings';
import { SignIn } from '../../../components/SignIn';
import { ListRow, RowGroup } from '../../../components/ui/quiet';
import { useWide } from '../../../hooks/useWide';
import { CLOUD_SERVER } from '../../../services/cloud';
import { useAuthStore } from '../../../stores/authStore';
import { useToastStore } from '../../../stores/toastStore';

export default function AccountScreen() {
  const { account, signOut, deleteAccount, refreshComputers } = useAuthStore();
  const wide = useWide();
  const inAuth = useSegments()[0] === '(auth)';
  const back = inAuth ? '/(auth)/computers' : '/(tabs)/settings';
  const refresh = useCallback(() => refreshComputers().catch(() => {
    useToastStore.getState().show('Could not update cloud bindings. Pull down to retry.', 'error');
  }), [refreshComputers]);
  useFocusEffect(useCallback(() => { if (account) void refresh(); }, [account, refresh]));
  if (!CLOUD_SERVER) return <Redirect href={back} />;
  if (!account) {
    return (
      <SignIn
        back={wide && !inAuth ? undefined : back}
        onSignedIn={() => router.replace(inAuth ? '/(auth)/computers' : '/(tabs)/settings/computers')}
      />
    );
  }

  const confirmSignOut = () => {
    Alert.alert('Sign out?', 'Your direct connections will stay on this phone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => signOut().catch(() => Alert.alert('Could not sign out', 'Please try again.')) },
    ]);
  };
  const confirmDelete = () => {
    Alert.alert('Delete account?', 'Your computers will be unlinked from this account. Direct connections will stay on this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => deleteAccount().catch((e) => Alert.alert('Delete account', e instanceof Error ? e.message : String(e))),
      },
    ]);
  };

  return (
    <Page
      title="Account"
      back={back}
      onRefresh={refresh}
      actions={wide && inAuth && <BarButton icon="close" label="Back to computers" onPress={() => router.replace(back)} />}
    >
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
      <OtherBindings />
      <RowGroup index={1} className="mt-5">
        <ListRow icon="logout" title="Sign out" right={null} onPress={confirmSignOut} />
        <ListRow icon="delete" title="Delete account" destructive right={null} onPress={confirmDelete} />
      </RowGroup>
    </Page>
  );
}
