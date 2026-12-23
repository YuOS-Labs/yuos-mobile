import { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import ReAnimated, { FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { Icon } from '../ui/Icon';
import { Button } from '../ui/button';
import { Pill } from '../ui/quiet';
import { cn } from '../../lib/utils';
import { useThemeColors } from '../../hooks/useThemeColors';
import { unlockMethod, useApprovalsStore } from '../../stores/approvalsStore';
import type { AgentPermission, ApprovalReview } from '../../services/api';

const FRAME =
  'mx-4 mb-3 rounded-2xl border border-border-subtle bg-surface-raised dark:border-dark-border-subtle dark:bg-dark-surface-raised';

/** One request the agent is waiting on. `more` counts the ones behind it. */
export function ApprovalCard({ review: request, more = 0 }: { review: ApprovalReview | AgentPermission; more?: number }) {
  const review = 'session' in request ? { risk: 'low', reason: '', description: '', details: [], ...request } : request;
  const colors = useThemeColors();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  const busy = useApprovalsStore((s) => s.busy);
  const method = useApprovalsStore((s) => s.phone?.method) ?? unlockMethod();
  const { allow, deny } = useApprovalsStore.getState();

  const risky = review.risk === 'high' || review.risk === 'critical';
  const working = busy === review.id;
  const press = (next: string, run: () => Promise<void>) => {
    setChoice(next);
    run();
  };

  return (
    <ReAnimated.View
      entering={FadeInDown.duration(220)}
      exiting={FadeOut.duration(140)}
      layout={LinearTransition.duration(180)}
    >
      <View className={cn(FRAME, 'p-4')}>
        <Pressable
          onPress={() => setOpen((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={`${review.label}. ${review.target}`}
          accessibilityState={{ expanded: open }}
          className="flex-row items-start gap-3"
        >
          <View
            className="h-10 w-10 items-center justify-center rounded-full"
            style={{ backgroundColor: risky ? colors.status.warningBg : colors.glass.brandSoft }}
          >
            <Icon
              name={risky ? 'warning' : 'shield'}
              size={20}
              color={risky ? colors.status.warning : colors.glass.brandInk}
            />
          </View>
          <View className="flex-1">
            <View className="flex-row items-center gap-2">
              <Text className="shrink text-row text-ink-primary dark:text-dark-ink-primary">{review.label}</Text>
              {risky ? <Pill tone="warning">{review.risk === 'critical' ? 'Critical' : 'High risk'}</Pill> : null}
            </View>
            {review.target ? (
              <Text
                className="mt-0.5 text-row-sub text-ink-secondary dark:text-dark-ink-secondary"
                numberOfLines={open ? undefined : 3}
              >
                {review.target}
              </Text>
            ) : null}
          </View>
          {more > 0 ? <Pill>{`+${more}`}</Pill> : null}
          <Icon name={open ? 'expand_less' : 'expand_more'} size={20} color={colors.ink.muted} />
        </Pressable>

        {review.reason ? (
          <Text
            className="mt-3 text-body text-ink-primary dark:text-dark-ink-primary"
            numberOfLines={open ? undefined : 3}
          >
            {review.reason}
          </Text>
        ) : null}

        {open ? (
          <View className="mt-3 gap-2 border-t border-border-subtle pt-3 dark:border-dark-border-subtle">
            {review.description ? (
              <Text className="text-caption text-ink-secondary dark:text-dark-ink-secondary">{review.description}</Text>
            ) : null}
            {review.details
              .filter((detail) => detail.value !== review.reason)
              .map((detail) => (
                <View key={detail.label} className="flex-row gap-3">
                  <Text className="w-28 text-caption text-ink-muted dark:text-dark-ink-muted">{detail.label}</Text>
                  <Text className="flex-1 text-caption text-ink-secondary dark:text-dark-ink-secondary" selectable>
                    {detail.value}
                  </Text>
                </View>
              ))}
          </View>
        ) : null}

        <View className="mt-4 flex-row gap-3">
          <Button
            variant="secondary"
            className="flex-1"
            disabled={working}
            loading={working && choice === 'deny'}
            onPress={() => press('deny', () => deny(request))}
          >
            Deny
          </Button>
          {method && review.choices.includes('allow_once') ? (
            <Button
              className="flex-1"
              disabled={working}
              loading={working && choice === 'allow_once'}
              onPress={() => press('allow_once', () => allow(request, 'allow_once'))}
            >
              Allow once
            </Button>
          ) : null}
        </View>

        {!method ? (
          <Text className="mt-3 text-center text-caption text-ink-muted dark:text-dark-ink-muted">
            Set a screen lock on this phone to allow requests here.
          </Text>
        ) : method !== 'passcode' && review.choices.includes('allow_session') ? (
          <Button
            variant="ghost"
            size="sm"
            className="-mb-2 mt-2"
            disabled={working}
            loading={working && choice === 'allow_session'}
            onPress={() => press('allow_session', () => allow(request, 'allow_session'))}
          >
            Allow for this session
          </Button>
        ) : null}
      </View>
    </ReAnimated.View>
  );
}

/** Requests that need the computer's own screen. */
export function ComputerApprovals({ labels }: { labels: string[] }) {
  const colors = useThemeColors();
  if (!labels.length) return null;
  return (
    <View className={cn(FRAME, 'flex-row items-center gap-3 p-4')}>
      <Icon name="computer" size={20} color={colors.ink.tertiary} />
      <View className="flex-1">
        <Text className="text-row text-ink-primary dark:text-dark-ink-primary" numberOfLines={2}>
          {labels.join(', ')}
        </Text>
        <Text className="mt-0.5 text-row-sub text-ink-secondary dark:text-dark-ink-secondary">
          Decide on your computer
        </Text>
      </View>
    </View>
  );
}
