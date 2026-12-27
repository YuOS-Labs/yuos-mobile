import { View } from 'react-native';
import { Stack } from 'expo-router';
import { ToastContainer } from '../../components/ui/Toast';

export default function AuthLayout() {
  return (
    <View style={{ flex: 1 }}>
      <ToastContainer />
      <Stack screenOptions={{ headerShown: false }} />
    </View>
  );
}
