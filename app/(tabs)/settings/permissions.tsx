import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Text, View } from 'react-native';
import { Camera } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import { Page } from '../../../components/layout/Page';
import type { IconName } from '../../../components/ui/Icon';
import { Swap, Tick } from '../../../components/ui/motion';
import { ListRow, RowGroup } from '../../../components/ui/quiet';
import { useThemeColors } from '../../../hooks/useThemeColors';

interface Permission {
  granted: boolean;
  canAskAgain: boolean;
}

const PERMISSIONS: {
  key: string;
  icon: IconName;
  title: string;
  get: () => Promise<Permission>;
  request: () => Promise<Permission>;
}[] = [
  {
    key: 'camera',
    icon: 'photo_camera',
    title: 'Camera',
    get: Camera.getCameraPermissionsAsync,
    request: Camera.requestCameraPermissionsAsync,
  },
  {
    key: 'photos',
    icon: 'photo_library',
    title: 'Photos',
    get: ImagePicker.getMediaLibraryPermissionsAsync,
    request: ImagePicker.requestMediaLibraryPermissionsAsync,
  },
  {
    key: 'notifications',
    icon: 'notifications',
    title: 'Notifications',
    get: Notifications.getPermissionsAsync,
    request: Notifications.requestPermissionsAsync,
  },
];

export default function PermissionsScreen() {
  const colors = useThemeColors();
  const [status, setStatus] = useState<Record<string, Permission>>({});

  const refresh = useCallback(async () => {
    const entries = await Promise.all(PERMISSIONS.map(async (p) => [p.key, await p.get()] as const));
    setStatus(Object.fromEntries(entries));
  }, []);

  useEffect(() => {
    refresh();
    // They can be changed in the phone's settings meanwhile.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const change = async ({ key, request }: (typeof PERMISSIONS)[number]) => {
    if (status[key].granted || !status[key].canAskAgain) return Linking.openSettings();
    await request();
    refresh();
  };

  return (
    <Page title="Permissions" back="/(tabs)/settings">
      <RowGroup>
        {PERMISSIONS.map((permission) => {
          const { key, icon, title } = permission;
          return (
            <ListRow
              key={key}
              icon={icon}
              title={title}
              onPress={status[key] && (() => change(permission))}
              right={status[key] ? (
                <Swap id={String(status[key].granted)}>
                  {status[key].granted ? (
                    <Tick size={22} color={colors.status.success} />
                  ) : (
                    <View className="rounded-full px-3 py-1.5" style={{ backgroundColor: colors.glass.brandSoft }}>
                      <Text className="text-[13px] font-semibold" style={{ color: colors.glass.brandInk }}>Allow</Text>
                    </View>
                  )}
                </Swap>
              ) : null}
            />
          );
        })}
      </RowGroup>
    </Page>
  );
}
