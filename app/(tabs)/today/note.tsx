/**
 * One note. The editor is a web page inside the screen; its text is saved to
 * the computer shortly after typing, and changes made there appear here.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Linking, Platform, Text, View } from 'react-native';
import ReAnimated, { FadeIn, FadeOut, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { useColorScheme } from 'nativewind';
import { BarButton, TOP_BAR } from '../../../components/layout/Page';
import { Glass } from '../../../components/ui/Glass';
import { Icon } from '../../../components/ui/Icon';
import { Tap } from '../../../components/ui/motion';
import { useKept } from '../../../components/ui/Sheet';
import { Bone, Shimmer } from '../../../components/ui/skeleton';
import { FormatBar } from '../../../components/notes/FormatBar';
import { NoteSheet, type NotePanel } from '../../../components/notes/NoteSheet';
import { NoteWebView } from '../../../components/notes/NoteWebView';
import { useGold } from '../../../components/notes/gold';
import type { EditorEvent, EditorHandle, EditorMessage, EditorState } from '../../../components/notes/editorMessages';
import { DURATION } from '../../../constants/motion';
import { useNotesSync } from '../../../hooks/useNotesSync';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { addNoteImage, deleteNote, noteImage } from '../../../services/notesApi';
import { useNoteStore } from '../../../stores/noteStore';
import { useToastStore } from '../../../stores/toastStore';

const SAVE_DELAY_MS = 500;

export default function NoteScreen() {
  const params = useLocalSearchParams<{ id: string; fresh?: string }>();
  const colors = useThemeColors();
  const gold = useGold();
  const wide = useWide();
  const insets = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  const theme = colorScheme === 'dark' ? 'dark' : 'light';
  const showToast = useToastStore((s) => s.show);
  const editor = useRef<EditorHandle>(null);
  /** What the editor shows; `text` is null until it has loaded. */
  const open = useRef<{ id: string; text: string | null; typed: boolean }>({ id: params.id, text: null, typed: false });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [id, setId] = useState(params.id);
  /** Asked for right away: the editor takes a moment to start. */
  const [first] = useState(() => useNoteStore.getState().open(params.id));
  const [state, setState] = useState<EditorState | null>(null);
  const [editing, setEditing] = useState(false);
  const [panel, setPanel] = useState<NotePanel | null>(null);
  const shown = useKept(panel);
  const note = useNoteStore((s) => s.notes.find((n) => n.id === id));
  const workspaces = useNoteStore((s) => s.workspaces);
  const linked = workspaces.filter((w) => w.notes.includes(id)).map((w) => w.name).join(', ');

  const fail = useCallback(
    (e: unknown) => showToast(e instanceof Error ? e.message : String(e), 'error'),
    [showToast],
  );
  useNotesSync(fail);
  const send = useCallback((message: EditorMessage) => editor.current?.send(message), []);

  const save = useCallback(async () => {
    clearTimeout(timer.current);
    const target = open.current;
    if (!target.typed || target.text === null) return;
    target.typed = false;
    const copy = await useNoteStore.getState().save(target.id, target.text);
    if (!copy) return;
    target.id = copy.id;
    setId(copy.id);
    showToast('This note was also edited on your computer. Both versions are kept.');
  }, [showToast]);

  const load = useCallback(async (keep: boolean, reading = useNoteStore.getState().open(open.current.id)) => {
    const target = open.current;
    const current = await reading;
    if (target.typed) return;
    target.text = current.content;
    send({
      type: 'set', value: current.content, keep, readOnly: !!current.deleted, focus: !keep && !!params.fresh,
    });
  }, [params.fresh, send]);

  // Changed on the computer while open here.
  useEffect(() => {
    if (note && !open.current.typed && useNoteStore.getState().isStale(note)) load(true).catch(fail);
  }, [note, load, fail]);

  useEffect(() => send({ type: 'theme', value: theme }), [theme, send]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') save().catch(() => {});
    });
    return () => {
      subscription.remove();
      const { id: last, text } = open.current;
      if (text === null || text.trim()) {
        save().catch(() => {});
        return;
      }
      // A note left empty leaves nothing behind.
      clearTimeout(timer.current);
      deleteNote(last, true).then(useNoteStore.getState().refresh).catch(() => {});
    };
  }, [save]);

  const answer = (request: number, work: Promise<string>) => {
    work.then(
      (value) => send({ type: 'answer', id: request, value }),
      (e) => send({ type: 'answer', id: request, error: e instanceof Error ? e.message : String(e) }),
    );
  };

  const onEvent = (event: EditorEvent) => {
    switch (event.type) {
      case 'ready':
        send({ type: 'theme', value: theme });
        load(false, first).catch(fail);
        break;
      case 'change':
        open.current.text = event.value;
        open.current.typed = true;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => save().catch(fail), SAVE_DELAY_MS);
        break;
      case 'state':
        setState(event.value);
        break;
      case 'focus':
        setEditing(event.value);
        break;
      case 'link':
        if (/^(https?|mailto|tel):/i.test(event.value)) Linking.openURL(event.value).catch(fail);
        break;
      case 'fail':
        fail(event.value);
        break;
      case 'loadImage':
        answer(event.id, noteImage(event.value));
        break;
      case 'saveImage':
        answer(event.id, addNoteImage(event.value).then((image) => image.id));
        break;
    }
  };

  const drawn = !!state;
  const text = useAnimatedStyle(() => ({ opacity: withTiming(drawn ? 1 : 0, { duration: DURATION.base }) }), [drawn]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/today/notes'));

  return (
    <View className="flex-1 bg-surface-page dark:bg-dark-surface-page" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <View className="flex-row items-center" style={{ height: TOP_BAR, paddingHorizontal: 16, gap: 8 }}>
        {!wide && <BarButton icon="chevron_left" size={28} label="Back" onPress={back} />}
        <View className="flex-1" />
        {note && !note.deleted && (
          <Tap onPress={() => setPanel('workspace')} style={{ maxWidth: '60%' }} accessibilityLabel={linked ? `Workspace: ${linked}` : 'Workspace'}>
            <Glass
              radius={21}
              interactive
              style={{ height: 42, minWidth: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: linked ? 14 : 0 }}
            >
              <Icon name="stacks" size={21} color={linked ? gold.ink : colors.ink.primary} />
              {!!linked && (
                <Text className="shrink text-[14px] font-semibold" style={{ color: gold.ink }} numberOfLines={1}>{linked}</Text>
              )}
            </Glass>
          </Tap>
        )}
        {note && <BarButton icon="more_horiz" label="More" onPress={() => setPanel('actions')} />}
      </View>
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ReAnimated.View style={[{ flex: 1 }, text]}>
          <NoteWebView ref={editor} onEvent={onEvent} />
        </ReAnimated.View>
        {!drawn && !params.fresh && (
          <ReAnimated.View entering={FadeIn.delay(350)} exiting={FadeOut.duration(DURATION.fast)} style={{ position: 'absolute', left: 26, right: 26, top: 12 }}>
            <Shimmer>
              <View style={{ gap: 15 }}>
                <Bone width="44%" height={22} />
                <Bone width="88%" />
                <Bone width="70%" />
                <Bone width="78%" />
              </View>
            </Shimmer>
          </ReAnimated.View>
        )}
        {state && <FormatBar visible={editing} state={state} send={send} />}
      </KeyboardAvoidingView>
      <NoteSheet note={(panel && note) || null} initial={shown ?? 'actions'} onClose={() => setPanel(null)} onDeleted={back} />
    </View>
  );
}
