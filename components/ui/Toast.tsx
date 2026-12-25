import { Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import ReAnimated, {
  LinearTransition,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DURATION, EASING, SPRING } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useToastStore, type Toast } from '../../stores/toastStore';
import { Raised } from './Glass';
import { Icon, type IconName } from './Icon';

const ICONS: Record<Toast['type'], IconName> = {
  success: 'check_circle.fill',
  error: 'error',
  warning: 'warning',
  info: 'info',
};

const SHIFT = LinearTransition.duration(DURATION.slow).easing(EASING.out);

const drop = () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: -60 }, { scale: 0.9 }] },
    animations: {
      opacity: withTiming(1, { duration: DURATION.fast }),
      transform: [{ translateY: withSpring(0, SPRING.default) }, { scale: withSpring(1, SPRING.default) }],
    },
  };
};
const lift = () => {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ translateY: 0 }] },
    animations: {
      opacity: withTiming(0, { duration: DURATION.base }),
      transform: [{ translateY: withTiming(-40, { duration: DURATION.base }) }],
    },
  };
};

function Note({ toast }: { toast: Toast }) {
  const { status } = useThemeColors();
  const dismiss = () => useToastStore.getState().dismiss(toast.id);
  const pulled = useSharedValue(0);
  const swipe = Gesture.Pan()
    .onUpdate((e) => {
      pulled.value = e.translationY < 0 ? e.translationY : e.translationY / 6;
    })
    .onEnd((e) => {
      if (e.translationY < -20 || e.velocityY < -400) runOnJS(dismiss)();
      else pulled.value = withSpring(0, SPRING.default);
    });
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: pulled.value }] }));

  return (
    <ReAnimated.View entering={drop} exiting={lift} layout={SHIFT}>
      <GestureDetector gesture={swipe}>
        <ReAnimated.View style={style} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Raised radius={24} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingLeft: 14, paddingRight: 18 }}>
            <Icon name={ICONS[toast.type]} size={20} color={status[toast.type]} />
            <Text className="shrink text-[15px] font-medium leading-5 text-ink-primary dark:text-dark-ink-primary" numberOfLines={4}>
              {toast.message}
            </Text>
          </Raised>
        </ReAnimated.View>
      </GestureDetector>
    </ReAnimated.View>
  );
}

/** Rendered once, over all pages. */
export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', top: insets.top + 4, left: 16, right: 16, alignItems: 'center', gap: 8, zIndex: 50 }}
    >
      {toasts.map((toast) => (
        <Note key={toast.id} toast={toast} />
      ))}
    </View>
  );
}
