import { useEffect, useRef, useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Pressable,
  TextInput,
  Linking,
  NativeSyntheticEvent,
  NativeScrollEvent,
  Alert,
  TextInput as RNTextInput,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MenuView } from '@react-native-menu/menu';
import { Icon, type IconName } from '../../components/ui/Icon';
import { useApprovals } from '../../hooks/useApprovals';
import { useChat } from '../../hooks/useChat';
import { MessageBubble } from '../../components/chat/MessageBubble';
import { MessageInput } from '../../components/chat/MessageInput';
import { DateSeparator } from '../../components/chat/DateSeparator';
import { EmptyState } from '../../components/chat/EmptyState';
import { useTabBarHeight } from '../../components/layout/GlassTabBar';
import { ErrorBanner } from '../../components/chat/ErrorBanner';
import { ApprovalCard, ComputerApprovals } from '../../components/approvals/ApprovalCard';
import { ChatSkeleton } from '../../components/chat/ChatSkeleton';
import { SessionList } from '../../components/chat/SessionList';
import { WorkspaceHome } from '../../components/chat/WorkspaceHome';
import { IconButton } from '../../components/ui/quiet';
import { changeWorkspace } from '../../services/api';
import type { Message, ImageAttachment } from '../../types';
import { useChatStore } from '../../stores/chatStore';
import { useAgentStore } from '../../stores/agentStore';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';
import { useWorkspaceStore } from '../../stores/workspaceStore';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useWide } from '../../hooks/useWide';
import { withAlpha } from '../../lib/color';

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

/** The narrowest window where the chat list opens beside the conversation by itself. */
const SIDEBAR_WIDTH = 1000;

type ListItem =
  | { type: 'message'; message: Message; isGroupEnd: boolean; isGroupStart: boolean }
  | { type: 'date'; date: string };

function Choice({ icon, label }: { icon: IconName; label: string }) {
  const colors = useThemeColors();
  return (
    <View
      className="h-9 flex-row items-center gap-1.5 rounded-full bg-surface-sunken dark:bg-dark-surface-sunken px-3"
      accessibilityRole="button"
    >
      <Icon name={icon} size={17} color={colors.ink.tertiary} />
      <Text className="text-small text-ink-secondary dark:text-dark-ink-secondary">{label}</Text>
      <Icon name="expand_more" size={17} color={colors.ink.tertiary} />
    </View>
  );
}

