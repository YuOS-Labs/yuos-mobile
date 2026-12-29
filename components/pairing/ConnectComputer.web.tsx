import { useRef, useState } from 'react';
import { Text, type TextInput } from 'react-native';
import ReAnimated from 'react-native-reanimated';
import { FormPage } from '../layout/FormPage';
import { Button } from '../ui/button';
import { useShake } from '../ui/motion';
import { FormError, SecretField, UnderlineField } from '../ui/UnderlineField';
import { notify } from '../../hooks/usePressAnimation';
import { parsePairingAddress } from '../../services/webPairing';
import { useAuthStore } from '../../stores/authStore';

const MONO = { fontFamily: 'monospace', fontSize: 13 };

type Target = ReturnType<typeof parsePairingAddress> & { secret: string };

/** Direct connection to `yu agent serve` on the same network. */
export function ConnectComputer() {
  const pair = useAuthStore((s) => s.pair);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Target | null>(null);
  const submitting = useRef(false);
  const { style: shaking, shake } = useShake();
  const codeRef = useRef<TextInput>(null);
  const ready = !!address.trim() && !!code.trim();

  const connect = async (confirmed?: Target) => {
    if (submitting.current) return;
    submitting.current = true;
    setError('');
    try {
      const target = confirmed ?? { ...parsePairingAddress(address), secret: code.trim() };
      const { baseUrl, requiresConfirmation, secret } = target;
      if (requiresConfirmation && !confirmed) {
        setPending(target);
        return;
      }
      setBusy(true);
      await pair(baseUrl, secret, requiresConfirmation ? { allowInsecureHttp: true } : undefined);
      notify.success();
    } catch (e) {
      shake();
      setError(e instanceof Error ? e.message : 'Could not connect to your computer.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  if (pending) {
    return (
      <FormPage title="Unencrypted connection" busy={false}>
        <Text selectable style={MONO} className="pt-4 text-ink-primary dark:text-dark-ink-primary">
          {pending.baseUrl}
        </Text>
        <Text className="pt-3 text-[15px] leading-[21px] text-ink-primary dark:text-dark-ink-primary">
          This connection is not encrypted. Anyone on the network may be able to read your server token.
        </Text>
        <Button variant="secondary" className="mt-7 h-[52px]" onPress={() => setPending(null)}>
          Cancel
        </Button>
        <Button className="mt-3 h-[52px]" onPress={() => {
          setPending(null);
          void connect(pending);
        }}>
          Connect
        </Button>
      </FormPage>
    );
  }

  return (
    <>
      <FormPage title="Yu" busy={busy}>
        <Text className="pt-2 text-[15px] leading-[21px] text-ink-tertiary dark:text-dark-ink-tertiary">
          Run <Text style={MONO}>yu agent serve</Text> on your Yu OS computer, then enter its address and server token.
        </Text>
        <ReAnimated.View style={[{ paddingTop: 14 }, shaking]}>
          <UnderlineField
            label="Computer address"
            value={address}
            onChangeText={setAddress}
            placeholder="https://yu.example.com:7878"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => codeRef.current?.focus()}
          />
          <SecretField
            ref={codeRef}
            label="Server token"
            autoComplete="off"
            value={code}
            onChangeText={setCode}
            returnKeyType="go"
            onSubmitEditing={() => ready && connect()}
          />
        </ReAnimated.View>
        <FormError>{error}</FormError>
        <Button className="mt-7 h-[52px]" loading={busy} disabled={!ready} onPress={() => connect()}>
          Connect
        </Button>
        <Text className="mt-6 text-[13px] leading-[19px] text-ink-tertiary dark:text-dark-ink-tertiary">
          The token is stored in{' '}
          <Text style={[MONO, { fontSize: 11.5 }]}>~/.local/share/yuos/apps/desktop-shell/agent/web/serve.token</Text> on your computer.
        </Text>
      </FormPage>
    </>
  );
}
