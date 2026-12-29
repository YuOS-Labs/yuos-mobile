import { useState } from 'react';
import { ActivityIndicator, Alert, Text } from 'react-native';
import type { Device } from '../services/cloud';
import { useAuthStore } from '../stores/authStore';
import { Section } from './layout/Page';
import { ListRow, RowGroup } from './ui/quiet';

/** Unclaimed records can only be removed here. Connecting requires a fresh scan. */
export function OtherBindings({ pcPublicKey }: { pcPublicKey?: string }) {
  const account = useAuthStore((s) => s.account);
  const computers = useAuthStore((s) => s.computers);
  const other = useAuthStore((s) => s.otherBindings);
  const [removing, setRemoving] = useState<string>();
  const rows = other.filter((d) => pcPublicKey
    ? d.pc_public_key === pcPublicKey
    : !computers.some((c) => c.pc_public_key === d.pc_public_key));
  if (!account || !rows.length) return null;

  const confirm = (device: Device) => {
    Alert.alert(`Remove ${device.name} (…${device.id.slice(-6)})?`,
      'This removes only this cloud binding. Other phones may still use it.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove', style: 'destructive', onPress: async () => {
            const auth = useAuthStore.getState();
            if (auth.account !== account || !auth.otherBindings.some((d) => d.id === device.id)) return;
            setRemoving(device.id);
            try {
              await auth.removeOtherBinding(device.id);
            } catch {
              Alert.alert('Could not remove binding', 'Refresh the list and try again.');
            } finally {
              setRemoving(undefined);
            }
          },
        },
      ]);
  };

  return (
    <Section title="Other cloud bindings">
      <Text className="px-gutter pb-2 text-[14px] leading-5 text-ink-tertiary dark:text-dark-ink-tertiary">
        To connect, scan a new code from the computer. Tap a binding to remove it from this account.
      </Text>
      <RowGroup>
        {rows.map((d) => (
          <ListRow
            key={d.id}
            icon="cloud"
            title={d.name}
            subtitle={`…${d.id.slice(-6)} · ${d.online ? 'Online' : 'Offline'}`}
            onPress={removing ? undefined : () => confirm(d)}
            right={removing === d.id ? <ActivityIndicator /> : (
              <Text className="text-[15px] text-status-error dark:text-dark-status-error">Remove</Text>
            )}
          />
        ))}
      </RowGroup>
    </Section>
  );
}
