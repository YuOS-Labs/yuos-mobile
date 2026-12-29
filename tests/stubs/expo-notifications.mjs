export async function requestPermissionsAsync() { return { granted: false }; }
export async function getDevicePushTokenAsync() { return { data: 'apns-token' }; }

// The notification the user tapped last. A test taps one with `tap(data)`.
import { useSyncExternalStore } from 'react';
let response = null;
const watchers = new Set();
const setResponse = (next) => { response = next; for (const changed of watchers) changed(); };
const watch = (changed) => { watchers.add(changed); return () => watchers.delete(changed); };
export const useLastNotificationResponse = () => useSyncExternalStore(watch, () => response);
export const clearLastNotificationResponse = () => setResponse(null);
/** The user taps a notification that carries `data`. */
export const tap = (data) => setResponse({ notification: { request: { content: { data } } } });
