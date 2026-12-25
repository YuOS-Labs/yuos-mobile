/** Pages side by side to swipe through, each as wide as the view. */
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { FlatList, View } from 'react-native';

export function Pager({
  width,
  page,
  count,
  onPage,
  children,
}: {
  width: number;
  /** The one in front. */
  page: number;
  count: number;
  onPage: (page: number) => void;
  children: (page: number) => ReactNode;
}) {
  const list = useRef<FlatList<number>>(null);
  const front = useRef(page);
  const pages = useMemo(() => Array.from({ length: count }, (_, index) => index), [count]);

  useEffect(() => {
    const beside = Math.abs(front.current - page) === 1;
    if (front.current !== page) list.current?.scrollToOffset({ offset: page * width, animated: beside });
    front.current = page;
  }, [page, width]);

  return (
    <FlatList
      ref={list}
      horizontal
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      data={pages}
      keyExtractor={String}
      getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
      initialScrollIndex={page}
      initialNumToRender={1}
      maxToRenderPerBatch={2}
      windowSize={3}
      scrollEventThrottle={16}
      onScroll={({ nativeEvent }) => {
        const at = nativeEvent.contentOffset.x / width;
        const next = Math.round(at);
        if (next === front.current || Math.abs(at - next) > 0.01) return;
        front.current = next;
        onPage(next);
      }}
      renderItem={({ item }) => <View style={{ width, flex: 1 }}>{children(item)}</View>}
    />
  );
}
