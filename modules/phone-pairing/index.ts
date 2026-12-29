import { requireOptionalNativeModule, type SharedObjectType } from 'expo';

type PhoneSocketEvents = {
  open(): void;
  message(data: Uint8Array): void;
  /** Sent once, also after close(). 1006 means the socket failed; `reason` then describes the error. */
  closed(code: number, reason: string): void;
};

/** A binary WebSocket to `ws://<private IPv4>:<port>` or a `wss://` URL. Redirects are never followed. */
export interface PhoneSocket extends SharedObjectType<PhoneSocketEvents> {
  start(): void;
  send(data: Uint8Array): void;
  close(): void;
}

interface PhonePairingModule {
  PhoneSocket: new (url: string) => PhoneSocket;
}

/** Android only. iOS uses React Native's WebSocket, which allows local ws:// and follows no redirects. */
export default requireOptionalNativeModule<PhonePairingModule>('PhonePairing');
