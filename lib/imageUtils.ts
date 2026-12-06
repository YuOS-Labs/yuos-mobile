/**
 * Utilities for converting image attachments to the format expected by the AI backend.
 * OneValet expects: { data: string (raw base64), media_type: string }
 */
import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import type { ImageAttachment } from '../hooks/useImagePicker';

export interface ImagePayload {
  data: string;
  media_type: string;
}

/**
 * Parse a data URI into raw base64 and media type.
 * e.g. "data:image/jpeg;base64,/9j/4AAQ..." → { data: "/9j/4AAQ...", media_type: "image/jpeg" }
 */
function parseDataUri(uri: string): ImagePayload | null {
  const match = uri.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) return null;
  return { data: match[2], media_type: match[1] };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Convert an ImageAttachment to the payload format expected by OneValet.
 * Handles both data URIs (web) and file:// URIs (mobile).
 */
export async function convertAttachment(att: ImageAttachment): Promise<ImagePayload | null> {
  console.log('[imageUtils] convertAttachment URI:', att.uri.slice(0, 80), 'mimeType:', att.mimeType, 'platform:', Platform.OS);
  try {
    // Data URI (web): parse out base64 and media type
    if (att.uri.startsWith('data:')) {
      console.log('[imageUtils] Matched: data URI');
      return parseDataUri(att.uri);
    }

    // File URI or absolute path (mobile): read via expo-file-system File API
    if (Platform.OS !== 'web') {
      const fileUri = att.uri.startsWith('/') ? `file://${att.uri}` : att.uri;
      console.log('[imageUtils] Reading file:', fileUri.slice(0, 80));
      const file = new File(fileUri);
      const bytes = await file.bytes();
      const base64 = bytesToBase64(bytes);
      console.log('[imageUtils] Read OK, base64 length:', base64.length);
      return {
        data: base64,
        media_type: att.mimeType || 'image/jpeg',
      };
    }

    // Blob URL or other URI — try fetch + blob conversion (web fallback)
    if (att.uri.startsWith('blob:') || att.uri.startsWith('http')) {
      console.log('[imageUtils] Matched: blob/http URI');
      const response = await fetch(att.uri);
      const blob = await response.blob();
      const base64 = await blobToBase64(blob);
      return {
        data: base64,
        media_type: att.mimeType || blob.type || 'image/jpeg',
      };
    }

    console.warn('[imageUtils] Unrecognized URI scheme:', att.uri.slice(0, 50));
    return null;
  } catch (err) {
    console.warn('[imageUtils] Failed to convert attachment:', att.uri.slice(0, 50), err);
    return null;
  }
}

/**
 * Convert multiple attachments, skipping any that fail.
 */
export async function convertAttachments(
  attachments: ImageAttachment[],
): Promise<ImagePayload[]> {
  console.log('[imageUtils] convertAttachments called with', attachments.length, 'attachments');
  const results = await Promise.all(attachments.map(convertAttachment));
  const filtered = results.filter((r): r is ImagePayload => r !== null);
  console.log('[imageUtils] convertAttachments result:', filtered.length, 'of', attachments.length, 'converted');
  return filtered;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUri = reader.result as string;
      const base64 = dataUri.split(',')[1];
      if (base64) resolve(base64);
      else reject(new Error('Failed to extract base64 from blob'));
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
