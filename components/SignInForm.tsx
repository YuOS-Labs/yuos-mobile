import { useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Icon } from './ui/Icon';
import { UnderlineField } from './ui/UnderlineField';
import { cn } from '../lib/utils';
import { useAuthStore } from '../stores/authStore';
import { useThemeColors } from '../hooks/useThemeColors';

type AuthMode = 'sign_in' | 'sign_up' | 'verify_signup' | 'forgot_password' | 'verify_reset';

/** Email/password authentication, verification, and password recovery. */
export function SignInForm({ onSignedIn }: { onSignedIn?: () => void }) {
  const colors = useThemeColors();
  const signIn = useAuthStore((s) => s.signIn);
  const beginSignUp = useAuthStore((s) => s.beginSignUp);
  const verifyEmail = useAuthStore((s) => s.verifyEmail);
  const resendVerification = useAuthStore((s) => s.resendVerification);
  const requestPasswordReset = useAuthStore((s) => s.requestPasswordReset);
  const resetPassword = useAuthStore((s) => s.resetPassword);
  const passwordRef = useRef<TextInput>(null);
  const codeRef = useRef<TextInput>(null);
  const [mode, setMode] = useState<AuthMode>('sign_in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [visible, setVisible] = useState(false);
  const [focus, setFocus] = useState<'email' | 'password' | 'code' | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const verifying = mode === 'verify_signup' || mode === 'verify_reset';
  const wantsPassword = mode === 'sign_in' || mode === 'sign_up' || mode === 'verify_reset';
  const needsNewPassword = mode === 'sign_up' || mode === 'verify_reset';
  const validPassword = password.length >= 8 && password.length <= 256;
  const validCode = /^\d{6}$/.test(code);
  const canSubmit =
    !loading &&
    /\S+@\S+/.test(email) &&
    ((mode === 'sign_in' && password.length > 0) ||
      (mode === 'sign_up' && validPassword) ||
      (mode === 'verify_signup' && validCode) ||
      mode === 'forgot_password' ||
      (mode === 'verify_reset' && validCode && validPassword));

  const submit = async () => {
    if (!canSubmit) return;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'sign_in') {
        await signIn(email, password);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        onSignedIn?.();
      } else if (mode === 'sign_up') {
        await beginSignUp(email, password);
        setMode('verify_signup');
        setPassword('');
        setNotice('Enter the 6-digit code sent to your email.');
      } else if (mode === 'verify_signup') {
        await verifyEmail(email, code);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        onSignedIn?.();
      } else if (mode === 'forgot_password') {
        await requestPasswordReset(email);
        setMode('verify_reset');
        setNotice('If an account exists for this email, a reset code is on its way.');
      } else {
        await resetPassword(email, code, password);
        setMode('sign_in');
        setCode('');
        setPassword('');
        setNotice('Password reset. Sign in with your new password.');
      }
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(e instanceof Error ? e.message : 'Could not complete the request.');
    } finally {
      setLoading(false);
    }
  };

  const changeMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setNotice('');
    setCode('');
    setPassword('');
  };

  const resend = async () => {
    setLoading(true);
    setError('');
    setNotice('');
    try {
      await resendVerification(email);
      setNotice('If registration is still pending, check your email for a code.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send another code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View>
      {notice ? (
        <Text className="mb-4 text-[13px] text-ink-secondary dark:text-dark-ink-secondary">{notice}</Text>
      ) : null}
      {error ? (
        <Animated.View entering={FadeIn.duration(200)} className="mb-5 flex-row items-center gap-2">
          <Icon name="error" size={18} color={colors.status.error} />
          <Text className="flex-1 text-[13px] text-status-error-text dark:text-dark-status-error-text">{error}</Text>
        </Animated.View>
      ) : null}

      <View className="mb-5">
        <UnderlineField
          label="Email"
          leadingIcon="mail"
          value={email}
          onChangeText={setEmail}
          editable={!verifying}
          focused={focus === 'email'}
          onFocus={() => setFocus('email')}
          onBlur={() => setFocus(null)}
          placeholder="you@example.com"
          placeholderTextColor={colors.ink.muted}
          keyboardType="email-address"
          textContentType="username"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          onSubmitEditing={() => {
            if (verifying) codeRef.current?.focus();
            else if (wantsPassword) passwordRef.current?.focus();
          }}
        />
      </View>

      {verifying ? (
        <View className="mb-5">
          <UnderlineField
            ref={codeRef}
            label="6-digit code"
            leadingIcon="lock"
            value={code}
            onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
            focused={focus === 'code'}
            onFocus={() => setFocus('code')}
            onBlur={() => setFocus(null)}
            placeholder="000000"
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            returnKeyType={needsNewPassword ? 'next' : 'go'}
            onSubmitEditing={() => (needsNewPassword ? passwordRef.current?.focus() : submit())}
          />
        </View>
      ) : null}

      {wantsPassword ? (
        <View className="mb-8">
          <UnderlineField
            ref={passwordRef}
            label={mode === 'verify_reset' ? 'New password' : 'Password'}
            leadingIcon="lock"
            value={password}
            onChangeText={setPassword}
            focused={focus === 'password'}
            onFocus={() => setFocus('password')}
            onBlur={() => setFocus(null)}
            secureTextEntry={!visible}
            textContentType={needsNewPassword ? 'newPassword' : 'password'}
            autoComplete={needsNewPassword ? 'new-password' : 'current-password'}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={submit}
            trailing={
              <Pressable
                onPress={() => setVisible(!visible)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={visible ? 'Hide password' : 'Show password'}
              >
                <Icon name={visible ? 'visibility_off' : 'visibility'} size={20} color={colors.ink.muted} />
              </Pressable>
            }
          />
          {needsNewPassword ? (
            <Text className="mt-2 text-[12px] text-ink-tertiary dark:text-dark-ink-tertiary">
              Password must be 8–256 characters.
            </Text>
          ) : null}
        </View>
      ) : null}

      <Pressable
        onPress={submit}
        disabled={!canSubmit}
        className={cn(
          'h-[52px] items-center justify-center rounded-xl bg-glass-solid dark:bg-dark-glass-solid active:opacity-80',
          !canSubmit && 'opacity-40',
        )}
        accessibilityRole="button"
      >
        <Text className="text-base font-semibold text-surface-page dark:text-dark-surface-page">
          {loading
            ? '…'
            : mode === 'sign_in'
              ? 'Sign in'
              : mode === 'sign_up'
                ? 'Send verification code'
                : mode === 'verify_signup'
                  ? 'Verify and create account'
                  : mode === 'forgot_password'
                    ? 'Send reset code'
                    : 'Reset password'}
        </Text>
      </Pressable>

      <View className="mt-5 items-center gap-3">
        {mode === 'sign_in' ? (
          <>
            <Pressable onPress={() => changeMode('forgot_password')} hitSlop={8} accessibilityRole="button">
              <Text className="text-[15px] font-medium text-ink-secondary dark:text-dark-ink-secondary">
                Forgot password?
              </Text>
            </Pressable>
            <Pressable onPress={() => changeMode('sign_up')} hitSlop={8} accessibilityRole="button">
              <Text className="text-[15px] font-medium text-ink-secondary dark:text-dark-ink-secondary">
                Create account
              </Text>
            </Pressable>
          </>
        ) : mode === 'sign_up' ? (
          <Pressable onPress={() => changeMode('sign_in')} hitSlop={8} accessibilityRole="button">
            <Text className="text-[15px] font-medium text-ink-secondary dark:text-dark-ink-secondary">
              I have an account
            </Text>
          </Pressable>
        ) : mode === 'verify_signup' ? (
          <>
            <Pressable onPress={resend} disabled={loading} hitSlop={8} accessibilityRole="button">
              <Text className="text-[15px] font-medium text-ink-secondary dark:text-dark-ink-secondary">
                Resend code
              </Text>
            </Pressable>
            <Pressable onPress={() => changeMode('sign_up')} hitSlop={8} accessibilityRole="button">
              <Text className="text-[15px] font-medium text-ink-secondary dark:text-dark-ink-secondary">
                Change email
              </Text>
            </Pressable>
          </>
        ) : mode === 'forgot_password' ? (
          <Pressable onPress={() => changeMode('sign_in')} hitSlop={8} accessibilityRole="button">
            <Text className="text-[15px] font-medium text-ink-secondary dark:text-dark-ink-secondary">
              Back to sign in
            </Text>
          </Pressable>
        ) : (
          <Pressable onPress={() => changeMode('forgot_password')} hitSlop={8} accessibilityRole="button">
            <Text className="text-[15px] font-medium text-ink-secondary dark:text-dark-ink-secondary">
              Request another code
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
