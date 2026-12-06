import { View, Text, Pressable } from 'react-native';
import { Icon, type IconName } from '../ui/Icon';
import * as Haptics from 'expo-haptics';
import { cn } from '../../lib/utils';
import type { WaitingState } from '../../types';
import { useThemeColors } from '../../hooks/useThemeColors';


const OPTION_META: Record<string, { icon: IconName; primary?: boolean }> = {
  approve: { icon: 'check', primary: true },
  confirm: { icon: 'check', primary: true },
  yes: { icon: 'check', primary: true },
  edit: { icon: 'edit' },
  modify: { icon: 'edit' },
  cancel: { icon: 'close' },
  reject: { icon: 'close' },
  no: { icon: 'close' },
};

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

interface Props {
  waitingState: WaitingState;
  onRespond?: (response: string) => void;
  /** @deprecated use onRespond */
  onApprove?: () => void;
  /** @deprecated use onRespond */
  onReject?: () => void;
  className?: string;
}

export function WaitingIndicator({
  waitingState,
  onRespond,
  onApprove,
  onReject,
  className,
}: Props) {
  const colors = useThemeColors();
  const options = waitingState.options;
  const hasOptions = options && options.length > 0;

  const handleOption = (option: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (onRespond) {
      onRespond(option);
    } else if (option.toLowerCase() === 'approve' || option.toLowerCase() === 'confirm') {
      onApprove?.();
    } else {
      onReject?.();
    }
  };

  // When options are provided, render as clean action buttons
  if (hasOptions && (onRespond || onApprove || onReject)) {
    return (
      <View className={cn('flex-row gap-2 mt-2', className)}>
        {options.map((option) => {
          const key = option.toLowerCase();
          const meta = OPTION_META[key] || { icon: 'radio_button_unchecked' as IconName };
          const isPrimary = !!meta.primary;

          return (
            <Pressable
              key={option}
              onPress={() => handleOption(option)}
              className={cn(
                'flex-1 flex-row items-center justify-center gap-1.5 rounded-xl py-2.5 min-h-[44px]',
                isPrimary
                  ? 'bg-primary-500 active:bg-primary-600'
                  : 'bg-surface-raised border border-border-subtle active:bg-surface-sunken dark:bg-dark-surface-raised dark:border-dark-border-subtle dark:active:bg-dark-surface-sunken',
              )}
              accessibilityRole="button"
              accessibilityLabel={capitalize(option)}
            >
              <Icon
                name={meta.icon}
                size={16}
                color={isPrimary ? '#fff' : colors.ink.secondary}
              />
              <Text
                className={cn(
                  'text-sm font-semibold',
                  isPrimary
                    ? 'text-white'
                    : 'text-ink-secondary dark:text-dark-ink-secondary',
                )}
              >
                {capitalize(option)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  // Fallback: generic approve/reject for approvals without options
  if (waitingState.type === 'approval' && (onRespond || onApprove || onReject)) {
    return (
      <View className={cn('flex-row gap-2 mt-2', className)}>
        <Pressable
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onRespond ? onRespond('approve') : onApprove?.(); }}
          className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-primary-500 py-2.5 min-h-[44px] active:bg-primary-600"
          accessibilityRole="button"
          accessibilityLabel="Approve"
        >
          <Icon name="check" size={16} color="#fff" />
          <Text className="text-sm font-semibold text-white">Approve</Text>
        </Pressable>
        <Pressable
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); onRespond ? onRespond('cancel') : onReject?.(); }}
          className="flex-1 flex-row items-center justify-center gap-1.5 rounded-xl bg-surface-raised border border-border-subtle py-2.5 min-h-[44px] active:bg-surface-sunken dark:bg-dark-surface-raised dark:border-dark-border-subtle dark:active:bg-dark-surface-sunken"
          accessibilityRole="button"
          accessibilityLabel="Cancel"
        >
          <Icon name="close" size={16} color={colors.ink.secondary} />
          <Text className="text-sm font-semibold text-ink-secondary dark:text-dark-ink-secondary">Cancel</Text>
        </Pressable>
      </View>
    );
  }

  // No handlers — read-only indicator
  return (
    <View className={cn('flex-row items-center gap-2 mt-2 py-2', className)}>
      <Icon
        name={waitingState.type === 'approval' ? 'schedule' : 'contact_support'}
        size={16}
        color={colors.ink.muted}
      />
      <Text className="text-xs text-ink-muted dark:text-dark-ink-muted">
        {waitingState.type === 'approval' ? 'Waiting for approval…' : 'Waiting for input…'}
      </Text>
    </View>
  );
}
