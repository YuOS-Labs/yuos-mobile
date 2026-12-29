import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { QrScanner } from '../QrScanner';
import { waitForActive } from './waitForActive';

/** Permission requests and the scanner's delayed dismissal may outlive this visit to the form. */
export function usePairingScanner(onScan: (raw: string) => void, onError: (message: string) => void) {
  const [, requestPermission] = useCameraPermissions({ get: false });
  const current = useRef<{ controller: AbortController; requesting: boolean; raw?: string } | null>(null);
  const [opening, setOpening] = useState(false);
  const [camera, setCamera] = useState<AbortController | null>(null);

  const requestingPermission = useCallback(() => current.current?.requesting === true, []);
  const abort = useCallback(() => {
    current.current?.controller.abort();
    current.current = null;
  }, []);
  useLayoutEffect(() => abort, [abort]);

  const stop = useCallback(() => {
    abort();
    setOpening(false);
    setCamera(null);
  }, [abort]);

  const start = async () => {
    if (current.current) return;
    const scan = { controller: new AbortController(), requesting: true };
    current.current = scan;
    setOpening(true);
    onError('');
    try {
      const { granted } = await requestPermission();
      scan.requesting = false;
      await waitForActive(scan.controller.signal);
      if (current.current !== scan) return;
      // Some native camera implementations don't expose an availability check.
      const available = granted && (await CameraView.isAvailableAsync?.().catch(() => true)) !== false;
      if (available) {
        if (current.current !== scan) return;
        setOpening(false);
        setCamera(scan.controller);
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
        if (scan?.controller !== camera || scan.raw !== undefined) return false;
        scan.raw = raw;
        return true;
      }}
      onClose={() => {
        const scan = current.current;
        if (scan?.controller !== camera) return;
        stop();
        if (scan.raw !== undefined) onScan(scan.raw);
      }}
    />
  );
  return { start, stop, opening, scanner, requestingPermission };
}
