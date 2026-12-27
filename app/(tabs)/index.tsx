import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Linking, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { MenuView } from '@react-native-menu/menu';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import ReAnimated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApprovalCard, ComputerApprovals } from '../../components/approvals/ApprovalCard';
import { ChatDrawer } from '../../components/chat/ChatDrawer';
import { ChatHeader } from '../../components/chat/ChatHeader';
import { ChatSkeleton } from '../../components/chat/ChatSkeleton';
import { DateSeparator } from '../../components/chat/DateSeparator';
import { EmptyState } from '../../components/chat/EmptyState';
import { ErrorBanner } from '../../components/chat/ErrorBanner';
import { MessageBubble } from '../../components/chat/MessageBubble';
import { MessageInput } from '../../components/chat/MessageInput';
import { SearchResults } from '../../components/chat/SearchResults';
import { SessionList } from '../../components/chat/SessionList';
import { Working } from '../../components/chat/Working';
import { WorkspaceHome } from '../../components/chat/WorkspaceHome';
import { useTabBarHeight } from '../../components/layout/GlassTabBar';
import { TOP_BAR } from '../../components/layout/Page';
import { Edge, Glass } from '../../components/ui/Glass';
import { Icon, type IconName } from '../../components/ui/Icon';
import { Roll, Tap } from '../../components/ui/motion';
import { IconButton } from '../../components/ui/quiet';
import { DURATION, EASING, SPRING } from '../../constants/motion';
import { useApprovals } from '../../hooks/useApprovals';
import { useChat } from '../../hooks/useChat';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useWide } from '../../hooks/useWide';
import { withAlpha } from '../../lib/color';
import { changeWorkspace } from '../../services/api';
import { useAgentStore } from '../../stores/agentStore';
import { useAuthStore } from '../../stores/authStore';
import { useChatStore } from '../../stores/chatStore';
import { useToastStore } from '../../stores/toastStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import type { ImageAttachment, Message } from '../../types';

function isSameGroup(a: Message, b: Message): boolean {
  if (a.role !== b.role) return false;
  const diff = Math.abs(
    new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );
  return diff < 120_000;
}

function isDifferentDay(a: string, b: string): boolean {
  const dateA = new Date(a).toDateString();
  const dateB = new Date(b).toDateString();
  return dateA !== dateB;
}

/** What is new at the bottom pushes the rest up. */
const PUSH = LinearTransition.duration(DURATION.base).easing(EASING.out);

/** The narrowest window where the chat list opens beside the conversation by itself. */
const SIDEBAR_WIDTH = 1000;

type ListItem =
  | { type: 'message'; message: Message; isGroupEnd: boolean }
  | { type: 'date'; date: string };

