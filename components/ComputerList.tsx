import { useCallback, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import { useFocusEffect, type Href } from 'expo-router';
import { ComputerDetails } from './ComputerDetails';
import { BarButton, Page } from './layout/Page';
import { ConnectComputer } from './pairing/ConnectComputer';
import { Button } from './ui/button';
import { ComputerMark } from './ui/ComputerMark';
import { Tick } from './ui/motion';
import { IconButton, ListRow, RowGroup } from './ui/quiet';
import { useThemeColors } from '../hooks/useThemeColors';
import { relayErrorMessage } from '../services/api';
import type { CloudComputer } from '../services/cloud';
import { RelayError } from '../services/relay/transport';
import { useAuthStore } from '../stores/authStore';
import { useToastStore } from '../stores/toastStore';

function describe({ cloud, direct }: CloudComputer) {
  if (cloud?.keyChanged) return direct ? 'Direct · Cloud key changed' : 'Key changed. Scan a new code.';
  if (cloud && !cloud.authorized) {
    const status = cloud.bindSecret ? 'Cloud authorization pending' : 'Scan a new cloud code';
    return direct ? `Direct · ${status}` : status;
  }
  if (direct) return cloud ? 'Direct and cloud' : direct.server && !direct.addresses.length ? 'HTTPS server' : 'Direct';
  return cloud?.online ? 'Cloud · Online' : 'Cloud · Offline';
}

/** The cloud list only describes the relay. Direct computers can be reachable independently. */
export function ComputerList({ back, footer }: { back?: Href; footer?: ReactNode }) {
  const colors = useThemeColors();
  const computers = useAuthStore((s) => s.computers);
  const current = useAuthStore((s) => s.computer);
  const { refreshComputers, selectComputer } = useAuthStore.getState();
  const [busy, setBusy] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string>();
  const [adding, setAdding] = useState(false);
  const details = computers.find((c) => c.id === detailsId);

  const refresh = useCallback(() => refreshComputers().catch(() => {
    useToastStore.getState().show('Could not update the list of computers. Pull down to retry.', 'error');
  }), [refreshComputers]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const add = () => setAdding(true);
  const finish = () => {
    setAdding(false);
    setDetailsId(undefined);
  };
  const open = async (computer: CloudComputer) => {
    if (busy) return;
    setBusy(computer.id);
    try {
      await selectComputer(computer.id);
    } catch (e) {
      const needsPairing = e instanceof RelayError && [
        'phone_authorization_required', 'direct_authorization_required', 'computer_key_changed', 'handshake_failed',
      ].includes(e.code);
      const message = e instanceof RelayError ? relayErrorMessage(e) : 'Could not connect. Please try again.';
      Alert.alert(computer.name, message, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Details', onPress: () => setDetailsId(computer.id) },
        ...(needsPairing ? [{ text: 'Pair again', onPress: add }] : []),
      ]);
    } finally {
      setBusy(null);
    }
  };

  if (adding) return <ConnectComputer onCancel={() => setAdding(false)} onComplete={finish} />;
  if (details) {
    return <ComputerDetails computer={details} onBack={finish} onPair={add} onRefresh={refresh} />;
  }
  return (
    <Page
      title="Computers"
      back={back}
      actions={<BarButton icon="add" label="Add computer" onPress={add} />}
      onRefresh={refresh}
      footer={footer}
    >
      {computers.length ? (
        <RowGroup>
          {computers.map((computer) => (
            <View key={computer.id} className="flex-row items-center pr-5">
              <View className="flex-1">
                <ListRow
                  icon="computer"
                  title={computer.name}
                  subtitle={describe(computer)}
                  onPress={() => open(computer)}
                  onHold={() => setDetailsId(computer.id)}
                  right={busy === computer.id
                    ? <ActivityIndicator color={colors.ink.muted} />
                    : current?.id === computer.id ? <Tick size={22} color={colors.primary[500]} /> : null}
                />
              </View>
              <IconButton
                icon="info"
                label={`Details for ${computer.name}`}
                onPress={() => setDetailsId(computer.id)}
              />
            </View>
          ))}
        </RowGroup>
      ) : (
        <View className="items-center gap-7 px-gutter pt-20">
          <ComputerMark size={88} />
          <Text className="max-w-[280px] text-center text-[16px] leading-[24px] text-ink-secondary dark:text-dark-ink-secondary">
            Scan a QR code from your computer or enter an HTTPS address and pairing code.
          </Text>
          <Button className="h-[52px] px-8" onPress={add}>Connect computer</Button>
        </View>
      )}
    </Page>
  );
}
