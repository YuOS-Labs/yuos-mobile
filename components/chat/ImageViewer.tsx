import { useState, useCallback, useRef } from 'react';
import {
  View,
  Pressable,
  Alert,
  Platform,
  ActivityIndicator,
  StatusBar,
} from 'react-native';
import ImageView from 'react-native-image-viewing';
import { Icon, type IconName } from '../ui/Icon';
import * as MediaLibrary from 'expo-media-library';
import { File, Paths } from 'expo-file-system';

interface ImageViewerProps {
  images: { uri: string }[];
  initialIndex: number;
  visible: boolean;
  onClose: () => void;
  onLocate?: (index: number) => void;
}

export function ImageViewer({ images, initialIndex, visible, onClose, onLocate }: ImageViewerProps) {
  const [saving, setSaving] = useState(false);
  const currentIndexRef = useRef(initialIndex);

  const saveCurrentImage = useCallback(async () => {
    const uri = images[currentIndexRef.current]?.uri;
    if (!uri) return;

    if (Platform.OS === 'web') { window.open(uri, '_blank'); return; }

    setSaving(true);
    try {
      const { status } = await MediaLibrary.requestPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Please allow photo library access to save images.');
        return;
      }

      let localUri = uri;
      if (uri.startsWith('http')) {
        const ext = uri.match(/\.(jpg|jpeg|png|gif|webp)/i)?.[0] || '.jpg';
        const destPath = `${Paths.cache.uri}/yu_save_${Date.now()}${ext}`;
        const dest = new File(destPath);
        const response = await fetch(uri);
        const blob = await response.blob();
        const buffer: ArrayBuffer = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = reject;
          reader.readAsArrayBuffer(blob);
        });
        await dest.write(new Uint8Array(buffer));
        localUri = destPath;
      }

      await MediaLibrary.saveToLibraryAsync(localUri);
      Alert.alert('Saved', 'Image saved to your photo library.');
    } catch (err) {
      console.warn('[ImageViewer] Save failed:', err);
      Alert.alert('Error', 'Failed to save image.');
    } finally {
      setSaving(false);
    }
  }, [images]);

  const handleLocate = useCallback(() => {
    onClose();
    onLocate?.(currentIndexRef.current);
  }, [onClose, onLocate]);

  const FooterComponent = useCallback(() => (
    <View style={{
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 12,
      paddingHorizontal: 24,
      paddingBottom: 50,
    }}>
      <Pressable
        onPress={saveCurrentImage}
        disabled={saving}
        style={{
          width: 44, height: 44, borderRadius: 22,
          backgroundColor: 'rgba(255,255,255,0.2)',
          alignItems: 'center', justifyContent: 'center',
        }}
      >
        {saving ? (
          <ActivityIndicator color="#fff" size="small" />
        ) : (
          <Icon name="download" size={22} color="#fff" />
        )}
      </Pressable>
      {onLocate && (
        <Pressable
          onPress={handleLocate}
          style={{
            width: 44, height: 44, borderRadius: 22,
            backgroundColor: 'rgba(255,255,255,0.2)',
            alignItems: 'center', justifyContent: 'center',
          }}
        >
          <Icon name="chat" size={20} color="#fff" />
        </Pressable>
      )}
    </View>
  ), [saving, saveCurrentImage, handleLocate, onLocate]);

  return (
    <>
      <StatusBar barStyle={visible ? 'light-content' : 'dark-content'} />
      <ImageView
        images={images}
        imageIndex={initialIndex}
        visible={visible}
        onRequestClose={onClose}
        onImageIndexChange={(idx) => { currentIndexRef.current = idx; }}
        swipeToCloseEnabled
        doubleTapToZoomEnabled
        FooterComponent={FooterComponent}
      />
    </>
  );
}
