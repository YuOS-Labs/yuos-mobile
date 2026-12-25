/**
 * TodayLoadError — shown when a Today screen could not load its data.
 *
 * Distinguishes a failed fetch from a genuinely empty list: without it a
 * network error looks identical to "you have nothing here yet", which
 * silently hides the user's data and offers no way to recover.
 */
import { Text } from 'react-native';
import { Button } from '../ui/button';
import { Icon } from '../ui/Icon';
import { Appear } from '../ui/motion';
import { useThemeColors } from '../../hooks/useThemeColors';

interface Props {
  /** What failed to load, e.g. "events". Used in the message. */
  subject: string;
  message?: string;
  onRetry: () => void;
  retrying?: boolean;
}

export default function TodayLoadError({ subject, message, onRetry, retrying }: Props) {
  const colors = useThemeColors();

  return (
    <Appear style={{ alignItems: 'center', paddingHorizontal: 32, paddingVertical: 56 }}>
      <Icon name="cloud_off" size={40} color={colors.ink.muted} />
      <Text className="mt-3 text-center text-[17px] font-semibold text-ink-primary dark:text-dark-ink-primary">
        Couldn&apos;t load {subject}
      </Text>
      <Text className="mb-5 mt-1 text-center text-[14px] text-ink-tertiary dark:text-dark-ink-tertiary">
        {message || 'Check your connection and try again.'}
      </Text>
      <Button variant="secondary" size="sm" loading={retrying} onPress={onRetry}>Try again</Button>
    </Appear>
  );
}
