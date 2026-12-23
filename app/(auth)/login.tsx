import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { SignInForm } from '../../components/SignInForm';

const YU_LOGO = require('../../assets/icon.png');

export default function SignInScreen() {
  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          contentContainerClassName="w-full max-w-md flex-grow justify-center self-center px-gutter pb-10"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Image
            source={YU_LOGO}
            style={{ width: 56, height: 56, borderRadius: 14 }}
            accessibilityLabel="Yu"
          />
          <Text className="mb-10 mt-6 text-screen text-ink-primary dark:text-dark-ink-primary">Yu</Text>
          <SignInForm />
        </ScrollView>
      </KeyboardAvoidingView>
      <Pressable
        onPress={() => router.push('/(auth)/lan')}
        hitSlop={8}
        className="items-center pb-4 active:opacity-50"
        accessibilityRole="button"
      >
        <Text className="text-[13px] text-ink-tertiary dark:text-dark-ink-tertiary">Connect on local network</Text>
      </Pressable>
    </SafeAreaView>
  );
}
