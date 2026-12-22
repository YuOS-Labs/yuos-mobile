import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import { useAuthStore } from '../stores/authStore';
import { useApprovalsStore } from '../stores/approvalsStore';

/** Keeps the pending approvals current while the screen is in front. */
export function useApprovals(intervalMs: number) {
  const computerId = useAuthStore((s) => s.computer?.id);
  const reviews = useApprovalsStore((s) => s.reviews);
  const computerOnly = useApprovalsStore((s) => s.computerOnly);
  const refresh = useApprovalsStore((s) => s.refresh);

  useFocusEffect(
    useCallback(() => {
      if (!computerId) return;
      refresh();
      const timer = setInterval(refresh, intervalMs);
      return () => clearInterval(timer);
    }, [computerId, intervalMs, refresh]),
  );

  return { reviews, computerOnly, refresh };
}
