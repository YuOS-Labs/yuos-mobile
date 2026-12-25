/** One event. Everything about it can be changed where it stands. */
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { BarButton, TOP_BAR } from '../../../components/layout/Page';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { Tap } from '../../../components/ui/motion';
import { Hairline, IconButton } from '../../../components/ui/quiet';
import { Sheet, SheetField, SheetRow, useKept } from '../../../components/ui/Sheet';
import { Dot, showError } from '../../../components/calendar/Blocks';
import { NOW } from '../../../components/calendar/look';
import { Reminders, sayReminders } from '../../../components/calendar/Reminders';
import { When } from '../../../components/calendar/When';
import { COLORS, eventItem } from '../../../lib/calendar/items';
import { sayRule, usualRules } from '../../../lib/calendar/repeat';
import { calendarCall, createWorkspace, type CalendarEvent, type Guest, type Reply, type Scope } from '../../../services/calendarApi';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useCalendarStore } from '../../../stores/calendarStore';

/** What a change to an event is called when it is sent. */
const argsOf = (event: CalendarEvent): Record<string, string> => ({
  title: event.title,
  start: event.start,
  end: event.end,
  calendar: event.calendar,
  description: event.description ?? '',
  location: event.location ?? '',
  url: event.url ?? '',
  color: event.color ?? '',
  repeat: event.repeat ?? '',
  reminders: (event.reminders ?? []).join(','),
  guests: (event.guests ?? []).map(({ name, email }) => (name ? `${name} <${email}>` : email)).join(','),
});

function draft(start: string): CalendarEvent {
  const { settings } = useCalendarStore.getState();
  const end = new Date(new Date(start).getTime() + 36e5).toISOString().replace('.000', '');
  return { id: '', title: '', start, end, calendar: settings.calendar, reminders: settings.reminders };
}

