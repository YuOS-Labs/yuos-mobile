import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../lib/utils';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-primary-500 hover:bg-primary-600 active:bg-primary-700 text-white active:text-white',
  secondary:
    'bg-surface-sunken hover:bg-surface-muted active:bg-surface-active text-ink-secondary border border-border dark:bg-dark-surface-sunken dark:hover:bg-dark-surface-muted dark:active:bg-dark-surface-active dark:text-dark-ink-secondary dark:border-dark-border',
  outline:
    'border border-border bg-transparent hover:bg-surface-sunken active:bg-surface-muted text-ink-secondary dark:border-dark-border dark:hover:bg-dark-surface-sunken dark:active:bg-dark-surface-muted dark:text-dark-ink-secondary',
  ghost:
    'bg-transparent hover:bg-surface-sunken active:bg-surface-muted text-ink-secondary dark:hover:bg-dark-surface-sunken dark:active:bg-dark-surface-muted dark:text-dark-ink-secondary',
  danger:
    'bg-status-error hover:bg-status-error/90 active:bg-status-error/80 text-ink-inverse dark:bg-dark-status-error dark:hover:bg-dark-status-error/90 dark:active:bg-dark-status-error/80',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-small-medium rounded-md',
  md: 'h-9 px-4 text-sm rounded-md',
  lg: 'h-10 px-5 text-body rounded-md',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      loading = false,
      disabled,
      children,
      className,
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const isDisabled = disabled || loading;

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        className={cn(
          'inline-flex items-center justify-center font-medium transition-all duration-200 active:scale-[0.97]',
          variantClasses[variant],
          sizeClasses[size],
          isDisabled && 'opacity-50 cursor-not-allowed',
          className,
        )}
        {...props}
      >
        {loading ? (
          <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
        ) : (
          children
        )}
      </button>
    );
  },
);

Button.displayName = 'Button';
