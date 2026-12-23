import { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { router } from 'expo-router';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { FAQ_ITEMS, SUPPORT_URL } from '../../../constants/help';

function FAQItem({
  question,
  answer,
}: {
  question: string;
  answer: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const colors = useThemeColors();

  return (
    <Pressable
      className="overflow-hidden rounded-2xl border border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised shadow-sm"
      onPress={() => setExpanded(!expanded)}
    >
      <View className="flex-row items-center justify-between p-4">
        <Text className="flex-1 pr-3 text-base font-medium text-ink-primary dark:text-dark-ink-primary">
          {question}
        </Text>
        <Icon
          name={expanded ? 'expand_less' : 'expand_more'}
          size={24}
          color={colors.ink.muted}
        />
      </View>
      {expanded && (
        <View className="border-t border-border-subtle dark:border-dark-border-subtle px-4 pb-4 pt-3">
          <Text className="text-sm leading-5 text-ink-secondary dark:text-dark-ink-secondary">{answer}</Text>
        </View>
      )}
    </Pressable>
  );
}

export default function HelpScreen() {
  const wide = useWide();
  const colors = useThemeColors();

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      {/* Header */}
      <View className="flex-row items-center gap-3 px-6 py-3.5">
        {!wide && (
          <Pressable onPress={() => router.back()} hitSlop={12} className="p-1" accessibilityRole="button" accessibilityLabel="Back">
            <Icon name="arrow_back" size={24} color={colors.ink.primary} />
          </Pressable>
        )}
        <View className="flex-1">
          <Text className="text-[28px] font-bold tracking-tight text-ink-primary dark:text-dark-ink-primary">
            Help Center
          </Text>
          <Text className="mt-0.5 text-sm text-ink-tertiary dark:text-dark-ink-tertiary">
            Frequently asked questions
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerClassName="px-6 pb-10"
        showsVerticalScrollIndicator={false}
      >
        {/* FAQ Section */}
        <View className="mb-6">
          <Text className="mb-3 ml-1 text-xs font-semibold uppercase tracking-widest text-ink-tertiary dark:text-dark-ink-tertiary">
            FAQ
          </Text>
          <View className="gap-3">
            {FAQ_ITEMS.map((item) => (
              <FAQItem
                key={item.question}
                question={item.question}
                answer={item.answer}
              />
            ))}
          </View>
        </View>

        {/* Contact Section */}
        <View className="mb-6">
          <Text className="mb-3 ml-1 text-xs font-semibold uppercase tracking-widest text-ink-tertiary dark:text-dark-ink-tertiary">
            Contact
          </Text>
          <View className="overflow-hidden rounded-2xl border border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised p-5 shadow-sm">
            <View className="flex-row items-center gap-3 mb-3">
              <View className="h-10 w-10 items-center justify-center rounded-xl bg-primary-600/10 dark:bg-dark-primary-500/10">
                <Icon name="email" size={22} color={colors.primary[600]} />
              </View>
              <View className="flex-1">
                <Text className="text-base font-semibold text-ink-primary dark:text-dark-ink-primary">
                  Need more help?
                </Text>
                <Text className="text-sm text-ink-tertiary dark:text-dark-ink-tertiary">
                  Ask on the Yu OS issue tracker
                </Text>
              </View>
            </View>
            <Pressable
              className="flex-row items-center justify-center gap-2 rounded-xl bg-primary-600/5 dark:bg-dark-primary-500/5 border border-primary-600/10 p-3"
              onPress={() => Linking.openURL(SUPPORT_URL)}
            >
              <Icon name="send" size={16} color={colors.primary[600]} />
              <Text className="text-sm font-medium text-primary-600 dark:text-dark-primary-500">
                Report an issue on GitHub
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
