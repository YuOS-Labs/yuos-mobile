import { Stack } from 'expo-router';
import { colors } from '../../../constants/colors';

export default function SettingsLayout() {
  return (
    <Stack
      initialRouteName="index"
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.surface.page },
        animation: 'slide_from_right',
      }}
    />
  );
}
