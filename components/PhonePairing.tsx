import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Keyboard, Platform, Text, View, type TextInput } from 'react-native';
import { useFocusEffect, useNavigation } from 'expo-router';
import { useThemeColors } from '../hooks/useThemeColors';
import { parsePairingScan } from '../lib/pairingScan';
import { ManualPairingError, type ManualPairingStage } from '../services/manualPairing';
import { useToastStore } from '../stores/toastStore';
import { FormPage } from './layout/FormPage';
import {
  connectionFailure, inputTarget, isOldToken, PairingSession,
  type ExistingComputer, type Target, type VerifiedDirect,
} from './pairing/connection';
import { usePairingScanner } from './pairing/usePairingScanner';
import { waitForActive } from './pairing/waitForActive';
import { Button } from './ui/button';
import { Icon } from './ui/Icon';
import { FormError, SecretField, UnderlineField } from './ui/UnderlineField';

export type { VerifiedDirect } from './pairing/connection';

type Props = {
  onVerified: (verified: VerifiedDirect) => Promise<void>;
  onCancel: () => void;
  initialScan?: string;
  existing?: ExistingComputer;
  onCloudScan?: (raw: string) => void;
};

const stages = {
  preparing: 'Preparing secure connection…',
  checking: 'Checking server address…',
  redeeming: 'Checking pairing code…',
  connecting: 'Verifying computer and phone access…',
  saving: 'Saving computer…',
};
type Stage = ManualPairingStage | 'preparing' | 'saving';
type Attempt = { controller: AbortController; timeout: ReturnType<typeof setTimeout>; saving: boolean };

// Allows for the server check, two redemption requests with a delay, and the final handshake.
const CONNECT_MS = 45_000;
const cancelled = new ManualPairingError('cancelled', true).message;

/** Mount for a new pairing or pass the saved computer to change only its address.
 * The caller owns persistence and navigation. Pass scans in memory, never through the router. */
export function PhonePairing(props: Props) {
  // Changing the selected computer also invalidates a confirmation or verification in progress.
  return <PairingForm key={props.existing?.pcPublicKey} {...props} />;
}

