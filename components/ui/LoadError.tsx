import { Text } from 'react-native';
import { Button } from './button';
import { Icon } from './Icon';
import { Appear } from './motion';
import { useThemeColors } from '../../hooks/useThemeColors';

/** What a list says when it could not be loaded, which is not the same as being empty. */
export function LoadError({ subject, message, onRetry, retrying }: {
  /** What failed to load, e.g. "your notes". */
  subject: string;
  message?: string;
  onRetry: () => void;
  retrying?: boolean;
}) {
  const colors = useThemeColors();
  return (
    <Appear style={{ alignItems: 'center', paddingHorizontal: 32, paddingVertical: 56 }}>
      <Icon name="cloud_off" size={40} color={colors.ink.muted} />
      <Text className="mt-3 text-center text-[17px] font-semibold text-ink-primary dark:text-dark-ink-primary">
        Couldn’t load {subject}
      </Text>
      <Text className="mb-5 mt-1 text-center text-[14px] text-ink-tertiary dark:text-dark-ink-tertiary">
        {message || 'Check your connection and try again.'}
      </Text>
      <Button variant="secondary" size="sm" loading={retrying} onPress={onRetry}>Try again</Button>
    </Appear>
  );
}
