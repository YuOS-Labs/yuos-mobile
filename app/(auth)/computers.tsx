import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ComputerList } from '../../components/ComputerList';
import { Button } from '../../components/ui/button';
import { Edge } from '../../components/ui/Glass';
import { useAuthStore } from '../../stores/authStore';

export default function ComputersScreen() {
  const insets = useSafeAreaInsets();
  const email = useAuthStore((s) => s.account?.email);
  const signOut = useAuthStore((s) => s.signOut);
  return (
    <ComputerList
      footer={
        <>
          <Edge side="bottom" height={insets.bottom + 100} />
          <View
            className="w-full max-w-column flex-row items-center gap-4 self-center px-gutter"
            style={{ position: 'absolute', bottom: insets.bottom + 10 }}
          >
            <Text className="flex-1 text-[15px] text-ink-tertiary dark:text-dark-ink-tertiary" numberOfLines={1}>
              {email}
            </Text>
            <Button variant="secondary" size="sm" onPress={signOut}>Sign out</Button>
          </View>
        </>
      }
    />
  );
}
