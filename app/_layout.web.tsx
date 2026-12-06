import '../global.css';

import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Slot, useRouter, useSegments } from 'expo-router';
import { useColorScheme } from 'nativewind';
import { Asset } from 'expo-asset';
import { useAuthStore } from '../stores/authStore';
import { useSettingsStore } from '../stores/settingsStore';
import ErrorBoundary from '../components/ErrorBoundary';

/**
 * Web-only root layout.
 *
 * Excludes native-only modules (biometric lock, push notifications) that
 * don't work in a browser environment.
 */

function WebAuthGate() {
  // Selected individually — see the note in _layout.tsx.
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isLoading = useAuthStore((s) => s.isLoading);
  const restoreToken = useAuthStore((s) => s.restoreToken);
  const segments = useSegments();
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    async function init() {
      try {
        await restoreToken();
        await useSettingsStore.getState().loadSettings({
          userId: useAuthStore.getState().computer?.id ?? null,
        });
      } catch {
        // continue regardless
      } finally {
        setReady(true);
      }
    }
    init();
  }, []);

  useEffect(() => {
    if (!ready || isLoading) return;

    const inAuth = segments[0] === '(auth)';
    if (!isAuthenticated && !inAuth) {
      router.replace('/(auth)/login');
    } else if (isAuthenticated && inAuth) {
      router.replace('/(tabs)');
    }
  }, [isAuthenticated, isLoading, ready, segments]);

  if (!ready) return null;

  return <Slot />;
}

function ColorSchemeSyncer() {
  const storedScheme = useSettingsStore((s) => s.colorScheme);
  const { setColorScheme } = useColorScheme();

  useEffect(() => {
    setColorScheme(storedScheme);
  }, [storedScheme]);

  return null;
}

const SANS_FACES: Record<string, number> = {
  400: require('../assets/fonts/GoogleSansFlex-400.ttf'),
  500: require('../assets/fonts/GoogleSansFlex-500.ttf'),
  600: require('../assets/fonts/GoogleSansFlex-600.ttf'),
  700: require('../assets/fonts/GoogleSansFlex-700.ttf'),
};

export default function WebRootLayout() {
  const [fontsLoaded, setFontsLoaded] = useState(false);

  useEffect(() => {
    const faces = Object.entries(SANS_FACES)
      .map(([weight, mod]) => `@font-face{font-family:'Google Sans Flex';font-weight:${weight};font-display:swap;src:url(${Asset.fromModule(mod).uri}) format('truetype');}`)
      .join('') +
      `@font-face{font-family:'MaterialSymbolsRounded';font-display:block;src:url(${Asset.fromModule(require('../assets/fonts/MaterialSymbolsRounded.ttf')).uri}) format('truetype');}`+
      // RN Text/TextInput default to the system stack; icons set fontFamily inline, so they win.
      `#root [class*="css-"]{font-family:'Google Sans Flex',system-ui,sans-serif;}`;
    const style = document.createElement('style');
    style.textContent = faces;
    document.head.appendChild(style);
    Promise.all([
      ...Object.keys(SANS_FACES).map((w) => document.fonts.load(`${w} 16px 'Google Sans Flex'`)),
      document.fonts.load(`24px 'MaterialSymbolsRounded'`),
    ])
      .finally(() => setFontsLoaded(true));
  }, []);

  if (!fontsLoaded) return null;

  return (
    <View style={{ flex: 1 }}>
      <ErrorBoundary>
        <ColorSchemeSyncer />
        <WebAuthGate />
      </ErrorBoundary>
    </View>
  );
}
