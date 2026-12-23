import { Stack } from 'expo-router';
import { SplitView } from '../../../components/layout/SplitView';
import { colors } from '../../../constants/colors';
import { useWide } from '../../../hooks/useWide';
import { SettingsHome } from './index';

export default function SettingsLayout() {
  const wide = useWide();
  return (
    <SplitView pane={<SettingsHome />}>
      <Stack
        initialRouteName="index"
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.surface.page },
          animation: wide ? 'none' : 'slide_from_right',
          gestureEnabled: !wide,
        }}
      />
    </SplitView>
  );
}
