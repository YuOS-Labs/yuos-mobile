import { useCallback, useState } from 'react';
import { Alert, BackHandler, Text } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { CLOUD_SERVER, type CloudComputer } from '../services/cloud';
import { useAuthStore } from '../stores/authStore';
import { BarButton, Page, Section } from './layout/Page';
import { OtherBindings } from './OtherBindings';
import { ConnectComputer } from './pairing/ConnectComputer';
import { ListRow, RowGroup } from './ui/quiet';

type Props = {
  computer: CloudComputer;
  onBack: () => void;
  onPair: () => void;
  onRefresh: () => Promise<void>;
};

export function ComputerDetails({ computer, onBack, onPair, onRefresh }: Props) {
  const { direct, cloud, name, id, pcPublicKey } = computer;
  const account = useAuthStore((s) => s.account);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);

  useFocusEffect(useCallback(() => {
    if (editing) return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => handler.remove();
  }, [editing, onBack]));

  const confirmRemoval = (via: 'direct' | 'cloud') => {
    const local = via === 'direct';
    const title = local ? 'Forget direct connection?' : `Remove cloud binding …${cloud?.device_id.slice(-6)}?`;
    const message = local
      ? `This forgets the local and HTTPS addresses for ${name} on this phone. To revoke access, also remove this phone’s direct authorization on the computer.${cloud ? ' Cloud access stays linked.' : ''}`
      : `This unlinks ${name} from the account and stops its cloud notifications.${direct ? ' Your direct connection stays saved.' : ''}`;
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: local ? 'Forget' : 'Remove', style: 'destructive', onPress: async () => {
          const auth = useAuthStore.getState();
          const current = auth.computers.find((c) => c.id === id);
          if (!current || (local ? !current.direct
            : !cloud || auth.account !== account || current.cloud?.device_id !== cloud.device_id)) return;
          setRemoving(true);
          try {
            if (local) await auth.removeDirectComputer(id);
            else await auth.removeComputer(id);
            if (!useAuthStore.getState().computers.some((c) => c.id === id)) onBack();
          } catch {
            Alert.alert(local ? 'Could not forget connection' : 'Could not remove cloud binding',
              local ? 'Please try again.' : 'Check your cloud connection and try again. Your direct connection is unchanged.');
          } finally {
            setRemoving(false);
          }
        },
      },
    ]);
  };

  if (editing && direct) {
    return (
      <ConnectComputer
        existing={{ name, pcPublicKey }}
        onCancel={() => setEditing(false)}
        onComplete={() => setEditing(false)}
      />
    );
  }
  const cloudStatus = cloud?.keyChanged ? 'Key changed. Scan a new code.'
    : cloud && !cloud.authorized ? (cloud.bindSecret ? 'Authorization pending' : 'Scan a new code to authorize this phone.')
    : cloud?.online ? 'Online' : 'Offline';

  return (
    <Page
      title={name}
      actions={<BarButton icon="close" label="Back to computers" onPress={onBack} />}
      onRefresh={onRefresh}
    >
      <Section title="Direct connection">
        {direct && (
          <Text selectable className="px-gutter py-2 text-[15px] leading-[22px] text-ink-secondary dark:text-dark-ink-secondary">
            {[...direct.addresses, direct.server].filter(Boolean).join('\n')}
          </Text>
        )}
        <RowGroup>
          {direct && (
            <ListRow icon="edit" title="Change or add address" onPress={removing ? undefined : () => setEditing(true)} />
          )}
          <ListRow icon="qr_code_scanner" title={direct ? 'Pair again' : 'Add direct connection'} onPress={removing ? undefined : onPair} />
          {direct && (
            <ListRow icon="link_off" title="Forget direct connection" destructive right={null} onPress={removing ? undefined : () => confirmRemoval('direct')} />
          )}
        </RowGroup>
      </Section>
      {!!CLOUD_SERVER && (
        <Section title="Cloud connection">
          {account ? (
            <RowGroup>
              {cloud && <ListRow icon="cloud" title={`Binding …${cloud.device_id.slice(-6)}`} subtitle={cloudStatus} />}
              <ListRow icon="qr_code_scanner" title={cloud ? 'Scan a new cloud code' : 'Add cloud connection'} onPress={removing ? undefined : onPair} />
              {cloud && (
                <ListRow icon="link_off" title="Remove cloud binding" destructive right={null} onPress={removing ? undefined : () => confirmRemoval('cloud')} />
              )}
            </RowGroup>
          ) : (
            <Text className="px-gutter py-2 text-[15px] text-ink-tertiary dark:text-dark-ink-tertiary">
              Sign in to Yu to add cloud access and receive push notifications.
            </Text>
          )}
        </Section>
      )}
      <OtherBindings pcPublicKey={pcPublicKey} />
    </Page>
  );
}
