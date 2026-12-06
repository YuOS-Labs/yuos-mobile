/**
 * Clipboard utility — uses React Native's built-in Clipboard API.
 * No native module dependency (works in Expo Go).
 */
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

// Use the deprecated but universally available RN Clipboard
// rather than expo-clipboard which requires a native rebuild.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Clipboard } = require('react-native');

export function copyToClipboard(text: string) {
  if (!text) return;
  Clipboard.setString(text);
  if (Platform.OS === 'ios') {
    Haptics.selectionAsync().catch(() => {});
  }
}
