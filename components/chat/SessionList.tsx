import { memo, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import ReAnimated, { FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DURATION } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useWide } from '../../hooks/useWide';
import { when } from '../../lib/when';
import { createWorkspace, type SessionSummary, type Workspace } from '../../services/api';
import { getChatSessionId } from '../../services/tokenStorage';
import { useChatStore } from '../../stores/chatStore';
import { sessionTime, useWorkspaceStore } from '../../stores/workspaceStore';
import { Pane } from '../layout/SplitView';
import { Icon } from '../ui/Icon';
import { UnderlineField } from '../ui/UnderlineField';
import { Appear, Tap, Turn } from '../ui/motion';
import { IconButton } from '../ui/quiet';
import { Bone, Shimmer } from '../ui/skeleton';

interface Props {
  visible: boolean;
  /** Opens with the name field of a new workspace ready to type in. */
  creating: boolean;
  onCreating: (creating: boolean) => void;
  onSelect: (id: string) => void;
  onOpenWorkspace: (id: string) => void;
}

type Row =
  | { key: 'workspaces' | 'new' | 'chats' }
  | { key: string; workspace: Workspace; chats: SessionSummary[] }
  | { key: string; chat: SessionSummary; nested: boolean };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const MOVE = LinearTransition.springify().damping(26).stiffness(260).mass(0.9);

