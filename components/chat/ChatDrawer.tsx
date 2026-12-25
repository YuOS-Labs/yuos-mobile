import { useEffect, type ReactNode } from 'react';
import { Keyboard, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import ReAnimated, { Extrapolation, interpolate, runOnJS, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { SPRING } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { withAlpha } from '../../lib/color';
import { DRAWER, drawer } from '../layout/drawer';

/** A phone's chat list, under the conversation: the page slides aside to uncover it, by hand or by button. A tablet's stands beside it. */
export function ChatDrawer({ wide, open, onMove, list, children }: {
  wide: boolean;
  open: boolean;
  onMove: (open: boolean) => void;
  list: ReactNode;
  children: ReactNode;
}) {
  const colors = useThemeColors();
  const reach = useWindowDimensions().width * DRAWER;
  const from = useSharedValue(0);

  useEffect(() => {
    if (open) Keyboard.dismiss();
    drawer.value = withSpring(open ? 1 : 0, SPRING.gentle);
  }, [open]);
  useEffect(() => () => { drawer.value = 0; }, []);

  const pan = Gesture.Pan()
    .enabled(!wide)
    .activeOffsetX(open ? [-16, 10_000] : [-10_000, 16])
    .failOffsetY([-14, 14])
    .onStart(() => {
      from.value = drawer.value;
    })
    .onUpdate((e) => {
      drawer.value = Math.min(1, Math.max(0, from.value + e.translationX / reach));
    })
    .onEnd((e) => {
      const next = Math.abs(e.velocityX) > 500 ? e.velocityX > 0 : drawer.value > 0.5;
      drawer.value = withSpring(next ? 1 : 0, { ...SPRING.gentle, velocity: e.velocityX / reach });
      if (next !== open) runOnJS(onMove)(next);
    });

  const page = useAnimatedStyle(() => ({
    borderRadius: interpolate(drawer.value, [0, 0.12], [0, 44], Extrapolation.CLAMP),
    transform: [{ translateX: drawer.value * reach }],
  }));
  const under = useAnimatedStyle(() => ({
    opacity: interpolate(drawer.value, [0, 1], [0.3, 1]),
    transform: [{ translateX: (drawer.value - 1) * 56 }],
  }));
  const veil = useAnimatedStyle(() => ({ opacity: drawer.value }));

  return (
    <GestureDetector gesture={pan}>
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: wide ? colors.surface.page : colors.surface.sunken }}>
        {wide ? list : (
          <ReAnimated.View
            style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, width: reach }, under]}
            accessibilityElementsHidden={!open}
          >
            {list}
          </ReAnimated.View>
        )}
        <ReAnimated.View style={[{ flex: 1, overflow: 'hidden', borderCurve: 'continuous', backgroundColor: colors.surface.page }, page]}>
          {children}
          <ReAnimated.View
            pointerEvents={open ? 'auto' : 'none'}
            accessibilityViewIsModal={open}
            style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(colors.surface.page, 0.5) }, veil]}
          >
            <Pressable style={{ flex: 1 }} onPress={() => onMove(false)} accessibilityRole="button" accessibilityLabel="Close chats" />
          </ReAnimated.View>
        </ReAnimated.View>
      </View>
    </GestureDetector>
  );
}
