import { Modal, Pressable, View, Image, Text, Platform } from 'react-native';
import { Icon, type IconName } from '../ui/Icon';
import { useState } from 'react';

interface ImageViewerProps {
  images: { uri: string }[];
  initialIndex: number;
  visible: boolean;
  onClose: () => void;
  onLocate?: (index: number) => void;
}

export function ImageViewer({ images, initialIndex, visible, onClose }: ImageViewerProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const image = images[currentIndex];

  if (!visible || !image) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center' }}>
        {/* Close button */}
        <Pressable
          onPress={onClose}
          style={{ position: 'absolute', top: 40, right: 20, zIndex: 10, padding: 8 }}
        >
          <Icon name="close" size={28} color="#fff" />
        </Pressable>

        {/* Navigation arrows */}
        {currentIndex > 0 && (
          <Pressable
            onPress={() => setCurrentIndex((i) => i - 1)}
            style={{ position: 'absolute', left: 16, zIndex: 10, padding: 12 }}
          >
            <Icon name="chevron_left" size={36} color="#fff" />
          </Pressable>
        )}
        {currentIndex < images.length - 1 && (
          <Pressable
            onPress={() => setCurrentIndex((i) => i + 1)}
            style={{ position: 'absolute', right: 16, zIndex: 10, padding: 12 }}
          >
            <Icon name="chevron_right" size={36} color="#fff" />
          </Pressable>
        )}

        {/* Image */}
        <Image
          source={{ uri: image.uri }}
          style={{ width: '90%', height: '80%' }}
          resizeMode="contain"
        />

        {/* Footer */}
        <View style={{ position: 'absolute', bottom: 40, flexDirection: 'row', gap: 12 }}>
          <Pressable
            onPress={() => window.open(image.uri, '_blank')}
            style={{
              width: 44, height: 44, borderRadius: 22,
              backgroundColor: 'rgba(255,255,255,0.2)',
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            <Icon name="download" size={22} color="#fff" />
          </Pressable>
          {images.length > 1 && (
            <Text style={{ color: '#fff', alignSelf: 'center', fontSize: 14 }}>
              {currentIndex + 1} / {images.length}
            </Text>
          )}
        </View>
      </View>
    </Modal>
  );
}
