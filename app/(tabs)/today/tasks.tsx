/** What the computer's agents are doing, and what they did. */
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import ReAnimated from 'react-native-reanimated';
import { useFocusEffect } from 'expo-router';
import { ApprovalCard, ComputerApprovals } from '../../../components/approvals/ApprovalCard';
import { Page } from '../../../components/layout/Page';
import { Button } from '../../../components/ui/button';
import { Icon, type IconName } from '../../../components/ui/Icon';
import { LoadError } from '../../../components/ui/LoadError';
import { MOVE, Swap, rise } from '../../../components/ui/motion';
import { Empty, Hairline } from '../../../components/ui/quiet';
import { BoneRows } from '../../../components/ui/skeleton';
import { YuMark } from '../../../components/ui/YuMark';
import { useApprovals } from '../../../hooks/useApprovals';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { when } from '../../../lib/when';
import { listTasks, stopTask, type AgentTask } from '../../../services/api';

const REFRESH_MS = 4000;
const ACTIVE = new Set(['running', 'queued', 'waiting', 'waiting_approval']);

export default function AgentTasksScreen() {
  const { status: tones, ink } = useThemeColors();
  const { reviews, computerOnly, refresh } = useApprovals(REFRESH_MS);
  const [tasks, setTasks] = useState<AgentTask[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setTasks((await listTasks()).tasks);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  // A decided request changes what its task is doing.
  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, REFRESH_MS);
      return () => clearInterval(timer);
    }, [load, reviews.length]),
  );

  const stop = async (id: string) => {
    await stopTask(id).catch(() => {});
    load();
  };

  const look = (status: string): { label: string; icon: IconName; color: string } => {
    if (status === 'ok') return { label: 'Done', icon: 'check_circle', color: tones.success };
    if (status === 'error') return { label: 'Failed', icon: 'error', color: tones.error };
    if (status === 'running') return { label: 'Running', icon: 'autorenew', color: ink.primary };
    if (ACTIVE.has(status)) return { label: 'Waiting', icon: 'schedule', color: tones.warning };
    return { label: status.charAt(0).toUpperCase() + status.slice(1), icon: 'do_not_disturb_on', color: ink.muted };
  };

  return (
    <Page title="Agent Tasks" back="/(tabs)/today" onRefresh={() => Promise.all([load(), refresh()])}>
      {reviews.map((review) => (
        <ReAnimated.View key={review.id} layout={MOVE}><ApprovalCard review={review} /></ReAnimated.View>
      ))}
      <ComputerApprovals labels={computerOnly} />
      {!tasks ? (
        failed ? <LoadError subject="tasks" onRetry={load} /> : <BoneRows />
      ) : tasks.length === 0 && reviews.length === 0 && computerOnly.length === 0 ? (
        <Empty icon="bolt">No tasks yet</Empty>
      ) : tasks.map((task, index) => {
        const { label, icon, color } = look(task.status);
        return (
          <ReAnimated.View key={task.id} entering={rise(index)} layout={MOVE}>
            {index > 0 && <Hairline />}
            <View className="min-h-[66px] flex-row items-center gap-3.5 px-gutter py-3">
              <Swap id={task.status}>
                {task.status === 'running' ? <YuMark thinking size={22} /> : <Icon name={icon} size={22} color={color} />}
              </Swap>
              <View className="min-w-0 flex-1">
                <Text className="text-[16px] tracking-[-0.01em] text-ink-primary dark:text-dark-ink-primary" numberOfLines={2}>
                  {task.title || 'Untitled task'}
                </Text>
                <Text className="mt-0.5 text-[13px] text-ink-tertiary dark:text-dark-ink-tertiary" numberOfLines={2}>
                  {[label, when(new Date(task.created_at)), task.error].filter(Boolean).join(' · ')}
                </Text>
              </View>
              {ACTIVE.has(task.status) && <Button variant="secondary" size="sm" onPress={() => stop(task.id)}>Stop</Button>}
            </View>
          </ReAnimated.View>
        );
      })}
    </Page>
  );
}
