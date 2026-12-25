/** A workspace's chats, files, memory and instructions, above the composer that starts a chat in it. */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View, Text, TextInput } from 'react-native';
import { router } from 'expo-router';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import ReAnimated, { FadeInLeft, FadeInRight, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../ui/button';
import { Icon, type IconName } from '../ui/Icon';
import { Tap, useGlide, useSpots } from '../ui/motion';
import { Hairline, IconButton } from '../ui/quiet';
import { UnderlineField } from '../ui/UnderlineField';
import {
  changeWorkspace,
  getWorkspace,
  readMemoryNote,
  updateMemoryNote,
  type MemoryNote,
  type Workspace,
  type WorkspaceChange,
  type WorkspaceView,
} from '../../services/api';
import { sessionTime, useWorkspaceStore } from '../../stores/workspaceStore';
import { useNoteStore } from '../../stores/noteStore';
import { NOTES_APP } from '../../services/notesApi';
import { useToastStore } from '../../stores/toastStore';
import { useThemeColors } from '../../hooks/useThemeColors';
import { when } from '../../lib/when';
import { DURATION } from '../../constants/motion';
import { TOP_BAR } from '../layout/Page';

const TABS = ['Chats', 'Files', 'Memory', 'Instructions'] as const;

/** Facts Yu learned in the workspace, one per line of its memory note. */
function learnedFacts(note: string) {
  return note.split('\n').flatMap((raw, line) => {
    const entry = raw.trim();
    if (!entry || entry.startsWith('#')) return [];
    const [text, metadata = ''] = entry.replace(/^- /, '').replace(/^\[[^\]]*\] /, '').split(' _(');
    return [{ line, text, date: metadata.match(/^(?:observed_at=)?(\d[\d-]{9})/)?.[1] ?? '' }];
  });
}

/** `space` keeps the page clear of the composer. */
export function WorkspaceHome({ workspace, onOpenChat, space }: {
  workspace: Workspace;
  onOpenChat: (id: string) => void;
  space: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const { id } = workspace;
  const noteName = `WORKSPACE-${id}.md`;
  const sessions = useWorkspaceStore((s) => s.sessions);
  const refresh = useWorkspaceStore((s) => s.refresh);
  const save = useWorkspaceStore((s) => s.save);
  const showToast = useToastStore((s) => s.show);
  const notes = useNoteStore((s) => s.notes);
  const refreshNotes = useNoteStore((s) => s.refresh);
  const [tab, setTab] = useState<(typeof TABS)[number]>('Chats');
  /** The side the open tab lies on, seen from the one before it. */
  const [forward, setForward] = useState(true);
  const { spots, measure } = useSpots<(typeof TABS)[number]>();
  const underline = useGlide(spots[tab]);
  const [view, setView] = useState<WorkspaceView | null>(null);
  const [learned, setLearned] = useState<MemoryNote | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = useCallback(
    (e: unknown) => showToast(e instanceof Error ? e.message : String(e), 'error'),
    [showToast],
  );
  const load = useCallback(() => {
    refresh().catch(fail);
    getWorkspace(id).then((next) => {
      setView(next);
      if (next.objects.some((member) => member.object.app_id === NOTES_APP)) refreshNotes().catch(() => {});
    }).catch(fail);
    // A workspace Yu has learned nothing in has no note yet.
    readMemoryNote(noteName).then(setLearned).catch(() => {});
  }, [id, noteName, refresh, refreshNotes, fail]);
  useEffect(load, [load]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      return true;
    } catch (e) {
      fail(e);
      load();
      return false;
    } finally {
      setBusy(false);
    }
  };
  const change = (request: WorkspaceChange) =>
    run(async () => {
      const updated = await changeWorkspace(workspace, request);
      setView(updated);
      save(updated.workspace);
    });
  const forgetLearned = (note: MemoryNote, line: number) =>
    run(async () => {
      const content = note.content.split('\n').filter((_, index) => index !== line).join('\n');
      setLearned(await updateMemoryNote(noteName, { ...note, content }));
    });

  return (
    <View className="w-full max-w-column flex-1 self-center" style={{ paddingTop: insets.top + TOP_BAR + 4 }}>
      <View className="flex-row gap-6 px-gutter" accessibilityRole="tablist">
        {TABS.map((name) => (
          <Tap
            key={name}
            onLayout={measure(name)}
            onPress={() => {
              setForward(TABS.indexOf(name) > TABS.indexOf(tab));
              setTab(name);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === name }}
            style={{ height: 44, justifyContent: 'center' }}
          >
            <Text
              className={`text-row ${tab === name ? 'font-semibold text-ink-primary dark:text-dark-ink-primary' : 'text-ink-tertiary dark:text-dark-ink-tertiary'}`}
            >
              {name}
            </Text>
          </Tap>
        ))}
        <ReAnimated.View
          style={[{ position: 'absolute', left: 0, bottom: 0, height: 2, borderRadius: 1, backgroundColor: colors.ink.primary }, underline]}
        />
      </View>
      <Hairline />

      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <ReAnimated.View
          key={tab}
          entering={(forward ? FadeInRight : FadeInLeft).duration(DURATION.slow).withInitialValues({ transform: [{ translateX: forward ? 28 : -28 }] })}
        >
        {tab === 'Chats' &&
          sessions
            ?.filter((s) => s.workspace_id === id)
            .map((s) => (
              <Row
                key={s.id}
                title={s.title || s.preview || 'Untitled'}
                detail={when(new Date(sessionTime(s)))}
                onPress={() => onOpenChat(s.id)}
              />
            ))}

        {tab === 'Files' && view && (
          <>
            <AddLine label="/home/…" busy={busy} onAdd={(path) => change({ action: 'tag', path })} />
            {view.tags.map((tag) => (
              <Row
                key={tag.id}
                icon={tag.kind === 'directory' ? 'folder' : 'description'}
                title={tag.path.split('/').pop()!}
                detail={tag.path}
                busy={busy}
                onRemove={() => change({ action: 'untag', tag_id: tag.id })}
              />
            ))}
            {view.objects.map((member) => {
              const isNote = member.object.app_id === NOTES_APP;
              const note = isNote ? notes.find((n) => n.id === member.object.object_id) : undefined;
              return (
                <Row
                  key={member.id}
                  icon={isNote ? 'sticky_note_2' : 'description'}
                  title={isNote ? note?.title || 'Note' : member.object.object_id}
                  detail={isNote ? note?.snippet ?? '' : member.object.app_id}
                  busy={busy}
                  onPress={note && (() => router.push(
                    { pathname: '/(tabs)/today/note', params: { id: note.id } },
                    { withAnchor: true },
                  ))}
                  onRemove={() => change({ action: 'detach_object', member_id: member.id })}
                />
              );
            })}
          </>
        )}

        {tab === 'Memory' && view && (
          <>
            <AddLine
              label="Add something to remember"
              busy={busy}
              onAdd={(text) =>
                change({ action: 'put_note', note: { title: Array.from(text).slice(0, 60).join(''), content: text } })
              }
            />
            {view.notes.map((note) => (
              <Row
                key={note.id}
                title={note.content.startsWith(note.title) ? note.content : `${note.title}\n${note.content}`}
                detail={note.updated_at.slice(0, 10)}
                busy={busy}
                onRemove={() => change({ action: 'forget_note', note_id: note.id })}
              />
            ))}
            {learned &&
              learnedFacts(learned.content).map((fact) => (
                <Row
                  key={`learned-${fact.line}`}
                  title={fact.text}
                  detail={fact.date}
                  busy={busy}
                  onRemove={() => forgetLearned(learned, fact.line)}
                />
              ))}
          </>
        )}

        {tab === 'Instructions' && view && (
          <Instructions
            saved={workspace.context}
            busy={busy}
            onSave={(context) =>
              change({ action: 'update', draft: { name: workspace.name, description: workspace.description, context } })
            }
          />
        )}
        </ReAnimated.View>
        {space}
      </KeyboardAwareScrollView>
    </View>
  );
}

