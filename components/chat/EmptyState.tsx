import { View, Text, Pressable, Image } from 'react-native';
import { Icon, type IconName } from '../ui/Icon';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useAuthStore } from '../../stores/authStore';

const YU_LOGO = require('../../assets/icon.png');

interface Props {
  onSuggestionPress?: (text: string) => void;
  /** The coding agent the chat will be with, when it isn't Yu. */
  agentName?: string;
}

interface Suggestion {
  icon: IconName;
  text: string;
}

const SUGGESTIONS: Suggestion[] = [
  { icon: 'event_available', text: "What's on my schedule today?" },
  { icon: 'check_circle', text: 'What are my pending to-dos?' },
  { icon: 'notifications', text: 'Remind me to stretch in an hour' },
  { icon: 'laptop', text: 'What is running on my computer?' },
];

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function EmptyState({ onSuggestionPress, agentName }: Props) {
  const colors = useThemeColors();
  const hostname = useAuthStore((s) => s.computer?.hostname);
  const greeting = getGreeting();

  if (agentName) {
    return (
      <View className="flex-1 items-center justify-center px-4 pb-20">
        <Text className="text-[28px] font-bold tracking-tight text-ink-primary dark:text-dark-ink-primary">
          {agentName}
        </Text>
      </View>
    );
  }

  return (
    <View className="flex-1 items-center justify-center px-4 pb-20">
      {/* Yu logo */}
      <Image
        source={YU_LOGO}
        style={{ width: 56, height: 56, marginBottom: 16, borderRadius: 16 }}
        resizeMode="contain"
        accessibilityLabel="Yu logo"
      />

      {/* Greeting */}
      <Text
        className="mb-2 text-[28px] font-bold tracking-tight text-ink-primary dark:text-dark-ink-primary">
        {greeting}
      </Text>
      <Text className="mb-2 text-body text-ink-secondary dark:text-dark-ink-secondary">
        {hostname ? `Connected to ${hostname}. How can I help?` : 'How can I help you today?'}
      </Text>
      <Text className="mb-6 text-caption text-ink-tertiary dark:text-dark-ink-tertiary text-center max-w-[300px]">
        I run on your own computer — chats, to-dos, and calendar stay with you.
      </Text>

      {/* Suggestion chips */}
      <View className="w-full gap-2" style={{ maxWidth: 320 }}>
        {SUGGESTIONS.map((suggestion, index) => (
          <Pressable
            key={index}
            onPress={() => onSuggestionPress?.(suggestion.text)}
            accessibilityRole="button"
            accessibilityLabel={suggestion.text}
            accessibilityHint="Sends this message"
            className="flex-row items-center gap-3 rounded-xl border border-border bg-surface-raised px-4 py-3 active:bg-surface-sunken dark:border-dark-border dark:bg-dark-surface-raised dark:active:bg-dark-surface-sunken"
            style={{ height: 44 }}
          >
            <Icon name={suggestion.icon} size={20} color={colors.ink.tertiary} />
            <Text
              className="flex-1 text-body-medium text-ink-primary dark:text-dark-ink-primary"
              numberOfLines={1}
            >
              {suggestion.text}
            </Text>
          </Pressable>
        ))}

      </View>
    </View>
  );
}
