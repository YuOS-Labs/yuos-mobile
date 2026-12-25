/** The computer's notes, by folder and Workspace. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import ReAnimated, { FadeOut } from 'react-native-reanimated';
import { Image } from 'expo-image';
import { router, useGlobalSearchParams } from 'expo-router';
import { Icon } from '../../../components/ui/Icon';
import { type Choice, Chips, Collapse, MOVE, Swap, Tap, rise } from '../../../components/ui/motion';
import { Empty, Hairline, IconButton } from '../../../components/ui/quiet';
import { BoneRows } from '../../../components/ui/skeleton';
import { BarGroup, Page } from '../../../components/layout/Page';
import { useOpenPage } from '../../../components/layout/SplitView';
import { TodayLoadError } from '../../../components/today';
import { NoteSheet } from '../../../components/notes/NoteSheet';
import { Sheet, SheetField, SheetRow, useKept } from '../../../components/ui/Sheet';
import { useGold } from '../../../components/notes/gold';
import { DURATION } from '../../../constants/motion';
import { useNotesSync } from '../../../hooks/useNotesSync';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import {
  createNote,
  deleteFolder,
  noteImage,
  saveFolder,
  searchNotes,
  type NoteFolder,
  type NoteSummary,
} from '../../../services/notesApi';
import { dayOffset, when } from '../../../lib/when';
import { useNoteStore } from '../../../stores/noteStore';
import { useToastStore } from '../../../stores/toastStore';

type Place = { kind: 'all' | 'folder' | 'workspace' | 'deleted'; id: string };

type Row = NoteSummary | { id: string; heading: string };

function groupOf(note: NoteSummary): string {
  if (note.pinned) return 'Pinned';
  const date = new Date(note.updated);
  const offset = dayOffset(date);
  if (offset >= 0) return 'Today';
  if (offset === -1) return 'Yesterday';
  if (offset >= -7) return 'Previous 7 Days';
  if (offset >= -30) return 'Previous 30 Days';
  return date.getFullYear() === new Date().getFullYear()
    ? date.toLocaleDateString(undefined, { month: 'long' })
    : String(date.getFullYear());
}

function Thumb({ id }: { id: string }) {
  const [uri, setUri] = useState<string>();
  useEffect(() => {
    noteImage(id, true).then(setUri, () => {});
  }, [id]);
  return uri ? <Image source={{ uri }} style={{ width: 46, height: 46, borderRadius: 11 }} contentFit="cover" transition={DURATION.base} /> : null;
}

/** The note last open beside the list, to come back to after another page. */
let lastNote: string | undefined;

/** Beside the list, this is the empty page a note opens on. */
export default function NotesScreen() {
  const colors = useThemeColors();
  if (!useWide()) return <NotesHome />;
  return (
    <View className="flex-1 items-center justify-center bg-surface-page dark:bg-dark-surface-page">
      <Icon name="sticky_note_2" size={56} color={colors.ink.faint} />
    </View>
  );
}

