import { createContext, useContext, type ReactNode } from 'react';
import { Text, View, type LayoutChangeEvent, type ScrollViewProps } from 'react-native';
import ReAnimated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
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
export function BarButton({ icon, label, onPress, tint }: { icon: IconName; label: string; onPress: () => void; tint?: string }) {
  const colors = useThemeColors();
  return (
    <Tap onPress={onPress} scaleTo={0.9} hitSlop={6} accessibilityLabel={label}>
      <Glass radius={21} interactive style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={22} color={tint ?? colors.ink.primary} />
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
 * The bar floating at the top of a page. The page melts away beneath it, and
 * its title arrives once `scroll` has carried the big one off.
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
  const heading = useAnimatedStyle(() => {
    if (!scroll) return { opacity: 1 };
    const shown = interpolate(scroll.value, [26, 52], [0, 1], Extrapolation.CLAMP);
    return { opacity: shown, transform: [{ translateY: (1 - shown) * 10 }] };
  });
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
      <Edge side="top" height={insets.top + TOP_BAR + 14} />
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
 * Every page other than the chat. A `large` title belongs to a tab's own page
 * and scrolls away into the bar; the others carry theirs in the bar with a way
 * back beside it.
 */
export function Page({
  title,
  large,
  back,
  actions,
  footer,
  column = true,
  children,
  ...scrollProps
}: ScrollViewProps & {
  title: string;
  large?: boolean;
  /** Where back leads when nothing is beneath this page. */
  back?: Href;
  actions?: ReactNode;
  /** Floats over the bottom of the page. */
  footer?: ReactNode;
  column?: boolean;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const wide = useWide();
  const clearance = useTabBarClearance();
  const scroll = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scroll.value = e.contentOffset.y;
  });
  const bigTitle = useAnimatedStyle(() => ({
    opacity: interpolate(scroll.value, [8, 44], [1, 0], Extrapolation.CLAMP),
    transform: [
      { scale: interpolate(scroll.value, [-120, 0], [1.08, 1], Extrapolation.CLAMP) },
    ],
  }));

  return (
    <Scroll.Provider value={scroll}>
      <View className="flex-1 bg-surface-page dark:bg-dark-surface-page">
        <ReAnimated.ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          {...scrollProps}
          onScroll={onScroll}
          scrollEventThrottle={16}
          contentContainerStyle={[
            { paddingTop: insets.top + (large ? 14 : TOP_BAR + 8), paddingBottom: clearance + 16 },
            scrollProps.contentContainerStyle,
          ]}
        >
          <View className={`w-full self-center ${column ? 'max-w-column' : ''}`}>
            {large && (
              <ReAnimated.View style={[{ transformOrigin: 'left bottom', paddingHorizontal: 26, paddingBottom: 10, minHeight: 50, justifyContent: 'center' }, bigTitle]}>
                <Text className="text-[34px] font-extrabold tracking-[-0.035em] text-ink-primary dark:text-dark-ink-primary" accessibilityRole="header">
                  {title}
                </Text>
              </ReAnimated.View>
            )}
            {children}
          </View>
        </ReAnimated.ScrollView>
        <TopBar
          title={title}
          scroll={large ? scroll : undefined}
          leading={
            !large && !wide ? (
              <BarButton
                icon="chevron_left"
                label="Back"
                onPress={() => (router.canGoBack() ? router.back() : router.replace(back ?? '/'))}
              />
            ) : undefined
          }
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
