import { useEffect, useState } from 'react';
import { Modal, View, Text, FlatList, Pressable, ActivityIndicator } from 'react-native';
import { Icon } from '../ui/Icon';
import { listSessions, type SessionSummary } from '../../services/api';
import { getChatSessionId } from '../../services/tokenStorage';
import { useThemeColors } from '../../hooks/useThemeColors';

interface Props {
  visible: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
}

const time = (s: SessionSummary) => new Date(s.updated_at ?? s.created_at ?? 0).getTime();

export function SessionList({ visible, onClose, onSelect }: Props) {
  const colors = useThemeColors();
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    getChatSessionId().then(setCurrent);
    listSessions()
      .then((r) => setSessions(r.sessions.filter((s) => !s.deleted && !s.archived).sort((a, b) => time(b) - time(a))))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [visible]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View className="flex-1 bg-surface-page dark:bg-dark-surface-page">
        <View className="h-14 flex-row items-center justify-between px-gutter">
          <Text className="text-screen-sm text-ink-primary dark:text-dark-ink-primary">Chats</Text>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
            <Icon name="close" size={22} color={colors.ink.secondary} />
          </Pressable>
        </View>
        {error ? (
          <Text className="px-gutter py-6 text-body text-ink-tertiary dark:text-dark-ink-tertiary">{error}</Text>
        ) : !sessions ? (
          <ActivityIndicator className="mt-8" />
        ) : (
          <FlatList
            data={sessions}
            keyExtractor={(s) => s.id}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => onSelect(item.id)}
                className="flex-row items-center px-gutter py-3 border-b border-border-subtle dark:border-dark-border-subtle active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
              >
                <View className="flex-1">
                  <Text className="text-body text-ink-primary dark:text-dark-ink-primary" numberOfLines={1}>
                    {item.title || 'Untitled'}
                  </Text>
                  <Text className="text-caption text-ink-muted dark:text-dark-ink-muted mt-0.5">
                    {new Date(time(item)).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  </Text>
                </View>
                {item.id === current && <Icon name="check" size={20} color={colors.ink.secondary} />}
              </Pressable>
            )}
          />
        )}
      </View>
    </Modal>
  );
}
