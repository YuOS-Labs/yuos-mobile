import { Platform } from 'react-native';
import PhonePairing from '../../modules/phone-pairing';
import { RelayError, type RelaySocket } from './transport';

/**
 * Opens a WebSocket straight to a computer. Release builds of Android refuse ws:// in React Native's
 * client, and that client follows redirects, so Android uses its own socket for both schemes.
 */
export function openDirectSocket(url: string): RelaySocket {
  if (Platform.OS !== 'android') return new WebSocket(url);
  if (!PhonePairing) throw new RelayError('app_update_required');

  const native = new PhonePairing.PhoneSocket(url);
  const socket: RelaySocket = {
    binaryType: 'arraybuffer',
    onopen: null,
    onmessage: null,
    onclose: null,
    send: (data) => native.send(data),
    close: () => native.close(),
  };
  native.addListener('open', () => socket.onopen?.({}));
  native.addListener('message', (data) => socket.onmessage?.({ data }));
  native.addListener('closed', (code, reason) => socket.onclose?.({ code, reason }));
  native.start();
  return socket;
}
