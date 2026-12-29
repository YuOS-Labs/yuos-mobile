import '../global.css';

import { useEffect, useState } from 'react';
import { Alert, StatusBar, View } from 'react-native';
import { Slot, useRouter, useSegments } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { useColorScheme } from 'nativewind';
import * as SplashScreen from 'expo-splash-screen';
import { useAuthStore } from '../stores/authStore';
import { useBiometricLock } from '../hooks/useBiometricLock';
import { useSettingsStore } from '../stores/settingsStore';
import ErrorBoundary from '../components/ErrorBoundary';
import OfflineBanner from '../components/OfflineBanner';
import LockScreen from '../components/LockScreen';
import { ApprovalTaps } from '../components/notifications/ApprovalTaps';
import PrivacyShield from '../components/PrivacyShield';
import { useLockStore } from '../stores/lockStore';
import { CLOUD_SERVER, registerDirectOpener } from '../services/cloud';
import { openDirect } from '../services/relay/direct';
import { useToastStore } from '../stores/toastStore';

// restoreToken can start reading metadata immediately, even before the first screen mounts.
registerDirectOpener(openDirect);

// Native intentionally uses the platform system font (SF Pro on iOS, Roboto on
// Android). It resolves `fontWeight` against real weight faces, so the
// `font-medium` / `font-semibold` utilities work, and it brings Dynamic Type
// and optical sizing for free. Google Sans Flex, the Yu desktop font,
// is web-only (see _layout.web.tsx).

// Prevent splash screen from hiding until auth is ready
SplashScreen.preventAutoHideAsync().catch(() => {});

function AuthGate() {
  // Selected individually: this gate wraps the whole app.
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isLoading = useAuthStore((s) => s.isLoading);
  const signedIn = useAuthStore((s) => !!s.account);
  const hasDirect = useAuthStore((s) => s.computers.some((c) => !!c.direct));
  const canChoose = signedIn || hasDirect || !CLOUD_SERVER;
  const legacyRemoved = useAuthStore((s) => s.legacyPairingRemoved);
  const notice = useAuthStore((s) => s.bindingNotice);
  const restoreToken = useAuthStore((s) => s.restoreToken);
  const signingOut = useLockStore((s) => s.signOutState !== 'idle');
  const segments = useSegments();
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useBiometricLock();

  // Load the pairing first, then settings before first render
  useEffect(() => {
    async function init() {
      try {
        await restoreToken();
        await useSettingsStore.getState().loadSettings();
      } catch {
        console.warn('[AuthGate] Could not restore app settings.');
      } finally {
        setReady(true);
      }
    }
    init();
  }, []);

  useEffect(() => {
    if (!ready || isLoading || signingOut) return;
    const inAuth = segments[0] === '(auth)';
    const page = (segments as string[])[1];
    if (isAuthenticated) {
      if (inAuth) router.replace('/(tabs)');
    } else if (inAuth && page === 'lan') {
      // Saving the first direct computer updates the list before selection completes.
      return;
    } else if (canChoose) {
      if (!inAuth || (page !== 'computers' && !(page === 'account' && CLOUD_SERVER))) {
        router.replace('/(auth)/computers');
      }
    } else if (!inAuth || page !== 'login') {
      router.replace('/(auth)/login');
    }
  }, [isAuthenticated, canChoose, isLoading, ready, segments, signingOut, router]);

  const lockStatus = useLockStore((s) => s.status);

  useEffect(() => {
    if (!ready || isLoading || signingOut || lockStatus !== 'unlocked') return;
    if (legacyRemoved) {
      useAuthStore.setState({ legacyPairingRemoved: false });
      Alert.alert('Pair your computer again', 'The old server token has been removed. Scan a new QR code or enter your HTTPS address and a new 12-character pairing code.');
    }
    if (notice) {
      useAuthStore.setState({ bindingNotice: null });
      useToastStore.getState().show(notice === 'rebound'
        ? 'Cloud binding removed. This computer was linked again. Scan its new code to authorize this phone.'
        : 'Cloud binding removed.', 'warning', 8000);
    }
  }, [ready, isLoading, signingOut, lockStatus, legacyRemoved, notice]);

  // Apple-recommended app-lock pattern: keep the native splash screen up
  // until BOTH (a) the AuthGate has finished restoring auth & loading
  // settings, AND (b) the biometric lock decision is final. This prevents
  // the brief "flash of lock screen" / "flash of protected content" that
  // happens when JS catches up to the splash being hidden too early.
  // The Face ID system overlay can render over the splash, so cold-start
  // path with `locked` looks like splash → Face ID → app, no JS flash.
  useEffect(() => {
    if (!ready) return;
    if (lockStatus === 'pending') return;
    SplashScreen.hideAsync().catch(() => {});
  }, [ready, lockStatus]);

  // Safety net: if the lock decision somehow never resolves, hide the
  // splash after a generous grace period so the app isn't stuck on the
  // launch image forever.
  useEffect(() => {
    const t = setTimeout(() => {
      SplashScreen.hideAsync().catch(() => {});
    }, 3000);
    return () => clearTimeout(t);
  }, []);

  if (!ready) return null;
  // Block first paint until the biometric lock policy has decided. Prevents a
  // brief flash of protected content between mounting Slot and the lock
  // overlay appearing.
  if (lockStatus === 'pending') return null;

  // Keep the navigator mounted for replace(), but never reveal the previous
  // protected route while the signed-out redirect is still being committed.
  const leavingSession = !isAuthenticated &&
    (segments[0] !== '(auth)' || (!canChoose && (segments as string[])[1] === 'computers'));
  const hidden = leavingSession || lockStatus !== 'unlocked';
  return (
    <>
      <View
        style={{ flex: 1, opacity: hidden ? 0 : 1 }}
        pointerEvents={hidden ? 'none' : 'auto'}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      >
        <Slot />
      </View>
      <ApprovalTaps inAuth={segments[0] === '(auth)'} />
      <PrivacyShield />
      <LockScreen />
    </>
  );
}

/** Syncs the persisted color scheme preference with NativeWind's runtime */
function ColorSchemeSyncer() {
  const storedScheme = useSettingsStore((s) => s.colorScheme);
  const { setColorScheme } = useColorScheme();

  useEffect(() => {
    setColorScheme(storedScheme);
  }, [storedScheme]);

  return null;
}

export default function RootLayout() {
  const { colorScheme } = useColorScheme();
  const isDark = colorScheme === 'dark';

  // Fonts are embedded at build time by the `expo-font` config plugin
  // (see app.json), so there is no runtime font loading step to await —
  // auth restore now starts on the very first frame instead of queueing
  // behind a font round-trip.
  //
  // Splash hide is driven by AuthGate, which knows when auth has been
  // restored AND the biometric lock decision is final. This is the
  // Apple-recommended app-lock pattern: keep the splash up until the app
  // is in a final state (unlocked or showing Face ID), so users never see
  // a "flash of lock screen" on cold start.

  return (
    <GestureHandlerRootView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor="transparent"
        translucent
      />
      <KeyboardProvider>
        <ErrorBoundary>
          <ColorSchemeSyncer />
          <AuthGate />
          <OfflineBanner />
        </ErrorBoundary>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
