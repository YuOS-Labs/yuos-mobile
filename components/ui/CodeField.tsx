import { useState, type Ref } from 'react';
import { TextInput, View } from 'react-native';
import ReAnimated, { FadeOut, ZoomIn } from 'react-native-reanimated';
import { DURATION } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { pop, shrink, useGlide, useSpots } from './motion';

export const CODE_LENGTH = 6;

/** The digits of a code from an email, each in a box of its own; a ring slides along as they are typed. */
export function CodeField({ ref, value, onChange }: {
  ref?: Ref<TextInput>;
  value: string;
  onChange: (code: string) => void;
}) {
  const colors = useThemeColors();
  const [focused, setFocused] = useState(false);
  const { spots, measure } = useSpots<number>();
  const ring = useGlide(spots[Math.min(value.length, CODE_LENGTH - 1)]);
  return (
    <View className="flex-row gap-2">
      {Array.from({ length: CODE_LENGTH }, (_, i) => (
        <View
          key={i}
          onLayout={measure(i)}
          className="h-[58px] flex-1 items-center justify-center rounded-[16px] bg-surface-sunken dark:bg-dark-surface-muted"
        >
          {value[i] && (
            <ReAnimated.Text
              key={value[i]}
              entering={pop()}
              exiting={shrink}
              style={{ fontSize: 24, fontWeight: '700', fontVariant: ['tabular-nums'], color: colors.ink.primary }}
            >
              {value[i]}
            </ReAnimated.Text>
          )}
        </View>
      ))}
      {focused && (
        <ReAnimated.View pointerEvents="none" exiting={FadeOut.duration(DURATION.fast)} style={[{ position: 'absolute', top: 0, bottom: 0, left: 0 }, ring]}>
          <ReAnimated.View
            entering={ZoomIn.duration(DURATION.base)}
            style={{ flex: 1, borderRadius: 16, borderWidth: 2, borderColor: colors.primary[500] }}
          />
        </ReAnimated.View>
      )}
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, CODE_LENGTH))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        caretHidden
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        accessibilityLabel="Code"
        style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, color: 'transparent' }}
      />
    </View>
  );
}