function PairingForm({ onVerified, onCancel, initialScan, existing, onCloudScan }: Props) {
  const navigation = useNavigation();
  const colors = useThemeColors();
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [target, setTarget] = useState<Target | null>(null);
  const [error, setError] = useState('');
  const [stage, setStage] = useState<Stage | null>(null);
  const codeRef = useRef<TextInput>(null);
  const initial = useRef(initialScan);
  const session = useRef<PairingSession | null>(null);
  const attempt = useRef<Attempt | null>(null);

  const review = useCallback((address: string, code: string) => {
    Keyboard.dismiss();
    try {
      const next = inputTarget(address, code, existing);
      setTarget(next);
      setError('');
      if (next.kind === 'manual') {
        setAddress(next.server);
        setCode(next.code);
      }
    } catch (e) {
      setError(e instanceof ManualPairingError ? e.message : 'Check the address and pairing code.');
    }
  }, [existing]);

  const readScan = useCallback((raw: string) => {
    if (existing || attempt.current || AppState.currentState === 'background') return;
    const scan = parsePairingScan(raw);
    switch (scan?.kind) {
      case 'direct':
        setError('');
        setTarget({
          kind: 'scan', pcPublicKey: scan.pcPublicKey, addresses: scan.addresses,
          bindSecret: scan.secret, server: null,
        });
        break;
      case 'lan':
        review(scan.url, scan.code);
        break;
      case 'cloud':
        if (onCloudScan) onCloudScan(raw);
        else setError('Sign in to your Yu account to use this QR code.');
        break;
      case 'update':
        setError('Update the app to scan this QR code.');
        break;
      default:
        setError('Scan a pairing QR code from Yu OS.');
    }
  }, [existing, onCloudScan, review]);
  const { start, stop, opening, scanner, requestingPermission } = usePairingScanner(readScan, setError);

  useFocusEffect(useCallback(() => {
    const raw = initial.current;
    initial.current = undefined;
    if (raw !== undefined) readScan(raw);
  }, [readScan]));

  const abort = useCallback(() => {
    const active = attempt.current;
    if (!active) return;
    attempt.current = null;
    clearTimeout(active.timeout);
    active.controller.abort();
  }, []);

  const discard = useCallback(() => {
    const used = session.current?.codeMayBeUsed(code);
    session.current = null;
    initial.current = undefined;
    stop();
    setCode('');
    setTarget(null);
    if (attempt.current?.saving) return;
    abort();
    setStage(null);
    // Both blur and background can report the same interruption.
    setError((message) => used || message === cancelled ? cancelled : '');
  }, [abort, stop, code]);

  useLayoutEffect(() => {
    const off = navigation.addListener('blur', discard);
    const subscription = AppState.addEventListener('change', (state) => {
      // iOS permission prompts only make the app inactive. Android pauses the host
      // activity while asking for camera access, so keep that request until it returns.
      if (state !== 'background') return;
      if (Platform.OS === 'android' && !attempt.current && requestingPermission()) return;
      discard();
    });
    return () => {
      off();
      subscription.remove();
    };
  }, [navigation, discard, requestingPermission]);

  // Editing the code updates the cancellation message but must not end the retry session.
  useLayoutEffect(() => () => {
    abort();
    session.current = null;
  }, [abort]);

  const cancel = useCallback(() => {
    if (attempt.current?.saving) return;
    if (session.current?.codeMayBeUsed(code)) useToastStore.getState().show(cancelled, 'warning');
    discard();
    onCancel();
  }, [code, discard, onCancel]);

  const back = useCallback(() => {
    if (attempt.current) return;
    setTarget(null);
    setError('');
  }, []);

  useFocusEffect(useCallback(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (target && !attempt.current) back();
      else cancel();
      return true;
    });
    return () => handler.remove();
  }, [target, back, cancel]));

  const connect = async () => {
    if (!target || attempt.current || !navigation.isFocused() || AppState.currentState !== 'active') return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      if (attempt.current?.controller !== controller || attempt.current.saving) return;
      abort();
      setStage(null);
      setError('Connection timed out. Check your network and try again.');
    }, CONNECT_MS);
    const active: Attempt = { controller, timeout, saving: false };
    attempt.current = active;
    setStage('preparing');
    setError('');
    try {
      const pairing = session.current ??= new PairingSession();
      const verified = await pairing.verify(target, controller.signal, setStage);
      clearTimeout(timeout);
      await waitForActive(controller.signal);
      if (attempt.current !== active) return;
      if (!navigation.isFocused()) {
        discard();
        return;
      }
      active.saving = true;
      setStage('saving');
      await onVerified(verified);
      if (attempt.current !== active) return;
      session.current = null;
      setCode('');
      setTarget(null);
      setAddress('');
    } catch (e) {
      if (attempt.current !== active) return;
      if (active.saving) {
        setError('The computer was verified but could not be saved. Try again.');
      } else {
        const failure = connectionFailure(e, target);
        setError(failure.message);
        if (!failure.retry) setTarget(null);
        if (failure.clearCode) setCode('');
      }
    } finally {
      clearTimeout(timeout);
      if (attempt.current === active) {
        attempt.current = null;
        setStage(null);
      }
    }
  };

  const ready = !!address.trim() && (!!existing || !!code.trim()) && !opening && !scanner && !stage;
  const submit = () => { if (ready) review(address, code); };
  const title = target
    ? (existing ? 'Use this address?' : 'Connect to computer?')
    : (existing ? 'Change address' : 'Connect computer');
  return (
    <>
      <FormPage title={title} busy={!!stage}>
        {target ? (
          <View className="mt-5">
            <View className="flex-row items-center gap-2">
              <Icon name={target.server ? 'lock' : 'lan'} color={colors.ink.secondary} size={20} />
              <Text className="flex-1 text-[15px] text-ink-secondary dark:text-dark-ink-secondary">
                {existing?.name ?? (target.server ? 'HTTPS server' : 'Local network')}
              </Text>
            </View>
            <Text selectable className="pt-2 font-mono text-[15px] leading-[22px] text-ink-primary dark:text-dark-ink-primary">
              {target.kind === 'manual' ? target.server : target.server ?? target.addresses.join('\n')}
            </Text>
          </View>
        ) : (
          <View className="pt-2">
            <Text className="pb-3 text-[15px] leading-[21px] text-ink-tertiary dark:text-dark-ink-tertiary">
              {existing ? `Enter a new HTTPS address or local IPv4 address and port for ${existing.name}.` : (
                <>On the same network, run <Text className="font-mono text-[13px]">yu cloud pair --lan</Text> on your computer and scan the QR code. For an HTTPS server, run <Text className="font-mono text-[13px]">yu cloud pair --code</Text> for a 12-character pairing code.</>
              )}
            </Text>
            <UnderlineField
              label={existing ? 'New address' : 'Server address'}
              placeholder={existing ? '192.168.1.20:47913' : 'https://yu.example.com'}
              value={address}
              onChangeText={(text) => { setAddress(text); setError(''); }}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType={existing ? 'go' : 'next'}
              submitBehavior="submit"
              onSubmitEditing={() => existing ? submit() : codeRef.current?.focus()}
              editable={!stage && !opening}
            />
            {!existing && (
              <SecretField
                ref={codeRef}
                label="Pairing code"
                placeholder="ABCD-EFGH-IJKL"
                value={code}
                onChangeText={(text) => {
                  const old = isOldToken(text);
                  setCode(old ? '' : text);
                  setError(old ? new ManualPairingError('old_token').message : '');
                }}
                autoComplete="off"
                textContentType="none"
                importantForAutofill="no"
                returnKeyType="go"
                onSubmitEditing={submit}
                editable={!stage && !opening}
              />
            )}
          </View>
        )}
        {stage && (
          <Text accessibilityLiveRegion="polite" className="pt-4 text-[15px] text-ink-secondary dark:text-dark-ink-secondary">
            {stages[stage]}
          </Text>
        )}
        <FormError>{error}</FormError>
        <Button
          className="mt-7 h-[52px]"
          loading={!!stage}
          disabled={!target && !ready}
          onPress={target ? connect : submit}
        >
          {!target ? 'Continue' : error ? 'Try again' : existing ? 'Verify address' : 'Connect'}
        </Button>
        {target ? (
          <Button variant="secondary" className="mt-3 h-[52px]" disabled={!!stage} onPress={back}>Back</Button>
        ) : !existing && (
          <Button
            variant="secondary"
            className="mt-3 h-[52px]"
            disabled={!!stage}
            loading={opening}
            onPress={() => { Keyboard.dismiss(); void start(); }}
          >
            Scan QR code
          </Button>
        )}
        <Button variant="ghost" className="mt-2" disabled={stage === 'saving'} onPress={cancel}>Cancel</Button>
      </FormPage>
      {scanner}
    </>
  );
}