function AddLine({ label, busy, onAdd }: { label: string; busy: boolean; onAdd: (value: string) => Promise<boolean> }) {
  const colors = useThemeColors();
  const [value, setValue] = useState('');
  const text = value.trim();
  const add = async () => {
    if (text && !busy && (await onAdd(text))) setValue('');
  };
  return (
    <View className="px-gutter pb-2">
      <UnderlineField
        value={value}
        onChangeText={setValue}
        placeholder={label}
        autoCapitalize="none"
        returnKeyType="done"
        onSubmitEditing={add}
        accessibilityLabel={label}
        trailing={<IconButton icon="add" label="Add" tint={text ? colors.ink.primary : colors.ink.muted} onPress={add} />}
      />
    </View>
  );
}

function Row({
  icon,
  title,
  detail,
  busy,
  onPress,
  onRemove,
}: {
  icon?: IconName;
  title: string;
  detail: string;
  busy?: boolean;
  onPress?: () => void;
  onRemove?: () => void;
}) {
  const colors = useThemeColors();
  return (
    <ReAnimated.View exiting={FadeOut.duration(DURATION.fast)} layout={LinearTransition.duration(DURATION.base)}>
      <Tap
        onPress={onPress}
        disabled={!onPress}
        haptic="none"
        scaleTo={0.98}
        accessibilityRole={onPress ? 'button' : 'text'}
        style={{ minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 26, paddingVertical: 13 }}
      >
        {icon && <Icon name={icon} size={21} color={colors.ink.secondary} />}
        <View className="min-w-0 flex-1">
          <Text className="text-row text-ink-primary dark:text-dark-ink-primary">{title}</Text>
          {detail ? (
            <Text className="mt-0.5 text-row-sub text-ink-tertiary dark:text-dark-ink-tertiary">{detail}</Text>
          ) : null}
        </View>
        {onRemove && (
          <IconButton
            icon="close"
            size={18}
            label={`Remove ${title}`}
            tint={colors.ink.muted}
            onPress={busy ? undefined : onRemove}
          />
        )}
      </Tap>
      <Hairline />
    </ReAnimated.View>
  );
}

function Instructions({ saved, busy, onSave }: { saved: string; busy: boolean; onSave: (context: string) => void }) {
  const colors = useThemeColors();
  const [context, setContext] = useState(saved);
  return (
    <View className="gap-3 px-gutter pt-4">
      <TextInput
        value={context}
        onChangeText={setContext}
        multiline
        placeholder="How should Yu work in this workspace?"
        placeholderTextColor={colors.ink.muted}
        className="text-ink-primary dark:text-dark-ink-primary"
        style={{ minHeight: 140, fontSize: 16, lineHeight: 25, textAlignVertical: 'top' }}
        accessibilityLabel="Instructions"
      />
      {context !== saved && (
        <Button size="sm" className="self-end" loading={busy} onPress={() => onSave(context)}>
          Save
        </Button>
      )}
    </View>
  );
}
