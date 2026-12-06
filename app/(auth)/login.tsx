import { useState } from 'react';
import {
  View,
  Text,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Pressable,
  Image,
  Modal,
} from 'react-native';
import { Icon, type IconName } from '../../components/ui/Icon';
import * as Haptics from 'expo-haptics';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cn } from '../../lib/utils';
import { UnderlineField } from '../../components/ui/UnderlineField';
import { useAuthStore } from '../../stores/authStore';
import { useThemeColors } from '../../hooks/useThemeColors';

const YU_LOGO = require('../../assets/icon.png');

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

export default function LoginScreen() {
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

  const handleScanned = ({ data }: { data: string }) => {
    const payload = parsePairingPayload(data);
    if (!payload) return;
    setScanning(false);
    setAddress(payload.url);
    setCode(payload.code);
    connect(payload.url, payload.code);
  };

  const canSubmit = !loading && !!address.trim() && !!code.trim();

  return (
    <View className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerClassName="flex-grow justify-center p-5 pt-16"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Animated.View
            entering={FadeInDown.duration(400)}
            className="rounded-3xl border border-border-subtle dark:border-dark-border-subtle bg-surface-raised dark:bg-dark-surface-raised p-6 shadow-lg"
          >
            <View className="mb-7 mt-6">
              <View className="mb-6 h-14 w-14 overflow-hidden rounded-2xl border border-border-subtle dark:border-dark-border-subtle">
                <Image
                  source={YU_LOGO}
                  style={{ width: 56, height: 56 }}
                  resizeMode="contain"
                  accessibilityLabel="Yu logo"
                />
              </View>
              <Text className="text-screen text-ink-primary dark:text-dark-ink-primary">
                Connect to your computer
              </Text>
              <Text className="mt-2 text-[13px] leading-[19px] text-ink-tertiary dark:text-dark-ink-tertiary">
                Run `yu agent serve` on your Yu OS computer, then enter its address and pairing code.
              </Text>
            </View>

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
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal visible={scanning} animationType="slide" onRequestClose={() => setScanning(false)}>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={scanning ? handleScanned : undefined}
          />
          <SafeAreaView edges={['top']} style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
            <Pressable
              onPress={() => setScanning(false)}
              hitSlop={12}
              style={{ margin: 16, alignSelf: 'flex-start' }}
              accessibilityRole="button"
              accessibilityLabel="Close scanner"
            >
              <Icon name="close" size={30} color="#FFFFFF" />
            </Pressable>
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}
