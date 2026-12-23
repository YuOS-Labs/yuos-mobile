import { useRef, type ReactNode } from 'react';
import { View } from 'react-native';
import { router, useSegments, type Href } from 'expo-router';
import { useWide } from '../../hooks/useWide';

/** A list that stays on the left of a tablet, with a hairline to the content beside it. */
export function Pane({ children }: { children: ReactNode }) {
  return (
    <View
      className="border-r border-glass-hairline bg-surface-page dark:border-dark-glass-hairline dark:bg-dark-surface-page"
      style={{ width: 320 }}
    >
      {children}
    </View>
  );
}

/**
 * A tab's stack. On a tablet `pane`, if there is one, stays on the left and
 * the pages it opens take the space beside it. The stack keeps its place in
 * the tree either way, so rotating or resizing never loses the open page.
 */
export function SplitView({ pane, children }: { pane: ReactNode; children: ReactNode }) {
  const wide = useWide();
  return (
    <View className="flex-1 flex-row bg-surface-page dark:bg-dark-surface-page">
      {wide && pane ? <Pane>{pane}</Pane> : null}
      <View className="flex-1">{children}</View>
    </View>
  );
}

/** The page open in `tab`'s stack, remembered while another tab is in front. */
export function useOpenPage(tab: 'today' | 'settings'): string | undefined {
  const segments = useSegments() as string[];
  const page = useRef<string>(undefined);
  if (segments[1] === tab) page.current = segments[2];
  return page.current;
}

/** Opens a page from a tab's list, in place of the one open beside the list. */
export function openPage(href: Href) {
  if (router.canDismiss()) router.dismissAll();
  router.push(href);
}
