import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import ReAnimated from 'react-native-reanimated';
import { Icon } from '../ui/Icon';
import { LoadError } from '../ui/LoadError';
import { rise, shrink } from '../ui/motion';
import { Empty, Hairline } from '../ui/quiet';
import { BoneRows } from '../ui/skeleton';
import { useThemeColors } from '../../hooks/useThemeColors';
import { when } from '../../lib/when';
import { getNotifications, markAllNotificationsRead, type YuNotification } from '../../services/api';

/** What the paired computer has posted: task results, reminders, alerts. */
export function useInbox() {
  const [items, setItems] = useState<YuNotification[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setItems((await getNotifications()).notifications);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load notifications.');
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const markAllRead = async () => {
    await markAllNotificationsRead();
    setItems((all) => all!.map((n) => ({ ...n, state: 'read' })));
  };

  return { items, error, load, markAllRead, unread: !!items?.some((n) => n.state === 'unread') };
}

export function NotificationInbox({ inbox: { items, error, load } }: { inbox: ReturnType<typeof useInbox> }) {
  const colors = useThemeColors();
  if (!items) return error ? <LoadError subject="notifications" message={error} onRetry={load} /> : <BoneRows />;
  if (!items.length) return <Empty icon="notifications">No notifications</Empty>;

  return items.map((n, index) => (
    <ReAnimated.View key={n.id} entering={rise(index)}>
      {index > 0 && <Hairline />}
      <View className="px-gutter py-3.5">
        {n.state === 'unread' && (
          <ReAnimated.View
            exiting={shrink}
            style={{ position: 'absolute', left: 10, top: 20, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary[500] }}
          />
        )}
        <View className="flex-row items-center gap-1.5">
          {n.severity === 'error' && <Icon name="error" size={18} color={colors.status.error} />}
          {n.severity === 'warning' && <Icon name="warning" size={18} color={colors.status.warning} />}
          <Text className="min-w-0 flex-1 text-[16px] font-semibold tracking-[-0.01em] text-ink-primary dark:text-dark-ink-primary" numberOfLines={2}>
            {n.title || n.body}
          </Text>
          <Text className="ml-2 text-[13px] text-ink-tertiary dark:text-dark-ink-tertiary">{when(new Date(n.created_at_ms))}</Text>
        </View>
        {!!n.title && (
          <Text className="mt-0.5 text-[14.5px] leading-[20px] text-ink-secondary dark:text-dark-ink-secondary">{n.body}</Text>
        )}
      </View>
    </ReAnimated.View>
  ));
}
