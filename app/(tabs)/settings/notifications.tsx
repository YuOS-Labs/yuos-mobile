import { View, Text, Pressable, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { router } from 'expo-router';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { NotificationInbox } from '../../../components/notifications/NotificationInbox';

export default function NotificationsScreen() {
  const wide = useWide();
  const colors = useThemeColors();

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <View className="flex-row items-center gap-3 px-6 py-3.5">
        {!wide && (
          <Pressable onPress={() => router.back()} className="p-1" accessibilityLabel="Back">
            <Icon name="arrow_back" size={24} color={colors.ink.primary} />
          </Pressable>
        )}
        <View className="flex-1">
          <Text className="text-[28px] font-bold tracking-tight text-ink-primary dark:text-dark-ink-primary">
            Notifications
          </Text>
          <Text className="mt-0.5 text-sm text-ink-tertiary dark:text-dark-ink-tertiary">
            Updates from your computer
          </Text>
        </View>
      </View>

      <ScrollView className="px-6 pt-2" contentContainerStyle={{ paddingBottom: 40 }}>
        <NotificationInbox />
      </ScrollView>
    </SafeAreaView>
  );
}
