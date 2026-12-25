import { useRef, useState } from 'react';
import { Platform, Text, type TextInput } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import ReAnimated from 'react-native-reanimated';
import { FormPage } from '../../components/layout/FormPage';
import { QrScanner } from '../../components/QrScanner';
import { Button } from '../../components/ui/button';
import { useShake } from '../../components/ui/motion';
import { FormError, SecretField, UnderlineField } from '../../components/ui/UnderlineField';
import { notify } from '../../hooks/usePressAnimation';
import { useAuthStore } from '../../stores/authStore';

const WEB = Platform.OS === 'web';
const MONO = { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: 13 };

/** Accepts `{"url": "...", "code": "..."}` or `yuos://pair?url=...&code=...`. */
function parsePairingPayload(data: string): { url: string; code: string } | null {
  try {
    const json = JSON.parse(data);
    if (json?.url && json?.code) return { url: json.url, code: json.code };
  } catch {
    const query = data.split('?')[1];
    if (query) {
      const params = new URLSearchParams(query);
      const url = params.get('url');
      const code = params.get('code');
      if (url && code) return { url, code };
    }
  }
  return null;
}

/** Direct connection to `yu agent serve` on the same network. */
export default function LanPairingScreen() {
  const pair = useAuthStore((s) => s.pair);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const { style: shaking, shake } = useShake();
  const codeRef = useRef<TextInput>(null);
  const ready = !!address.trim() && !!code.trim();

  const connect = async (url = address, secret = code) => {
    setBusy(true);
    setError('');
    try {
      await pair(url.trim(), secret.trim());
      notify.success();
    } catch (e) {
      shake();
      setError(e instanceof Error ? e.message : 'Could not connect to your computer.');
    } finally {
      setBusy(false);
    }
  };

  const startScan = async () => {
    if (permission?.granted || (await requestPermission()).granted) setScanning(true);
    else setError('Camera access is needed to scan the pairing QR code.');
  };

  const onScan = (data: string) => {
    const payload = parsePairingPayload(data);
    if (!payload) return false;
    setAddress(payload.url);
    setCode(payload.code);
    connect(payload.url, payload.code);
    return true;
  };

  return (
    <>
      <FormPage title={WEB ? 'Yu' : 'Local network'} back={WEB ? undefined : '/(auth)/login'} busy={busy}>
        <Text className="pt-2 text-[15px] leading-[21px] text-ink-tertiary dark:text-dark-ink-tertiary">
          Run <Text style={MONO}>yu agent serve</Text> on your Yu OS computer, then enter its address and pairing code.
        </Text>
        <ReAnimated.View style={[{ paddingTop: 14 }, shaking]}>
          <UnderlineField
            label="Computer address"
            value={address}
            onChangeText={setAddress}
            placeholder="http://192.168.1.20:7878"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => codeRef.current?.focus()}
          />
          <SecretField
            ref={codeRef}
            label="Pairing code"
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
        {!WEB && (
          <Button variant="secondary" className="mt-3 h-[52px]" disabled={busy} onPress={startScan}>
            Scan QR code
          </Button>
        )}
        <Text className="mt-6 text-[13px] leading-[19px] text-ink-tertiary dark:text-dark-ink-tertiary">
          The pairing code is stored in{' '}
          <Text style={[MONO, { fontSize: 11.5 }]}>~/.local/share/yuos/apps/desktop-shell/agent/web/serve.token</Text> on your computer.
        </Text>
      </FormPage>
      <QrScanner visible={scanning} onClose={() => setScanning(false)} onScan={onScan} />
    </>
  );
}
