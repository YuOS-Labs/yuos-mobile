import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Camera } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import { BackHeader, ListRow, Pill, RowGroup } from '../../../components/ui/quiet';
import { useWide } from '../../../hooks/useWide';

interface PermissionResult {
  granted: boolean;
  canAskAgain: boolean;
}

const PERMISSIONS: {
  key: string;
  icon: 'photo_camera' | 'photo_library' | 'notifications';
  title: string;
  subtitle: string;
  get: () => Promise<PermissionResult>;
  request: () => Promise<PermissionResult>;
}[] = [
  {
    key: 'camera',
    icon: 'photo_camera',
    title: 'Camera',
    subtitle: 'Scan the pairing QR code and take photos to send',
    get: Camera.getCameraPermissionsAsync,
    request: Camera.requestCameraPermissionsAsync,
  },
  {
    key: 'photos',
    icon: 'photo_library',
    title: 'Photos',
    subtitle: 'Attach images to your messages',
    get: ImagePicker.getMediaLibraryPermissionsAsync,
    request: ImagePicker.requestMediaLibraryPermissionsAsync,
  },
  {
    key: 'notifications',
    icon: 'notifications',
    title: 'Notifications',
    subtitle: 'Show alerts from your computer',
    get: Notifications.getPermissionsAsync,
    request: Notifications.requestPermissionsAsync,
  },
];

export default function PermissionsScreen() {
  const wide = useWide();
  const [status, setStatus] = useState<Record<string, PermissionResult>>({});

  const refresh = useCallback(async () => {
    const entries = await Promise.all(PERMISSIONS.map(async (p) => [p.key, await p.get()] as const));
    setStatus(Object.fromEntries(entries));
  }, []);

  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const handlePress = async (permission: (typeof PERMISSIONS)[number]) => {
    const current = status[permission.key];
    if (current && !current.granted && current.canAskAgain) {
      await permission.request();
      refresh();
    } else {
      Linking.openSettings();
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-surface-page dark:bg-dark-surface-page">
      <BackHeader title="Permissions" onBack={wide ? undefined : () => router.back()} />
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <RowGroup>
          {PERMISSIONS.map((permission) => {
            const granted = status[permission.key]?.granted;
            return (
              <ListRow
                key={permission.key}
                icon={permission.icon}
                title={permission.title}
                subtitle={permission.subtitle}
                onPress={() => handlePress(permission)}
                right={
                  <Pill tone={granted ? 'success' : 'neutral'}>
                    {granted ? 'Allowed' : 'Not allowed'}
                  </Pill>
                }
              />
            );
          })}
        </RowGroup>
        <Text className="mx-gutter mt-3 text-caption text-ink-tertiary dark:text-dark-ink-tertiary">
          Tap a permission to allow it or open system settings.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}
