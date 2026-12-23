import { useColorScheme } from 'nativewind';

/** The Notes accent, the same as on the computer. */
export function useGold() {
  const { colorScheme } = useColorScheme();
  return colorScheme === 'dark'
    ? { solid: '#F2BD1D', ink: '#F5C842', soft: '#3A3013' }
    : { solid: '#E3A900', ink: '#9C7000', soft: '#FDF1C9' };
}
