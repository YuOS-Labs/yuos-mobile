import { View } from 'react-native';
import { Icon, type IconName } from './ui/Icon';
import { useLockStore } from '../stores/lockStore';
import { useThemeColors } from '../hooks/useThemeColors';

/**
 * Lightweight overlay rendered when the app is `inactive` or `background`
 * AND biometric lock is enabled. Its job is to occlude protected content
 * during the App Switcher screenshot — distinct from the real lock screen
 * (which gates re-entry on `active`).
 */
export default function PrivacyShield() {
  const showPrivacyShield = useLockStore((s) => s.showPrivacyShield);
  const status = useLockStore((s) => s.status);
  const colors = useThemeColors();

  // Don't double-render the shield when the lock screen is already up.
  if (!showPrivacyShield) return null;
  if (status === 'locked' || status === 'unlocking') return null;

  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: colors.surface.page,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9998,
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View
        style={{
          width: 88,
          height: 88,
          borderRadius: 22,
          backgroundColor: '#005CFE',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name="lock" size={48} color="#FFFFFF" />
      </View>
    </View>
  );
}
