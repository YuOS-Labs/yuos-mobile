/** Full-screen images: swipe between them, pinch or double-tap to zoom, pull down to close. */
import { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Pressable,
  Alert,
  FlatList,
  Modal,
  Platform,
  ActivityIndicator,
  StatusBar,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../ui/Icon';
import * as MediaLibrary from 'expo-media-library';
import { File, Paths } from 'expo-file-system';

const MAX_ZOOM = 5;
const DOUBLE_TAP_ZOOM = 2.5;
const CLOSE_DISTANCE = 120;

interface ImageViewerProps {
  images: { uri: string }[];
  initialIndex: number;
  visible: boolean;
  onClose: () => void;
}

function ZoomableImage({
  uri,
  width,
  height,
  zoomed,
  onZoom,
  onClose,
}: {
  uri: string;
  width: number;
  height: number;
  zoomed: boolean;
  onZoom: (zoomed: boolean) => void;
  onClose: () => void;
}) {
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const start = useSharedValue({ scale: 1, x: 0, y: 0 });

  const begin = () => {
    'worklet';
    start.value = { scale: scale.value, x: x.value, y: y.value };
  };
  /** Moves the image, keeping it over the screen. */
  const move = (toX: number, toY: number) => {
    'worklet';
    const maxX = ((scale.value - 1) * width) / 2;
    const maxY = ((scale.value - 1) * height) / 2;
    x.value = Math.min(maxX, Math.max(-maxX, toX));
    y.value = Math.min(maxY, Math.max(-maxY, toY));
  };
  const zoomTo = (value: number) => {
    'worklet';
    scale.value = withTiming(value);
    x.value = withTiming(0);
    y.value = withTiming(0);
    runOnJS(onZoom)(value > 1);
  };

  const pinch = Gesture.Pinch()
    .onStart(begin)
    .onUpdate((e) => {
      scale.value = Math.min(MAX_ZOOM, Math.max(1, start.value.scale * e.scale));
      move(start.value.x, start.value.y);
    })
    .onEnd(() => runOnJS(onZoom)(scale.value > 1));
  const drag = Gesture.Pan()
    .enabled(zoomed)
    .onStart(begin)
    .onUpdate((e) => move(start.value.x + e.translationX, start.value.y + e.translationY));
  const pull = Gesture.Pan()
    .enabled(!zoomed)
    .maxPointers(1)
    .activeOffsetY(16)
    .failOffsetX([-16, 16])
    .onUpdate((e) => { y.value = Math.max(0, e.translationY); })
    .onEnd((e) => {
      if (e.translationY > CLOSE_DISTANCE) runOnJS(onClose)();
      else y.value = withTiming(0);
    });
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => zoomTo(scale.value > 1 ? 1 : DOUBLE_TAP_ZOOM));

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={Gesture.Race(doubleTap, Gesture.Simultaneous(pinch, drag), pull)}>
      <Animated.View style={[{ width, height }, style]}>
        <Image source={{ uri }} style={{ flex: 1 }} contentFit="contain" cachePolicy="memory-disk" />
      </Animated.View>
    </GestureDetector>
  );
}

export function ImageViewer({ images, initialIndex, visible, onClose }: ImageViewerProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [saving, setSaving] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const index = useRef(initialIndex);

  // The list below starts over, unzoomed, when the window changes size.
  useEffect(() => setZoomed(false), [width]);

  const saveCurrentImage = useCallback(async () => {
    const uri = images[index.current]?.uri;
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

  const button = (icon: IconName, label: string, onPress: () => void, busy = false) => (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={{
        width: 44, height: 44, borderRadius: 22,
        backgroundColor: 'rgba(0,0,0,0.45)',
        alignItems: 'center', justifyContent: 'center',
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {busy ? <ActivityIndicator color="#fff" size="small" /> : <Icon name={icon} size={22} color="#fff" />}
    </Pressable>
  );

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar barStyle="light-content" />
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#000' }}>
        <FlatList
          key={width}
          data={images}
          keyExtractor={(image) => image.uri}
          horizontal
          pagingEnabled
          scrollEnabled={!zoomed}
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={index.current}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={(e) => { index.current = Math.round(e.nativeEvent.contentOffset.x / width); }}
          renderItem={({ item }) => (
            <ZoomableImage
              uri={item.uri}
              width={width}
              height={height}
              zoomed={zoomed}
              onZoom={setZoomed}
              onClose={onClose}
            />
          )}
        />
        <View style={{ position: 'absolute', top: insets.top + 8, right: 20 }}>
          {button('close', 'Close', onClose)}
        </View>
        <View style={{ position: 'absolute', bottom: insets.bottom + 16, right: 20 }}>
          {button('download', 'Save image', saveCurrentImage, saving)}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}
