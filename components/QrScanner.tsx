import { useEffect, useState } from 'react';
import { Modal, StatusBar, StyleSheet, View } from 'react-native';
import { CameraView } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import ReAnimated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { SPRING } from '../constants/motion';
import { Icon } from './ui/Icon';
import { Tap } from './ui/motion';

const FRAME = 244;
const RADIUS = 34;
/** Wide enough for the dimmed border of the frame to reach every corner of the screen. */
const AROUND = 1200;

/** The corners of the frame, breathing until a code is `caught`. */
function Corners({ caught }: { caught: boolean }) {
  const breath = useSharedValue(0);
  const snap = useSharedValue(0);
  useEffect(() => {
    breath.value = withRepeat(withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [breath]);
  useEffect(() => {
    snap.value = withSpring(caught ? 1 : 0, SPRING.pop);
  }, [caught, snap]);
  const style = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.04 * breath.value * (1 - snap.value) - 0.12 * snap.value }],
  }));
  return (
    <ReAnimated.View style={style}>
      {[0, 90, 180, 270].map((turn) => (
        <Svg key={turn} width={FRAME} height={FRAME} style={[turn > 0 && StyleSheet.absoluteFill, { transform: [{ rotate: `${turn}deg` }] }]}>
          <Path d={`M2 ${RADIUS + 26}V${RADIUS + 2}A${RADIUS} ${RADIUS} 0 0 1 ${RADIUS + 2} 2H${RADIUS + 26}`} stroke="#FFF" strokeWidth={4} strokeLinecap="round" fill="none" />
        </Svg>
      ))}
    </ReAnimated.View>
  );
}

/** Full-screen QR scanner. `onScan` returns true once it accepted a code. */
export function QrScanner({ visible, onClose, onScan }: {
  visible: boolean;
  onClose: () => void;
  onScan: (data: string) => boolean;
}) {
  const [caught, setCaught] = useState(false);
  const read = ({ data }: { data: string }) => {
    if (!onScan(data)) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setCaught(true);
    setTimeout(() => {
      setCaught(false);
      onClose();
    }, 280);
  };
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider style={{ flex: 1, backgroundColor: '#000' }}>
        <StatusBar barStyle="light-content" animated />
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={visible && !caught ? read : undefined}
        />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }]}>
          <View
            style={{
              position: 'absolute',
              width: FRAME + AROUND * 2,
              height: FRAME + AROUND * 2,
              borderWidth: AROUND,
              borderRadius: AROUND + RADIUS,
              borderColor: 'rgba(0,0,0,0.5)',
              overflow: 'hidden',
            }}
          />
          <Corners caught={caught} />
        </View>
        <SafeAreaView edges={['top']} pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0 }}>
          <Tap
            onPress={onClose}
            scaleTo={0.9}
            hitSlop={10}
            accessibilityLabel="Close scanner"
            style={{ margin: 16, width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' }}
          >
            <Icon name="close" size={24} color="#FFF" />
          </Tap>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}