/** Reads `Ada <ada@example.com>, grace@example.com`. */
const readGuests = (text: string): Guest[] =>
  [...text.matchAll(/(?:"?([^"<,;]*?)"?\s*<)?([^\s<>,;]+@[^\s<>,;]+)>?/g)]
    .map(([, name, email]) => ({ email, name: name?.trim() || undefined, response: '' }));

const SCOPES: Record<Scope, string> = { this: 'This event', following: 'This and following events', all: 'All events' };
const REPLIES: [Reply, string][] = [['accepted', 'Yes'], ['tentative', 'Maybe'], ['declined', 'No']];
const REPLY_ICONS = { accepted: 'check', tentative: 'help', declined: 'close', '': 'schedule' } as const;

type Panel = 'calendar' | 'repeat' | 'reminder' | 'workspace' | 'save' | 'delete' | 'reply' | 'more';

function Row({ icon, children, onPress, right }: { icon: IconName; children: React.ReactNode; onPress?: () => void; right?: React.ReactNode }) {
  const colors = useThemeColors();
  return (
    <Animated.View layout={LinearTransition.duration(200)}>
      <Tap onPress={onPress} disabled={!onPress} scaleTo={0.98} className="min-h-[50px] flex-row items-center gap-4 px-gutter py-2" accessibilityRole={onPress ? 'button' : undefined}>
        <Icon name={icon} size={21} color={colors.ink.tertiary} />
        <View className="min-w-0 flex-1">{children}</View>
        {right}
      </Tap>
    </Animated.View>
  );
}

function Said({ children, empty }: { children: string; empty?: boolean }) {
  const colors = useThemeColors();
  return <Text numberOfLines={1} className="text-[16px]" style={{ color: empty ? colors.ink.muted : colors.ink.primary }}>{children}</Text>;
}

export default function EventScreen() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { id, occurrence = '', start } = useLocalSearchParams<{ id?: string; occurrence?: string; start?: string }>();
  const { lists, workspaces, saveEvent, deleteEvent, link } = useCalendarStore();
  const [before, setBefore] = useState(() =>
    useCalendarStore.getState().events.find((event) => event.id === id && (event.occurrence ?? '') === occurrence));
  const [event, setEvent] = useState<CalendarEvent | undefined>(() => before ?? (id ? undefined : draft(start ?? new Date().toISOString())));
  const [panel, setPanel] = useState<Panel | null>(null);
  const shown = useKept(panel);
  const [guests, setGuests] = useState('');
  const [mail, setMail] = useState(true);
  const [reply, setReply] = useState<Reply>('accepted');
  const [busy, setBusy] = useState(false);

  // One that isn't among the days that were read, for example from a link.
  useEffect(() => {
    if (event) return;
    calendarCall<{ event: CalendarEvent }>('local_event', { id, occurrence: occurrence || undefined }).then((found) => {
      setBefore(found.event);
      setEvent(found.event);
    }, (e) => {
      showError(e);
      router.back();
    });
  }, []);

  if (!event) return <View className="flex-1 bg-surface-page dark:bg-dark-surface-page" />;

  const list = lists.find((one) => one.id === event.calendar);
  const item = eventItem(event, lists);
  const whole = event.start.length === 10;
  const fixed = !!before && list?.writable === false;
  const repeats = !!before && !!(before.occurrence || before.series || before.repeat);
  const old = before && argsOf(before);
  const pending = readGuests(guests).filter((one) => !event.guests?.some((guest) => guest.email === one.email));
  const args = Object.entries(argsOf({ ...event, title: event.title.trim(), guests: [...(event.guests ?? []), ...pending] }))
    .filter(([name, value]) => (old ? old[name] !== value : value !== '' || name === 'reminders'));
  const changes = Object.fromEntries(args);
  const changed = args.length > 0;
  const mails = list?.provider === 'google' && [...(event.guests ?? []), ...pending].some((guest) => !guest.self);
  const own = workspaces.filter((one) => one.events.includes(event.id));

  const change = (part: Partial<CalendarEvent>) => setEvent({ ...event, ...part });
  const run = async (work: () => Promise<unknown>) => {
    setPanel(null);
    setBusy(true);
    try {
      await work();
      router.back();
    } catch (e) {
      showError(e);
      setBusy(false);
    }
  };
  const save = (picked?: Scope) => {
    // Only a whole series can move to another calendar.
    const scope = 'calendar' in changes ? 'all' : picked;
    if (repeats && !scope) return setPanel('save');
    const zone = before ? {} : { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    run(() => saveEvent({ ...changes, ...zone, email_guests: mails && mail }, before, scope));
  };
  const remove = (scope?: Scope) => {
    if (repeats && !scope) return setPanel('delete');
    run(() => deleteEvent(before!, scope));
  };
  const answer = (response: Reply, scope?: Scope) => {
    setReply(response);
    if (repeats && !scope) return setPanel('reply');
    run(async () => {
      await calendarCall('respond', { id: event.id, occurrence: event.occurrence, scope, response });
      await useCalendarStore.getState().refresh();
    });
  };
  const openNote = async () => {
    setPanel(null);
    try {
      const { note } = await calendarCall<{ note: string }>('note', { id: event.id, occurrence: event.occurrence });
      router.push({ pathname: '/(tabs)/today/note', params: { id: note } });
    } catch (e) {
      showError(e);
    }
  };
  const field = (value: string | undefined, placeholder: string, onChange: (text: string) => void, more: object = {}) => (
    <TextInput
      value={value ?? ''}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={colors.ink.muted}
      editable={!fixed}
      className="py-1 text-[16px] text-ink-primary dark:text-dark-ink-primary"
      accessibilityLabel={placeholder}
      {...more}
    />
  );
  /** For which of a series' events; those from Outlook only know one or all. */
  const scopes = (pick: (scope: Scope) => void, without?: Scope) => (Object.keys(SCOPES) as Scope[])
    .filter((scope) => scope !== without && !(scope === 'following' && before?.series))
    .map((scope) => <SheetRow key={scope} label={SCOPES[scope]} onPress={() => pick(scope)} />);

  return (
    <View className="flex-1 bg-surface-page dark:bg-dark-surface-page" style={{ paddingTop: insets.top }}>
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View className="w-full max-w-column flex-row items-center self-center" style={{ height: TOP_BAR, paddingHorizontal: 16 }}>
          <BarButton icon="close" label="Close" onPress={() => router.back()} />
          <View className="flex-1" />
          {before && !changed && <BarButton icon="more_horiz" label="More" onPress={() => setPanel('more')} />}
          {changed && !fixed && (
            <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)}>
              <Tap onPress={() => save()} disabled={busy} className="h-[42px] justify-center rounded-full px-5" style={{ backgroundColor: colors.glass.solid, opacity: busy ? 0.5 : 1 }}>
                <Text className="text-[15px] font-semibold" style={{ color: colors.ink.inverse }}>{busy ? 'Saving…' : before ? 'Save' : 'Add'}</Text>
              </Tap>
            </Animated.View>
          )}
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerClassName="w-full max-w-column self-center pb-32">
          <View className="flex-row gap-4 px-gutter pb-2 pt-3">
            <Tap onPress={() => setPanel('calendar')} disabled={fixed} hitSlop={10} accessibilityLabel="Calendar">
              <View className="mt-[9px] h-[21px] w-[21px] rounded-[7px]" style={{ backgroundColor: item.color }} />
            </Tap>
            <TextInput
              value={event.title}
              onChangeText={(title) => change({ title: title.replace(/\n/g, ' ') })}
              placeholder="New event"
              placeholderTextColor={colors.ink.muted}
              editable={!fixed}
              autoFocus={!before}
              multiline
              submitBehavior="blurAndSubmit"
              returnKeyType="done"
              className="flex-1 p-0 text-[27px] font-bold leading-[36px] tracking-[-0.03em] text-ink-primary dark:text-dark-ink-primary"
              accessibilityLabel="Title"
            />
          </View>

          <When
            start={event.start}
            end={event.end}
            fixed={fixed}
            onChange={(start, end) => change({
              start,
              end,
              // Whole days are announced at nine the day before.
              ...(whole !== (start.length === 10) && event.reminders?.length && { reminders: whole ? useCalendarStore.getState().settings.reminders : [900] }),
            })}
          />

          {event.join && (
            <Tap onPress={() => Linking.openURL(event.join!).catch(showError)} className="mx-gutter mb-3 h-11 items-center justify-center rounded-full" style={{ backgroundColor: item.color }}>
              <Text className="text-[15px] font-semibold text-white">Join</Text>
            </Tap>
          )}
          {event.response && (
            <View className="mx-gutter mb-3 flex-row gap-2">
              {REPLIES.map(([response, label]) => {
                const on = event.response === response;
                return (
                  <Tap key={response} onPress={() => answer(response)} disabled={busy} className="h-10 flex-1 items-center justify-center rounded-full" style={{ backgroundColor: on ? colors.glass.solid : colors.surface.muted }} accessibilityState={{ selected: on }}>
                    <Text className="text-[14.5px] font-semibold" style={{ color: on ? colors.ink.inverse : colors.ink.secondary }}>{label}</Text>
                  </Tap>
                );
              })}
            </View>
          )}
          <Hairline />

          <Row icon="location_on" right={event.location && (
            <IconButton icon="navigation" size={19} label="Open in Maps" onPress={() => Linking.openURL(`${Platform.OS === 'ios' ? 'maps:0,0?q=' : 'geo:0,0?q='}${encodeURIComponent(event.location!)}`).catch(showError)} />
          )}>
            {field(event.location, 'Place', (location) => change({ location }), { autoCapitalize: 'words' })}
          </Row>
          {event.url !== event.join || !event.join ? (
            <Row icon="link" right={/^https?:/.test(event.url ?? '') && <IconButton icon="arrow_upward" size={19} label="Open" onPress={() => Linking.openURL(event.url!).catch(showError)} />}>
              {field(event.url, 'Link', (url) => change({ url }), { autoCapitalize: 'none', autoCorrect: false, keyboardType: 'url' })}
            </Row>
          ) : null}
          <Row icon="notes">
            {field(event.description, 'Notes', (description) => change({ description }), { multiline: true, style: { lineHeight: 22 } })}
          </Row>
          <Hairline />

          <Row icon="person">
            {event.guests?.map((guest) => (
              <View key={guest.email} className="min-h-[38px] flex-row items-center gap-2.5">
                <Icon name={REPLY_ICONS[guest.response] as IconName} size={17} color={guest.response === 'accepted' ? colors.status.success : guest.response === 'declined' ? colors.status.error : colors.ink.muted} />
                <Text numberOfLines={1} className="flex-1 text-[16px] text-ink-primary dark:text-dark-ink-primary">{guest.name || guest.email}</Text>
                {!fixed && !guest.organizer && !guest.self && <IconButton icon="close" size={16} label="Remove" onPress={() => change({ guests: event.guests!.filter((other) => other !== guest) })} />}
              </View>
            ))}
            {!fixed && field(guests, event.guests?.length ? 'Another guest’s email' : 'Guests’ emails', setGuests, {
              autoCapitalize: 'none', autoCorrect: false, keyboardType: 'email-address', autoComplete: 'email',
              onBlur: () => {
                if (!pending.length) return;
                change({ guests: [...(event.guests ?? []), ...pending] });
                setGuests('');
              },
            })}
          </Row>
          {mails && changed && !fixed && (
            <Row icon="mail" right={<Switch value={mail} onValueChange={setMail} trackColor={{ true: NOW, false: colors.border.strong }} thumbColor="#FFFFFF" />}>
              <Said>Email the guests</Said>
            </Row>
          )}
          <Hairline />

          <Row icon="sync" onPress={fixed || event.series ? undefined : () => setPanel('repeat')}>
            <Said empty={!event.repeat && !event.series}>{event.repeat ? sayRule(event.repeat, item.first) : event.series ? 'Repeats' : 'Repeat'}</Said>
          </Row>
          <Row icon="notifications" onPress={fixed ? undefined : () => setPanel('reminder')}>
            <Said empty={!event.reminders?.length}>{sayReminders(event.reminders ?? [], whole)}</Said>
          </Row>
          {before && (
            <Row icon="stacks" onPress={() => setPanel('workspace')}>
              <Said empty={!own.length}>{own.length ? own.map((one) => one.name).join(' · ') : 'Workspace'}</Said>
            </Row>
          )}
          <Row icon="calendar_today" onPress={fixed ? undefined : () => setPanel('calendar')}>
            <Said>{list?.name ?? ''}</Said>
          </Row>
        </ScrollView>
      </KeyboardAvoidingView>

      <Sheet open={!!panel} onClose={() => setPanel(null)}>
        {shown === 'more' && (
          <>
            <SheetRow icon="sticky_note_2" label="Meeting note" onPress={openNote} />
            {!fixed && <SheetRow icon="delete" label="Delete" destructive onPress={() => remove()} />}
          </>
        )}
        {shown === 'save' && scopes(save, 'repeat' in changes ? 'this' : undefined)}
        {shown === 'delete' && scopes(remove)}
        {shown === 'reply' && scopes((scope) => answer(reply, scope), 'following')}
        {shown === 'calendar' && (
          <>
            {lists.filter((one) => one.writable && (!before?.series || one === list)).map((one) => (
              <SheetRow key={one.id} leading={<Dot color={one.color} />} label={one.name} selected={one.id === event.calendar} onPress={() => change({ calendar: one.id })} />
            ))}
            <Hairline />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="items-center gap-3 px-gutter py-3">
              {['', ...COLORS].map((color) => (
                <Tap
                  key={color}
                  onPress={() => change({ color })}
                  className="h-9 w-9 items-center justify-center rounded-full"
                  style={{ borderWidth: 2, borderColor: (event.color ?? '') === color ? color || list?.color : 'transparent' }}
                  accessibilityLabel={color || 'Colour of the calendar'}
                >
                  <View className="h-6 w-6 rounded-full" style={{ backgroundColor: color || list?.color, opacity: color ? 1 : 0.45 }} />
                </Tap>
              ))}
            </ScrollView>
          </>
        )}
        {shown === 'repeat' && ['', ...new Set([...(event.repeat ? [event.repeat] : []), ...usualRules(item.first)])].map((rule) => (
          <SheetRow
            key={rule}
            label={rule ? sayRule(rule, item.first) : 'Never'}
            selected={(event.repeat ?? '') === rule}
           
            onPress={() => { change({ repeat: rule }); setPanel(null); }}
          />
        ))}
        {shown === 'reminder' && <Reminders chosen={event.reminders ?? []} whole={whole} onChange={(reminders) => change({ reminders })} />}
        {shown === 'workspace' && (
          <>
            {workspaces.map((one) => {
              const linked = one.events.includes(event.id);
              return <SheetRow key={one.id} icon="stacks" label={one.name} selected={linked} onPress={() => link(event.id, false, one.id, !linked).catch(showError)} />;
            })}
            {workspaces.length > 0 && <Hairline />}
            <SheetField icon="add" placeholder="New Workspace" onSubmit={(name) => createWorkspace(name).then(({ workspace }) => link(event.id, false, workspace.id, true)).catch(showError)} />
          </>
        )}
      </Sheet>
    </View>
  );
}
