import { useState, useCallback } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { Alert, Platform } from 'react-native';

export interface ImageAttachment {
  uri: string;
  width: number;
  height: number;
  type: 'image';
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
}

const MAX_ATTACHMENTS = 4;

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

  const addByUri = useCallback((uri: string) => {
    addAttachments([{
      uri,
      width: 0,
      height: 0,
      type: 'image' as const,
    }]);
  }, [addAttachments]);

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
    addByUri,
    removeAttachment,
    clearAttachments,
    hasAttachments: attachments.length > 0,
    canAddMore: attachments.length < MAX_ATTACHMENTS,
    remaining: MAX_ATTACHMENTS - attachments.length,
  };
}
