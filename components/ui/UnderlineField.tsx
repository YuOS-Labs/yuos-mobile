import { forwardRef } from 'react';
import { View, Text, TextInput, type TextInputProps } from 'react-native';
import { Icon, type IconName } from './Icon';
import { useThemeColors } from '../../hooks/useThemeColors';

/**
 * A text field that is a single rule, not a box.
 *
 * The old input was a filled, rounded, bordered rectangle. On a page with no
 * cards that rectangle became the heaviest object on screen, so the field is
 * reduced to the one line that actually communicates "you can type here".
 * The rule brightens to the brand color on focus, which is the only state
 * change it needs.
 */
export const UnderlineField = forwardRef<TextInput, TextInputProps & {
  label?: string;
  leadingIcon?: IconName;
  trailing?: React.ReactNode;
  focused?: boolean;
}>(function UnderlineField(
  { label, leadingIcon, trailing, focused, style, ...props },
  ref,
) {
  const colors = useThemeColors();

  return (
    <View>
      {label ? (
        <Text className="mb-1.5 text-label uppercase text-glass-label dark:text-dark-glass-label">
          {label}
        </Text>
      ) : null}
      <View
        className="h-[50px] flex-row items-center gap-2.5"
        style={{
          borderBottomWidth: 1,
          borderBottomColor: focused ? colors.primary[500] : colors.glass.rule,
        }}
      >
        {leadingIcon ? (
          <Icon name={leadingIcon} size={19} color={colors.ink.muted} />
        ) : null}
        <TextInput
          ref={ref}
          placeholderTextColor={colors.ink.muted}
          style={[
            {
              flex: 1,
              fontSize: 15.5,
              color: colors.ink.primary,
              paddingVertical: 0,
              paddingHorizontal: 2,
            },
            style,
          ]}
          {...props}
        />
        {trailing}
      </View>
    </View>
  );
});

/**
 * Read-only twin of `UnderlineField` for values that open a picker rather
 * than accept typing. Keeps the same rule so a form reads as one rhythm.
 */
export function UnderlineValue({
  label,
  value,
  trailing,
}: {
  label?: string;
  value: string;
  trailing?: React.ReactNode;
}) {
  const colors = useThemeColors();
  return (
    <View>
      {label ? (
        <Text className="mb-1.5 text-label uppercase text-glass-label dark:text-dark-glass-label">
          {label}
        </Text>
      ) : null}
      <View
        className="h-[50px] flex-row items-center gap-2.5"
        style={{ borderBottomWidth: 1, borderBottomColor: colors.glass.rule }}
      >
        <Text
          className="flex-1 text-[15.5px] text-ink-primary dark:text-dark-ink-primary"
          numberOfLines={1}
        >
          {value}
        </Text>
        {trailing}
      </View>
    </View>
  );
}
