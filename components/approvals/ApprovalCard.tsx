import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import ReAnimated from 'react-native-reanimated';
import { useThemeColors } from '../../hooks/useThemeColors';
import type { AgentPermission, ApprovalReview } from '../../services/api';
import { unlockMethod, useApprovalsStore } from '../../stores/approvalsStore';
import { Icon } from '../ui/Icon';
import { Button } from '../ui/button';
import { Raised } from '../ui/Glass';
import { Collapse, Turn, arrive, depart } from '../ui/motion';
import { Pill } from '../ui/quiet';

const RADIUS = 26;
/** How far each request behind the first one peeks out. */
const PEEK = 7;

/** One request the agent is waiting on, with up to two of the `more` behind it. */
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
  const behind = Math.min(more, 2);
  const details = review.details.filter((detail) => detail.value !== review.reason);
  const press = (next: string, run: () => Promise<void>) => {
    setChoice(next);
    run();
  };

  return (
    <ReAnimated.View entering={arrive} exiting={depart} style={{ marginHorizontal: 16, marginBottom: 10, marginTop: behind * PEEK }}>
      {Array.from({ length: behind }, (_, i) => behind - i).map((n) => (
        <Raised key={n} radius={RADIUS} style={{ position: 'absolute', top: -n * PEEK, left: n * 14, right: n * 14, height: 64 }} />
      ))}
      <Raised radius={RADIUS} style={{ padding: 18 }}>
        <Pressable
          onPress={() => setOpen((v) => !v)}
          disabled={!review.description && !details.length}
          accessibilityRole="button"
          accessibilityLabel={`${review.label}. ${review.target}`}
          accessibilityState={{ expanded: open }}
        >
          <View className="flex-row items-center gap-2.5">
            <Icon name={risky ? 'warning' : 'shield'} size={22} color={risky ? colors.status.warning : colors.primary[500]} />
            <Text className="flex-1 text-[17px] font-semibold tracking-[-0.02em] text-ink-primary dark:text-dark-ink-primary">
              {review.label}
            </Text>
            {risky && <Pill tone="warning">{review.risk === 'critical' ? 'Critical' : 'High risk'}</Pill>}
            {(!!review.description || !!details.length) && (
              <Turn on={open} turn={180}>
                <Icon name="expand_more" size={22} color={colors.ink.muted} />
              </Turn>
            )}
          </View>
          {!!review.target && (
            <Text className="mt-2 text-[15px] leading-[21px] text-ink-primary dark:text-dark-ink-primary" numberOfLines={open ? undefined : 3}>
              {review.target}
            </Text>
          )}
          {!!review.reason && (
            <Text className="mt-1 text-[15px] leading-[21px] text-ink-tertiary dark:text-dark-ink-tertiary" numberOfLines={open ? undefined : 3}>
              {review.reason}
            </Text>
          )}
        </Pressable>

        <Collapse open={open}>
          <View className="mt-3 gap-2 border-t border-glass-hairline pt-3 dark:border-dark-glass-hairline">
            {!!review.description && (
              <Text className="text-row-sub leading-[18px] text-ink-secondary dark:text-dark-ink-secondary">{review.description}</Text>
            )}
            {details.map((detail) => (
              <View key={detail.label} className="flex-row gap-3">
                <Text className="w-24 text-row-sub leading-[18px] text-ink-tertiary dark:text-dark-ink-tertiary">{detail.label}</Text>
                <Text className="flex-1 text-row-sub leading-[18px] text-ink-secondary dark:text-dark-ink-secondary" selectable>
                  {detail.value}
                </Text>
              </View>
            ))}
          </View>
        </Collapse>

        <View className="mt-4 flex-row gap-2.5">
          <Button
            variant="secondary"
            className="flex-1"
            disabled={working}
            loading={working && choice === 'deny'}
            onPress={() => press('deny', () => deny(request))}
          >
            Deny
          </Button>
          {method && review.choices.includes('allow_once') && (
            <Button
              className="flex-1"
              disabled={working}
              loading={working && choice === 'allow_once'}
              onPress={() => press('allow_once', () => allow(request, 'allow_once'))}
            >
              Allow once
            </Button>
          )}
        </View>

        {!method ? (
          <Text className="mt-3 text-center text-row-sub text-ink-tertiary dark:text-dark-ink-tertiary">
            Set a screen lock on this phone to allow requests here.
          </Text>
        ) : method !== 'passcode' && review.choices.includes('allow_session') ? (
          <Button
            variant="ghost"
            size="sm"
            className="-mb-2 mt-1.5"
            disabled={working}
            loading={working && choice === 'allow_session'}
            onPress={() => press('allow_session', () => allow(request, 'allow_session'))}
          >
            Allow for this session
          </Button>
        ) : null}
      </Raised>
    </ReAnimated.View>
  );
}

/** Requests that need the computer's own screen. */
export function ComputerApprovals({ labels }: { labels: string[] }) {
  const colors = useThemeColors();
  if (!labels.length) return null;
  return (
    <ReAnimated.View entering={arrive} exiting={depart} style={{ marginHorizontal: 16, marginBottom: 10 }}>
      <Raised radius={RADIUS} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 }}>
        <Icon name="computer" size={22} color={colors.ink.secondary} />
        <View className="flex-1">
          <Text className="text-row text-ink-primary dark:text-dark-ink-primary" numberOfLines={2}>
            {labels.join(', ')}
          </Text>
          <Text className="mt-0.5 text-row-sub text-ink-tertiary dark:text-dark-ink-tertiary">Decide on your computer</Text>
        </View>
      </Raised>
    </ReAnimated.View>
  );
}
