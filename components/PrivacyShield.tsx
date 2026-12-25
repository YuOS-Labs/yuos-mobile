import { StyleSheet } from 'react-native';
import ReAnimated, { FadeOut } from 'react-native-reanimated';
import { DURATION } from '../constants/motion';
import { useThemeColors } from '../hooks/useThemeColors';
import { useLockStore } from '../stores/lockStore';
import { YuMark } from './ui/YuMark';

/**
 * Hides the app from the App Switcher while biometric lock is on. It must be
 * there at once: the system takes its picture as the app leaves the front.
 */
export default function PrivacyShield() {
  const shown = useLockStore((s) => s.showPrivacyShield && s.status !== 'locked' && s.status !== 'unlocking');
  const colors = useThemeColors();
  if (!shown) return null;
  return (
    <ReAnimated.View
      exiting={FadeOut.duration(DURATION.fast)}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { zIndex: 9998, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface.page }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <YuMark size={72} />
    </ReAnimated.View>
  );
}
