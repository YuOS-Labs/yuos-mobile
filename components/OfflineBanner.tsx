import { Text } from 'react-native';
import ReAnimated, { FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { useThemeColors } from '../hooks/useThemeColors';
import { TOP_BAR } from './layout/Page';
import { Raised } from './ui/Glass';
import { Icon } from './ui/Icon';
import { rise } from './ui/motion';

export default function OfflineBanner() {
  const { isConnected } = useNetworkStatus();
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  if (isConnected !== false) return null;
  return (
    <ReAnimated.View
      pointerEvents="none"
      entering={rise(0, -24)}
      exiting={FadeOutUp}
      style={{ position: 'absolute', top: insets.top + TOP_BAR + 4, alignSelf: 'center', zIndex: 9999 }}
      accessibilityRole="alert"
    >
      <Raised radius={18} style={{ height: 36, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 }}>
        <Icon name="wifi_off" size={16} color={colors.status.error} />
        <Text className="text-[14px] font-medium text-ink-primary dark:text-dark-ink-primary">No internet connection</Text>
      </Raised>
    </ReAnimated.View>
  );
}
