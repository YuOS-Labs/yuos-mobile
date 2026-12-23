/** A workspace's chats, files, memory and instructions, above the composer that starts a chat in it. */
import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { Button } from '../ui/button';
import { Icon, type IconName } from '../ui/Icon';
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

export function WorkspaceHome({ workspace, onOpenChat }: { workspace: Workspace; onOpenChat: (id: string) => void }) {
  const { id } = workspace;
  const noteName = `WORKSPACE-${id}.md`;
  const sessions = useWorkspaceStore((s) => s.sessions);
  const refresh = useWorkspaceStore((s) => s.refresh);
  const save = useWorkspaceStore((s) => s.save);
  const showToast = useToastStore((s) => s.show);
  const notes = useNoteStore((s) => s.notes);
  const refreshNotes = useNoteStore((s) => s.refresh);
  const [tab, setTab] = useState<(typeof TABS)[number]>('Chats');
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
    <View className="w-full max-w-chat-max-width flex-1 self-center">
      <View className="flex-row gap-6 px-gutter" accessibilityRole="tablist">
        {TABS.map((name) => (
          <Pressable
            key={name}
            onPress={() => setTab(name)}
            className={`h-11 justify-center border-b-2 ${tab === name ? 'border-ink-primary dark:border-dark-ink-primary' : 'border-transparent'}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === name }}
          >
            <Text
              className={`text-row ${tab === name ? 'text-ink-primary dark:text-dark-ink-primary' : 'text-ink-tertiary dark:text-dark-ink-tertiary'}`}
            >
              {name}
            </Text>
          </Pressable>
        ))}
      </View>
      <Hairline />

      <ScrollView className="flex-1" keyboardShouldPersistTaps="handled" contentContainerClassName="pb-6">
        {tab === 'Chats' &&
          sessions
            ?.filter((s) => s.workspace_id === id)
            .map((s) => (
              <Row
                key={s.id}
                title={s.title || s.preview || 'Untitled'}
                detail={new Date(sessionTime(s)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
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
      </ScrollView>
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
    <>
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        className="min-h-[54px] flex-row items-center gap-3 px-gutter py-[13px] active:opacity-55"
        accessibilityRole={onPress ? 'button' : undefined}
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
      </Pressable>
      <Hairline />
    </>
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
        className="text-body text-ink-primary dark:text-dark-ink-primary"
        style={{ minHeight: 140, textAlignVertical: 'top' }}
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