/** Workspaces and chats: beside the conversation on a tablet, under it on a phone. */
export const SessionList = memo(function SessionList({ visible, creating, onCreating, onSelect, onOpenWorkspace }: Props) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const { workspaces, sessions, refresh, save } = useWorkspaceStore();
  const firstMessage = useChatStore((s) => s.messages[0]?.id);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!visible) setName('');
  }, [visible]);

  // A turn starts a chat, names it and moves it to the top.
  useEffect(() => {
    if (visible) refresh().then(() => setError(null), (e) => setError(errorText(e)));
  }, [visible, isStreaming, refresh]);

  useEffect(() => {
    getChatSessionId().then(setCurrent);
  }, [visible, firstMessage, sessions]);

  const create = async () => {
    if (!name.trim()) return onCreating(false);
    setError(null);
    try {
      const { workspace } = await createWorkspace(name.trim());
      save(workspace);
      setName('');
      onCreating(false);
      onOpenWorkspace(workspace.id);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const chatRows = (chats: SessionSummary[], nested: boolean): Row[] => chats.map((chat) => ({ key: chat.id, chat, nested }));
  const rows: Row[] = [{ key: 'workspaces' }];
  if (creating) rows.push({ key: 'new' });
  if (!closed.workspaces) {
    for (const workspace of workspaces) {
      const chats = (sessions ?? []).filter((s) => s.workspace_id === workspace.id);
      rows.push({ key: workspace.id, workspace, chats });
      if (open[workspace.id]) rows.push(...chatRows(chats, true));
    }
  }
  rows.push({ key: 'chats' });
  if (!closed.chats) {
    const loose = (sessions ?? []).filter((s) => !workspaces.some((w) => w.id === s.workspace_id));
    rows.push(...chatRows(loose, false));
  }

  const renderRow = (item: Row) => {
    if ('workspace' in item) {
      const { workspace, chats } = item;
      return (
        <View className="flex-row items-center pr-2">
          <Tap
            onPress={() => onOpenWorkspace(workspace.id)}
            haptic="none"
            accessibilityLabel={workspace.name}
            style={{ flex: 1, minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 13, paddingLeft: 14 }}
          >
            <Icon name="folder" size={21} color={colors.ink.tertiary} />
            <Text className="flex-1 text-row text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
              {workspace.name}
            </Text>
          </Tap>
          {chats.length > 0 && (
            <Tap
              onPress={() => setOpen((o) => ({ ...o, [workspace.id]: !o[workspace.id] }))}
              scaleTo={0.86}
              accessibilityLabel={`${open[workspace.id] ? 'Hide' : 'Show'} chats in ${workspace.name}`}
              style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
            >
              <Turn on={!!open[workspace.id]}>
                <Icon name="chevron_right" size={20} color={colors.ink.muted} />
              </Turn>
            </Tap>
          )}
        </View>
      );
    }
    if ('chat' in item) {
      const { chat, nested } = item;
      const selected = chat.id === current;
      return (
        <Tap
          onPress={() => onSelect(chat.id)}
          haptic="none"
          scaleTo={0.98}
          accessibilityState={{ selected }}
          style={{
            paddingVertical: 10,
            paddingRight: 14,
            paddingLeft: nested ? 48 : 14,
            borderRadius: 16,
            borderCurve: 'continuous',
            backgroundColor: selected ? colors.surface.muted : undefined,
          }}
        >
          <Text
            className={`text-row text-ink-primary dark:text-dark-ink-primary ${selected ? 'font-semibold' : ''}`}
            numberOfLines={1}
          >
            {chat.title || chat.preview || 'Untitled'}
          </Text>
          <Text className="mt-0.5 text-row-sub text-ink-tertiary dark:text-dark-ink-tertiary" numberOfLines={1}>
            {chat.agent_name ? `${chat.agent_name} · ` : ''}
            {when(new Date(sessionTime(chat)))}
          </Text>
        </Tap>
      );
    }
    if (item.key === 'new') {
      return (
        <View className="px-[14px] pb-3">
          <UnderlineField
            autoFocus
            focused
            value={name}
            onChangeText={setName}
            maxLength={80}
            placeholder="Workspace name"
            returnKeyType="done"
            onSubmitEditing={create}
            accessibilityLabel="Workspace name"
          />
        </View>
      );
    }
    const { key } = item;
    const title = key === 'chats' ? 'Chats' : 'Workspaces';
    return (
      <View className={`flex-row items-center pr-2 ${key === 'chats' ? 'mt-6' : ''}`}>
        <Tap
          onPress={() => setClosed((c) => ({ ...c, [key]: !c[key] }))}
          accessibilityLabel={title}
          accessibilityState={{ expanded: !closed[key] }}
          style={{ flex: 1, height: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 14 }}
        >
          <Text className="text-[22px] font-bold tracking-[-0.025em] text-ink-primary dark:text-dark-ink-primary">
            {title}
          </Text>
          <Turn on={!closed[key]}>
            <Icon name="chevron_right" size={20} color={colors.ink.muted} />
          </Turn>
        </Tap>
        {key === 'workspaces' && <IconButton icon="add" label="New workspace" onPress={() => onCreating(true)} />}
      </View>
    );
  };

  const list = (
    <View className="flex-1">
      {error && <Text className="px-gutter pb-3 pt-4 text-body text-status-error dark:text-dark-status-error" style={{ marginTop: insets.top }}>{error}</Text>}
      {sessions ? (
        <ReAnimated.FlatList
          data={rows}
          keyExtractor={(row) => row.key}
          renderItem={({ item, index }) => (
            <Appear index={Math.min(index, 12)} exiting={FadeOut.duration(DURATION.fast)}>
              {renderRow(item)}
            </Appear>
          )}
          itemLayoutAnimation={MOVE}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingTop: error ? 0 : insets.top + 6, paddingBottom: insets.bottom + 40, paddingHorizontal: 12 }}
        />
      ) : (
        !error && (
          <View style={{ paddingTop: insets.top + 20 }}>
            <Shimmer>
              <View className="gap-7 px-gutter">
                {(['62%', '80%', '48%', '70%', '56%'] as const).map((width) => (
                  <View key={width} className="gap-2.5">
                    <Bone width={width} />
                    <Bone width="30%" height={10} radius={5} />
                  </View>
                ))}
              </View>
            </Shimmer>
          </View>
        )
      )}
    </View>
  );

  if (!wide) return list;
  return visible ? <Pane>{list}</Pane> : null;
});
