import { useState, useCallback } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Alert, Platform } from 'react-native';
import { useToastStore } from '../stores/toastStore';

export interface ImageAttachment {
  uri: string;
  width: number;
  height: number;
  type: 'image';
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  /** Photo-library asset this image was converted from. */
  assetId?: string;
}

/** A photo-library asset; its `ph://` URI is the original, often HEIC. */
export interface LibraryAsset {
  id: string;
  uri: string;
  width: number;
  height: number;
}

const MAX_ATTACHMENTS = 4;
const MAX_SIDE = 2048;

async function toJpeg(asset: LibraryAsset) {
  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > MAX_SIDE) {
    context.resize(asset.width >= asset.height ? { width: MAX_SIDE } : { height: MAX_SIDE });
  }
  const image = await context.renderAsync();
  return image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
}

function assetsToAttachments(assets: ImagePicker.ImagePickerAsset[]): ImageAttachment[] {
  return assets.map((asset) => ({
    uri: asset.uri,
    width: asset.width,
    height: asset.height,
    type: 'image' as const,
    fileName: asset.fileName ?? undefined,
    fileSize: asset.fileSize ?? undefined,
    mimeType: asset.mimeType ?? undefined,
  }));
}

export function useImagePicker() {
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);

  const addAttachments = useCallback((newItems: ImageAttachment[]) => {
    setAttachments((prev) => [...prev, ...newItems].slice(0, MAX_ATTACHMENTS));
  }, []);

  const pickFromLibrary = useCallback(async () => {
    if (Platform.OS !== 'web') {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Please allow access to your photo library to attach images.');
        return;
      }
    }

    const remaining = MAX_ATTACHMENTS - attachments.length;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: remaining,
      quality: 0.8,
      exif: false,
    });

    if (result.canceled || result.assets.length === 0) return;
    addAttachments(assetsToAttachments(result.assets));
  }, [attachments.length, addAttachments]);

  const takePhoto = useCallback(async () => {
    if (Platform.OS === 'web') {
      // Web doesn't support camera capture, fall back to library
      await pickFromLibrary();
      return;
    }

    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission needed', 'Please allow camera access to take photos.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.8,
      exif: false,
    });

    if (result.canceled || result.assets.length === 0) return;
    addAttachments(assetsToAttachments(result.assets));
  }, [pickFromLibrary, addAttachments]);

  const pickImages = useCallback(async () => {
    if (attachments.length >= MAX_ATTACHMENTS) {
      Alert.alert('Limit reached', `You can attach up to ${MAX_ATTACHMENTS} images.`);
      return;
    }

    if (Platform.OS === 'web') {
      await pickFromLibrary();
    }
    // On native, the AttachmentSheet handles the UI — no ActionSheet needed
  }, [attachments.length, pickFromLibrary]);

  /** Adds a library photo as a JPEG, or removes it when it is already attached. */
  const toggleAsset = useCallback(async (asset: LibraryAsset) => {
    if (attachments.some((a) => a.assetId === asset.id)) {
      setAttachments((prev) => prev.filter((a) => a.assetId !== asset.id));
      return;
    }
    // Shown from the library at once; sendable once converted.
    addAttachments([{ uri: asset.uri, width: asset.width, height: asset.height, type: 'image', assetId: asset.id }]);
    try {
      const jpeg = await toJpeg(asset);
      setAttachments((prev) => prev.map((a) => (a.assetId === asset.id
        ? { ...a, uri: jpeg.uri, width: jpeg.width, height: jpeg.height, mimeType: 'image/jpeg' }
        : a)));
    } catch {
      setAttachments((prev) => prev.filter((a) => a.assetId !== asset.id));
      useToastStore.getState().show('Could not load this photo.', 'error');
    }
  }, [attachments, addAttachments]);

  const removeAttachment = useCallback((uri: string) => {
    setAttachments((prev) => prev.filter((a) => a.uri !== uri));
  }, []);

  const clearAttachments = useCallback(() => {
    setAttachments([]);
  }, []);

  return {
    attachments,
    pickImages,
    takePhoto,
    pickFromLibrary,
    toggleAsset,
    removeAttachment,
    clearAttachments,
    hasAttachments: attachments.length > 0,
    converting: attachments.some((a) => a.uri.startsWith('ph://')),
    canAddMore: attachments.length < MAX_ATTACHMENTS,
    remaining: MAX_ATTACHMENTS - attachments.length,
  };
}
