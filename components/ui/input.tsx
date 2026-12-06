import { forwardRef, useState } from 'react';
import { TextInput, View, Text, type TextInputProps } from 'react-native';
import { cn } from '../../lib/utils';
import { useThemeColors } from '../../hooks/useThemeColors';

interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
  className?: string;
  inputClassName?: string;
}

export const Input = forwardRef<TextInput, InputProps>(
  ({ label, error, className, inputClassName, ...props }, ref) => {
    const [focused, setFocused] = useState(false);
    const colors = useThemeColors();

    return (
      <View className={cn('gap-1.5', className)}>
        {label && (
          <Text className="text-sm font-medium text-ink-secondary dark:text-dark-ink-secondary">{label}</Text>
        )}
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          placeholderTextColor={colors.ink.muted}
          className={cn(
            'h-10 rounded-md border bg-surface-sunken dark:bg-dark-surface-sunken px-3 text-base text-ink-primary dark:text-dark-ink-primary',
            focused ? 'border-primary-600' : 'border-border dark:border-dark-border',
            error && 'border-status-error',
            props.editable === false && 'opacity-50',
            inputClassName,
          )}
          {...props}
        />
        {error && (
          <Text className="text-xs text-status-error dark:text-dark-status-error" accessibilityRole="alert">
            {error}
          </Text>
        )}
      </View>
    );
  },
);

Input.displayName = 'Input';
