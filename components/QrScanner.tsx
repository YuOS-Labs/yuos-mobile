import { Modal, Pressable, View } from 'react-native';
import { CameraView } from 'expo-camera';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from './ui/Icon';

/** Full-screen QR scanner. `onScan` returns true once it accepted a code. */
export function QrScanner({
  visible,
  onClose,
  onScan,
}: {
  visible: boolean;
  onClose: () => void;
  onScan: (data: string) => boolean;
}) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider style={{ flex: 1 }}>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={visible ? ({ data }) => { if (onScan(data)) onClose(); } : undefined}
          />
          <View
            pointerEvents="none"
            style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}
          >
            <View style={{ width: 240, height: 240, borderRadius: 28, borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)' }} />
          </View>
          <SafeAreaView
            edges={['top']}
            pointerEvents="box-none"
            style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10, elevation: 10 }}
          >
            <Pressable
              onPress={onClose}
              hitSlop={12}
              style={{ margin: 16, alignSelf: 'flex-start' }}
              accessibilityRole="button"
              accessibilityLabel="Close scanner"
            >
              <Icon name="close" size={30} color="#FFFFFF" />
            </Pressable>
          </SafeAreaView>
        </View>
      </SafeAreaProvider>
    </Modal>
  );
}
