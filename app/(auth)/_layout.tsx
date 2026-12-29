import { Platform, View } from 'react-native';
import { Stack } from 'expo-router';
import { ToastContainer } from '../../components/ui/Toast';

export default function AuthLayout() {
  return (
    <View style={{ flex: 1 }}>
      <ToastContainer />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={Platform.OS !== 'web'}>
          <Stack.Screen name="login" />
          <Stack.Screen name="computers" />
          <Stack.Screen name="account" />
        </Stack.Protected>
        <Stack.Screen name="lan" />
      </Stack>
    </View>
  );
}
