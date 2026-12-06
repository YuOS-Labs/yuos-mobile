/**
 * TodayLoadError — shown when a Today screen could not load its data.
 *
 * Distinguishes a failed fetch from a genuinely empty list: without it a
 * network error looks identical to "you have nothing here yet", which
 * silently hides the user's data and offers no way to recover.
 */
import { View, Text, Pressable } from 'react-native';
import { Icon, type IconName } from '../ui/Icon';
import { useThemeColors } from '../../hooks/useThemeColors';

interface Props {
  /** What failed to load, e.g. "events". Used in the message. */
  subject: string;
  message?: string;
  onRetry: () => void;
  retrying?: boolean;
}

export default function TodayLoadError({ subject, message, onRetry, retrying = false }: Props) {
  const colors = useThemeColors();

  return (
    <View className="items-center justify-center px-8 py-16">
      <Icon name="cloud_off" size={44} color={colors.ink.muted} />

      <Text className="mt-3 text-body font-medium text-ink-primary dark:text-dark-ink-primary text-center">
        Couldn&apos;t load {subject}
      </Text>

      <Text className="mt-1 text-caption text-ink-tertiary dark:text-dark-ink-tertiary text-center">
        {message || 'Check your connection and try again.'}
      </Text>

      <Pressable
        onPress={onRetry}
        disabled={retrying}
        accessibilityRole="button"
        accessibilityLabel={`Retry loading ${subject}`}
        accessibilityState={{ disabled: retrying, busy: retrying }}
        className="mt-5 min-h-[44px] justify-center rounded-xl border border-border-strong dark:border-dark-border-subtle px-6 active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
        style={retrying ? { opacity: 0.5 } : undefined}
      >
        <Text className="text-body-medium text-ink-primary dark:text-dark-ink-primary">
          {retrying ? 'Retrying…' : 'Try Again'}
        </Text>
      </Pressable>
    </View>
  );
}
