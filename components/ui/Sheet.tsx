/** The bottom sheet: floats up over the page, follows the finger, and drops away. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import ReAnimated, {
  interpolate,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from './Icon';
import { Tap, Tick } from './motion';
import { DURATION, EASING, SPRING } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';

/** Gap between the sheet and the edges of the screen. */
const INSET = 8;

/** What a sheet is about, for as long as the sheet takes to leave. */
export function useKept<T>(value: T | null): T | null {
  const [kept, setKept] = useState(value);
  if (value && value !== kept) setKept(value);
  return value ?? kept;
}

export function Sheet({ open, onClose, onGone, children }: {
  open: boolean;
  onClose: () => void;
  /** Called once the sheet is off the screen, when the system can present something else. */
  onGone?: () => void;
  children: ReactNode;
}) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const keyboard = useReanimatedKeyboardAnimation();
  // The sheet stays up until it has finished leaving.
  const [up, setUp] = useState(open);
  if (open && !up) setUp(true);

  const height = useSharedValue(windowHeight);
  /** 0 is fully up, 1 fully away. */
  const away = useSharedValue(1);
  const scrolled = useSharedValue(0);
  const from = useSharedValue(0);

  const shown = useRef(false);
  const rise = () => {
    shown.current = true;
    away.value = withSpring(0, SPRING.gentle);
  };
  const gone = () => {
    shown.current = false;
    setUp(false);
    if (Platform.OS !== 'ios') onGone?.();
  };
  useEffect(() => {
    if (!shown.current) return;
    if (open) rise();
    else {
      away.value = withTiming(1, { duration: DURATION.base, easing: EASING.standard }, (done) => {
        if (done) runOnJS(gone)();
      });
    }
  }, [open]);

  const scroll = Gesture.Native();
  const drag = Gesture.Pan()
    .activeOffsetY([-10000, 8])
    .failOffsetX([-24, 24])
    .simultaneousWithExternalGesture(scroll)
    .onStart((e) => {
      from.value = e.translationY;
    })
    .onUpdate((e) => {
      if (scrolled.value > 0) from.value = e.translationY;
      away.value = Math.max(0, (e.translationY - from.value) / height.value);
    })
    .onEnd((e) => {
      if (away.value > 0.35 || (away.value > 0.02 && e.velocityY > 700)) runOnJS(onClose)();
      else away.value = withSpring(0, SPRING.default);
    });

  const onScroll = useAnimatedScrollHandler((e) => {
    scrolled.value = e.contentOffset.y;
  });
  const scrim = useAnimatedStyle(() => ({ opacity: interpolate(away.value, [0, 1], [1, 0]) }));
  const sheet = useAnimatedStyle(() => ({
    maxHeight: windowHeight - insets.top - INSET * 3 + keyboard.height.value,
    marginBottom: INSET - keyboard.height.value,
    transform: [{ translateY: away.value * (height.value + INSET * 2) }],
  }));

  return (
    <Modal
      visible={up}
      transparent
      statusBarTranslucent
      animationType="none"
      onRequestClose={onClose}
      onShow={rise}
      onDismiss={onGone}
    >
      <GestureHandlerRootView style={{ flex: 1, justifyContent: 'flex-end' }}>
        <ReAnimated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(8, 8, 12, 0.32)' }, scrim]}>
          <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        </ReAnimated.View>
        <GestureDetector gesture={drag}>
          <ReAnimated.View
            onLayout={(e) => {
              height.value = e.nativeEvent.layout.height;
            }}
            style={[
              {
                alignSelf: 'center',
                width: Math.min(windowWidth - INSET * 2, 560),
                borderRadius: 34,
                borderCurve: 'continuous',
                backgroundColor: colors.surface.raised,
                shadowColor: '#000',
                shadowOpacity: 0.2,
                shadowRadius: 30,
                shadowOffset: { width: 0, height: 10 },
              },
              sheet,
            ]}
          >
            <View
              style={{
                alignSelf: 'center',
                width: 36,
                height: 5,
                borderRadius: 3,
                marginTop: 8,
                marginBottom: 6,
                backgroundColor: colors.glass.rule,
              }}
            />
            <GestureDetector gesture={scroll}>
              <ReAnimated.ScrollView
                onScroll={onScroll}
                scrollEventThrottle={16}
                keyboardShouldPersistTaps="handled"
                bounces={false}
                showsVerticalScrollIndicator={false}
                style={{ flexGrow: 0, borderBottomLeftRadius: 34, borderBottomRightRadius: 34 }}
                contentContainerStyle={{ paddingTop: 4, paddingBottom: 20 }}
              >
                {children}
              </ReAnimated.ScrollView>
            </GestureDetector>
          </ReAnimated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  );
}

export function SheetTitle({ children }: { children: string }) {
  return (
    <Text className="px-6 pb-2 pt-2 text-[20px] font-bold tracking-[-0.02em] text-ink-primary dark:text-dark-ink-primary" numberOfLines={2}>
      {children}
    </Text>
  );
}

export function SheetRow({
  icon,
  leading,
  label,
  detail,
  onPress,
  selected,
  destructive,
  disabled,
  textStyle,
}: {
  icon?: IconName;
  leading?: ReactNode;
  label: string;
  detail?: string;
  onPress: () => void;
  selected?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  textStyle?: object;
}) {
  const colors = useThemeColors();
  return (
    <Tap
      onPress={onPress}
      disabled={disabled}
      scaleTo={0.98}
      className="mx-2 min-h-[50px] flex-row items-center gap-3.5 px-4 py-2.5"
      style={{ opacity: disabled ? 0.4 : 1 }}
      accessibilityLabel={label}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
    >
      {leading ?? (icon ? <Icon name={icon} size={22} color={destructive ? colors.status.error : colors.ink.secondary} /> : null)}
      <View className="min-w-0 flex-1">
        <Text
          className={`text-[16px] ${destructive ? 'text-status-error dark:text-dark-status-error' : 'text-ink-primary dark:text-dark-ink-primary'}`}
          style={textStyle}
          numberOfLines={1}
        >
          {label}
        </Text>
        {detail ? (
          <Text className="mt-0.5 text-small text-ink-tertiary dark:text-dark-ink-tertiary" numberOfLines={1}>{detail}</Text>
        ) : null}
      </View>
      {selected && <Tick size={22} color={colors.primary[500]} />}
    </Tap>
  );
}

/** A row that takes a name and submits it. */
export function SheetField({
  icon,
  placeholder,
  initial = '',
  autoFocus,
  onSubmit,
}: {
  icon: IconName;
  placeholder: string;
  initial?: string;
  autoFocus?: boolean;
  onSubmit: (value: string) => void;
}) {
  const colors = useThemeColors();
  const [value, setValue] = useState(initial);
  return (
    <View className="mx-2 min-h-[50px] flex-row items-center gap-3.5 px-4">
      <Icon name={icon} size={22} color={colors.ink.secondary} />
      <TextInput
        value={value}
        onChangeText={setValue}
        placeholder={placeholder}
        placeholderTextColor={colors.ink.muted}
        autoFocus={autoFocus}
        selectTextOnFocus
        returnKeyType="done"
        onSubmitEditing={() => {
          if (!value.trim()) return;
          setValue('');
          onSubmit(value.trim());
        }}
        className="flex-1 py-3 text-[16px] text-ink-primary dark:text-dark-ink-primary"
        accessibilityLabel={placeholder}
      />
    </View>
  );
}