export default function ChatScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const {
    messages,
    isStreaming,
    error,
    sendMessage,
    stopStreaming,
    dismissError,
    loadHistory,
    loadMore,
    loadUntilMessage,
    hasMore,
    isLoadingMore,
    clearHistory,
    openSession,
  } = useChat();
  const { reviews, computerOnly } = useApprovals(isStreaming ? 3000 : 15000);
  const wide = useWide();
  const { width } = useWindowDimensions();
  const tabBarHeight = useTabBarHeight();
  const [sheetOpen, setSheetOpen] = useState(false);
  /** Null until the user shows or hides the list beside the conversation. */
  const [sidebar, setSidebar] = useState<boolean | null>(null);
  const sidebarOpen = sidebar ?? width >= SIDEBAR_WIDTH;
  const showSessions = () => (wide ? setSidebar(true) : setSheetOpen(true));
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const workspaceId = useWorkspaceStore((s) => s.workspaceId);
  const workspace = workspaces.find((w) => w.id === workspaceId);
  const { agents, agent, session: agentSession, activity, permissions } = useAgentStore();
  const hostname = useAuthStore((s) => s.computer?.hostname);
  const place = workspace?.name ?? agentSession?.agent_name;
  const requests = [...permissions, ...reviews];
  const flatListRef = useRef<FlatList>(null);
  const isLoadingOlderRef = useRef(false);
  const [lastFailedText, setLastFailedText] = useState<string | null>(null);
  const inputRef = useRef<RNTextInput>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  // ─── Search state ───
  const [searchActive, setSearchActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const searchInputRef = useRef<TextInput>(null);

  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase();
    return messages.filter(
      (m) => m.content && m.content.toLowerCase().includes(q),
    );
  }, [searchQuery, messages]);

  const openSearch = useCallback(() => {
    setSearchActive(true);
    setSearchQuery('');
    setHighlightedMessageId(null);
    setTimeout(() => searchInputRef.current?.focus(), 100);
  }, []);

  const closeSearch = useCallback(() => {
    setSearchActive(false);
    setSearchQuery('');
    setHighlightedMessageId(null);
  }, []);

  // Track keyboard visibility for conditional bottom safe area
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const computerId = useAuthStore((s) => s.computer?.id ?? null);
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
  }, [isAuthenticated, computerId, loadHistory]);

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

  // With inverted FlatList, newest messages are at the top (index 0).
  // No scroll-to-bottom needed — it starts at the bottom automatically.

  const handleSend = useCallback(async (text: string, attachments?: ImageAttachment[]) => {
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
    setSheetOpen(false);
    void clearHistory(id);
  }, [clearHistory]);

  const openChat = useCallback((id: string) => {
    setSheetOpen(false);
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

  // Voice Chat toggle — inline orb mode for regular voice conversation
  // For inverted FlatList: reverse items so newest are at index 0.
  const listItems = useMemo((): ListItem[] => {
    const items: ListItem[] = [];
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const prev = messages[i - 1];
      const next = messages[i + 1];

      const isGroupEnd = !next || !isSameGroup(msg, next);
      const isGroupStart = !prev || isDifferentDay(prev.timestamp, msg.timestamp) || !isSameGroup(prev, msg);

      // Date separator goes BEFORE the first message of a new day in the
      // chronological array. After reverse() and rendering through an inverted
      // FlatList (index 0 at the bottom), this places the separator visually
      // ABOVE the first message of that new day.
      if (!prev || isDifferentDay(prev.timestamp, msg.timestamp)) {
        items.push({ type: 'date', date: msg.timestamp });
      }

      items.push({ type: 'message', message: msg, isGroupEnd, isGroupStart });
    }
    return items.reverse();
  }, [messages]);

  const listItemsRef = useRef(listItems);
  listItemsRef.current = listItems;

  // Pending scroll target — used by onScrollToIndexFailed to retry
  const pendingScrollRef = useRef<{ index: number; retries: number } | null>(null);

  const handleScrollToIndexFailed = useCallback((info: { index: number; highestMeasuredFrameIndex: number }) => {
    const pending = pendingScrollRef.current;
    if (!pending || pending.retries >= 10) {
      pendingScrollRef.current = null;
      return;
    }
    pending.retries++;

    // Scroll to the highest measured frame first to trigger rendering
    flatListRef.current?.scrollToIndex({
      index: Math.max(0, info.highestMeasuredFrameIndex),
      animated: false,
    });

    // Retry the target index after layout settles
    setTimeout(() => {
      if (pending.index < listItemsRef.current.length) {
        flatListRef.current?.scrollToIndex({
          index: pending.index,
          animated: true,
          viewPosition: pending.index === listItemsRef.current.length - 1 ? 1 : 0.5,
        });
      }
    }, 200);
  }, []);

  const scrollToMessage = useCallback(
    async (messageId: string) => {
      const doScroll = () => {
        setTimeout(() => {
          const items = listItemsRef.current;
          const idx = items.findIndex(
            (item) => item.type === 'message' && item.message.id === messageId,
          );
          if (idx >= 0 && flatListRef.current) {
            pendingScrollRef.current = { index: idx, retries: 0 };
            flatListRef.current.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
            setHighlightedMessageId(messageId);
            setSearchActive(false);
            setSearchQuery('');
            setTimeout(() => setHighlightedMessageId(null), 2500);
          }
        }, 300);
      };

      const idx = listItems.findIndex(
        (item) => item.type === 'message' && item.message.id === messageId,
      );
      if (idx >= 0) {
        pendingScrollRef.current = { index: idx, retries: 0 };
        flatListRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.5 });
        setHighlightedMessageId(messageId);
        setSearchActive(false);
        setSearchQuery('');
        setTimeout(() => setHighlightedMessageId(null), 2500);
        return;
      }

      const found = await loadUntilMessage(messageId);
      if (found) {
        doScroll();
      }
    },
    [listItems, loadUntilMessage],
  );

  // Shared logic: trigger loadMore when near the top of the list
  const tryLoadMore = useCallback(() => {
    if (hasMore && !isLoadingMore && !isLoadingOlderRef.current) {
      isLoadingOlderRef.current = true;
      loadMore().finally(() => {
        isLoadingOlderRef.current = false;
      });
    }
  }, [hasMore, isLoadingMore, loadMore]);

  const lastScrollYRef = useRef(0);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      lastScrollYRef.current = contentOffset.y;

      // With inverted list, scrolling "up" (to older messages) means
      // contentOffset.y increases toward contentSize.height.
      const distanceFromEnd =
        contentSize.height - contentOffset.y - layoutMeasurement.height;
      if (distanceFromEnd < 200) {
        tryLoadMore();
      }
    },
    [tryLoadMore],
  );

  const handleMomentumEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      const distanceFromEnd =
        contentSize.height - contentOffset.y - layoutMeasurement.height;
      if (distanceFromEnd < 200) {
        tryLoadMore();
      }
    },
    [tryLoadMore],
  );

  const ListHeader = useMemo(() => {
    if (isLoadingMore) {
      return <ChatSkeleton />;
    }
    return null;
  }, [isLoadingMore]);

  const renderItem = useCallback(
    ({ item }: { item: ListItem }) => {
      if (item.type === 'date') {
        return <DateSeparator date={item.date} />;
      }
      const isHighlighted = item.message.id === highlightedMessageId;
      return (
        <View
          className={isHighlighted ? 'rounded-xl' : ''}
          style={isHighlighted ? { backgroundColor: withAlpha(colors.primary[500], 0.12) } : undefined}
        >
          <MessageBubble
            message={item.message}
            isGroupEnd={item.isGroupEnd}
            isGroupStart={item.isGroupStart}
          />
        </View>
      );
    },
    [highlightedMessageId, colors.primary],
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

  return (
    <View className="flex-1 flex-row bg-surface-page dark:bg-dark-surface-page">
      <SessionList
        visible={wide ? sidebarOpen : sheetOpen}
        creating={creating}
        onCreating={setCreating}
        onClose={() => setSheetOpen(false)}
        onSelect={openChat}
        onOpenWorkspace={openWorkspace}
      />
      <SafeAreaView className="flex-1" edges={['top', 'left', 'right']}>
        {/* Header — 48px */}
        {searchActive ? (
          <View className="h-12 flex-row items-center px-4 gap-3">
            <View className="flex-1 flex-row items-center rounded-xl bg-surface-muted dark:bg-dark-surface-muted px-3 py-1.5">
              <Icon name="search" size={18} color={colors.ink.muted} />
              <TextInput
                ref={searchInputRef}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search messages…"
                placeholderTextColor={colors.ink.muted}
                className="flex-1 ml-2 text-body text-ink-primary dark:text-dark-ink-primary"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                clearButtonMode="while-editing"
              />
            </View>
            <Pressable onPress={closeSearch} hitSlop={8}>
              <Text className="text-body font-medium text-primary-500 dark:text-dark-primary-500">Cancel</Text>
            </Pressable>
          </View>
        ) : (
          <View className="h-12 flex-row items-center justify-between px-gutter">
            <View className="min-w-0 flex-1 flex-row items-center">
              <Pressable
                onPress={() => {
                  setCreating(false);
                  if (wide) setSidebar(!sidebarOpen);
                  else setSheetOpen(true);
                }}
                className="h-9 w-9 -ml-2 items-center justify-center active:opacity-50"
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Chats"
              >
                <Icon name="menu" size={22} color={colors.ink.secondary} />
              </Pressable>
              {home && renaming ? (
                <TextInput
                  autoFocus
                  defaultValue={home.name}
                  maxLength={80}
                  returnKeyType="done"
                  onBlur={() => setRenaming(false)}
                  onSubmitEditing={(e) => void rename(e.nativeEvent.text)}
                  className="flex-1 text-screen-sm text-ink-primary dark:text-dark-ink-primary"
                  accessibilityLabel="Workspace name"
                />
              ) : (
                <Pressable
                  onPress={() => workspace && openWorkspace(workspace.id)}
                  disabled={!workspace || !!home}
                  className="min-w-0 flex-1 active:opacity-50"
                  accessibilityRole={workspace && !home ? 'button' : 'header'}
                >
                  <Text className="text-screen-sm text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
                    {hostname ?? 'Yu'}
                    {place && (
                      <Text className="text-ink-tertiary dark:text-dark-ink-tertiary">{` · ${place}`}</Text>
                    )}
                  </Text>
                </Pressable>
              )}
            </View>
            <View className="flex-row items-center">
              {home ? (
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
              ) : (
                <Pressable
                  onPress={openSearch}
                  className="h-9 w-9 items-center justify-center active:opacity-50"
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Search messages"
                >
                  <Icon name="search" size={22} color={colors.ink.secondary} />
                </Pressable>
              )}
              <Pressable
                onPress={() => {
                  if (empty) {
                    void clearHistory();
                    return;
                  }
                  Alert.alert('Start a new chat?', 'This conversation stays on your computer.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'New Chat', onPress: () => { void clearHistory(); } },
                  ]);
                }}
                className="h-9 w-9 items-center justify-center active:opacity-50"
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="New chat"
              >
                <Icon name="add_comment" size={22} color={colors.ink.secondary} />
              </Pressable>
            </View>
          </View>
        )}

        {/* Search results overlay */}
        {searchActive && searchQuery.trim().length > 0 && (
          <View className="absolute top-12 left-0 right-0 z-20 bg-surface-page dark:bg-dark-surface-page border-b border-border-subtle dark:border-dark-border-subtle" style={{ top: insets.top + 48, maxHeight: 360 }}>
            {searchResults.length === 0 ? (
              <View className="items-center py-8">
                <Icon name="search_off" size={32} color={colors.ink.muted} />
                <Text className="text-caption text-ink-tertiary dark:text-dark-ink-tertiary mt-2">No messages found</Text>
              </View>
            ) : (
              <FlatList
                data={searchResults}
                keyExtractor={(item) => item.id}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => (
                  <Pressable
                    onPress={() => scrollToMessage(item.id)}
                    className="px-4 py-3 border-b border-border-subtle dark:border-dark-border-subtle active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
                  >
                    <View className="flex-row items-center gap-2 mb-1">
                      <Icon
                        name={item.role === 'user' ? 'person' : 'smart_toy'}
                        size={14}
                        color={colors.ink.muted}
                      />
                      <Text className="text-caption text-ink-muted dark:text-dark-ink-muted">
                        {item.role === 'user' ? 'You' : agentSession?.agent_name ?? 'Yu'} · {new Date(item.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                      </Text>
                    </View>
                    <Text className="text-body text-ink-primary dark:text-dark-ink-primary" numberOfLines={2}>
                      {item.content}
                    </Text>
                  </Pressable>
                )}
                ListHeaderComponent={
                  <Text className="px-4 pt-3 pb-2 text-caption font-semibold text-ink-tertiary dark:text-dark-ink-tertiary">
                    {searchResults.length} result{searchResults.length !== 1 ? 's' : ''}
                  </Text>
                }
              />
            )}
          </View>
        )}

        <KeyboardAvoidingView
          className="flex-1"
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={0}
        >
          {loading ? (
            <ChatSkeleton />
          ) : home ? (
            <WorkspaceHome key={home.id} workspace={home} onOpenChat={openChat} />
          ) : empty ? (
            <EmptyState onSuggestionPress={handleSend} agentName={agent?.name} />
          ) : (
            <FlatList
              ref={flatListRef}
              className="flex-1"
              inverted
              data={listItems}
              renderItem={renderItem}
              keyExtractor={keyExtractor}
              contentContainerClassName="w-full max-w-column self-center px-4 pb-2 pt-1"
              onScroll={handleScroll}
              scrollEventThrottle={16}
              onMomentumScrollEnd={handleMomentumEnd}
              ListFooterComponent={ListHeader}
              maxToRenderPerBatch={15}
              windowSize={11}
              removeClippedSubviews
              keyboardDismissMode="on-drag"
              onScrollToIndexFailed={handleScrollToIndexFailed}
            />
          )}

          <View className="w-full max-w-column self-center">
            {error && (
              <ErrorBanner
                message={error}
                onDismiss={dismissError}
                onRetry={lastFailedText ? handleRetry : undefined}
              />
            )}

            {activity && !permissions.length && (
              <Text
                className="px-4 pb-2 text-caption text-ink-muted dark:text-dark-ink-muted"
                numberOfLines={1}
              >
                {activity}
              </Text>
            )}

            {requests.length > 0 ? (
              <ApprovalCard key={requests[0].id} review={requests[0]} more={requests.length - 1} />
            ) : (
              <ComputerApprovals labels={computerOnly} />
            )}

            {empty && !home && (
              <View className="flex-row gap-2 px-4 pb-1.5">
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
                        showSessions();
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
              ref={inputRef}
              onSend={handleSend}
              disabled={false}
              isStreaming={isStreaming}
              onStopStreaming={stopStreaming}
              placeholder={home ? `New chat in ${home.name}` : chatAgent && `Message ${chatAgent}`}
            />
          </View>
          {/*
            Sit the composer on top of the floating tab pill. When the keyboard
            is up the pill is hidden behind it, so the gap collapses and the
            composer rides directly on the keyboard.
          */}
          <View style={{ height: keyboardVisible ? 6 : tabBarHeight }} />
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
