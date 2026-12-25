import { createContext, useContext, useState, type ReactNode } from 'react';
import { RefreshControl, Text, View, type LayoutChangeEvent } from 'react-native';
import ReAnimated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type FlatListPropsWithLayout,
  type SharedValue,
} from 'react-native-reanimated';
import { useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useWide } from '../../hooks/useWide';
import { useThemeColors } from '../../hooks/useThemeColors';
import { Edge, Glass } from '../ui/Glass';
import { Icon, type IconName } from '../ui/Icon';
import { Appear, Tap } from '../ui/motion';
import { useTabBarClearance } from './GlassTabBar';

/** Height of the bar at the top of a page, below the status bar. */
export const TOP_BAR = 52;

const Scroll = createContext<SharedValue<number> | null>(null);

/** How far the page has scrolled. */
export const usePageScroll = () => useContext(Scroll)!;

/** Round glass button for the top bar. */
export function BarButton({ icon, label, onPress, tint, size = 22 }: {
  icon: IconName;
  label: string;
  onPress: () => void;
  tint?: string;
  size?: number;
}) {
  const colors = useThemeColors();
  return (
    <Tap onPress={onPress} scaleTo={0.9} hitSlop={6} accessibilityLabel={label}>
      <Glass radius={21} interactive style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={size} color={tint ?? colors.ink.primary} />
      </Glass>
    </Tap>
  );
}

/** Actions that belong together share one piece of glass. */
export function BarGroup({ children }: { children: ReactNode }) {
  return (
    <Glass radius={21} style={{ height: 42, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 5, gap: 2 }}>
      {children}
    </Glass>
  );
}

/**
 * The bar floating at the top of a page, which melts away beneath it. Over a
 * page with a big title it comes in as `scroll` carries that one off.
 */
export function TopBar({
  title,
  scroll,
  leading,
  actions,
}: {
  title?: string;
  scroll?: SharedValue<number>;
  leading?: ReactNode;
  actions?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const height = insets.top + TOP_BAR + 14;
  const heading = useAnimatedStyle(() => {
    if (!scroll) return { opacity: 1 };
    const shown = interpolate(scroll.value, [26, 52], [0, 1], Extrapolation.CLAMP);
    return { opacity: shown, transform: [{ translateY: (1 - shown) * 10 }] };
  });
  const edge = useAnimatedStyle(() => ({
    transform: [{ translateY: scroll ? interpolate(scroll.value, [0, 44], [-height, 0], Extrapolation.CLAMP) : 0 }],
  }));
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
      <ReAnimated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, height }, edge]}>
        <Edge side="top" height={height} />
      </ReAnimated.View>
      <View pointerEvents="box-none" style={{ marginTop: insets.top, height: TOP_BAR, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 }}>
        <View pointerEvents="none" style={{ position: 'absolute', left: 84, right: 84, alignItems: 'center' }}>
          <ReAnimated.View style={heading}>
            <Text className="text-[16px] font-semibold tracking-[-0.01em] text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
              {title}
            </Text>
          </ReAnimated.View>
        </View>
        {leading}
        <View className="flex-1" pointerEvents="none" />
        {actions}
      </View>
    </View>
  );
}

/**
 * Every page other than the chat. Its big title scrolls away into the bar,
 * where the way back is.
 */
export function Page<Row>({
  title,
  heading = title,
  back,
  actions,
  onRefresh,
  list,
  footer,
  children,
}: {
  title: string;
  /** The big title, where it is more than plain words. */
  heading?: ReactNode;
  /** The page behind this one. */
  back?: Href;
  actions?: ReactNode;
  /** Pulling the page down does this. */
  onRefresh?: () => Promise<unknown>;
  /** Rows after `children`, where there may be too many to draw them all. */
  list?: Pick<FlatListPropsWithLayout<Row>, 'data' | 'renderItem' | 'keyExtractor' | 'itemLayoutAnimation'>;
  /** Floats over the bottom of the page. */
  footer?: ReactNode;
  children?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const wide = useWide();
  const clearance = useTabBarClearance();
  const colors = useThemeColors();
  const [refreshing, setRefreshing] = useState(false);
  const pull = async () => {
    setRefreshing(true);
    await onRefresh!();
    setRefreshing(false);
  };
  // iOS skips the spinner's place and colour while it is mounted, so they come with the first drag.
  const [dragged, setDragged] = useState(false);
  const scroll = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scroll.value = e.contentOffset.y;
  });
  const bigTitle = useAnimatedStyle(() => ({
    opacity: interpolate(scroll.value, [8, 44], [1, 0], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(scroll.value, [-120, 0], [1.08, 1], Extrapolation.CLAMP) }],
  }));

  const under = back && !wide ? TOP_BAR : 14;
  const props = {
    showsVerticalScrollIndicator: false,
    keyboardShouldPersistTaps: 'handled',
    keyboardDismissMode: 'on-drag',
    automaticallyAdjustKeyboardInsets: true,
    onScroll,
    onScrollBeginDrag: () => setDragged(true),
    scrollEventThrottle: 16,
    refreshControl: onRefresh && (
      <RefreshControl
        refreshing={refreshing}
        onRefresh={pull}
        tintColor={dragged ? colors.ink.tertiary : undefined}
        progressViewOffset={dragged ? insets.top + under - 14 : 0}
      />
    ),
    // The column of `max-w-column`.
    contentContainerStyle: {
      width: '100%', maxWidth: 768, alignSelf: 'center', paddingTop: insets.top + under, paddingBottom: clearance + (footer ? 78 : 16),
    },
  } as const;
  const content = (
    <>
      <ReAnimated.View style={[{ transformOrigin: 'left bottom', paddingHorizontal: 26, paddingBottom: 10 }, bigTitle]}>
        <Text className="text-[34px] font-extrabold tracking-[-0.035em] text-ink-primary dark:text-dark-ink-primary" accessibilityRole="header">
          {heading}
        </Text>
      </ReAnimated.View>
      {children}
    </>
  );

  return (
    <Scroll.Provider value={scroll}>
      <View className="flex-1 bg-surface-page dark:bg-dark-surface-page">
        {list
          ? <ReAnimated.FlatList {...props} {...list} ListHeaderComponent={content} />
          : <ReAnimated.ScrollView {...props}>{content}</ReAnimated.ScrollView>}
        <TopBar
          title={title}
          scroll={scroll}
          leading={back && !wide && (
            <BarButton
              icon="chevron_left"
              label="Back"
              size={28}
              onPress={() => (router.canGoBack() ? router.back() : router.replace(back))}
            />
          )}
          actions={actions}
        />
        {footer}
      </View>
    </Scroll.Provider>
  );
}

/** A named part of a page. */
export function Section({
  title,
  action,
  index = 0,
  onLayout,
  children,
}: {
  title?: string;
  action?: ReactNode;
  index?: number;
  onLayout?: (e: LayoutChangeEvent) => void;
  children: ReactNode;
}) {
  return (
    <View className="mt-7" onLayout={onLayout}>
      {title && (
        <Appear index={index} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 26, minHeight: 30, marginBottom: 2 }}>
          <Text className="flex-1 text-[20px] font-bold tracking-[-0.02em] text-ink-primary dark:text-dark-ink-primary" accessibilityRole="header">
            {title}
          </Text>
          {action}
        </Appear>
      )}
      {children}
    </View>
  );
}
