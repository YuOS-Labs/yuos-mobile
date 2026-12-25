/** Yu, at the foot of the calendar: ask about it, or say what should be in it. */
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { Beam } from '../ui/Beam';
import { Glass } from '../ui/Glass';
import { Icon, type IconName } from '../ui/Icon';
import { Grow, Shiny, Swap, Tap, rise, shrink } from '../ui/motion';
import { isoDay, parseDay, shortDay, timeRange } from '../../lib/calendar/dates';
import { eventItem } from '../../lib/calendar/items';
import { askYu, calendarCall, type CalendarEvent, type Proposal, type Said } from '../../services/calendarApi';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useCalendarStore } from '../../stores/calendarStore';
import { showError } from './Blocks';
import { useTint } from './look';

const IDEAS = ['What’s on today?', 'Find a free hour this week', 'Plan my tasks for today'];

const LOOK: Record<string, IconName> = {
  create: 'add', update: 'schedule', delete: 'delete', task_create: 'check_circle', task_update: 'check_circle', task_complete: 'check', task_delete: 'delete',
};

export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setOpen(true));
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return open;
}

function when(event: CalendarEvent): string {
  const item = eventItem(event, []);
  return item.allDay ? shortDay(item.first) : `${shortDay(item.first)}, ${timeRange(item.start, item.end)}`;
}

function ProposalRow({ change, order, onAccept, onDiscard }: { change: Proposal; order: number; onAccept: () => void; onDiscard: () => void }) {
  const colors = useThemeColors();
  const tint = useTint();
  const lists = useCalendarStore((s) => s.lists);
  const { tool, args, event, before } = change;
  const color = event ? eventItem(event, lists).color : colors.ink.tertiary;
  const gone = tool.endsWith('delete');
  const said = event ? when(event) : before?.start && gone ? when(before) : typeof args.due === 'string' && args.due ? shortDay(parseDay(args.due)) : '';
  return (
    <Animated.View
      entering={rise(order)}
      exiting={shrink}
      layout={LinearTransition.duration(200)}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8, paddingVertical: 8, paddingLeft: 12, paddingRight: 8, borderRadius: 16,
        backgroundColor: event ? tint(color).fill : colors.surface.sunken,
      }}
    >
      <Icon name={LOOK[tool] ?? 'event'} size={19} color={gone ? colors.status.error : color} />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={1} className="text-[15px] font-semibold text-ink-primary dark:text-dark-ink-primary" style={{ textDecorationLine: gone ? 'line-through' : 'none' }}>
          {event?.title ?? String(args.title ?? before?.title ?? '')}
        </Text>
        {!!said && <Text numberOfLines={1} className="text-[12.5px] text-ink-tertiary dark:text-dark-ink-tertiary">{said}</Text>}
      </View>
      <Tap onPress={onDiscard} hitSlop={6} scaleTo={0.84} className="h-9 w-9 items-center justify-center" accessibilityLabel="Discard">
        <Icon name="close" size={19} color={colors.ink.tertiary} />
      </Tap>
      <Tap onPress={onAccept} hitSlop={6} scaleTo={0.84} className="h-9 w-9 items-center justify-center rounded-full" style={{ backgroundColor: colors.glass.solid }} accessibilityLabel="Accept">
        <Icon name="check" size={20} color={colors.ink.inverse} />
      </Tap>
    </Animated.View>
  );
}

