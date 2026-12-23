import { useWindowDimensions } from 'react-native';

/** The narrowest window with room for panes side by side; an upright iPad mini is 744. */
const WIDE = 700;

/** Whether panes fit side by side. Follows the window, so also rotation and split view. */
export function useWide(): boolean {
  return useWindowDimensions().width >= WIDE;
}
