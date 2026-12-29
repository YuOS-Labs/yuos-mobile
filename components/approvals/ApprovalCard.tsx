import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import ReAnimated from 'react-native-reanimated';
import { useThemeColors } from '../../hooks/useThemeColors';
import { approvalText, sameCard } from '../../lib/approvalStatement';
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
/** Text this much larger than normal gets the full width: nothing shares a line with it. */
const LARGE = 1.2;

let measured = 0;

/**
 * Android remembers the size of a text by its content and width for the whole process, not by the font
 * scale. A changed scale would reuse the old size and cut the text off. Worse, changing it restarts the
 * screen, and what the old screen still measures while it stops is remembered as empty.
 * So each card, and each scale it is shown at, measures under a width of its own: `nudge` is an
 * invisible fraction of a point (under 0.05) for whatever sets that width, and `id` remounts the text.
 * By the time a nudge comes round again, 250 cards later, newer texts have normally pushed out what was remembered.
 */
function useFreshText(fontScale: number) {
  return useMemo(() => {
    measured += 1;
    return { id: `text-${measured}`, nudge: (measured % 250) * 0.0002 };
    // A new scale needs a new measurement, though it is not part of the result.
  }, [fontScale]);
}

/** One request the agent is waiting on, with up to two of the `more` behind it. */
export function ApprovalCard({ review: request, more = 0 }: { review: ApprovalReview | AgentPermission; more?: number }) {
  const agent = 'session' in request;
  const review = agent ? {
    ...request, risk: 'low', reason: '', description: '',
    details: request.operation?.fields.map(({ name, value }) => ({ label: name, value })) ?? [],
  } : request;
  const colors = useThemeColors();
  const { height, fontScale } = useWindowDimensions();
  const large = fontScale > LARGE;
  const { id, nudge } = useFreshText(fontScale);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  const busy = useApprovalsStore((s) => s.busy);
  const method = useApprovalsStore((s) => s.phone?.method) ?? unlockMethod();
  const { allow, deny } = useApprovalsStore.getState();

  const risky = review.risk === 'high' || review.risk === 'critical';
  const risk = risky && <Pill tone="warning">{review.risk === 'critical' ? 'Critical' : 'High risk'}</Pill>;
  const working = sameCard(busy, request);
  const behind = Math.min(more, 2);
  const { details, unavailable } = review;
  const count = details.length + (review.description ? 1 : 0);
  const disclosure = count ? (open ? 'Hide details' : `Show ${count} hidden ${count === 1 ? 'row' : 'rows'}`) : '';
  const title = approvalText(review.label) || '“”';
  const kind = agent ? request.operation && `Kind · ${approvalText(request.operation.kind) || '“”'}`
    : [request.verb, request.risk].filter((v) => typeof v === 'string').map(approvalText).join(' · ');
  const target = approvalText(review.target) || (agent && request.operation ? '“”' : '');
  const reason = approvalText(review.reason);
  const press = (next: string, run: () => Promise<void>) => {
    setChoice(next);
    run();
  };

  const actions = (
    <>
      {!!unavailable && <Text className="mt-3 text-row-sub text-ink-secondary dark:text-dark-ink-secondary">{unavailable}</Text>}

      <View className={large ? 'mt-4 gap-2.5' : 'mt-4 flex-row gap-2.5'}>
        <Button
          variant="secondary"
          wrap
          className={large ? undefined : 'flex-1'}
          disabled={working}
          loading={working && choice === 'deny'}
          onPress={() => press('deny', () => deny(request))}
        >
          Deny
        </Button>
        {!unavailable && method && review.choices.includes('allow_once') && (
          <Button
            wrap
            className={large ? undefined : 'flex-1'}
            disabled={working}
            loading={working && choice === 'allow_once'}
            onPress={() => press('allow_once', () => allow(request, 'allow_once'))}
          >
            Allow once
          </Button>
        )}
      </View>

      {unavailable ? null : !method ? (
        <Text className="mt-3 text-center text-row-sub text-ink-tertiary dark:text-dark-ink-tertiary">
          Set a screen lock on this phone to allow requests here.
        </Text>
      ) : method !== 'passcode' && review.choices.includes('allow_session') ? (
        <Button
          variant="ghost"
          size="sm"
          wrap
          className={large ? 'mt-2.5' : '-mb-2 mt-1.5'}
          disabled={working}
          loading={working && choice === 'allow_session'}
          onPress={() => press('allow_session', () => allow(request, 'allow_session'))}
        >
          Allow for this session
        </Button>
      ) : null}
    </>
  );

  return (
    <ReAnimated.View entering={arrive} exiting={depart} style={{ marginHorizontal: 16, marginBottom: 10, marginTop: behind * PEEK }}>
      {Array.from({ length: behind }, (_, i) => behind - i).map((n) => (
        <Raised key={n} radius={RADIUS} style={{ position: 'absolute', top: -n * PEEK, left: n * 14, right: n * 14, height: 64 }} />
      ))}
      <Raised key={id} radius={RADIUS} style={{ padding: 18 + nudge }}>
        <ScrollView
          key={agent ? request.operation_sha256 : request.revision}
          style={{ maxHeight: height * 0.4, flexGrow: 0 }}
          contentContainerStyle={large ? { paddingRight: 8 } : undefined}
          nestedScrollEnabled
          persistentScrollbar={large}
          keyboardShouldPersistTaps="handled"
        >
          <Pressable
            onPress={() => setOpen((v) => !v)}
            disabled={!count}
            accessibilityRole={count ? 'button' : 'text'}
            accessibilityLabel={[title, kind, target, reason, disclosure].filter(Boolean).join('. ')}
            accessibilityState={{ expanded: open }}
          >
            <View className="flex-row items-center gap-2.5">
              <Icon name={risky ? 'warning' : 'shield'} size={22} color={risky ? colors.status.warning : colors.primary[500]} />
              <Text className="flex-1 text-[17px] font-semibold tracking-[-0.02em] text-ink-primary dark:text-dark-ink-primary">
                {title}
              </Text>
              {!large && risk}
              {count > 0 && (
                <Turn on={open} turn={180}>
                  <Icon name="expand_more" size={22} color={colors.ink.muted} />
                </Turn>
              )}
            </View>
            {large && risk && <View className="mt-2 flex-row">{risk}</View>}
            {!!kind && <Text className="mt-1 text-row-sub text-ink-secondary dark:text-dark-ink-secondary">{kind}</Text>}
            {!!target && (
              <Text className="mt-2 text-[15px] leading-[21px] text-ink-primary dark:text-dark-ink-primary">
                {target}
              </Text>
            )}
            {!!reason && (
              <Text className="mt-1 text-[15px] leading-[21px] text-ink-tertiary dark:text-dark-ink-tertiary">
                {reason}
              </Text>
            )}
            {!!disclosure && <Text className="mt-2 text-row-sub" style={{ color: colors.primary[500] }}>{disclosure}</Text>}
          </Pressable>

          <Collapse open={open}>
            <View
              accessibilityElementsHidden={!open}
              importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
              className="mt-3 gap-2 border-t border-glass-hairline pt-3 dark:border-dark-glass-hairline"
            >
              {!!review.description && (
                <Text className="text-row-sub leading-[18px] text-ink-secondary dark:text-dark-ink-secondary">{approvalText(review.description)}</Text>
              )}
              {details.map((detail, index) => (
                <View key={index} className={large ? 'gap-0.5' : 'flex-row gap-3'}>
                  <Text
                    className="text-row-sub leading-[18px] text-ink-tertiary dark:text-dark-ink-tertiary"
                    style={large ? undefined : { width: 96 + nudge }}
                  >
                    {approvalText(detail.label) || '“”'}
                  </Text>
                  <Text
                    className={`${large ? '' : 'flex-1 '}text-row-sub leading-[18px] text-ink-secondary dark:text-dark-ink-secondary`}
                    selectable
                  >
                    {approvalText(detail.value) || '“”'}
                  </Text>
                </View>
              ))}
            </View>
          </Collapse>
          {large && actions}
        </ScrollView>
        {!large && actions}
      </Raised>
    </ReAnimated.View>
  );
}

/** Requests that need the computer's own screen. */
export function ComputerApprovals({ labels }: { labels: string[] }) {
  const colors = useThemeColors();
  const { height, fontScale } = useWindowDimensions();
  const { id, nudge } = useFreshText(fontScale);
  if (!labels.length) return null;
  return (
    <ReAnimated.View entering={arrive} exiting={depart} style={{ marginHorizontal: 16, marginBottom: 10 }}>
      <Raised
        key={id}
        radius={RADIUS}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 + nudge }}
      >
        <Icon name="computer" size={22} color={colors.ink.secondary} />
        <View className="flex-1">
          <ScrollView style={{ maxHeight: height * 0.3, flexGrow: 0 }} nestedScrollEnabled>
            <Text className="text-row text-ink-primary dark:text-dark-ink-primary">
              {labels.map(approvalText).join(', ')}
            </Text>
          </ScrollView>
          <Text className="mt-0.5 text-row-sub text-ink-tertiary dark:text-dark-ink-tertiary">Decide on your computer</Text>
        </View>
      </Raised>
    </ReAnimated.View>
  );
}
