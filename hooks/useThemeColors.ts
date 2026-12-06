import { useColorScheme } from 'nativewind';
import { getThemeColors } from '../constants/colors';

/**
 * Returns the color palette for the current color scheme.
 * Use for JS-side color values (icon color props, trackColor, etc.).
 *
 * For Tailwind className usage, use dark: prefix instead:
 *   bg-surface dark:bg-dark-surface
 *   text-ink dark:text-dark-ink
 */
export function useThemeColors() {
  const { colorScheme } = useColorScheme();
  return getThemeColors(colorScheme);
}
