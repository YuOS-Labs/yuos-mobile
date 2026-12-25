import { makeMutable } from 'react-native-reanimated';

/** How far the chat list is drawn out beside a phone's screen, 0 to 1. The tab bar moves with it. */
export const drawer = makeMutable(0);

/** The part of the screen the chat list takes. */
export const DRAWER = 0.86;
