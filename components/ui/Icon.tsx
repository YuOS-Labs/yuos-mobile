import createIconSet from '@expo/vector-icons/createIconSet';
import glyphMap from '../../assets/fonts/material-symbols.json';

export const Icon = createIconSet(glyphMap, 'MaterialSymbolsRounded', require('../../assets/fonts/MaterialSymbolsRounded.ttf'));

export type IconName = keyof typeof glyphMap;
