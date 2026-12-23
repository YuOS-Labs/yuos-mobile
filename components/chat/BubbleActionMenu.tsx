import { useEffect, useMemo } from 'react';
import {
  Modal,
  Pressable,
  View,
  Text,
  useWindowDimensions,
  StyleSheet,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  runOnJS,
} from 'react-native-reanimated';
import { Icon, type IconName } from '../ui/Icon';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type BubbleAction = 'copy' | 'select' | 'delete';

export interface BubbleAnchor {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Props {
  anchor: BubbleAnchor | null;
  visible: boolean;
  actions: BubbleAction[];
  onClose: () => void;
  onPick: (id: BubbleAction) => void;
}

const ACTION_META: Record<
  BubbleAction,
  { label: string; icon: IconName; danger?: boolean }
> = {
  copy: { label: '复制', icon: 'content_copy' },
  select: { label: '多选', icon: 'checklist' },
  delete: { label: '删除', icon: 'delete', danger: true },
};

const MENU_H_PADDING = 4;
const MENU_V_PADDING = 10;
const ITEM_W = 62;
const ITEM_H = 54;
const ARROW = 6;
const GAP = 8;
const SCREEN_MARGIN = 14;

export function BubbleActionMenu({ anchor, visible, actions, onClose, onPick }: Props) {
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();

  const scale = useSharedValue(0.85);
  const opacity = useSharedValue(0);

  const layout = useMemo(() => {
    if (!anchor) return null;
    const menuW = actions.length * ITEM_W + MENU_H_PADDING * 2;
    const menuH = ITEM_H + MENU_V_PADDING * 2;

    const centerX = anchor.x + anchor.w / 2;
    const spaceAbove = anchor.y - insets.top - SCREEN_MARGIN;
    const above = spaceAbove >= menuH + GAP + ARROW;
    const top = above
      ? anchor.y - menuH - GAP - ARROW
      : anchor.y + anchor.h + GAP + ARROW;

    let left = centerX - menuW / 2;
    left = Math.max(SCREEN_MARGIN, Math.min(left, screen.width - menuW - SCREEN_MARGIN));
    const arrowLeft = Math.max(
      ARROW,
      Math.min(centerX - left - ARROW, menuW - ARROW * 3),
    );

    return { menuW, menuH, top, left, above, arrowLeft };
  }, [anchor, actions.length, insets.top, screen.width]);

  const menuAnimStyle = useAnimatedStyle<ViewStyle>(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  // Drive enter animation whenever we become visible
  useEffect(() => {
    if (!visible) return;
    opacity.value = withTiming(1, { duration: 140 });
    scale.value = withSpring(1, { damping: 18, stiffness: 260, mass: 0.5 });
  }, [visible, opacity, scale]);

  if (!visible || !anchor || !layout) return null;

  const handleClose = () => {
    opacity.value = withTiming(0, { duration: 100 });
    scale.value = withTiming(0.9, { duration: 100 }, finished => {
      if (finished) runOnJS(onClose)();
    });
  };

  const handlePick = (id: BubbleAction) => {
    onPick(id);
    handleClose();
  };

  return (
    <Modal transparent visible animationType="none" onRequestClose={handleClose}>
      <Pressable style={styles.backdrop} onPress={handleClose}>
        <Animated.View
          style={[
            styles.menu,
            {
              top: layout.top,
              left: layout.left,
              width: layout.menuW,
              height: layout.menuH,
            },
            menuAnimStyle,
          ]}
        >
          {actions.map(id => {
            const meta = ACTION_META[id];
            return (
              <Pressable
                key={id}
                onPress={() => handlePick(id)}
                style={({ pressed }) => ({
                  width: ITEM_W,
                  height: ITEM_H,
                  opacity: pressed ? 0.55 : 1,
                })}
                android_ripple={{ color: '#ffffff22', borderless: false }}
              >
                <View style={styles.item}>
                  <Icon
                    name={meta.icon}
                    size={20}
                    color={meta.danger ? '#FF6B6B' : '#F2F2F2'}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.label,
                      meta.danger && { color: '#FF6B6B' },
                    ]}
                  >
                    {meta.label}
                  </Text>
                </View>
              </Pressable>
            );
          })}

          {/* Arrow pointing at bubble */}
          <View
            style={[
              styles.arrow,
              layout.above
                ? { bottom: -ARROW }
                : { top: -ARROW },
              { left: layout.arrowLeft },
            ]}
          />
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  menu: {
    position: 'absolute',
    backgroundColor: '#3A3A3C',
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: MENU_H_PADDING,
    paddingVertical: MENU_V_PADDING,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
    elevation: 14,
  },
  item: {
    flex: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    color: '#F2F2F2',
    fontSize: 11,
    fontWeight: '400',
    marginTop: 6,
    textAlign: 'center',
    letterSpacing: 0.2,
  },
  arrow: {
    position: 'absolute',
    width: ARROW * 2,
    height: ARROW * 2,
    backgroundColor: '#3A3A3C',
    transform: [{ rotate: '45deg' }],
  },
});
