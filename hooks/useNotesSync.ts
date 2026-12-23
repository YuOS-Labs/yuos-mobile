/** Follows the computer's notes while a notes screen is in front. */
import { useCallback } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useNoteStore } from '../stores/noteStore';

const INTERVAL_MS = 4000;

export function useNotesSync(onError: (error: unknown) => void) {
  useFocusEffect(
    useCallback(() => {
      const { refresh, refreshWorkspaces, save } = useNoteStore.getState();
      const update = () => {
        refresh().catch(onError);
        refreshWorkspaces().catch(() => {});
      };
      update();
      const timer = setInterval(() => {
        if (AppState.currentState !== 'active') return;
        // Text that couldn't be saved earlier, for example while offline.
        for (const [id, content] of Object.entries(useNoteStore.getState().drafts)) save(id, content).catch(() => {});
        refresh().catch(() => {});
      }, INTERVAL_MS);
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') update();
      });
      return () => {
        clearInterval(timer);
        subscription.remove();
      };
    }, [onError]),
  );
}
