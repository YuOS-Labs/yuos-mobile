import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ComputerList } from '../../components/ComputerList';
import { ScreenHeader } from '../../components/ui/quiet';
import { useAuthStore } from '../../stores/authStore';

export default function ComputersScreen() {
  const email = useAuthStore((s) => s.account?.email);
  const signOut = useAuthStore((s) => s.signOut);
  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <ComputerList header={(add) => <ScreenHeader title="Computers" actions={add} />} />
      <View className="flex-row items-center justify-between border-t border-glass-hairline px-gutter py-3 dark:border-dark-glass-hairline">
        <Text className="flex-1 text-[13px] text-ink-tertiary dark:text-dark-ink-tertiary" numberOfLines={1}>
          {email}
        </Text>
        <Pressable onPress={signOut} hitSlop={8} className="active:opacity-50" accessibilityRole="button">
          <Text className="text-[13px] font-medium text-ink-secondary dark:text-dark-ink-secondary">Sign out</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
