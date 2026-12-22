/**
 * AttachmentSheet — bottom sheet with camera, files and a strip of recent
 * photos that toggle in and out of the message.
 * Slides up from the bottom when the "+" button is tapped.
 */
import { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  Pressable,
  FlatList,
  Animated,
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { Icon, type IconName } from '../ui/Icon';
import * as MediaLibrary from 'expo-media-library';
import { useThemeColors } from '../../hooks/useThemeColors';
import type { LibraryAsset } from '../../hooks/useImagePicker';

const THUMB_SIZE = 80;
const SHEET_HEIGHT = 140;

interface Props {
  visible: boolean;
  onClose: () => void;
  onTakePhoto: () => void;
  onPickFromLibrary: () => void;
  onPickFiles: () => void;
  onToggleAsset: (asset: LibraryAsset) => void;
  selectedAssets: string[];
  maxSelectable: number;
}

export function AttachmentSheet({
  visible,
  onClose,
  onTakePhoto,
  onPickFromLibrary,
  onPickFiles,
  onToggleAsset,
  selectedAssets,
  maxSelectable,
}: Props) {
  const colors = useThemeColors();
  const [recentPhotos, setRecentPhotos] = useState<LibraryAsset[]>([]);
  const [hasPermission, setHasPermission] = useState(false);
  const slideAnim = useRef(new Animated.Value(SHEET_HEIGHT)).current;

  // Load recent photos when sheet opens
  useEffect(() => {
    if (!visible) return;
    (async () => {
      if (Platform.OS === 'web') return;
      const { status } = await MediaLibrary.requestPermissionsAsync();
      if (status !== 'granted') {
        setHasPermission(false);
        return;
      }
      setHasPermission(true);

      const { assets } = await MediaLibrary.getAssetsAsync({
        first: 30,
        mediaType: 'photo',
        sortBy: [MediaLibrary.SortBy.creationTime],
      });
      setRecentPhotos(assets.map(({ id, uri, width, height }) => ({ id, uri, width, height })));
    })();
  }, [visible]);

  // Animate slide in/out
  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: visible ? 0 : SHEET_HEIGHT,
      useNativeDriver: true,
      tension: 100,
      friction: 15,
    }).start();
  }, [visible]);

  if (!visible) return null;

  const handleTakePhoto = () => {
    onClose();
    onTakePhoto();
  };

  const handlePickAll = () => {
    onClose();
    onPickFromLibrary();
  };

  const handlePickFiles = () => {
    onClose();
    onPickFiles();
  };

  const tile = (icon: IconName, label: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      className="items-center justify-center rounded-xl bg-surface-muted dark:bg-dark-surface-muted"
      style={{ width: THUMB_SIZE, height: THUMB_SIZE }}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Icon name={icon} size={28} color={colors.ink.secondary} />
    </Pressable>
  );

  return (
    <Animated.View
      style={{
        transform: [{ translateY: slideAnim }],
        height: SHEET_HEIGHT,
        overflow: 'hidden',
      }}
      className="bg-surface-page dark:bg-dark-surface-page border-t border-border-subtle dark:border-dark-border"
    >
      {/* Header row */}
      <View className="flex-row items-center justify-between px-4 pt-2 pb-1">
        <Text className="text-body font-semibold text-ink-primary dark:text-dark-ink-primary">
          Photos
        </Text>
        <Pressable onPress={handlePickAll}>
          <Text className="text-body font-medium text-primary-500 dark:text-dark-primary-500">
            All Photos
          </Text>
        </Pressable>
      </View>

      {/* Photo strip */}
      <FlatList
        horizontal
        data={recentPhotos}
        extraData={selectedAssets}
        keyExtractor={(item) => item.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 6, gap: 8 }}
        ListHeaderComponent={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {tile('photo_camera', 'Take photo', handleTakePhoto)}
            {tile('attach_file', 'Choose files', handlePickFiles)}
          </View>
        }
        renderItem={({ item }) => {
          const selected = selectedAssets.includes(item.id);
          const disabled = !selected && maxSelectable <= 0;
          return (
            <Pressable
              onPress={() => onToggleAsset(item)}
              disabled={disabled}
              style={{ opacity: disabled ? 0.4 : 1 }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected }}
            >
              <Image
                source={{ uri: item.uri }}
                style={{ width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: 12 }}
                contentFit="cover"
                recyclingKey={item.id}
              />
              {selected && (
                <View
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 6,
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    backgroundColor: '#fff',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="check_circle.fill" size={22} color={colors.primary[500]} />
                </View>
              )}
            </Pressable>
          );
        }}
        ListEmptyComponent={
          !hasPermission ? (
            <View className="items-center justify-center px-4" style={{ height: THUMB_SIZE }}>
              <Text className="text-caption text-ink-muted dark:text-dark-ink-muted">
                Allow photo access to see recent photos
              </Text>
            </View>
          ) : null
        }
      />
    </Animated.View>
  );
}
