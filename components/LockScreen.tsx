import { StyleSheet, View } from 'react-native';
import ReAnimated, { withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DURATION, EASING } from '../constants/motion';
import { requestBiometricUnlock } from '../hooks/useBiometricLock';
import { useThemeColors } from '../hooks/useThemeColors';
import { useBiometricLabel } from '../lib/biometricLabel';
import { useLockStore } from '../stores/lockStore';
import { Button } from './ui/button';
import { YuMark } from './ui/YuMark';

/** Gives way to the app behind it as if one walked through. */
const open = () => {
  'worklet';
  const timing = { duration: DURATION.slow, easing: EASING.standard };
  return {
    initialValues: { opacity: 1, transform: [{ scale: 1 }] },
    animations: { opacity: withTiming(0, timing), transform: [{ scale: withTiming(1.12, timing) }] },
  };
};

/** Covers the app while it is locked. `useBiometricLock` does the asking. */
export default function LockScreen() {
  const status = useLockStore((s) => s.status);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const label = useBiometricLabel();
  if (status !== 'locked' && status !== 'unlocking') return null;

  const unlocking = status === 'unlocking';
  return (
    <ReAnimated.View
      exiting={open}
      style={[StyleSheet.absoluteFill, { zIndex: 9999, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface.page }]}
      accessibilityRole="alert"
      accessibilityLabel="App locked"
    >
      <YuMark size={72} thinking={unlocking} />
      <View style={{ position: 'absolute', bottom: insets.bottom + 20, width: '100%', maxWidth: 400, paddingHorizontal: 26 }}>
        <Button className="h-[52px]" loading={unlocking} onPress={() => requestBiometricUnlock().catch(() => {})}>
          {`Unlock with ${label}`}
        </Button>
      </View>
    </ReAnimated.View>
  );
}