/** What a new chat starts with, above the composer; opens a menu. */
function Choice({ icon, label }: { icon: IconName; label: string }) {
  const colors = useThemeColors();
  return (
    <View
      style={{ height: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 18, backgroundColor: withAlpha(colors.ink.primary, 0.06) }}
      accessibilityRole="button"
    >
      <Icon name={icon} size={17} color={colors.ink.secondary} />
      <Roll id={label}>
        <Text className="text-small font-medium text-ink-secondary dark:text-dark-ink-secondary">{label}</Text>
      </Roll>
      <Icon name="expand_more" size={17} color={colors.ink.tertiary} />
    </View>
  );
}

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const { messages, isStreaming, error, sendMessage, stopStreaming, dismissError, loadHistory, clearHistory, openSession } = useChat();
  const { reviews, computerOnly } = useApprovals(isStreaming ? 3000 : 15000);
  const wide = useWide();
  const { width } = useWindowDimensions();
  const tabBarHeight = useTabBarHeight();
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** Null until the user shows or hides the list beside the conversation. */
  const [sidebar, setSidebar] = useState<boolean | null>(null);
  const listOpen = wide ? sidebar ?? width >= SIDEBAR_WIDTH : drawerOpen;
  const showList = wide ? setSidebar : setDrawerOpen;
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  /** Null while not searching. */
  const [query, setQuery] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [lastFailedText, setLastFailedText] = useState<string | null>(null);
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const workspaceId = useWorkspaceStore((s) => s.workspaceId);
  const workspace = workspaces.find((w) => w.id === workspaceId);
  const { agents, agent, session: agentSession, activity, permissions } = useAgentStore();
  const tool = messages.flatMap((m) => m.toolCalls ?? []).filter((t) => t.status === 'running').pop();
  const hostname = useAuthStore((s) => s.computer?.hostname);
  const place = workspace?.name ?? agentSession?.agent_name;
  const requests = [...permissions, ...reviews];
  const listRef = useRef<FlatList<ListItem>>(null);

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const computerId = useAuthStore((s) => s.computer?.id ?? null);
  const activation = useAuthStore((s) => s.activation);
  const cacheLoaded = useChatStore((s) => s.cacheLoaded);
  const remoteSyncResolved = useChatStore((s) => s.remoteSyncResolved);

  // ── Load chat history ──
  // Local-first history: show the user-scoped SQLite cache immediately, then
  // reconcile with the backend and write the remote result back to SQLite.
  // Generation counter inside loadHistory protects against overlapping calls.
  useEffect(() => {
    loadHistory();
  }, []);

  // When the authenticated user session becomes available, load that user's
  // local cache first and then reconcile with the server. Include user id, not
  // just the boolean auth state, so account switches while already authed
  // trigger a fresh sync for the new user.
  useEffect(() => {
    if (isAuthenticated && computerId) {
      loadHistory();
      useWorkspaceStore.getState().refresh().catch((err) => console.warn('[Chat] Workspaces load failed:', err));
      useAgentStore.getState().refresh().catch((err) => console.warn('[Chat] Agents load failed:', err));
    }
  }, [isAuthenticated, computerId, activation, loadHistory]);

  // Refresh chat when Action Button intent completes — force bypass the
  // freshness gate so the action's server-side response is fetched even if
  // a recent sync occurred.
  useEffect(() => {
    const onUrl = ({ url }: { url: string }) => {
      if (url.includes('chat-refresh')) {
        loadHistory({ force: true });
      }
    };
    const sub = Linking.addEventListener('url', onUrl);
    return () => sub.remove();
  }, [loadHistory]);

  const handleSend = useCallback(async (text: string, attachments?: ImageAttachment[]) => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    setLastFailedText(text);
    const ok = await sendMessage(text, attachments);
    if (ok) setLastFailedText(null);
  }, [sendMessage]);

  const handleRetry = useCallback(async () => {
    if (!lastFailedText) return;
    dismissError();
    const ok = await sendMessage(lastFailedText);
    if (ok) setLastFailedText(null);
  }, [lastFailedText, dismissError, sendMessage]);

  const openWorkspace = useCallback((id: string) => {
    setDrawerOpen(false);
    setQuery(null);
    void clearHistory(id);
  }, [clearHistory]);

  const openChat = useCallback((id: string) => {
    setDrawerOpen(false);
    setQuery(null);
    void openSession(id);
  }, [openSession]);

  const showError = (err: unknown) =>
    useToastStore.getState().show(err instanceof Error ? err.message : String(err), 'error');

  const rename = async (value: string) => {
    setRenaming(false);
    const name = value.trim();
    if (!workspace || !name || name === workspace.name) return;
    const { description, context } = workspace;
    try {
      const updated = await changeWorkspace(workspace, { action: 'update', draft: { name, description, context } });
      useWorkspaceStore.getState().save(updated.workspace);
    } catch (err) {
      showError(err);
    }
  };

  const confirmDelete = () => {
    if (!workspace) return;
    Alert.alert(
      `Delete ${workspace.name}?`,
      'Its chats move to the archive and Yu keeps what it learned. Files stay where they are.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            useWorkspaceStore.getState().remove(workspace).then(() => clearHistory(), showError);
          },
        },
      ],
    );
  };

  // For inverted FlatList: reverse items so newest are at index 0.
  const listItems = useMemo((): ListItem[] => {
    const items: ListItem[] = [];
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const prev = messages[i - 1];
      const next = messages[i + 1];

      const isGroupEnd = !next || !isSameGroup(msg, next);

      // Date separator goes BEFORE the first message of a new day in the
      // chronological array. After reverse() and rendering through an inverted
      // FlatList (index 0 at the bottom), this places the separator visually
      // ABOVE the first message of that new day.
      if (!prev || isDifferentDay(prev.timestamp, msg.timestamp)) {
        items.push({ type: 'date', date: msg.timestamp });
      }

      items.push({ type: 'message', message: msg, isGroupEnd });
    }
    return items.reverse();
  }, [messages]);

  /** Where a found message is, and how often the list was asked to go there: it can't until it has measured the way. */
  const goal = useRef({ index: 0, tries: 0 });
  const showMessage = (id: string) => {
    const index = listItems.findIndex((item) => item.type === 'message' && item.message.id === id);
    goal.current = { index, tries: 0 };
    setQuery(null);
    setHighlighted(id);
    setTimeout(() => setHighlighted(null), 2500);
    listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
  };
  const retryScroll = useCallback((info: { highestMeasuredFrameIndex: number }) => {
    if (goal.current.tries++ >= 10) return;
    listRef.current?.scrollToIndex({ index: Math.max(0, info.highestMeasuredFrameIndex), animated: false });
    setTimeout(() => listRef.current?.scrollToIndex({ index: goal.current.index, animated: true, viewPosition: 0.5 }), 200);
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: ListItem }) => {
      if (item.type === 'date') return <DateSeparator date={item.date} />;
      return (
        <View>
          {item.message.id === highlighted && (
            <ReAnimated.View
              entering={FadeIn}
              exiting={FadeOut.duration(600)}
              style={[StyleSheet.absoluteFill, { left: -8, right: -8, borderRadius: 18, borderCurve: 'continuous', backgroundColor: withAlpha(colors.primary[500], 0.1) }]}
            />
          )}
          <MessageBubble message={item.message} isGroupEnd={item.isGroupEnd} />
        </View>
      );
    },
    [highlighted, colors.primary],
  );

  const keyExtractor = useCallback(
    (item: ListItem) =>
      item.type === 'date'
        ? // Keyed by the local day, matching isDifferentDay(), so the key stays
          // stable when older history is paged in and every item's index shifts.
          `date-${new Date(item.date).toDateString()}`
        : item.message.id,
    [],
  );

  // The SQLite cache hasn't resolved yet, or it is empty and the first server
  // sync is still running: returning users shouldn't see suggestion buttons.
  const loading = !cacheLoaded || (messages.length === 0 && isAuthenticated && !remoteSyncResolved);
  const empty = !loading && messages.length === 0;
  const home = empty ? workspace : undefined;
  const chatAgent = agentSession?.agent_name ?? (empty ? agent?.name : undefined);

  const state = loading ? 'loading' : home ? home.id : empty ? 'empty' : 'messages';

  const keyboard = useReanimatedKeyboardAnimation();
  /** Height of the composer and what stands on it. */
  const dock = useSharedValue(0);
  const scroll = useSharedValue(0);
  const lift = useDerivedValue(() => Math.max(tabBarHeight, -keyboard.height.value));
  const far = useDerivedValue(() => scroll.value > 320);
  const onScroll = useAnimatedScrollHandler((e) => {
    scroll.value = e.contentOffset.y;
  });
  useEffect(() => {
    scroll.value = 0;
  }, [state, scroll]);
  const raised = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.value }] }));
  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: tabBarHeight - lift.value }] }));
  const below = useAnimatedStyle(() => ({ height: dock.value + tabBarHeight + 12 }));
  // The keyboard pushes the top of the list off the screen; this lets the first messages scroll back in.
  const above = useAnimatedStyle(() => ({
    height: insets.top + TOP_BAR + 8 + (keyboard.progress.value === 1 ? lift.value - tabBarHeight : 0),
  }));
  const jump = useAnimatedStyle(() => ({ transform: [{ scale: withSpring(far.value ? 1 : 0, SPRING.pop) }] }));
  const space = <ReAnimated.View style={below} />;

  const page = (
    <View className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <ReAnimated.View style={[StyleSheet.absoluteFill, !home && moved]}>
        <ReAnimated.View
          key={state}
          entering={FadeIn.duration(DURATION.base)}
          exiting={FadeOut.duration(DURATION.fast)}
          style={StyleSheet.absoluteFill}
        >
          {loading ? (
            <View style={{ paddingTop: insets.top + TOP_BAR }}>
              <ChatSkeleton />
            </View>
          ) : home ? (
            <WorkspaceHome workspace={home} onOpenChat={openChat} space={space} />
          ) : empty ? (
            <EmptyState onSuggestionPress={handleSend} agentName={agent?.name} space={space} />
          ) : (
            <ReAnimated.FlatList
              ref={listRef}
              inverted
              data={listItems}
              renderItem={renderItem}
              keyExtractor={keyExtractor}
              contentContainerStyle={{ width: '100%', maxWidth: 768, alignSelf: 'center', paddingHorizontal: 16 }}
              ListHeaderComponent={
                <>
                  {isStreaming && <Working label={tool?.displayName ?? activity} />}
                  {space}
                </>
              }
              ListFooterComponent={<ReAnimated.View style={above} />}
              onScroll={onScroll}
              scrollEventThrottle={16}
              maxToRenderPerBatch={15}
              windowSize={11}
              itemLayoutAnimation={PUSH}
              showsVerticalScrollIndicator={false}
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              onScrollToIndexFailed={retryScroll}
            />
          )}
        </ReAnimated.View>
      </ReAnimated.View>

      <ReAnimated.View pointerEvents="box-none" style={[{ position: 'absolute', left: 0, right: 0, bottom: 0 }, raised]}>
        <View pointerEvents="none" style={{ position: 'absolute', top: -24, bottom: -tabBarHeight, left: 0, right: 0 }}>
          <Edge side="bottom" height="100%" />
        </View>
        <View
          pointerEvents="box-none"
          className="w-full max-w-column self-center pb-2"
          onLayout={(e) => {
            dock.value = e.nativeEvent.layout.height;
          }}
        >
          {state === 'messages' && (
            <ReAnimated.View style={[{ position: 'absolute', top: -52, alignSelf: 'center' }, jump]}>
              <Tap onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })} scaleTo={0.9} accessibilityLabel="Latest messages">
                <Glass radius={19} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="arrow_downward" size={20} color={colors.ink.primary} />
                </Glass>
              </Tap>
            </ReAnimated.View>
          )}

          {error && <ErrorBanner message={error} onDismiss={dismissError} onRetry={lastFailedText && !isStreaming ? handleRetry : undefined} />}

          {requests.length > 0 ? (
            <ApprovalCard key={requests[0].id} review={requests[0]} more={requests.length - 1} />
          ) : (
            <ComputerApprovals labels={computerOnly} />
          )}

          {empty && !home && (
            <View className="flex-row gap-2 px-4 pb-2">
            {agents.length > 0 && (
              <MenuView
                actions={[{ id: 'yu', title: 'Yu' }, ...agents.map((a) => ({ id: a.id, title: a.name }))].map((a) => ({
                  ...a,
                  state: a.id === (agent?.id ?? 'yu') ? 'on' as const : 'off' as const,
                }))}
                onPressAction={({ nativeEvent }) =>
                  useAgentStore.setState({ agent: agents.find((a) => a.id === nativeEvent.event) ?? null })
                }
              >
                <Choice icon="smart_toy" label={agent?.name ?? 'Yu'} />
              </MenuView>
            )}
            {!agent && (
              <MenuView
                actions={[
                  ...workspaces.map((w) => ({ id: w.id, title: w.name })),
                  { id: 'new', title: 'New workspace' },
                ]}
                onPressAction={({ nativeEvent }) => {
                  if (nativeEvent.event === 'new') {
                    setCreating(true);
                    showList(true);
                  } else {
                    openWorkspace(nativeEvent.event);
                  }
                }}
              >
                <Choice icon="folder" label="No workspace" />
              </MenuView>
            )}
            </View>
          )}

          <MessageInput
            onSend={handleSend}
            isStreaming={isStreaming}
            onStopStreaming={stopStreaming}
            placeholder={home ? `New chat in ${home.name}` : `Message ${chatAgent ?? 'Yu'}`}
          />
        </View>
      </ReAnimated.View>

      {query !== null && (
        <SearchResults query={query} messages={messages} author={agentSession?.agent_name ?? 'Yu'} onOpen={showMessage} />
      )}

      <ChatHeader
        query={query}
        onQuery={setQuery}
        onMenu={() => {
          setCreating(false);
          showList(!listOpen);
        }}
        onNewChat={() => void clearHistory()}
        options={
          home && (
            <MenuView
              actions={[
                { id: 'rename', title: 'Rename' },
                { id: 'delete', title: 'Delete', attributes: { destructive: true } },
              ]}
              onPressAction={({ nativeEvent }) => {
                if (nativeEvent.event === 'rename') setRenaming(true);
                else confirmDelete();
              }}
            >
              <IconButton icon="more_horiz" label="Workspace options" />
            </MenuView>
          )
        }
        title={
          home && renaming ? (
            <TextInput
              autoFocus
              defaultValue={home.name}
              maxLength={80}
              returnKeyType="done"
              onBlur={() => setRenaming(false)}
              onSubmitEditing={(e) => void rename(e.nativeEvent.text)}
              className="text-[17px] font-semibold text-ink-primary dark:text-dark-ink-primary"
              accessibilityLabel="Workspace name"
            />
          ) : (
            <Tap
              onPress={() => workspace && openWorkspace(workspace.id)}
              disabled={!workspace || !!home}
              accessibilityRole={workspace && !home ? 'button' : 'header'}
            >
              <Roll id={`${hostname} ${place}`}>
                <Text className="text-[17px] font-semibold tracking-[-0.015em] text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
                  {hostname ?? 'Yu'}
                  {place && <Text className="text-ink-tertiary dark:text-dark-ink-tertiary">{` · ${place}`}</Text>}
                </Text>
              </Roll>
            </Tap>
          )
        }
      />
    </View>
  );

  return (
    <ChatDrawer
      wide={wide}
      open={!wide && drawerOpen}
      onMove={setDrawerOpen}
      list={
        <SessionList visible={listOpen} creating={creating} onCreating={setCreating} onSelect={openChat} onOpenWorkspace={openWorkspace} />
      }
    >
      {page}
    </ChatDrawer>
  );
}
