import { useCallback, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useCameraPermissions } from 'expo-camera';
import { useFocusEffect, type Href } from 'expo-router';
import { FormPage } from './layout/FormPage';
import { BarButton, Page } from './layout/Page';
import { QrScanner } from './QrScanner';
import { Button } from './ui/button';
import { ComputerMark } from './ui/ComputerMark';
import { Icon } from './ui/Icon';
import { Appear, Tick } from './ui/motion';
import { ListRow, RowGroup } from './ui/quiet';
import { useThemeColors } from '../hooks/useThemeColors';
import { parsePairingScan } from '../lib/pairingScan';
import { relayErrorMessage } from '../services/api';
import { RelayError } from '../services/relay/transport';
import { useAuthStore } from '../stores/authStore';
import { useToastStore } from '../stores/toastStore';

/** The page of the account's computers and the one on the local network: tap to switch, hold to remove. */
export function ComputerList({ back, footer }: { back?: Href; footer?: ReactNode }) {
  const colors = useThemeColors();
  const computers = useAuthStore((s) => s.computers);
  const current = useAuthStore((s) => s.computer);
  const lanAddress = useAuthStore((s) => s.lanAddress);
  const { refreshComputers, addComputer, removeComputer, selectComputer, selectLan } = useAuthStore.getState();
  const [busy, setBusy] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [pending, setPending] = useState<{ pairingId: string; uri: string } | null>(null);
  const [permission, requestPermission] = useCameraPermissions();

  const refresh = useCallback(() => refreshComputers().catch(() => {
    useToastStore.getState().show('Could not update the list of computers.', 'error');
  }), [refreshComputers]);
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));

  const open = async (id: string) => {
    setBusy(id);
    try {
      await selectComputer(id);
    } catch (e) {
      const name = useAuthStore.getState().computers.find((c) => c.id === id)?.name ?? 'Computer';
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      if (e instanceof RelayError && (e.code === 'phone_authorization_required' || e.code === 'computer_key_changed')) {
        const message = e.code === 'computer_key_changed'
          ? relayErrorMessage(e)
          : 'Open Connect phone on this computer, then scan its code.';
        Alert.alert(name, message, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Scan', onPress: startScan },
        ]);
      } else {
        Alert.alert(name, e instanceof RelayError ? relayErrorMessage(e) : e instanceof Error ? e.message : String(e));
      }
    } finally {
      setBusy(null);
    }
  };

  const startScan = async () => {
    if (!permission?.granted && !(await requestPermission()).granted) return;
    setScanning(true);
  };

  const onScan = (data: string) => {
    const scan = parsePairingScan(data);
    if (scan?.kind !== 'cloud') return false;
    setPending({ pairingId: scan.pairingId, uri: data });
    return true;
  };

  if (pending && !scanning) {
    const confirm = () => {
      setPending(null);
      addComputer(pending.uri)
        .then((computer) => open(computer.id))
        .catch((e) => Alert.alert('Add computer', e instanceof Error ? e.message : String(e)));
    };
    return (
      <FormPage title="Add computer?" busy={false}>
        <Text className="pt-4 text-[15px] text-ink-secondary dark:text-dark-ink-secondary">Pairing ID</Text>
        <Text selectable className="pt-2 font-mono text-ink-primary dark:text-dark-ink-primary">
          {pending.pairingId}
        </Text>
        <Button variant="secondary" className="mt-7 h-[52px]" onPress={() => setPending(null)}>
          Cancel
        </Button>
        <Button className="mt-3 h-[52px]" onPress={confirm}>
          Add computer
        </Button>
      </FormPage>
    );
  }

  const confirmRemove = (id: string, name: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(`Remove ${name}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => removeComputer(id).catch((e) => Alert.alert(name, e instanceof Error ? e.message : String(e))),
      },
    ]);
  };

  const icon = (online: boolean) => (
    <View>
      <Icon name="computer" size={24} color={colors.ink.secondary} />
      <View
        style={{
          position: 'absolute',
          right: -3,
          bottom: 0,
          width: 11,
          height: 11,
          borderRadius: 6,
          borderWidth: 2,
          borderColor: colors.surface.page,
          backgroundColor: online ? colors.status.success : colors.ink.muted,
        }}
      />
    </View>
  );
  const tick = <Tick size={22} color={colors.primary[500]} />;

  return (
    <>
      <Page
        title="Computers"
        back={back}
        actions={<BarButton icon="add" label="Add computer" onPress={startScan} />}
        onRefresh={refresh}
        footer={footer}
      >
        {computers.length || lanAddress ? (
          <RowGroup>
            {[
              ...computers.map((c) => (
                <ListRow
                  key={c.id}
                  strokeIcon={icon(c.online)}
                  title={c.name}
                  subtitle={c.keyChanged
                    ? 'Key changed. Scan its code again.'
                    : c.authorized || c.bindSecret ? undefined : 'Not authorized on this phone'}
                  onPress={() => open(c.id)}
                  onHold={() => confirmRemove(c.id, c.name)}
                  right={busy === c.id ? <ActivityIndicator color={colors.ink.muted} /> : current?.id === c.id ? tick : null}
                />
              )),
              lanAddress && (
                <ListRow
                  key="lan"
                  strokeIcon={icon(true)}
                  title={new URL(lanAddress).host}
                  subtitle="Local network"
                  onPress={selectLan}
                  right={current?.kind === 'lan' ? tick : null}
                />
              ),
            ]}
          </RowGroup>
        ) : (
          <View className="items-center gap-7 px-gutter pt-20">
            <ComputerMark size={88} />
            <Appear index={4}>
              <Text className="max-w-[260px] text-center text-[16px] leading-[24px] text-ink-secondary dark:text-dark-ink-secondary">
                In the Agent app on your computer, choose Connect phone
              </Text>
            </Appear>
            <Appear index={6}>
              <Button className="h-[52px] px-8" onPress={startScan}>Scan the code</Button>
            </Appear>
          </View>
        )}
      </Page>
      <QrScanner visible={scanning} onClose={() => setScanning(false)} onScan={onScan} />
    </>
  );
}