export function NotesHome() {
  const colors = useThemeColors();
  const wide = useWide();
  const noteOpen = useOpenPage('today') === 'note';
  const { id: openId } = useGlobalSearchParams<{ id?: string }>();
  const gold = useGold();
  const showToast = useToastStore((s) => s.show);
  const { version, folders, notes, workspaces, refresh, refreshWorkspaces, merge, link } = useNoteStore();
  const [place, setPlace] = useState<Place>({ kind: 'all', id: '' });
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<NoteSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [chosen, setChosen] = useState<NoteSummary | null>(null);
  const [folder, setFolder] = useState<NoteFolder | null>(null);
  const named = useKept(folder);

  const fail = useCallback(
    (e: unknown) => showToast(e instanceof Error ? e.message : String(e), 'error'),
    [showToast],
  );
  const onLoadError = useCallback(() => setFailed(true), []);
  useNotesSync(onLoadError);

  const pull = async () => {
    try {
      await Promise.all([refresh(), refreshWorkspaces().catch(() => {})]);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };

  useEffect(() => {
    const words = query.trim();
    if (!words) {
      setResults(null);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      searchNotes(words).then((found) => current && setResults(found.notes), fail);
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, fail]);

  const rows = useMemo(() => {
    const members = workspaces.find((w) => w.id === place.id)?.notes ?? [];
    const shown = results ?? notes.filter((note) => {
      if (place.kind === 'deleted') return note.deleted;
      if (note.deleted) return false;
      if (place.kind === 'folder') return note.folder === place.id;
      return place.kind === 'all' || members.includes(note.id);
    });
    const all: Row[] = [];
    let last = '';
    for (const note of shown) {
      const heading = results || place.kind === 'deleted' ? '' : groupOf(note);
      if (heading !== last) all.push({ id: heading, heading });
      last = heading;
      all.push(note);
    }
    return all;
  }, [notes, workspaces, place, results]);

  const open = (params: { id: string; fresh?: string }) => {
    const note = { pathname: '/(tabs)/today/note', params } as const;
    if (noteOpen) router.replace(note);
    else router.push(note);
  };

  useEffect(() => {
    if (wide && !noteOpen && notes.some((note) => note.id === lastNote && !note.deleted)) open({ id: lastNote! });
  }, []);

  useEffect(() => {
    if (noteOpen) lastNote = openId;
  }, [noteOpen, openId]);

  const compose = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const { note } = await createNote(place.kind === 'folder' ? place.id : '');
      if (place.kind === 'workspace') await link(note.id, place.id, true);
      merge(note);
      open({ id: note.id, fresh: '1' });
    } catch (e) {
      fail(e);
    } finally {
      setCreating(false);
    }
  };

  const nameFolder = async (name: string) => {
    const existing = folder!;
    setFolder(null);
    try {
      const saved = await saveFolder(name, existing.id);
      await refresh();
      if (!existing.id) setPlace({ kind: 'folder', id: saved.folder.id });
    } catch (e) {
      fail(e);
    }
  };

  const removeFolder = async (id: string) => {
    setFolder(null);
    try {
      await deleteFolder(id);
      setPlace({ kind: 'all', id: '' });
      await refresh();
    } catch (e) {
      fail(e);
    }
  };

  const places: Choice[] = [
    { key: 'all:', label: 'All' },
    { key: 'folder:', label: 'Notes', icon: 'folder' },
    ...folders.map((f): Choice => ({ key: `folder:${f.id}`, label: f.name, icon: 'folder', onHold: () => setFolder(f) })),
    ...workspaces.map((w): Choice => ({ key: `workspace:${w.id}`, label: w.name, icon: 'stacks' })),
  ];
  if (notes.some((n) => n.deleted)) places.push({ key: 'deleted:', label: 'Recently Deleted', icon: 'delete' });

  const note = (item: NoteSummary) => (
    <Tap
      onPress={() => open({ id: item.id })}
      onLongPress={() => setChosen(item)}
      haptic="none"
      scaleTo={0.98}
      className="min-h-[64px] flex-row items-center gap-3 rounded-[18px] py-2.5"
      style={{
        marginHorizontal: 10,
        paddingHorizontal: 16,
        backgroundColor: wide && noteOpen && item.id === openId ? gold.soft : undefined,
      }}
    >
      <View className="min-w-0 flex-1">
        <Text className="text-[16px] font-semibold tracking-[-0.01em] text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
          {item.title || 'New Note'}
        </Text>
        <Text className="mt-0.5 text-[14px] text-ink-tertiary dark:text-dark-ink-tertiary" numberOfLines={1}>
          <Text className="text-ink-secondary dark:text-dark-ink-secondary">{when(new Date(item.deleted ?? item.updated))}</Text>
          {`  ${item.snippet}`}
        </Text>
      </View>
      {item.image && <Thumb id={item.image} />}
    </Tap>
  );

  return (
    <>
      <Page
        title="Notes"
        back="/(tabs)/today"
        actions={
          <BarGroup>
            <IconButton icon="create_new_folder" label="New Folder" onPress={() => setFolder({ id: '', name: '' })} />
            <IconButton icon="edit_square" label="New Note" tint={gold.solid} onPress={compose} />
          </BarGroup>
        }
        onRefresh={pull}
        list={{
          data: rows,
          keyExtractor: (item) => item.id,
          itemLayoutAnimation: MOVE,
          renderItem: ({ item, index }) => (
            <ReAnimated.View entering={rise(index)} exiting={FadeOut.duration(DURATION.instant)}>
              {'heading' in item ? (
                <Text className="px-gutter pb-1 pt-6 text-[20px] font-bold tracking-[-0.025em] text-ink-primary dark:text-dark-ink-primary">
                  {item.heading}
                </Text>
              ) : (
                <>
                  {index > 0 && !('heading' in rows[index - 1]) && <Hairline />}
                  {note(item)}
                </>
              )}
            </ReAnimated.View>
          ),
        }}
      >
        <View className="mx-gutter mb-3 h-[42px] flex-row items-center gap-2 rounded-full bg-surface-sunken px-3.5 dark:bg-dark-surface-muted">
          <Icon name="search" size={19} color={colors.ink.tertiary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search"
            placeholderTextColor={colors.ink.tertiary}
            className="flex-1 text-[16px] text-ink-primary dark:text-dark-ink-primary"
            autoCorrect={false}
            accessibilityLabel="Search"
          />
          <Swap id={query ? 'clear' : ''}>
            {!!query && <IconButton icon="cancel" size={18} label="Clear" tint={colors.ink.muted} onPress={() => setQuery('')} />}
          </Swap>
        </View>
        <Collapse open={!results}>
          <Chips
            options={places}
            value={`${place.kind}:${place.id}`}
            onChange={(key) => {
              const [kind, id] = key.split(/:(.*)/s);
              setPlace({ kind: kind as Place['kind'], id });
            }}
            fill={gold.soft}
            ink={gold.ink}
          />
        </Collapse>
        {!version
          ? failed ? <TodayLoadError subject="your notes" onRetry={pull} /> : <BoneRows />
          : !rows.length && <Empty icon={results ? 'search' : 'sticky_note_2'}>{results ? 'No results' : 'No notes'}</Empty>}
      </Page>

      <NoteSheet note={chosen} onClose={() => setChosen(null)} />
      <Sheet open={!!folder} onClose={() => setFolder(null)}>
        <SheetField
          key={named?.id}
          icon="folder"
          placeholder="Folder name"
          initial={named?.name}
          autoFocus
          onSubmit={nameFolder}
        />
        {!!named?.id && (
          <SheetRow icon="delete" label="Delete" destructive onPress={() => removeFolder(named.id)} />
        )}
      </Sheet>
    </>
  );
}
