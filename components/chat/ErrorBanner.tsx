import { Text } from 'react-native';
import ReAnimated from 'react-native-reanimated';
import { useThemeColors } from '../../hooks/useThemeColors';
import { Icon } from '../ui/Icon';
import { Button } from '../ui/button';
import { Raised } from '../ui/Glass';
import { arrive, depart } from '../ui/motion';
import { IconButton } from '../ui/quiet';

export function ErrorBanner({ message, onDismiss, onRetry }: {
  message: string;
  onDismiss: () => void;
  onRetry?: () => void;
}) {
  const colors = useThemeColors();
  return (
    <ReAnimated.View entering={arrive} exiting={depart} style={{ marginHorizontal: 16, marginBottom: 10 }} accessibilityRole="alert">
      <Raised radius={24} style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingLeft: 16, paddingRight: 8 }}>
        <Icon name="error" size={20} color={colors.status.error} />
        <Text className="flex-1 text-[15px] leading-5 text-ink-primary dark:text-dark-ink-primary" numberOfLines={3}>
          {message}
        </Text>
        {onRetry && <Button variant="secondary" size="sm" onPress={onRetry}>Retry</Button>}
        <IconButton icon="close" size={18} onPress={onDismiss} label="Dismiss" />
      </Raised>
    </ReAnimated.View>
  );
}
