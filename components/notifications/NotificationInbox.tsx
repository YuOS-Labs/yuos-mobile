import { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable, ActivityIndicator } from 'react-native';
import { Icon, type IconName } from '../ui/Icon';
import { getNotifications, markAllNotificationsRead, type YuNotification } from '../../services/api';
import { useThemeColors } from '../../hooks/useThemeColors';

/** Notifications the paired computer has posted (task results, reminders, alerts). */
export function NotificationInbox() {
  const colors = useThemeColors();
  const [items, setItems] = useState<YuNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const resp = await getNotifications();
      setItems(resp.notifications);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const markAllRead = async () => {
    await markAllNotificationsRead();
    setItems((prev) => prev.map((n) => ({ ...n, state: 'read' })));
  };

  if (loading) {
    return <ActivityIndicator className="mt-8" size="small" color={colors.primary[600]} />;
  }

  if (error) {
    return (
      <Pressable onPress={load} className="mt-8 items-center">
        <Text className="text-sm text-ink-tertiary dark:text-dark-ink-tertiary">{error}</Text>
        <Text className="mt-2 text-sm font-semibold text-primary-600">Retry</Text>
      </Pressable>
    );
  }

  const unread = items.filter((n) => n.state === 'unread').length;

  return (
    <View>
      <View className="mb-2.5 ml-1 flex-row items-center justify-between">
        <Text className="text-xs font-semibold uppercase tracking-widest text-ink-tertiary dark:text-dark-ink-tertiary">
          From your computer
        </Text>
        {unread > 0 ? (
          <Pressable onPress={markAllRead} hitSlop={8} accessibilityRole="button">
            <Text className="text-xs font-semibold text-primary-600">Mark all read</Text>
          </Pressable>
        ) : null}
      </View>
      <View className="overflow-hidden rounded-2xl border border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised">
        {items.length === 0 ? (
          <Text className="p-4 text-sm text-ink-tertiary dark:text-dark-ink-tertiary">
            No notifications yet.
          </Text>
        ) : (
          items.map((n, i) => (
            <View
              key={n.id}
              className={`flex-row gap-3 p-4 ${i > 0 ? 'border-t border-border-subtle dark:border-dark-border-subtle' : ''}`}
            >
              <Icon
                name={n.severity === 'error' ? 'error' : n.severity === 'warning' ? 'warning' : 'notifications'}
                size={20}
                color={n.state === 'unread' ? colors.primary[600] : colors.ink.muted}
              />
              <View className="flex-1">
                {n.title ? (
                  <Text className="text-sm font-semibold text-ink-primary dark:text-dark-ink-primary">{n.title}</Text>
                ) : null}
                <Text className="text-sm text-ink-secondary dark:text-dark-ink-secondary">{n.body}</Text>
                <Text className="mt-1 text-xs text-ink-muted dark:text-dark-ink-muted">
                  {new Date(n.created_at_ms).toLocaleString()}
                </Text>
              </View>
            </View>
          ))
        )}
      </View>
    </View>
  );
}
