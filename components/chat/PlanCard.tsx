import { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Icon, type IconName } from '../ui/Icon';
import { cn } from '../../lib/utils';
import type { PlanInfo } from '../../types';
import { useThemeColors } from '../../hooks/useThemeColors';

interface Props {
  plan: PlanInfo;
  className?: string;
}

export function PlanCard({ plan, className }: Props) {
  const colors = useThemeColors();
  const [expanded, setExpanded] = useState(false);

  return (
    <View
      className={cn(
        'rounded-xl border border-border bg-surface-sunken p-3 dark:border-dark-border dark:bg-dark-surface-sunken',
        className,
      )}
    >
      <Pressable
        className="flex-row items-center justify-between min-h-[44px]"
        onPress={() => setExpanded(!expanded)}
        accessibilityRole="button"
        accessibilityLabel={`${expanded ? 'Collapse' : 'Expand'} plan: ${plan.goal || 'Plan'}`}
        accessibilityState={{ expanded }}
      >
        <View className="flex-row items-center gap-2 flex-1">
          <Icon
            name="assignment"
            size={16}
            color={colors.primary[600]}
            accessible={false}
          />
          <Text className="text-sm font-medium text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
            {plan.goal || 'Plan'}
          </Text>
        </View>
        <Icon
          name={expanded ? 'expand_less' : 'expand_more'}
          size={18}
          color={colors.ink.tertiary}
          accessible={false}
        />
      </Pressable>

      {expanded && (
        <View className="mt-3 gap-2">
          {plan.steps.map((step, i) => (
            <View key={i} className="flex-row gap-2">
              <View className="mt-1 h-5 w-5 items-center justify-center rounded-full bg-primary-50 dark:bg-dark-primary-50">
                <Text className="text-[10px] font-semibold text-primary-600 dark:text-dark-primary-600">
                  {i + 1}
                </Text>
              </View>
              <Text className="flex-1 text-sm text-ink-secondary dark:text-dark-ink-secondary">
                {typeof step === 'string'
                  ? step
                  : String(
                      (step as Record<string, unknown>).description ||
                        (step as Record<string, unknown>).action ||
                        JSON.stringify(step),
                    )}
              </Text>
            </View>
          ))}

          {plan.planText && plan.steps.length === 0 && (
            <Text className="text-sm text-ink-secondary dark:text-dark-ink-secondary">{plan.planText}</Text>
          )}
        </View>
      )}
    </View>
  );
}
