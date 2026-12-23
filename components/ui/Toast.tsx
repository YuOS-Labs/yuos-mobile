import { View, Text, Pressable } from 'react-native';
import Animated, { FadeInDown, FadeOutUp, LinearTransition } from 'react-native-reanimated';
import { Icon, type IconName } from './Icon';
import { useToastStore, type Toast as ToastItem, type ToastType } from '../../stores/toastStore';
import { useThemeColors } from '../../hooks/useThemeColors';
import { SPRING, DURATION } from '../../constants/motion';

const ICON_MAP: Record<ToastType, IconName> = {
  success: 'check_circle',
  error: 'error',
  warning: 'warning',
  info: 'info',
};

function SingleToast({ toast }: { toast: ToastItem }) {
  const colors = useThemeColors();
  const dismiss = useToastStore((s) => s.dismiss);

  const bgClass =
    toast.type === 'error' ? 'bg-status-error-bg dark:bg-dark-status-error-bg border-status-error-border dark:border-dark-status-error-border' :
    toast.type === 'success' ? 'bg-status-success-bg dark:bg-dark-status-success-bg border-status-success-border dark:border-dark-status-success-border' :
    toast.type === 'warning' ? 'bg-status-warning-bg dark:bg-dark-status-warning-bg border-status-warning-border dark:border-dark-status-warning-border' :
    'bg-status-info-bg dark:bg-dark-status-info-bg border-status-info-border dark:border-dark-status-info-border';

  const iconColor =
    toast.type === 'error' ? colors.status.error :
    toast.type === 'success' ? colors.status.success :
    toast.type === 'warning' ? colors.status.warning :
    colors.status.info;

  const textClass =
    toast.type === 'error' ? 'text-status-error dark:text-dark-status-error' :
    toast.type === 'success' ? 'text-status-success dark:text-dark-status-success' :
    toast.type === 'warning' ? 'text-status-warning dark:text-dark-status-warning' :
    'text-status-info dark:text-dark-status-info';

  return (
    <Animated.View
      entering={FadeInDown.springify().damping(SPRING.default.damping!).stiffness(SPRING.default.stiffness!)}
      exiting={FadeOutUp.duration(DURATION.fast)}
      layout={LinearTransition.springify().damping(SPRING.default.damping!).stiffness(SPRING.default.stiffness!)}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <View className={`mx-4 mb-2 flex-row items-center gap-2 rounded-lg border px-4 py-3 shadow-md ${bgClass}`}>
        <Icon name={ICON_MAP[toast.type]} size={18} color={iconColor} accessible={false} />
        <Text className={`flex-1 text-sm font-medium ${textClass}`} numberOfLines={3}>
          {toast.message}
        </Text>
        <Pressable
          onPress={() => dismiss(toast.id)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          className="min-w-[32px] min-h-[32px] items-center justify-center"
        >
          <Icon name="close" size={16} color={iconColor} accessible={false} />
        </Pressable>
      </View>
    </Animated.View>
  );
}

/** Render this once at the root of your app layout */
export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  if (toasts.length === 0) return null;

  return (
    <View className="absolute left-0 right-0 top-14 z-50 w-full max-w-md self-center" pointerEvents="box-none">
      {toasts.map((t) => (
        <SingleToast key={t.id} toast={t} />
      ))}
    </View>
  );
}
