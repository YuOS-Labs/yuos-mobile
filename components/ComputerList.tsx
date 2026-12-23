import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useCameraPermissions } from 'expo-camera';
import { useFocusEffect } from 'expo-router';
import { Icon } from './ui/Icon';
import { IconButton, RowGroup } from './ui/quiet';
import { QrScanner } from './QrScanner';
import { useAuthStore } from '../stores/authStore';
import { useThemeColors } from '../hooks/useThemeColors';
import { relayErrorMessage } from '../services/api';
import { RelayError } from '../services/relay/transport';

function ComputerRow({
  name,
  online,
  current,
  busy,
  note,
  onPress,
  onLongPress,
}: {
  name: string;
  online: boolean;
  current: boolean;
  busy: boolean;
  note?: string;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const colors = useThemeColors();
  return (
    <Pressable
      onPress={() => { Haptics.selectionAsync(); onPress(); }}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={name}
      className="min-h-[60px] flex-row items-center gap-3.5 px-gutter py-3 active:opacity-55"
    >
      <View>
        <Icon name="computer" size={26} color={colors.ink.secondary} />
        <View
          style={{
            position: 'absolute',
            right: -2,
            bottom: 1,
            width: 10,
            height: 10,
            borderRadius: 5,
            borderWidth: 2,
            borderColor: colors.surface.page,
            backgroundColor: online ? colors.status.success : colors.ink.muted,
          }}
        />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-row text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
          {name}
        </Text>
        {note ? (
          <Text className="mt-0.5 text-row-sub text-ink-tertiary dark:text-dark-ink-tertiary" numberOfLines={1}>
            {note}
          </Text>
        ) : null}
      </View>
      {busy ? (
        <ActivityIndicator color={colors.ink.muted} />
      ) : current ? (
        <Icon name="check" size={22} color={colors.primary[500]} />
      ) : null}
    </Pressable>
  );
}

/** Account computers plus the LAN pairing; tap to switch, long-press to remove. */
export function ComputerList({ header }: { header: (addButton: React.ReactNode) => React.ReactNode }) {
  const colors = useThemeColors();
  const computers = useAuthStore((s) => s.computers);
  const current = useAuthStore((s) => s.computer);
  const lanAddress = useAuthStore((s) => s.lanAddress);
  const { refreshComputers, addComputer, removeComputer, selectComputer, selectLan } = useAuthStore.getState();
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();

  useFocusEffect(useCallback(() => { refreshComputers().catch(() => {}); }, []));

  const open = async (id: string) => {
    setBusy(id);
    try {
      await selectComputer(id);
    } catch (e) {
      const name = useAuthStore.getState().computers.find((c) => c.id === id)?.name ?? 'Computer';
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      if (e instanceof RelayError && e.code === 'phone_authorization_required') {
        Alert.alert(name, 'Open Connect phone on this computer, then scan its code.', [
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
    if (!data.startsWith('yuos://bind?')) return false;
    addComputer(data)
      .then((computer) => open(computer.id))
      .catch((e) => Alert.alert('Add computer', e instanceof Error ? e.message : String(e)));
    return true;
  };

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

  const empty = computers.length === 0 && !lanAddress;
  const addButton = <IconButton icon="add" label="Add computer" onPress={startScan} tint={colors.ink.primary} />;

  return (
    <>
      {header(addButton)}
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await refreshComputers().catch(() => {});
              setRefreshing(false);
            }}
          />
        }
      >
        {empty ? (
          <View className="flex-1 items-center justify-center px-gutter pb-24">
            <Icon name="computer" size={56} color={colors.ink.muted} />
            <View className="mt-6 rounded-lg bg-surface-sunken px-3 py-1.5 dark:bg-dark-surface-sunken">
              <Text
                selectable
                style={{ fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) }}
                className="text-[15px] text-ink-secondary dark:text-dark-ink-secondary"
              >
                yu cloud pair
              </Text>
            </View>
            <Pressable
              onPress={startScan}
              className="mt-8 h-[52px] w-full max-w-sm flex-row items-center justify-center gap-2 rounded-xl bg-glass-solid active:opacity-80 dark:bg-dark-glass-solid"
              accessibilityRole="button"
            >
              <Icon name="qr_code_scanner" size={20} color={colors.surface.page} />
              <Text className="text-base font-semibold text-surface-page dark:text-dark-surface-page">Scan code</Text>
            </Pressable>
          </View>
        ) : (
          <RowGroup>
            {computers.map((c) => (
              <ComputerRow
                key={c.id}
                name={c.name}
                online={c.online}
                current={current?.id === c.id}
                busy={busy === c.id}
                note={c.authorized || c.bindSecret ? undefined : 'Not authorized on this phone'}
                onPress={() => open(c.id)}
                onLongPress={() => confirmRemove(c.id, c.name)}
              />
            ))}
            {lanAddress ? (
              <ComputerRow
                name={new URL(lanAddress).host}
                online
                current={current?.kind === 'lan'}
                busy={false}
                note="Local network"
                onPress={selectLan}
              />
            ) : null}
          </RowGroup>
        )}
      </ScrollView>
      <QrScanner visible={scanning} onClose={() => setScanning(false)} onScan={onScan} />
    </>
  );
}
