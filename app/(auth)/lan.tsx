import { useState } from 'react';
import {
  View,
  Text,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Pressable,
} from 'react-native';
import { Icon } from '../../components/ui/Icon';
import * as Haptics from 'expo-haptics';
import { useCameraPermissions } from 'expo-camera';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { cn } from '../../lib/utils';
import { UnderlineField } from '../../components/ui/UnderlineField';
import { BackHeader, ScreenHeader } from '../../components/ui/quiet';
import { QrScanner } from '../../components/QrScanner';
import { useAuthStore } from '../../stores/authStore';
import { useThemeColors } from '../../hooks/useThemeColors';

/** Accepts `{"url": "...", "code": "..."}` or `yuos://pair?url=...&code=...`. */
function parsePairingPayload(data: string): { url: string; code: string } | null {
  try {
    const json = JSON.parse(data);
    if (json?.url && json?.code) return { url: json.url, code: json.code };
  } catch {
    const query = data.split('?')[1];
    if (query) {
      const params = new URLSearchParams(query);
      const url = params.get('url');
      const code = params.get('code');
      if (url && code) return { url, code };
    }
  }
  return null;
}

/** Direct connection to `yu agent serve` on the same network. */
export default function LanPairingScreen() {
  const colors = useThemeColors();
  const pair = useAuthStore((s) => s.pair);

  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [codeVisible, setCodeVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();

  const connect = async (url = address, secret = code) => {
    if (!url.trim() || !secret.trim()) return;
    setLoading(true);
    setError('');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await pair(url.trim(), secret.trim());
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(e instanceof Error ? e.message : 'Could not connect to your computer.');
    } finally {
      setLoading(false);
    }
  };

  const startScan = async () => {
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) {
        setError('Camera access is needed to scan the pairing QR code.');
        return;
      }
    }
    setScanning(true);
  };

  const handleScanned = (data: string) => {
    const payload = parsePairingPayload(data);
    if (!payload) return false;
    setAddress(payload.url);
    setCode(payload.code);
    connect(payload.url, payload.code);
    return true;
  };

  const canSubmit = !loading && !!address.trim() && !!code.trim();

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      {Platform.OS === 'web' ? (
        <ScreenHeader title="Yu" />
      ) : (
        <BackHeader title="Local network" onBack={() => router.back()} />
      )}
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerClassName="w-full max-w-md flex-grow self-center px-gutter pt-6"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View>
            <Text className="mb-8 text-[13px] leading-[19px] text-ink-tertiary dark:text-dark-ink-tertiary">
              Run `yu agent serve` on your Yu OS computer, then enter its address and pairing code.
            </Text>

            {error ? (
              <Animated.View
                entering={FadeIn.duration(300)}
                className="mb-5 flex-row items-center gap-2 rounded-xl border border-status-error-border dark:border-dark-status-error-border bg-status-error-light dark:bg-dark-status-error-light p-3"
              >
                <Icon name="error" size={18} color={colors.status.error} />
                <Text className="flex-1 text-[13px] text-status-error-text dark:text-dark-status-error-text">
                  {error}
                </Text>
              </Animated.View>
            ) : null}

            <View className="mb-5">
              <UnderlineField
                label="Computer address"
                leadingIcon="computer"
                value={address}
                onChangeText={setAddress}
                placeholder="http://192.168.1.20:7878"
                placeholderTextColor={colors.ink.muted}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="next"
              />
            </View>

            <View className="mb-4">
              <UnderlineField
                label="Pairing code"
                leadingIcon="vpn_key"
                value={code}
                onChangeText={setCode}
                secureTextEntry={!codeVisible}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="go"
                onSubmitEditing={() => connect()}
                trailing={
                  <Pressable
                    onPress={() => setCodeVisible(!codeVisible)}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={codeVisible ? 'Hide pairing code' : 'Show pairing code'}
                  >
                    <Icon
                      name={codeVisible ? 'visibility_off' : 'visibility'}
                      size={20}
                      color={colors.ink.muted}
                    />
                  </Pressable>
                }
              />
            </View>

            <Pressable
              onPress={() => connect()}
              disabled={!canSubmit}
              className={cn(
                'mt-2 h-[52px] items-center justify-center rounded-xl bg-glass-solid dark:bg-dark-glass-solid',
                !canSubmit && 'opacity-40',
              )}
              accessibilityRole="button"
              accessibilityLabel="Connect"
            >
              <Text className="text-base font-semibold text-surface-page dark:text-dark-surface-page">
                {loading ? 'Connecting…' : 'Connect'}
              </Text>
            </Pressable>

            {Platform.OS !== 'web' ? (
              <Pressable
                onPress={startScan}
                disabled={loading}
                className="mt-3 h-[52px] flex-row items-center justify-center gap-2 rounded-xl border border-border dark:border-dark-border"
                accessibilityRole="button"
                accessibilityLabel="Scan QR code"
              >
                <Icon name="qr_code_scanner" size={20} color={colors.ink.primary} />
                <Text className="text-base font-semibold text-ink-primary dark:text-dark-ink-primary">
                  Scan QR code
                </Text>
              </Pressable>
            ) : null}

            <Text className="mt-6 text-center text-[11.5px] leading-[17px] text-ink-muted dark:text-dark-ink-muted">
              The pairing code is stored in ~/.local/share/yuos/apps/desktop-shell/agent/web/serve.token on your computer.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <QrScanner visible={scanning} onClose={() => setScanning(false)} onScan={handleScanned} />
    </SafeAreaView>
  );
}
