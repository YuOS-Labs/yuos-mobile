import { useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Icon } from './ui/Icon';
import { UnderlineField } from './ui/UnderlineField';
import { cn } from '../lib/utils';
import { useAuthStore } from '../stores/authStore';
import { useThemeColors } from '../hooks/useThemeColors';

/** Email/password sign-in that switches in place to account creation. */
export function SignInForm({ onSignedIn }: { onSignedIn?: () => void }) {
  const colors = useThemeColors();
  const signIn = useAuthStore((s) => s.signIn);
  const passwordRef = useRef<TextInput>(null);
  const [create, setCreate] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [focus, setFocus] = useState<'email' | 'password' | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const canSubmit =
    !loading &&
    /\S+@\S+/.test(email) &&
    password.length >= (create ? 8 : 1) &&
    (!create || password.length <= 256);

  const submit = async () => {
    if (!canSubmit) return;
    setLoading(true);
    setError('');
    try {
      await signIn(email, password, create);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onSignedIn?.();
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(e instanceof Error ? e.message : 'Could not sign in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View>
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
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
      </View>

      <View className="mb-8">
        <UnderlineField
          ref={passwordRef}
          label="Password"
          leadingIcon="lock"
          value={password}
          onChangeText={setPassword}
          focused={focus === 'password'}
          onFocus={() => setFocus('password')}
          onBlur={() => setFocus(null)}
          secureTextEntry={!visible}
          textContentType={create ? 'newPassword' : 'password'}
          autoComplete={create ? 'new-password' : 'current-password'}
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
        {create ? (
          <Text className="mt-2 text-[12px] text-ink-tertiary dark:text-dark-ink-tertiary">
            Password must be 8–256 characters.
          </Text>
        ) : null}
      </View>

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
          {loading ? '…' : create ? 'Create account' : 'Sign in'}
        </Text>
      </Pressable>

      <Pressable
        onPress={() => { setCreate(!create); setError(''); }}
        hitSlop={8}
        className="mt-5 items-center active:opacity-50"
        accessibilityRole="button"
      >
        <Text className="text-[15px] font-medium text-ink-secondary dark:text-dark-ink-secondary">
          {create ? 'I have an account' : 'Create account'}
        </Text>
      </Pressable>
    </View>
  );
}
