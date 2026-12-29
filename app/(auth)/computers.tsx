import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ComputerList } from '../../components/ComputerList';
import { Button } from '../../components/ui/button';
import { Edge } from '../../components/ui/Glass';
import { useAuthStore } from '../../stores/authStore';
import { CLOUD_SERVER } from '../../services/cloud';

export default function ComputersScreen() {
  const insets = useSafeAreaInsets();
  const email = useAuthStore((s) => s.account?.email);
  return (
    <ComputerList
      footer={CLOUD_SERVER && (
        <>
          <Edge side="bottom" height={insets.bottom + 100} />
          <View
            className="w-full max-w-column flex-row items-center gap-4 self-center px-gutter"
            style={{ position: 'absolute', bottom: insets.bottom + 10 }}
          >
            <Text className="flex-1 text-[15px] text-ink-tertiary dark:text-dark-ink-tertiary" numberOfLines={1}>
              {email ?? 'Cloud access is optional.'}
            </Text>
            <Button variant="secondary" size="sm" onPress={() => router.push('/(auth)/account')}>
              {email ? 'Account' : 'Sign in to Yu'}
            </Button>
          </View>
        </>
      )}
    />
  );
}
