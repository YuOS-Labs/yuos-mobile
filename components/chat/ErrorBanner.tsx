import { View, Text, Pressable } from 'react-native';
import { Icon, type IconName } from '../ui/Icon';
import { cn } from '../../lib/utils';
import { useThemeColors } from '../../hooks/useThemeColors';

interface Props {
  message: string;
  onDismiss?: () => void;
  onRetry?: () => void;
  className?: string;
}

export function ErrorBanner({ message, onDismiss, onRetry, className }: Props) {
  const colors = useThemeColors();
  return (
    <View
      className={cn(
        'mx-4 mb-2 flex-row items-center gap-2 rounded-xl bg-status-error-bg border border-status-error-border px-4 py-3 dark:bg-dark-status-error-bg dark:border-dark-status-error-border',
        className,
      )}
    >
      <Icon
        name="error"
        size={18}
        color={colors.status.error}
        accessible={false}
      />
      <Text className="flex-1 text-body text-status-error dark:text-dark-status-error" numberOfLines={2}>
        {message}
      </Text>
      {onRetry && (
        <Pressable
          onPress={onRetry}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Retry"
          className="rounded-lg border border-status-error-border dark:border-dark-status-error-border px-2.5 py-1"
        >
          <Text className="text-body-medium text-primary-600 dark:text-dark-primary-600">Retry</Text>
        </Pressable>
      )}
      {onDismiss && (
        <Pressable
          onPress={onDismiss}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Dismiss error"
          className="min-w-[44px] min-h-[44px] items-center justify-center"
        >
          <Icon name="close" size={18} color={colors.status.error} accessible={false} />
        </Pressable>
      )}
    </View>
  );
}
