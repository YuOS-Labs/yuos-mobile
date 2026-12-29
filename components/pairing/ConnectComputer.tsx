import { useCallback, useRef, useState } from 'react';
import { AppState, BackHandler, Text } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { parsePairingClaim } from '../../lib/pairingClaim';
import { relayErrorMessage } from '../../services/api';
import { CLOUD_SERVER, type CloudAccount } from '../../services/cloud';
import { RelayError } from '../../services/relay/transport';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import { FormPage } from '../layout/FormPage';
import { PhonePairing, type VerifiedDirect } from '../PhonePairing';
import { Button } from '../ui/button';
import { FormError } from '../ui/UnderlineField';
import type { ExistingComputer } from './connection';

type Props = {
  existing?: ExistingComputer;
  onCancel: () => void;
  onComplete: () => void;
};

type PendingClaim = { uri: string; pairingId: string; account: CloudAccount };

/** Both the sign-in flow and Settings use the same in-memory confirmation. */
export function ConnectComputer({ existing, onCancel, onComplete }: Props) {
  const account = useAuthStore((s) => s.account);
  const [pending, setPending] = useState<PendingClaim | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const claiming = useRef(false);
  const { addComputer, addDirectComputer, selectComputer } = useAuthStore.getState();

  useFocusEffect(useCallback(() => {
    if (!pending) return;
    const discard = () => setPending(null);
    const state = AppState.addEventListener('change', (next) => {
      if (next === 'background') discard();
    });
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!claiming.current) discard();
      return true;
    });
    return () => {
      back.remove();
      state.remove();
      discard();
    };
  }, [pending]));

  const openSaved = async (id: string) => {
    try {
      await selectComputer(id);
    } catch (e) {
      const message = e instanceof RelayError ? relayErrorMessage(e) : 'Open Computers to try again.';
      useToastStore.getState().show(`Computer saved. ${message}`, 'warning', 7000);
    }
    onComplete();
  };

  const save = async (verified: VerifiedDirect) => {
    // PhonePairing has already closed the temporary verification socket.
    const added = await addDirectComputer(verified);
    await openSaved(added.id);
  };

  const reviewClaim = (uri: string) => {
    const scan = parsePairingClaim(uri);
    if (!scan || !account) return;
    setError('');
    setPending({ uri, pairingId: scan.pairingId, account });
  };

  if (!pending || pending.account !== account) {
    return (
      <PhonePairing
        existing={existing}
        onCancel={onCancel}
        onVerified={save}
        onCloudScan={account && CLOUD_SERVER ? reviewClaim : undefined}
      />
    );
  }

  const claim = async () => {
    if (claiming.current || pending.account !== useAuthStore.getState().account) return;
    claiming.current = true;
    setBusy(true);
    setError('');
    try {
      const added = await addComputer(pending.uri);
      await openSaved(added.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add this computer. Try again.');
    } finally {
      claiming.current = false;
      setBusy(false);
    }
  };

  return (
    <FormPage title="Add computer?" busy={busy}>
      <Text className="pt-4 text-[15px] text-ink-secondary dark:text-dark-ink-secondary">
        Link to {account.email} with this pairing ID
      </Text>
      <Text selectable className="pt-2 font-mono text-ink-primary dark:text-dark-ink-primary">
        {pending.pairingId}
      </Text>
      <FormError>{error}</FormError>
      <Button className="mt-7 h-[52px]" loading={busy} onPress={claim}>Add computer</Button>
      <Button variant="secondary" className="mt-3 h-[52px]" disabled={busy} onPress={() => setPending(null)}>
        Cancel
      </Button>
    </FormPage>
  );
}
