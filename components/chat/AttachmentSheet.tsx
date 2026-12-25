import { useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet } from 'react-native';
import ReAnimated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import * as MediaLibrary from 'expo-media-library';
import { SPRING } from '../../constants/motion';
import type { LibraryAsset } from '../../hooks/useImagePicker';
import { useThemeColors } from '../../hooks/useThemeColors';
import { Sheet, SheetRow } from '../ui/Sheet';
import { Appear, Tap, Tick, pop, shrink } from '../ui/motion';

const THUMB = 96;

/** A recent photo; one that is in the message steps back and carries a tick. */
function Photo({ asset, selected, disabled, onPress }: { asset: LibraryAsset; selected: boolean; disabled: boolean; onPress: () => void }) {
  const colors = useThemeColors();
  const chosen = useSharedValue(selected ? 1 : 0);
  useEffect(() => {
    chosen.value = withSpring(selected ? 1 : 0, SPRING.default);
  }, [selected, chosen]);
  const picture = useAnimatedStyle(() => ({ transform: [{ scale: 1 - 0.1 * chosen.value }] }));
  return (
    <Tap
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      disabled={disabled}
      haptic="none"
      style={{ opacity: disabled ? 0.4 : 1 }}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel="Photo"
    >
      <ReAnimated.View style={picture}>
        <Image source={{ uri: asset.uri }} style={{ width: THUMB, height: THUMB, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border.default }} contentFit="cover" recyclingKey={asset.id} />
      </ReAnimated.View>
      {selected && (
        <ReAnimated.View
          entering={pop()}
          exiting={shrink}
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            width: 26,
            height: 26,
            borderRadius: 13,
            borderWidth: 2.5,
            borderColor: colors.surface.raised,
            backgroundColor: colors.primary[500],
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Tick size={16} color="#FFFFFF" delay={90} />
        </ReAnimated.View>
      )}
    </Tap>
  );
}

/** What can go into a message: recent photos to pick at once, and the ways to everything else. */
export function AttachmentSheet({
  visible,
  onClose,
  onTakePhoto,
  onPickFromLibrary,
  onPickFiles,
  onToggleAsset,
  selectedAssets,
  maxSelectable,
}: {
  visible: boolean;
  onClose: () => void;
  onTakePhoto: () => void;
  onPickFromLibrary: () => void;
  onPickFiles: () => void;
  onToggleAsset: (asset: LibraryAsset) => void;
  selectedAssets: string[];
  maxSelectable: number;
}) {
  const [photos, setPhotos] = useState<LibraryAsset[]>([]);
  const next = useRef<() => void>(undefined);

  useEffect(() => {
    if (!visible) return;
    void (async () => {
      const { status } = await MediaLibrary.requestPermissionsAsync();
      if (status !== 'granted') return;
      const { assets } = await MediaLibrary.getAssetsAsync({
        first: 30,
        mediaType: 'photo',
        sortBy: [MediaLibrary.SortBy.creationTime],
      });
      setPhotos(assets.map(({ id, uri, width, height }) => ({ id, uri, width, height })));
    })();
  }, [visible]);

  const leaveFor = (action: () => void) => () => {
    next.current = action;
    onClose();
  };

  return (
    <Sheet
      open={visible}
      onClose={onClose}
      onGone={() => {
        next.current?.();
        next.current = undefined;
      }}
    >
      {photos.length > 0 && (
        <FlatList
          horizontal
          data={photos}
          extraData={selectedAssets}
          keyExtractor={(photo) => photo.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 8 }}
          renderItem={({ item, index }) => {
            const selected = selectedAssets.includes(item.id);
            return (
              <Appear index={Math.min(index, 5)}>
                <Photo asset={item} selected={selected} disabled={!selected && maxSelectable <= 0} onPress={() => onToggleAsset(item)} />
              </Appear>
            );
          }}
        />
      )}
      <SheetRow icon="photo_library" label="Photos" onPress={leaveFor(onPickFromLibrary)} />
      <SheetRow icon="photo_camera" label="Camera" onPress={leaveFor(onTakePhoto)} />
      <SheetRow icon="attach_file" label="Files" onPress={leaveFor(onPickFiles)} />
    </Sheet>
  );
}
