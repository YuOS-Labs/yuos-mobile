import { forwardRef, useEffect, useState, type ReactNode } from 'react';
import { Text, TextInput, View, type TextInputProps } from 'react-native';
import ReAnimated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { DURATION, EASING } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { Collapse, Swap } from './motion';
import { IconButton } from './quiet';
import { useKept } from './Sheet';

type FieldProps = TextInputProps & { label?: string; trailing?: ReactNode };

/** A text field that is one line. Its label lies on the line and makes room for what is typed. */
export const UnderlineField = forwardRef<TextInput, FieldProps>(function UnderlineField(
  { label, trailing, placeholder, onFocus, onBlur, ...props },
  ref,
) {
  const colors = useThemeColors();
  const [focused, setFocused] = useState(false);
  const raised = focused || !!props.value;
  const up = useSharedValue(raised ? 1 : 0);
  const line = useSharedValue(0);
  useEffect(() => {
    up.value = withTiming(raised ? 1 : 0, { duration: DURATION.base, easing: EASING.out });
  }, [raised, up]);
  useEffect(() => {
    line.value = withTiming(focused ? 1 : 0, { duration: DURATION.slow, easing: EASING.out });
  }, [focused, line]);
  const labelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -15 * up.value }, { scale: 1 - 0.24 * up.value }],
  }));
  const lineStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: line.value }] }));

  return (
    <View style={{ height: label ? 60 : 48, flexDirection: 'row', alignItems: 'center' }}>
      {label && (
        <ReAnimated.View
          pointerEvents="none"
          style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, justifyContent: 'center', transformOrigin: 'left center' }, labelStyle]}
        >
          <Text style={{ fontSize: 17, color: colors.ink.tertiary }}>{label}</Text>
        </ReAnimated.View>
      )}
      <TextInput
        ref={ref}
        className="no-focus-ring"
        accessibilityLabel={label ?? placeholder}
        placeholder={label && !focused ? undefined : placeholder}
        placeholderTextColor={label ? colors.ink.faint : colors.ink.muted}
        selectionColor={colors.primary[500]}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        {...props}
        style={{ flex: 1, alignSelf: 'stretch', paddingVertical: 0, paddingTop: label ? 18 : 0, fontSize: 17, color: colors.ink.primary }}
      />
      {trailing}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: colors.glass.rule }} />
      <ReAnimated.View
        style={[
          { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, borderRadius: 1, backgroundColor: colors.primary[500], transformOrigin: 'left center' },
          lineStyle,
        ]}
      />
    </View>
  );
});

/** A field that hides what is typed until its eye is opened. */
export const SecretField = forwardRef<TextInput, FieldProps>(function SecretField(props, ref) {
  const [shown, setShown] = useState(false);
  return (
    <UnderlineField
      ref={ref}
      autoCapitalize="none"
      autoCorrect={false}
      {...props}
      secureTextEntry={!shown}
      trailing={
        <Swap id={String(shown)}>
          <IconButton
            icon={shown ? 'visibility_off' : 'visibility'}
            label={shown ? 'Hide' : 'Show'}
            onPress={() => setShown(!shown)}
          />
        </Swap>
      }
    />
  );
});

/** What went wrong, opening under the fields of a form. */
export function FormError({ children }: { children: string }) {
  const text = useKept(children || null);
  return (
    <Collapse open={!!children}>
      <Text className="pt-3 text-[14px] leading-[20px] text-status-error dark:text-dark-status-error" accessibilityLiveRegion="polite">
        {text}
      </Text>
    </Collapse>
  );
}
