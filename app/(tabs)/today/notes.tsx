/** The computer's notes, by folder and Workspace. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, SectionList, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { router, useGlobalSearchParams } from 'expo-router';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { Hairline, IconButton } from '../../../components/ui/quiet';
import { useTabBarClearance } from '../../../components/layout/GlassTabBar';
import { useOpenPage } from '../../../components/layout/SplitView';
import TodayLoadError from '../../../components/today/TodayLoadError';
import { NoteSheet } from '../../../components/notes/NoteSheet';
import { Sheet, SheetField, SheetRow } from '../../../components/notes/Sheet';
import { useGold } from '../../../components/notes/gold';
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
import { useNoteStore } from '../../../stores/noteStore';
import { useToastStore } from '../../../stores/toastStore';

type Place = { kind: 'all' | 'folder' | 'workspace' | 'deleted'; id: string };

const DAY = 864e5;
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const daysAgo = (iso: string) => Math.round((startOfDay(new Date()) - startOfDay(new Date(iso))) / DAY);

function groupOf(note: NoteSummary): string {
  if (note.pinned) return 'Pinned';
  const days = daysAgo(note.updated);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days <= 7) return 'Previous 7 Days';
  if (days <= 30) return 'Previous 30 Days';
  const date = new Date(note.updated);
  return date.getFullYear() === new Date().getFullYear()
    ? date.toLocaleDateString(undefined, { month: 'long' })
    : String(date.getFullYear());
}

function when(iso: string): string {
  const date = new Date(iso);
  const days = daysAgo(iso);
  if (days <= 0) return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (days === 1) return 'Yesterday';
  if (days <= 7) return date.toLocaleDateString(undefined, { weekday: 'long' });
  return date.toLocaleDateString(undefined, { year: '2-digit', month: 'numeric', day: 'numeric' });
}

function Thumb({ id }: { id: string }) {
  const [uri, setUri] = useState<string>();
  useEffect(() => {
    noteImage(id, true).then(setUri, () => {});
  }, [id]);
  return uri ? <Image source={{ uri }} style={{ width: 46, height: 46, borderRadius: 8 }} contentFit="cover" /> : null;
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
  const clearance = useTabBarClearance();
  const noteOpen = useOpenPage('today') === 'note';
  const { id: openId } = useGlobalSearchParams<{ id?: string }>();
  const gold = useGold();
  const showToast = useToastStore((s) => s.show);
  const { version, folders, notes, workspaces, refresh, refreshWorkspaces, merge, link } = useNoteStore();
  const [place, setPlace] = useState<Place>({ kind: 'all', id: '' });
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<NoteSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [chosen, setChosen] = useState<NoteSummary | null>(null);
  const [folder, setFolder] = useState<NoteFolder | null>(null);

  const fail = useCallback(
    (e: unknown) => showToast(e instanceof Error ? e.message : String(e), 'error'),
    [showToast],
  );
  const onLoadError = useCallback(() => setFailed(true), []);
  useNotesSync(onLoadError);

  const pull = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refresh(), refreshWorkspaces().catch(() => {})]);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setRefreshing(false);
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

  const sections = useMemo(() => {
    const members = workspaces.find((w) => w.id === place.id)?.notes ?? [];
    const shown = results ?? notes.filter((note) => {
      if (place.kind === 'deleted') return note.deleted;
      if (note.deleted) return false;
      if (place.kind === 'folder') return note.folder === place.id;
      return place.kind === 'all' || members.includes(note.id);
    });
    const groups: { title: string; data: NoteSummary[] }[] = [];
    for (const note of shown) {
      const title = results || place.kind === 'deleted' ? '' : groupOf(note);
      if (groups[groups.length - 1]?.title !== title) groups.push({ title, data: [] });
      groups[groups.length - 1].data.push(note);
    }
    return groups;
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

  const chip = (kind: Place['kind'], id: string, label: string, icon?: IconName, onLongPress?: () => void) => {
    const on = place.kind === kind && place.id === id;
    return (
      <Pressable
        key={kind + id}
        onPress={() => setPlace({ kind, id })}
        onLongPress={onLongPress}
        className="h-8 flex-row items-center gap-1.5 rounded-full bg-surface-sunken px-3 active:opacity-60 dark:bg-dark-surface-muted"
        style={on ? { backgroundColor: gold.soft } : undefined}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
      >
        {icon && <Icon name={icon} size={16} color={on ? gold.ink : colors.ink.tertiary} />}
        <Text className="text-[13px] font-medium" style={{ color: on ? gold.ink : colors.ink.secondary }}>{label}</Text>
      </Pressable>
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page" edges={['top', 'left', 'right']}>
      <View className="flex-row items-center gap-1 px-gutter pt-0.5">
        {!wide && <IconButton icon="arrow_back" onPress={() => router.back()} label="Go back" />}
        <View className="flex-1" />
        <IconButton icon="create_new_folder" label="New Folder" onPress={() => setFolder({ id: '', name: '' })} />
        <IconButton icon="edit_square" label="New Note" tint={gold.solid} onPress={compose} />
      </View>
      <Text className="px-gutter pb-3 pt-1 text-screen text-ink-primary dark:text-dark-ink-primary">Notes</Text>
      <View className="mx-gutter mb-3 h-10 flex-row items-center gap-2 rounded-xl bg-surface-sunken px-3 dark:bg-dark-surface-muted">
        <Icon name="search" size={19} color={colors.ink.tertiary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search"
          placeholderTextColor={colors.ink.tertiary}
          className="flex-1 text-[15px] text-ink-primary dark:text-dark-ink-primary"
          autoCorrect={false}
          accessibilityLabel="Search"
        />
        {!!query && <IconButton icon="cancel" size={18} label="Clear" tint={colors.ink.muted} onPress={() => setQuery('')} />}
      </View>

      {failed && !version ? (
        <TodayLoadError subject="your notes" onRetry={pull} retrying={refreshing} />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(note) => note.id}
          stickySectionHeadersEnabled={false}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: clearance }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pull} tintColor={gold.solid} />}
          ListHeaderComponent={results ? null : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-gutter pb-1">
              {chip('all', '', 'All')}
              {chip('folder', '', 'Notes', 'folder')}
              {folders.map((f) => chip('folder', f.id, f.name, 'folder', () => setFolder(f)))}
              {workspaces.map((w) => chip('workspace', w.id, w.name, 'stacks'))}
              {notes.some((n) => n.deleted) && chip('deleted', '', 'Recently Deleted', 'delete')}
            </ScrollView>
          )}
          ListEmptyComponent={version ? (
            <Text className="pt-24 text-center text-body text-ink-tertiary dark:text-dark-ink-tertiary">
              {results ? 'No Results' : 'No Notes'}
            </Text>
          ) : null}
          renderSectionHeader={({ section }) => (section.title ? (
            <Text className="px-gutter pb-1 pt-6 text-[17px] font-bold tracking-[-0.02em] text-ink-primary dark:text-dark-ink-primary">
              {section.title}
            </Text>
          ) : null)}
          ItemSeparatorComponent={Hairline}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => open({ id: item.id })}
              onLongPress={() => setChosen(item)}
              className="min-h-[62px] flex-row items-center gap-3 px-gutter py-2.5 active:opacity-55"
              style={wide && noteOpen && item.id === openId ? { backgroundColor: gold.soft } : undefined}
              accessibilityRole="button"
            >
              <View className="min-w-0 flex-1">
                <Text className="text-[15.5px] font-semibold tracking-[-0.01em] text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
                  {item.title || 'New Note'}
                </Text>
                <Text className="mt-0.5 text-[13px] text-ink-tertiary dark:text-dark-ink-tertiary" numberOfLines={1}>
                  <Text className="text-ink-secondary dark:text-dark-ink-secondary">{when(item.deleted ?? item.updated)}</Text>
                  {`  ${item.snippet}`}
                </Text>
              </View>
              {item.image && <Thumb id={item.image} />}
            </Pressable>
          )}
        />
      )}

      <NoteSheet note={chosen} onClose={() => setChosen(null)} />
      <Sheet open={!!folder} onClose={() => setFolder(null)}>
        <SheetField
          key={folder?.id}
          icon="folder"
          placeholder="Folder name"
          initial={folder?.name}
          autoFocus
          onSubmit={nameFolder}
        />
        {!!folder?.id && (
          <SheetRow icon="delete" label="Delete" destructive onPress={() => removeFolder(folder.id)} />
        )}
      </Sheet>
    </SafeAreaView>
  );
}
