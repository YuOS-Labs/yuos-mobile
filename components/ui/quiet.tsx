import { memo } from 'react';
import { View, Text, type ViewProps } from 'react-native';
import ReAnimated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Icon, type IconName } from './Icon';
import { Appear, Tap } from './motion';
import * as Haptics from 'expo-haptics';
import { useColorScheme } from 'nativewind';
import { DURATION } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { withAlpha } from '../../lib/color';

/**
 * What the content of a page is made of. There are no cards: hierarchy comes
 * from a hairline between rows, whitespace, and one 26pt gutter (`px-gutter`).
 */

/**
 * A bare icon button. Deliberately has no border or fill — on a white page
 * an outlined circle would be the only box left in the UI.
 */
export const IconButton = memo(function IconButton({
  icon,
  onPress,
  label,
  size = 22,
  tint,
}: {
  icon: IconName;
  onPress?: () => void;
  label: string;
  size?: number;
  tint?: string;
}) {
  const colors = useThemeColors();
  return (
    <Tap
      onPress={onPress}
      hitSlop={6}
      scaleTo={0.84}
      accessibilityLabel={label}
      className="h-9 w-9 items-center justify-center"
    >
      <Icon name={icon} size={size} color={tint ?? colors.ink.secondary} />
    </Tap>
  );
});

/**
 * Uppercase micro-label that opens a section, underlined by a faint rule.
 * This rule is what replaces the top edge of a card.
 */
export function SectionLabel({
  children,
  first,
}: {
  children: React.ReactNode;
  /** Drops the extra top margin when the label is the first thing on a page. */
  first?: boolean;
}) {
  return (
    <Text
      className={`${first ? 'mt-3' : 'mt-7'} mb-2 border-b border-glass-hairline-soft px-gutter pb-[7px] text-label uppercase text-glass-label dark:border-dark-glass-hairline-soft dark:text-dark-glass-label`}
    >
      {children}
    </Text>
  );
}

/** What a list says when there is nothing in it. */
export function Empty({ icon, children }: { icon: IconName; children: string }) {
  const colors = useThemeColors();
  return (
    <Appear style={{ alignItems: 'center', paddingTop: 96 }}>
      <Icon name={icon} size={44} color={colors.ink.faint} />
      <Text className="mt-3 text-[16px] text-ink-tertiary dark:text-dark-ink-tertiary">{children}</Text>
    </Appear>
  );
}

/** Full-bleed hairline between two rows, inset to the page gutter. */
export function Hairline() {
  return (
    <View
      testID="quiet-hairline"
      className="mx-gutter h-px bg-glass-hairline dark:bg-dark-glass-hairline"
    />
  );
}

/**
 * A borderless list row: bare icon, title, optional subtitle, chevron.
 *
 * The icon has no tinted background chip. On a card UI that chip separated
 * the icon from the surface; with no card there is nothing to separate it
 * from, and the chips read as clutter.
 */
export function ListRow({
  icon,
  iconColor,
  title,
  subtitle,
  onPress,
  right,
  destructive,
  selected,
  strokeIcon,
  onHold,
  big,
}: {
  /** Optional when `strokeIcon` supplies the leading slot instead. */
  icon?: IconName;
  iconColor?: string;
  title: string;
  subtitle?: string;
  onPress?: () => void;
  right?: React.ReactNode;
  destructive?: boolean;
  /** Its page is open beside the list. */
  selected?: boolean;
  /** Renders the leading slot from a custom node instead of an icon name. */
  strokeIcon?: React.ReactNode;
  onHold?: () => void;
  /** The row that leads its page: its icon in a square of its own, its title in bold. */
  big?: boolean;
}) {
  const colors = useThemeColors();
  const tint = destructive ? colors.status.error : (iconColor ?? colors.ink.secondary);
  const held = useSharedValue(0);
  const highlight = useAnimatedStyle(() => ({ opacity: selected ? 1 : held.value }));

  return (
    <Tap
      onPress={() => {
        Haptics.selectionAsync();
        onPress?.();
      }}
      onLongPress={onHold}
      disabled={!onPress}
      // A row that does nothing itself leaves the switch on it to be found by VoiceOver.
      accessible={!!onPress}
      haptic="none"
      scaleTo={0.985}
      onPressIn={() => {
        held.value = withTiming(1, { duration: DURATION.instant });
      }}
      onPressOut={() => {
        held.value = withTiming(0, { duration: DURATION.slow });
      }}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={title}
      accessibilityState={selected === undefined ? undefined : { selected }}
      className={`min-h-[56px] flex-row items-center px-gutter py-[13px] ${big ? 'gap-4' : 'gap-3'}`}
    >
      <ReAnimated.View
        style={[
          { position: 'absolute', top: 2, bottom: 2, left: 12, right: 12, borderRadius: 14, backgroundColor: colors.surface.sunken },
          highlight,
        ]}
      />
      <View
        className={
          big
            ? 'h-[60px] w-[60px] items-center justify-center rounded-[20px] bg-surface-sunken dark:bg-dark-surface-muted'
            : 'h-[26px] w-[26px] items-center justify-center'
        }
      >
        {strokeIcon ?? (icon ? <Icon name={icon} size={21} color={tint} /> : null)}
      </View>
      <View className="min-w-0 flex-1">
        <Text
          className={`${big ? 'text-[20px] font-bold' : 'text-row'} ${destructive ? 'text-status-error dark:text-dark-status-error' : 'text-ink-primary dark:text-dark-ink-primary'}`}
          numberOfLines={1}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            className="mt-0.5 text-row-sub text-ink-tertiary dark:text-dark-ink-tertiary"
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right !== undefined ? (
        right
      ) : onPress && selected === undefined ? (
        <Icon name="chevron_right" size={18} color={colors.ink.muted} />
      ) : null}
    </Tap>
  );
}

/**
 * Renders rows with a hairline between them — never above the first or
 * below the last, so a section never ends in a stray line.
 */
export function RowGroup({ index = 0, children, ...rest }: ViewProps & {
  /** Where its first row comes in the order things appear. */
  index?: number;
}) {
  const rows = Array.isArray(children) ? children.filter(Boolean) : [children];
  return (
    <View {...rest}>
      {rows.map((row, i) => (
        <Appear key={i} index={index + i}>
          {i > 0 ? <Hairline /> : null}
          {row}
        </Appear>
      ))}
    </View>
  );
}

/** Small status pill. `tone` picks the semantic color, not a shape. */
export function Pill({ children, tone = 'neutral' }: {
  children: React.ReactNode;
  tone?: 'neutral' | 'success' | 'warning';
}) {
  const { ink, status } = useThemeColors();
  const dark = useColorScheme().colorScheme === 'dark';
  const color = {
    neutral: ink.secondary,
    success: dark ? status.success : '#047857',
    warning: dark ? status.warning : '#B45309',
  }[tone];
  return (
    <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: withAlpha(color, 0.12) }}>
      <Text className="text-[12px] font-semibold" style={{ color }}>
        {children}
      </Text>
    </View>
  );
}
