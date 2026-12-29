import { AppState } from 'react-native';

/** A system prompt may finish before the app resumes. The caller aborts on departure
 * and checks the attempt again before opening the camera or handing off a result. */
export function waitForActive(signal: AbortSignal) {
  if (signal.aborted || AppState.currentState === 'active') return;
  return new Promise<void>((resolve) => {
    const finish = () => {
      subscription.remove();
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') finish();
    });
    signal.addEventListener('abort', finish);
  });
}
