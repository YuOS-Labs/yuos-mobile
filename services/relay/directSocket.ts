import { Platform } from 'react-native';
import PhonePairing from '../../modules/phone-pairing';

/** The parts of WebSocket a connection uses. */
export interface RelaySocket {
  binaryType: string;
  onopen: ((event: any) => void) | null;
  onmessage: ((event: any) => void) | null;
  onclose: ((event: any) => void) | null;
  send(data: Uint8Array): void;
  close(): void;
}

/** Android needs its own socket: React Native's refuses ws:// in release builds and follows redirects. */
export const needsNativeSocket = () => Platform.OS === 'android';

/** Opens `ws://<private IPv4>:<port>` or a `wss://` URL. Null when this build lacks the module. */
export function openNativeSocket(url: string): RelaySocket | null {
  if (!PhonePairing) return null;
  const native = new PhonePairing.PhoneSocket(url);
  let ended = false;
  // Reports the end once and drops the listeners, so nothing arrives after a timeout or cancellation.
  const end = (code: number, reason: string) => {
    if (ended) return;
    ended = true;
    for (const subscription of subscriptions) subscription.remove();
    socket.onclose?.({ code, reason });
  };
  const socket: RelaySocket = {
    binaryType: 'arraybuffer',
    onopen: null,
    onmessage: null,
    onclose: null,
    send: (data) => { if (!ended) native.send(data); },
    close: () => {
      if (ended) return;
      native.close();
      end(1000, '');
    },
  };
  const subscriptions = [
    native.addListener('open', () => { if (!ended) socket.onopen?.({}); }),
    native.addListener('message', (data) => { if (!ended) socket.onmessage?.({ data }); }),
    native.addListener('closed', end),
  ];
  native.start();
  return socket;
}
