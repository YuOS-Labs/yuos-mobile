/**
 * AttachmentSheet — ChatGPT-style bottom sheet with camera + recent photos strip.
 * Slides up from the bottom when the "+" button is tapped.
 */
import { useEffect, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  Pressable,
  Image,
  FlatList,
  Animated,
  Dimensions,
  Platform,
} from 'react-native';
import { Icon, type IconName } from '../ui/Icon';
import * as MediaLibrary from 'expo-media-library';
import { useThemeColors } from '../../hooks/useThemeColors';

const THUMB_SIZE = 80;
const SHEET_HEIGHT = 140;
const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface Props {
  visible: boolean;
  onClose: () => void;
  onTakePhoto: () => void;
  onPickFromLibrary: () => void;
  onSelectAsset: (uri: string) => void;
  maxSelectable: number;
}

interface RecentPhoto {
  id: string;
  uri: string;
}

export function AttachmentSheet({
  visible,
  onClose,
  onTakePhoto,
  onPickFromLibrary,
  onSelectAsset,
  maxSelectable,
}: Props) {
  const colors = useThemeColors();
  const [recentPhotos, setRecentPhotos] = useState<RecentPhoto[]>([]);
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

      const photos = await Promise.all(
        assets.map(async (asset) => {
          const info = await MediaLibrary.getAssetInfoAsync(asset);
          return { id: asset.id, uri: info.localUri || asset.uri };
        }),
      );
      setRecentPhotos(photos);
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

  const handleSelectPhoto = (uri: string) => {
    onClose();
    onSelectAsset(uri);
  };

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
        keyExtractor={(item) => item.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 6, gap: 8 }}
        ListHeaderComponent={
          <Pressable
            onPress={handleTakePhoto}
            className="items-center justify-center rounded-xl bg-surface-muted dark:bg-dark-surface-muted"
            style={{ width: THUMB_SIZE, height: THUMB_SIZE }}
          >
            <Icon name="photo_camera" size={28} color={colors.ink.secondary} />
          </Pressable>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => handleSelectPhoto(item.uri)}
            disabled={maxSelectable <= 0}
            style={{ opacity: maxSelectable <= 0 ? 0.4 : 1 }}
          >
            <Image
              source={{ uri: item.uri }}
              style={{ width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: 12 }}
              resizeMode="cover"
            />
          </Pressable>
        )}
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
