import { View, Text, Pressable, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { cn } from '../../../lib/utils';
import { useSettingsStore } from '../../../stores/settingsStore';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import type { ColorSchemePreference } from '../../../stores/settingsStore';

const THEME_OPTIONS: { value: ColorSchemePreference; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

export default function AppearanceScreen() {
  const wide = useWide();
  const colors = useThemeColors();
  const colorSchemePref = useSettingsStore((s) => s.colorScheme);
  const setColorSchemePref = useSettingsStore((s) => s.setColorScheme);

  const handleThemeChange = (value: ColorSchemePreference) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setColorSchemePref(value);
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      {/* Header */}
      <View className="flex-row items-center gap-3 px-4 py-3">
        {!wide && (
          <Pressable
            onPress={() => router.back()}
            className="h-10 w-10 items-center justify-center rounded-full active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Icon name="arrow_back" size={24} color={colors.ink.primary} />
          </Pressable>
        )}
        <Text className="text-title font-semibold text-ink-primary dark:text-dark-ink-primary">
          Appearance
        </Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <View className="mx-4 mt-4 rounded-xl border border-border-subtle dark:border-dark-border bg-surface-raised dark:bg-dark-surface-raised overflow-hidden p-4">
          <Text className="text-body-medium text-ink-primary dark:text-dark-ink-primary mb-3">
            Theme
          </Text>
          <View className="flex-row h-9 rounded-lg bg-surface-sunken dark:bg-dark-surface-sunken p-0.5">
            {THEME_OPTIONS.map((option) => {
              const isSelected = colorSchemePref === option.value;
              return (
                <Pressable
                  key={option.value}
                  className={cn(
                    'flex-1 items-center justify-center rounded-md',
                    isSelected && 'bg-surface-raised dark:bg-dark-surface-raised shadow-sm',
                  )}
                  onPress={() => handleThemeChange(option.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={option.label}
                >
                  <Text
                    className={cn(
                      'text-caption font-medium',
                      isSelected
                        ? 'text-ink-primary dark:text-dark-ink-primary'
                        : 'text-ink-muted dark:text-dark-ink-muted',
                    )}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
