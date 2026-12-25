import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import ReAnimated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SPRING } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { BarButton, TOP_BAR } from '../layout/Page';
import { Edge, Glass } from '../ui/Glass';
import { Icon } from '../ui/Icon';
import { IconButton } from '../ui/quiet';

/** Width of the glass on the right while it holds its two buttons. */
const CLOSED = 88;

/** The chat's bar. The glass on its right grows over it into the search field. */
export function ChatHeader({
  title,
  options,
  query,
  onQuery,
  onMenu,
  onNewChat,
}: {
  title: ReactNode;
  /** Takes the place of the search button. */
  options?: ReactNode;
  /** Null while not searching. */
  query: string | null;
  onQuery: (query: string | null) => void;
  onMenu: () => void;
  onNewChat: () => void;
}) {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const field = useRef<TextInput>(null);
  const [width, setWidth] = useState(0);
  const searching = query !== null;
  const open = useSharedValue(0);
  useEffect(() => {
    open.value = withSpring(searching ? 1 : 0, SPRING.default);
    if (searching) field.current?.focus();
    else field.current?.blur();
  }, [searching, open]);

  const glass = useAnimatedStyle(() => ({ width: interpolate(open.value, [0, 1], [CLOSED, width]) }));
  const buttons = useAnimatedStyle(() => ({ opacity: interpolate(open.value, [0, 0.3], [1, 0], Extrapolation.CLAMP) }));
  const search = useAnimatedStyle(() => ({ opacity: interpolate(open.value, [0.6, 1], [0, 1], Extrapolation.CLAMP) }));
  const heading = useAnimatedStyle(() => ({
    opacity: interpolate(open.value, [0, 0.4], [1, 0], Extrapolation.CLAMP),
    transform: [{ translateX: -16 * open.value }],
  }));

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
      <Edge side="top" height={insets.top + TOP_BAR + 14} />
      <View
        pointerEvents="box-none"
        style={{ marginTop: insets.top, height: TOP_BAR, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 }}
      >
        <BarButton icon="menu" label="Chats" onPress={onMenu} />
        <View pointerEvents="box-none" className="flex-1 justify-center" style={{ height: 42 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          <ReAnimated.View pointerEvents={searching ? 'none' : 'auto'} style={[{ marginRight: CLOSED + 12 }, heading]}>
            {title}
          </ReAnimated.View>
          <ReAnimated.View style={[{ position: 'absolute', right: 0, top: 0, height: 42 }, glass]}>
            <Glass radius={21} style={{ flex: 1 }}>
              <ReAnimated.View
                pointerEvents={searching ? 'none' : 'auto'}
                accessibilityElementsHidden={searching}
                style={[{ position: 'absolute', right: 0, top: 0, width: CLOSED, height: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }, buttons]}
              >
                {options ?? <IconButton icon="search" label="Search messages" onPress={() => onQuery('')} />}
                <IconButton icon="add_comment" label="New chat" onPress={onNewChat} />
              </ReAnimated.View>
              <ReAnimated.View
                pointerEvents={searching ? 'auto' : 'none'}
                accessibilityElementsHidden={!searching}
                style={[StyleSheet.absoluteFill, { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 4, overflow: 'hidden' }, search]}
              >
                <Icon name="search" size={20} color={colors.ink.tertiary} />
                <TextInput
                  ref={field}
                  value={query ?? ''}
                  onChangeText={onQuery}
                  placeholder="Search"
                  placeholderTextColor={colors.ink.muted}
                  selectionColor={colors.primary[500]}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="search"
                  accessibilityLabel="Search messages"
                  style={{ flex: 1, fontSize: 16, color: colors.ink.primary }}
                />
                <IconButton icon="close" label="Close search" onPress={() => onQuery(null)} />
              </ReAnimated.View>
            </Glass>
          </ReAnimated.View>
        </View>
      </View>
    </View>
  );
}
