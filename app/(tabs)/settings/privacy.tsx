import { View, Text, Pressable, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { router } from 'expo-router';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { PRIVACY_SECTIONS } from '../../../constants/privacy';

const ICONS = {
  computer: 'computer',
  phone: 'smartphone',
  ai: 'cloud',
  disconnect: 'link_off',
} as const;

export default function PrivacyScreen() {
  const wide = useWide();
  const colors = useThemeColors();

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <View className="flex-row items-center gap-3 px-6 py-3.5">
        {!wide && (
          <Pressable onPress={() => router.back()} className="p-1">
            <Icon name="arrow_back" size={24} color={colors.ink.primary} />
          </Pressable>
        )}
        <View className="flex-1">
          <Text className="text-[28px] font-bold tracking-tight text-ink-primary dark:text-dark-ink-primary">
            Privacy
          </Text>
          <Text className="mt-0.5 text-sm text-ink-tertiary dark:text-dark-ink-tertiary">
            How Yu handles your data
          </Text>
        </View>
      </View>

      <ScrollView contentContainerClassName="px-5 pb-10" showsVerticalScrollIndicator={false}>
        {PRIVACY_SECTIONS.map((section) => (
          <View
            key={section.key}
            className="mt-3 flex-row gap-3 rounded-2xl border border-border-subtle dark:border-dark-border bg-surface-raised dark:bg-dark-surface-raised p-4"
          >
            <View
              className="h-9 w-9 rounded-xl items-center justify-center"
              style={{ backgroundColor: colors.primary[100] }}
            >
              <Icon name={ICONS[section.key]} size={20} color={colors.primary[600]} />
            </View>
            <View className="flex-1">
              <Text className="text-body-medium font-medium text-ink-primary dark:text-dark-ink-primary">
                {section.title}
              </Text>
              <Text className="mt-1 text-caption text-ink-tertiary dark:text-dark-ink-tertiary">
                {section.description}
              </Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
