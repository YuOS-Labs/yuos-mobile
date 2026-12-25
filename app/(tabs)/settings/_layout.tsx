import { Stack } from 'expo-router';
import { SplitView } from '../../../components/layout/SplitView';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { useWide } from '../../../hooks/useWide';
import { SettingsHome } from './index';

export default function SettingsLayout() {
  const wide = useWide();
  const { surface } = useThemeColors();
  return (
    <SplitView pane={<SettingsHome />}>
      <Stack
        initialRouteName="index"
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: surface.page },
          animation: wide ? 'none' : 'slide_from_right',
          gestureEnabled: !wide,
        }}
      />
    </SplitView>
  );
}
