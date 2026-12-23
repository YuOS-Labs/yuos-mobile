import { useEffect, useState } from 'react';
import { Modal, View, Text, FlatList, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from '../ui/Icon';
import { IconButton } from '../ui/quiet';
import { UnderlineField } from '../ui/UnderlineField';
import { Pane } from '../layout/SplitView';
import { createWorkspace, type SessionSummary, type Workspace } from '../../services/api';
import { getChatSessionId } from '../../services/tokenStorage';
import { sessionTime, useWorkspaceStore } from '../../stores/workspaceStore';
import { useChatStore } from '../../stores/chatStore';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useWide } from '../../hooks/useWide';

interface Props {
  visible: boolean;
  /** Opens with the name field of a new workspace ready to type in. */
  creating: boolean;
  onCreating: (creating: boolean) => void;
  onClose: () => void;
  onSelect: (id: string) => void;
  onOpenWorkspace: (id: string) => void;
}

type Row =
  | { key: 'workspaces' | 'new' | 'chats' }
  | { key: string; workspace: Workspace; chats: SessionSummary[] }
  | { key: string; chat: SessionSummary; nested: boolean };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function SessionList({ visible, creating, onCreating, onClose, onSelect, onOpenWorkspace }: Props) {
  const colors = useThemeColors();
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
    if (!visible) return;
    setError(null);
    setName('');
  }, [visible]);

  // A turn starts a chat, names it and moves it to the top.
  useEffect(() => {
    if (visible) refresh().then(() => setError(null), (e) => setError(errorText(e)));
  }, [visible, isStreaming, refresh]);

  useEffect(() => {
    if (visible) getChatSessionId().then(setCurrent);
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

  const chatRows = (chats: SessionSummary[], nested: boolean): Row[] =>
    chats.map((chat) => ({ key: chat.id, chat, nested }));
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

  const renderRow = ({ item }: { item: Row }) => {
    if ('workspace' in item) {
      const { workspace, chats } = item;
      return (
        <View className="flex-row items-center pl-gutter pr-3">
          <Pressable
            onPress={() => onOpenWorkspace(workspace.id)}
            className="min-w-0 flex-1 flex-row items-center gap-3 py-3 active:opacity-55"
            accessibilityRole="button"
            accessibilityLabel={workspace.name}
          >
            <Icon name="folder" size={21} color={colors.ink.secondary} />
            <Text className="flex-1 text-body text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
              {workspace.name}
            </Text>
          </Pressable>
          {chats.length > 0 && (
            <IconButton
              icon={open[workspace.id] ? 'expand_more' : 'chevron_right'}
              tint={colors.ink.muted}
              label={`${open[workspace.id] ? 'Hide' : 'Show'} chats in ${workspace.name}`}
              onPress={() => setOpen((o) => ({ ...o, [workspace.id]: !o[workspace.id] }))}
            />
          )}
        </View>
      );
    }
    if ('chat' in item) {
      const { chat, nested } = item;
      const selected = chat.id === current;
      const inset = wide && selected
        ? `mx-3 rounded-xl bg-surface-sunken pr-[14px] dark:bg-dark-surface-sunken ${nested ? 'pl-[47px]' : 'pl-[14px]'}`
        : `pr-gutter ${nested ? 'pl-[59px]' : 'pl-gutter'}`;
      return (
        <Pressable
          onPress={() => onSelect(chat.id)}
          className={`flex-row items-center py-3 active:opacity-55 ${inset}`}
          accessibilityRole="button"
          accessibilityState={{ selected }}
        >
          <View className="min-w-0 flex-1">
            <Text className="text-body text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
              {chat.title || chat.preview || 'Untitled'}
            </Text>
            <Text className="text-caption text-ink-muted dark:text-dark-ink-muted mt-0.5">
              {chat.agent_name ? `${chat.agent_name} · ` : ''}
              {new Date(sessionTime(chat)).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
            </Text>
          </View>
          {selected && !wide && <Icon name="check" size={20} color={colors.ink.secondary} />}
        </Pressable>
      );
    }
    if (item.key === 'new') {
      return (
        <View className="px-gutter pb-3">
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
    return (
      <View className={`flex-row items-center pl-gutter pr-3 ${key === 'chats' ? 'mt-5' : ''}`}>
        <Pressable
          onPress={() => setClosed((c) => ({ ...c, [key]: !c[key] }))}
          className="h-11 flex-1 flex-row items-center gap-1 active:opacity-55"
          accessibilityRole="button"
          accessibilityState={{ expanded: !closed[key] }}
        >
          <Text className="text-screen-sm text-ink-primary dark:text-dark-ink-primary">
            {key === 'chats' ? 'Chats' : 'Workspaces'}
          </Text>
          <Icon name={closed[key] ? 'chevron_right' : 'expand_more'} size={20} color={colors.ink.muted} />
        </Pressable>
        {key === 'workspaces' && (
          <IconButton icon="add" label="New workspace" onPress={() => onCreating(true)} />
        )}
      </View>
    );
  };

  const list = (
    <>
      {error && (
        <Text className="px-gutter pb-3 text-body text-status-error dark:text-dark-status-error">{error}</Text>
      )}
      {sessions ? (
        <FlatList
          data={rows}
          keyExtractor={(row) => row.key}
          renderItem={renderRow}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="pb-10"
        />
      ) : (
        !error && <ActivityIndicator className="mt-8" />
      )}
    </>
  );

  if (wide) {
    if (!visible) return null;
    return (
      <Pane>
        <SafeAreaView className="flex-1" edges={['top']}>{list}</SafeAreaView>
      </Pane>
    );
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View className="flex-1 bg-surface-page dark:bg-dark-surface-page">
        <View className="h-14 flex-row items-center justify-end pr-3">
          <IconButton icon="close" label="Close" onPress={onClose} />
        </View>
        {list}
      </View>
    </Modal>
  );
}
