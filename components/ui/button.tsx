import { forwardRef, useCallback } from 'react';
import { Pressable, Text, ActivityIndicator, type PressableProps, type GestureResponderEvent } from 'react-native';
import ReAnimated from 'react-native-reanimated';
import { cn } from '../../lib/utils';
import { useThemeColors } from '../../hooks/useThemeColors';
import { usePressAnimation, type HapticStyle } from '../../hooks/usePressAnimation';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends PressableProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: React.ReactNode;
  className?: string;
  textClassName?: string;
  /** Haptic fired on press-in. Pass `'none'` to opt out. */
  haptic?: HapticStyle;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-primary-500 active:bg-primary-700',
  secondary: 'bg-surface-sunken dark:bg-dark-surface-sunken border border-border dark:border-dark-border active:bg-surface-active dark:active:bg-dark-surface-active',
  outline: 'border border-border dark:border-dark-border bg-transparent active:bg-surface-muted dark:active:bg-dark-surface-muted',
  ghost: 'bg-transparent active:bg-surface-sunken dark:active:bg-dark-surface-sunken',
  danger: 'bg-status-error active:bg-status-error/90 dark:bg-dark-status-error dark:active:bg-dark-status-error/90',
};

const variantTextClasses: Record<ButtonVariant, string> = {
  primary: 'text-white active:text-white',
  secondary: 'text-ink-secondary dark:text-dark-ink-secondary',
  outline: 'text-ink-secondary dark:text-dark-ink-secondary',
  ghost: 'text-ink-secondary dark:text-dark-ink-secondary',
  danger: 'text-ink-inverse',
};

// `min-h-[44px]` used to be on every size, which silently collapsed all three
// variants to the same 44pt height. Sizes are now distinct; `sm` keeps an
// accessible target via hitSlop instead of inflating its visual height.
const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 rounded-md',
  md: 'h-11 px-4 rounded-lg',
  lg: 'h-[52px] px-5 rounded-lg',
};

const sizeHitSlop: Record<ButtonSize, number> = { sm: 4, md: 0, lg: 0 };

const sizeTextClasses: Record<ButtonSize, string> = {
  sm: 'text-small-medium',
  md: 'text-sm font-medium',
  lg: 'text-body-medium',
};

export const Button = forwardRef<any, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      loading = false,
      disabled,
      children,
      className,
      textClassName,
      haptic = 'light',
      onPressIn,
      onPressOut,
      ...props
    },
    ref,
  ) => {
    const isDisabled = disabled || loading;
    const colors = useThemeColors();

    const press = usePressAnimation({ haptic, disabled: isDisabled });

    const handlePressIn = useCallback(
      (e: GestureResponderEvent) => {
        press.onPressIn(e);
        onPressIn?.(e);
      },
      [onPressIn, press],
    );

    const handlePressOut = useCallback(
      (e: GestureResponderEvent) => {
        press.onPressOut(e);
        onPressOut?.(e);
      },
      [onPressOut, press],
    );

    return (
      <ReAnimated.View style={press.animatedStyle} className={className}>
        <Pressable
          ref={ref}
          disabled={isDisabled}
          accessibilityRole="button"
          accessibilityState={{ disabled: isDisabled, busy: loading }}
          hitSlop={sizeHitSlop[size]}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          className={cn(
            'flex-row items-center justify-center',
            variantClasses[variant],
            sizeClasses[size],
            isDisabled && 'opacity-50',
          )}
          {...props}
        >
        {loading ? (
          <ActivityIndicator
            size="small"
            color={variant === 'danger' ? colors.ink.inverse : variant === 'primary' ? colors.ink.inverse : colors.ink.secondary}
          />
        ) : typeof children === 'string' ? (
          <Text
            className={cn(
              'font-medium',
              variantTextClasses[variant],
              sizeTextClasses[size],
              textClassName,
            )}
          >
            {children}
          </Text>
        ) : (
          children
        )}
        </Pressable>
      </ReAnimated.View>
    );
  },
);

Button.displayName = 'Button';
