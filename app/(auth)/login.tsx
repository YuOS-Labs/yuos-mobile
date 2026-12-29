import { Text } from 'react-native';
import { router } from 'expo-router';
import { SignIn } from '../../components/SignIn';
import { Tap } from '../../components/ui/motion';

export default function SignInScreen() {
  return (
    <SignIn
      footer={
        <Tap onPress={() => router.push('/(auth)/lan')} hitSlop={10} style={{ alignSelf: 'center' }}>
          <Text className="text-[15px] font-medium text-ink-secondary dark:text-dark-ink-secondary">Scan QR code or enter server address</Text>
        </Tap>
      }
    />
  );
}
