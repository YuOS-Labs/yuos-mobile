import { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, Pressable, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { router } from 'expo-router';
import { useApprovals } from '../../../hooks/useApprovals';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { ApprovalCard, ComputerApprovals } from '../../../components/approvals/ApprovalCard';
import TodayLoadError from '../../../components/today/TodayLoadError';
import { listTasks, stopTask, type AgentTask } from '../../../services/api';

const ACTIVE = new Set(['running', 'queued', 'waiting', 'waiting_approval']);

function statusInfo(status: string): { label: string; color: string; icon: IconName } {
  if (status === 'ok') return { label: 'Done', color: '#059669', icon: 'check_circle' };
  if (status === 'running') return { label: 'Running', color: '#2563EB', icon: 'autorenew' };
  if (ACTIVE.has(status)) return { label: 'Waiting', color: '#D97706', icon: 'schedule' };
  if (status === 'error') return { label: 'Failed', color: '#DC2626', icon: 'error' };
  return { label: status.charAt(0).toUpperCase() + status.slice(1), color: '#9CA3AF', icon: 'do_not_disturb_on' };
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export default function AgentTasksScreen() {
  const wide = useWide();
  const colors = useThemeColors();
  const { reviews, computerOnly, refresh } = useApprovals(4000);
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await listTasks();
      setTasks(res.tasks);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // A decided request changes what its task is doing.
  useEffect(() => { load(); }, [load, reviews.length]);

  const stop = async (id: string) => {
    await stopTask(id).catch(() => {});
    load();
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page" edges={['top']}>
      <View className="w-full max-w-column self-center flex-row items-center gap-3 px-4 py-3">
        {!wide && (
          <Pressable
            onPress={() => router.back()}
            className="h-10 w-10 items-center justify-center rounded-full active:bg-surface-sunken dark:active:bg-dark-surface-sunken"
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Icon name="arrow_back" size={24} color={colors.ink.primary} />
          </Pressable>
        )}
        <View className="flex-1">
          <Text className="text-xl font-bold text-ink-primary dark:text-dark-ink-primary">Agent Tasks</Text>
          <Text className="text-sm text-ink-tertiary dark:text-dark-ink-tertiary">
            {tasks.filter((t) => ACTIVE.has(t.status)).length} active
          </Text>
        </View>
      </View>

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={colors.ink.tertiary} />
        </View>
      ) : error ? (
        <TodayLoadError subject="tasks" onRetry={load} />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerClassName="w-full max-w-column self-center"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); refresh(); load(); }} tintColor={colors.ink.tertiary} />}
        >
          {reviews.map((review) => <ApprovalCard key={review.id} review={review} />)}
          <ComputerApprovals labels={computerOnly} />
          {tasks.length === 0 && reviews.length === 0 && computerOnly.length === 0 && (
            <Text className="mt-16 text-center text-body text-ink-tertiary dark:text-dark-ink-tertiary">No tasks yet</Text>
          )}
          {tasks.map((task) => {
            const s = statusInfo(task.status);
            return (
              <View
                key={task.id}
                className="mx-4 mb-3 flex-row items-center rounded-xl border border-border-subtle bg-surface-raised p-4 dark:border-dark-border-subtle dark:bg-dark-surface-raised"
              >
                <Icon name={s.icon} size={22} color={s.color} style={{ marginRight: 12 }} />
                <View className="flex-1">
                  <Text className="text-body-medium text-ink-primary dark:text-dark-ink-primary" numberOfLines={2}>
                    {task.title || 'Untitled task'}
                  </Text>
                  <Text className="mt-0.5 text-caption text-ink-secondary dark:text-dark-ink-secondary" numberOfLines={2}>
                    {s.label} · {formatTime(task.created_at)}{task.error ? ` · ${task.error}` : ''}
                  </Text>
                </View>
                {ACTIVE.has(task.status) && (
                  <Pressable
                    onPress={() => stop(task.id)}
                    accessibilityRole="button"
                    accessibilityLabel="Stop task"
                    className="ml-2 rounded-lg px-3 py-1.5 active:bg-status-error-bg dark:active:bg-dark-status-error-bg"
                  >
                    <Text style={{ color: colors.status.error, fontSize: 13, fontWeight: '500' }}>Stop</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
          <View className="h-24" />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
