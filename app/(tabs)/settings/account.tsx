import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { BackHeader } from '../../../components/ui/quiet';
import { SignInForm } from '../../../components/SignInForm';
import { useWide } from '../../../hooks/useWide';

export default function AccountSignInScreen() {
  const wide = useWide();
  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <BackHeader title="Yu account" onBack={wide ? undefined : () => router.back()} />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerClassName="w-full max-w-md self-center px-gutter pt-8" keyboardShouldPersistTaps="handled">
          <SignInForm onSignedIn={() => router.replace('/(tabs)/settings/computers')} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
