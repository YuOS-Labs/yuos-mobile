import { memo, useCallback } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Icon, type IconName } from '../ui/Icon';
import * as Haptics from 'expo-haptics';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useThemeColors } from '../../hooks/useThemeColors';
import { GlassPane, GlassScrim } from '../ui/GlassPane';

/**
 * The floating frosted tab bar.
 *
 * This is not a bar pinned under the content — it is a pill that hovers over
 * it. Screens render their scroll view full-bleed to the bottom of the
 * device and add `TAB_BAR_CLEARANCE` of trailing space, so list content
 * passes beneath the pill and the blur has something to work with. A bar
 * that content stops above would show nothing but page white through the
 * glass, which is the same as no glass at all.
 *
 * The pill is inset by 16px to match the chat composer, so the two floating
 * layers share a vertical edge.
 */

const PILL_INSET = 16;
/** Distance from the pill to the bottom of the screen (home-indicator strip). */
const HOME_STRIP = 25;
/** Vertical space the floating bar occupies: pill plus home-indicator strip. */
export const TAB_BAR_HEIGHT = 83;
/**
 * Trailing space a scroll view must add so its last row clears the pill with
 * a little breathing room rather than stopping flush against it.
 */
export const TAB_BAR_CLEARANCE = TAB_BAR_HEIGHT + 17;

const TABS = [
  { name: 'index', label: 'Chat', icon: 'chat_bubble', activeIcon: 'chat_bubble.fill' },
  { name: 'today', label: 'Today', icon: 'today', activeIcon: 'today.fill' },
  { name: 'settings', label: 'Settings', icon: 'settings', activeIcon: 'settings.fill' },
] as const;

type Props = BottomTabBarProps & { badge?: number };

function GlassTabBarBase({ state, navigation, badge = 0 }: Props) {
  const colors = useThemeColors();

  const onPress = useCallback(
    (routeName: string, routeKey: string, isFocused: boolean) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      const event = navigation.emit({
        type: 'tabPress',
        target: routeKey,
        canPreventDefault: true,
      });
      if (!isFocused && !event.defaultPrevented) {
        navigation.navigate(routeName as never);
      }
    },
    [navigation],
  );

  // A note is a full page to write on; its formatting bar takes this place.
  const nested = state.routes[state.index].state;
  if (nested?.routes[nested.index ?? 0]?.name === 'note') return null;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: 83,
        justifyContent: 'center',
        paddingHorizontal: PILL_INSET,
        paddingBottom: HOME_STRIP,
      }}
    >
      <GlassScrim height={44} />
      <GlassPane
        radius={26}
        style={{
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.glass.paneEdge,
          shadowColor: '#14141E',
          shadowOpacity: 0.13,
          shadowRadius: 15,
          shadowOffset: { width: 0, height: 8 },
          elevation: 8,
        }}
      >
        <View style={{ flexDirection: 'row', paddingVertical: 7 }}>
          {TABS.map((tab, i) => {
            const route = state.routes.find((r) => r.name === tab.name);
            if (!route) return null;
            const isFocused = state.index === state.routes.indexOf(route);
            const tint = isFocused ? colors.primary[500] : colors.ink.muted;

            return (
              <Pressable
                key={tab.name}
                onPress={() => onPress(tab.name, route.key, isFocused)}
                accessibilityRole="button"
                accessibilityState={{ selected: isFocused }}
                accessibilityLabel={tab.label}
                testID={`tab-${tab.name}`}
                style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 2 }}
              >
                <View>
                  <Icon name={isFocused ? tab.activeIcon : tab.icon} size={22} color={tint} />
                  {tab.name === 'today' && badge > 0 ? (
                    <View
                      testID="tab-badge"
                      style={{
                        position: 'absolute',
                        top: -5,
                        left: 13,
                        minWidth: 16,
                        height: 16,
                        paddingHorizontal: 4,
                        borderRadius: 9,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: colors.primary[500],
                      }}
                    >
                      <Text style={{ color: '#FFFFFF', fontSize: 9.5, fontWeight: '700' }}>
                        {badge > 99 ? '99+' : badge}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={{ fontSize: 10, fontWeight: '500', color: tint }}>
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </GlassPane>
    </View>
  );
}

export const GlassTabBar = memo(GlassTabBarBase);
