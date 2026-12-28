// Stands in for expo-sharing (14.x, the version that goes with Expo 54). It only
// records the calls: no share panel opens and no file is read.

/** What the app handed over as a file, in order: { uri, options }. */
export const sharedFiles = [];
export function reset() { sharedFiles.length = 0; }

export async function isAvailableAsync() { return true; }
/** As in the library, only the URI of a local file can be shared. */
export async function shareAsync(uri, options = {}) {
  if (typeof uri !== 'string' || !uri.startsWith('file:///')) throw new Error(`Only local file URLs are supported: ${uri}`);
  sharedFiles.push({ uri, options });
}
