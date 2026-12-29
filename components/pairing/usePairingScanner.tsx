import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { QrScanner } from '../QrScanner';

/** Permission requests and the scanner's delayed dismissal may outlive this visit to the form. */
export function usePairingScanner(onScan: (raw: string) => void, onError: (message: string) => void) {
  const [, requestPermission] = useCameraPermissions({ get: false });
  const current = useRef<{ id: symbol; raw?: string } | null>(null);
  const [opening, setOpening] = useState(false);
  const [camera, setCamera] = useState<symbol | null>(null);

  const stop = useCallback(() => {
    current.current = null;
    setOpening(false);
    setCamera(null);
  }, []);

  useLayoutEffect(() => () => { current.current = null; }, []);

  const start = async () => {
    if (current.current) return;
    const scan = { id: Symbol() };
    current.current = scan;
    setOpening(true);
    onError('');
    try {
      const { granted } = await requestPermission();
      if (current.current !== scan) return;
      // Some native camera implementations don't expose an availability check.
      const available = granted && (await CameraView.isAvailableAsync?.().catch(() => true)) !== false;
      if (available) {
        if (current.current !== scan) return;
        setOpening(false);
        setCamera(scan.id);
        return;
      }
    } catch {
      // The manual form is available even on devices without a camera.
    }
    if (current.current === scan) {
      stop();
      onError('Camera unavailable. Allow camera access or enter the server address and pairing code.');
    }
  };

  const scanner = camera && (
    <QrScanner
      visible
      onScan={(raw) => {
        const scan = current.current;
        if (scan?.id !== camera || scan.raw !== undefined) return false;
        scan.raw = raw;
        return true;
      }}
      onClose={() => {
        const scan = current.current;
        if (scan?.id !== camera) return;
        stop();
        if (scan.raw !== undefined) onScan(scan.raw);
      }}
    />
  );
  return { start, stop, opening, scanner };
}
