/** Follows the computer's calendar while a screen that shows it is in front. */
import { useCallback } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { today } from '../lib/calendar/dates';
import { useCalendarStore } from '../stores/calendarStore';

const INTERVAL_MS = 4000;

let date = today();

/** Once another day has begun everything is drawn again, and what showed the last one moves on. */
function turn() {
  if (date === today()) return;
  const { day, events, show } = useCalendarStore.getState();
  useCalendarStore.setState({ events: [...events] });
  if (day === date) show(today());
  date = today();
}

export function useCalendarSync() {
  useFocusEffect(
    useCallback(() => {
      const { refresh, refreshWorkspaces } = useCalendarStore.getState();
      const update = () => {
        turn();
        refresh().catch(() => {});
        refreshWorkspaces().catch(() => {});
      };
      update();
      const timer = setInterval(() => {
        if (AppState.currentState !== 'active') return;
        turn();
        refresh().catch(() => {});
      }, INTERVAL_MS);
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') update();
      });
      return () => {
        clearInterval(timer);
        subscription.remove();
      };
    }, []),
  );
}
