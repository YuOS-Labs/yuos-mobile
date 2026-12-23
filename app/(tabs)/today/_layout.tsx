import { Stack } from 'expo-router';
import { SplitView, useOpenPage } from '../../../components/layout/SplitView';
import { useWide } from '../../../hooks/useWide';
import { TodayHome } from './index';
import { NotesHome } from './notes';

export default function TodayLayout() {
  const wide = useWide();
  const page = useOpenPage('today');
  return (
    <SplitView pane={page === 'notes' || page === 'note' ? <NotesHome /> : <TodayHome />}>
      <Stack
        initialRouteName="index"
        screenOptions={{
          headerShown: false,
          animation: wide ? 'none' : 'slide_from_right',
          gestureEnabled: !wide,
        }}
      />
    </SplitView>
  );
}