export function Composer({ bottom }: { bottom: number }) {
  const colors = useThemeColors();
  const keyboard = useKeyboardOpen();
  const show = useCalendarStore((s) => s.show);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [said, setSaid] = useState<Said[]>([]);
  const [changes, setChanges] = useState<Proposal[]>([]);
  const turn = useRef(0);
  const talk = useRef<ScrollView>(null);

  const close = () => {
    turn.current += 1;
    Keyboard.dismiss();
    setOpen(false);
    setThinking(false);
    setSaid([]);
    setChanges([]);
  };

  const send = async (prompt: string) => {
    if (!prompt || thinking) return;
    const mine = ++turn.current;
    const history = said.slice(-10);
    const answered = (words: string) => setSaid((all) => (words ? [...all, { who: 'yu', text: words }] : all));
    setText('');
    setChanges([]);
    setThinking(true);
    setSaid([...said, { who: 'owner', text: prompt }]);
    try {
      let answer = await askYu({ prompt, history, view: `the days from ${isoDay(useCalendarStore.getState().day)}, on the phone` });
      while (answer.status === 'thinking') {
        await new Promise((done) => setTimeout(done, 800));
        if (mine !== turn.current) return;
        answer = await askYu({ id: answer.id });
      }
      if (mine !== turn.current) return;
      answered(answer.error ?? answer.text ?? '');
      setChanges(answer.changes ?? []);
      const first = answer.changes?.find((change) => change.event)?.event;
      if (first) show(eventItem(first, []).first);
    } catch (e) {
      if (mine === turn.current) answered(e instanceof Error ? e.message : String(e));
    } finally {
      if (mine === turn.current) setThinking(false);
    }
  };

  const accept = async (accepted: Proposal[]) => {
    const left = changes.filter((change) => !accepted.includes(change));
    const waiting = [...accepted];
    setChanges(left);
    try {
      for (const { tool, args } of accepted) {
        await calendarCall(tool, args);
        waiting.shift();
      }
      if (!left.length) close();
    } catch (e) {
      // What wasn't done can be tried again.
      setChanges([...waiting, ...left]);
      showError(e);
    }
    useCalendarStore.getState().refresh().catch(() => {});
  };

  return (
    <View
      style={{ position: 'absolute', bottom: keyboard ? 8 : bottom, left: 16, right: 16, maxWidth: 560, marginHorizontal: 'auto' }}
    >
      <Glass radius={26}>
        <Grow initial={50}>
          {open && (
            <Animated.View entering={FadeIn.duration(180)}>
              {said.length || thinking || changes.length ? (
                <ScrollView ref={talk} className="px-4 pt-3" style={{ maxHeight: 340 }} keyboardShouldPersistTaps="handled" onContentSizeChange={() => talk.current?.scrollToEnd()}>
                  {said.map((one, index) => (
                    <Animated.View key={index} entering={rise()} style={{ alignSelf: one.who === 'owner' ? 'flex-end' : 'stretch' }}>
                      <Text
                        selectable
                        className={`text-[15px] leading-[21px] ${one.who === 'owner' ? 'rounded-2xl bg-surface-sunken px-3 py-1.5 text-ink-secondary dark:bg-dark-surface-muted dark:text-dark-ink-secondary' : 'py-1.5 text-ink-primary dark:text-dark-ink-primary'}`}
                      >
                        {one.text}
                      </Text>
                    </Animated.View>
                  ))}
                  {thinking && <Shiny style={{ fontSize: 15, lineHeight: 29 }}>Looking at your calendar…</Shiny>}
                  {changes.map((change, index) => (
                    <ProposalRow
                      key={`${change.tool} ${index} ${change.event?.id ?? change.before?.id ?? change.args.title}`}
                      change={change}
                      order={index}
                      onAccept={() => accept([change])}
                      onDiscard={() => setChanges(changes.filter((other) => other !== change))}
                    />
                  ))}
                  {changes.length > 1 && (
                    <Tap onPress={() => accept(changes)} className="mt-2.5 h-10 items-center justify-center rounded-full" style={{ backgroundColor: colors.glass.solid }}>
                      <Text className="text-[14.5px] font-semibold" style={{ color: colors.ink.inverse }}>Accept all</Text>
                    </Tap>
                  )}
                  <View className="h-2" />
                </ScrollView>
              ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerClassName="gap-2 px-3 pt-3">
                  {IDEAS.map((idea) => (
                    <Tap key={idea} onPress={() => send(idea)} className="h-8 justify-center rounded-full bg-surface-sunken px-3 dark:bg-dark-surface-muted">
                      <Text className="text-[13px] font-medium text-ink-secondary dark:text-dark-ink-secondary">{idea}</Text>
                    </Tap>
                  ))}
                </ScrollView>
              )}
            </Animated.View>
          )}
          <View className="h-[50px] flex-row items-center gap-2.5 pl-4 pr-2">
            <Icon name="auto_awesome.fill" size={19} color={colors.ink.primary} />
            <TextInput
              value={text}
              onChangeText={setText}
              onFocus={() => setOpen(true)}
              onSubmitEditing={() => send(text.trim())}
              submitBehavior="submit"
              returnKeyType="send"
              placeholder="Ask Yu, or say what to add"
              placeholderTextColor={colors.ink.tertiary}
              className="flex-1 self-stretch text-[15.5px] text-ink-primary dark:text-dark-ink-primary"
              accessibilityLabel="Ask Yu, or say what to add"
            />
            {(!!text.trim() || thinking) && (
              <Animated.View entering={FadeIn.duration(120)}>
                <Tap
                  onPress={() => {
                    if (!thinking) return send(text.trim());
                    turn.current += 1;
                    setThinking(false);
                  }}
                  className="h-9 w-9 items-center justify-center rounded-full"
                  style={{ backgroundColor: colors.glass.solid }}
                  accessibilityLabel={thinking ? 'Stop' : 'Send'}
                >
                  <Swap id={thinking ? 'stop' : 'send'}><Icon name={thinking ? 'stop' : 'arrow_upward'} size={20} color={colors.ink.inverse} /></Swap>
                </Tap>
              </Animated.View>
            )}
            {open && !text.trim() && !thinking && (
              <Tap onPress={close} hitSlop={6} scaleTo={0.84} className="h-9 w-9 items-center justify-center" accessibilityLabel="Close">
                <Icon name="close" size={20} color={colors.ink.tertiary} />
              </Tap>
            )}
          </View>
        </Grow>
      </Glass>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}><Beam on={thinking} radius={26} /></View>
    </View>
  );
}
