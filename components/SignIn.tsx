import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Text, View, type TextInput } from 'react-native';
import ReAnimated from 'react-native-reanimated';
import { type Href } from 'expo-router';
import { useAuthStore } from '../stores/authStore';
import { useToastStore } from '../stores/toastStore';
import { notify } from '../hooks/usePressAnimation';
import { FormPage } from './layout/FormPage';
import { Button } from './ui/button';
import { CODE_LENGTH, CodeField } from './ui/CodeField';
import { Collapse, Roll, Tap, useShake } from './ui/motion';
import { useKept } from './ui/Sheet';
import { FormError, SecretField, UnderlineField } from './ui/UnderlineField';

type Mode = 'sign_in' | 'sign_up' | 'verify_sign_up' | 'forgot_password' | 'verify_reset';

const WORDS: Record<Mode, { title: string; action: string }> = {
  sign_in: { title: 'Sign in', action: 'Sign in' },
  sign_up: { title: 'Create account', action: 'Continue' },
  verify_sign_up: { title: 'Check your email', action: 'Create account' },
  forgot_password: { title: 'Reset password', action: 'Send code' },
  verify_reset: { title: 'New password', action: 'Reset password' },
};

const MIN_PASSWORD = 8;

/** Sign-in with a Yu account, and the ways to get one or back into it. */
export function SignIn({ back, onSignedIn, footer }: { back?: Href; onSignedIn?: () => void; footer?: ReactNode }) {
  const { signIn, beginSignUp, verifyEmail, resendVerification, requestPasswordReset, resetPassword } = useAuthStore.getState();
  const toast = useToastStore((s) => s.show);
  const [mode, setMode] = useState<Mode>('sign_in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { style: shaking, shake } = useShake();
  const passwordRef = useRef<TextInput>(null);
  const codeRef = useRef<TextInput>(null);

  const verifying = mode === 'verify_sign_up' || mode === 'verify_reset';
  const choosing = mode === 'sign_up' || mode === 'verify_reset';
  const wantsPassword = mode === 'sign_in' || choosing;
  const longEnough = password.length >= (choosing ? MIN_PASSWORD : 1);
  const ready = /\S+@\S+/.test(email) && (!wantsPassword || longEnough) && (!verifying || code.length === CODE_LENGTH);
  const sent = useKept(verifying ? (mode === 'verify_reset' ? `If ${email} has an account, a code is on its way.` : email) : null);

  useEffect(() => {
    if (verifying) codeRef.current?.focus();
  }, [verifying]);

  const go = (next: Mode) => {
    setMode(next);
    setError('');
    setCode('');
    setPassword('');
  };

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await job();
    } catch (e) {
      shake();
      setCode('');
      setError(e instanceof Error ? e.message : 'Could not complete the request.');
    } finally {
      setBusy(false);
    }
  };

  const enter = () => {
    notify.success();
    onSignedIn?.();
  };

  const submit = (digits = code) =>
    run(async () => {
      if (mode === 'sign_in') {
        await signIn(email, password);
        enter();
      } else if (mode === 'sign_up') {
        await beginSignUp(email, password);
        go('verify_sign_up');
      } else if (mode === 'verify_sign_up') {
        await verifyEmail(email, digits);
        enter();
      } else if (mode === 'forgot_password') {
        await requestPasswordReset(email);
        go('verify_reset');
      } else {
        await resetPassword(email, digits, password);
        go('sign_in');
        toast('Password reset', 'success');
      }
    });

  const resend = () =>
    run(async () => {
      await (mode === 'verify_reset' ? requestPasswordReset : resendVerification)(email);
      toast('Code sent', 'success');
    });

  const links: [string, () => void][] = {
    sign_in: [['Forgot password?', () => go('forgot_password')], ['Create account', () => go('sign_up')]],
    sign_up: [['I have an account', () => go('sign_in')]],
    verify_sign_up: [['Resend code', resend], ['Change email', () => go('sign_up')]],
    forgot_password: [['Back to sign in', () => go('sign_in')]],
    verify_reset: [['Resend code', resend], ['Change email', () => go('forgot_password')]],
  }[mode] as [string, () => void][];

  return (
    <FormPage title={WORDS[mode].title} back={back} busy={busy} footer={footer}>
      <Collapse open={verifying}>
        <Text className="pt-2 text-[15px] leading-[21px] text-ink-tertiary dark:text-dark-ink-tertiary">{sent}</Text>
      </Collapse>
      <ReAnimated.View style={[{ paddingTop: 14 }, shaking]}>
        <Collapse open={!verifying}>
          <UnderlineField
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            textContentType="username"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType={wantsPassword ? 'next' : 'go'}
            submitBehavior="submit"
            onSubmitEditing={() => (wantsPassword ? passwordRef.current?.focus() : ready && submit())}
          />
        </Collapse>
        <Collapse open={verifying}>
          <View className="pb-2 pt-3">
            <CodeField
              ref={codeRef}
              value={code}
              onChange={(digits) => {
                setCode(digits);
                if (digits.length < CODE_LENGTH) return;
                if (mode === 'verify_reset') passwordRef.current?.focus();
                else submit(digits);
              }}
            />
          </View>
        </Collapse>
        <Collapse open={wantsPassword}>
          <SecretField
            ref={passwordRef}
            label={mode === 'verify_reset' ? 'New password' : 'Password'}
            value={password}
            onChangeText={setPassword}
            maxLength={256}
            textContentType={choosing ? 'newPassword' : 'password'}
            autoComplete={choosing ? 'new-password' : 'current-password'}
            returnKeyType="go"
            onSubmitEditing={() => ready && submit()}
          />
        </Collapse>
      </ReAnimated.View>
      <Collapse open={choosing && !longEnough}>
        <Text className="pt-3 text-[14px] text-ink-tertiary dark:text-dark-ink-tertiary">At least {MIN_PASSWORD} characters</Text>
      </Collapse>
      <FormError>{error}</FormError>
      <Button className="mt-7 h-[52px]" loading={busy} disabled={!ready} onPress={() => submit()}>
        {WORDS[mode].action}
      </Button>
      <View className="mt-5">
        <Roll id={mode}>
          <View className="flex-row justify-center gap-9">
            {links.map(([label, onPress]) => (
              <Tap key={label} onPress={onPress} disabled={busy} hitSlop={10}>
                <Text className="text-[15px] font-medium text-ink-secondary dark:text-dark-ink-secondary">{label}</Text>
              </Tap>
            ))}
          </View>
        </Roll>
      </View>
    </FormPage>
  );
}
