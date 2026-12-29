import { router } from 'expo-router';
import { ConnectComputer } from '../../components/pairing/ConnectComputer';
import { useAuthStore } from '../../stores/authStore';

// Keep the route platform-neutral. Even the router's fallback resolves the web form on web.
export default function PairingScreen() {
  return (
    <ConnectComputer
      onCancel={() => router.canGoBack() ? router.back() : router.replace('/(auth)/login')}
      onComplete={() => {
        // A saved computer is still available if the first reconnect failed.
        // AuthGate takes a successful selection to the tabs.
        if (!useAuthStore.getState().isAuthenticated) router.replace('/(auth)/computers');
      }}
    />
  );
}
