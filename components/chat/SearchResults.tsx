import { useMemo } from 'react';
import { FlatList, StyleSheet, Text } from 'react-native';
import ReAnimated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DURATION } from '../../constants/motion';
import { useThemeColors } from '../../hooks/useThemeColors';
import { when } from '../../lib/when';
import type { Message } from '../../types';
import { TOP_BAR } from '../layout/Page';
import { Appear, Tap } from '../ui/motion';

/** How much of a message is shown before what was looked for. */
const LEAD = 40;

/** How a message reads once its markdown is drawn. */
const plain = (content: string) =>
  content
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/```\w*|^\s*(?:#{1,6}|>|[-*+])\s+|\*{1,2}|`/gm, '')
    .replace(/\s+/g, ' ');

/** The messages with `query` in them, newest first, over the conversation. */
export function SearchResults({ query, messages, author, onOpen }: {
  query: string;
  messages: Message[];
  author: string;
  onOpen: (id: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const wanted = query.trim().toLowerCase();
  const texts = useMemo(
    () => messages.map((message) => ({ message, text: plain(message.content) })).reverse(),
    [messages],
  );
  const found = useMemo(
    () => (wanted ? texts.filter(({ text }) => text.toLowerCase().includes(wanted)) : []),
    [wanted, texts],
  );
  return (
    <ReAnimated.View
      entering={FadeIn.duration(DURATION.base)}
      exiting={FadeOut.duration(DURATION.fast)}
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface.page }]}
    >
      <FlatList
        data={found}
        keyExtractor={({ message }) => message.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{ width: '100%', maxWidth: 768, alignSelf: 'center', paddingTop: insets.top + TOP_BAR + 8, paddingBottom: 24 }}
        ListEmptyComponent={
          wanted ? <Text className="px-gutter py-3 text-row text-ink-muted dark:text-dark-ink-muted">No results</Text> : null
        }
        renderItem={({ item: { message, text }, index }) => {
          const at = text.toLowerCase().indexOf(wanted);
          const from = Math.max(0, at - LEAD);
          return (
            <Appear index={Math.min(index, 8)}>
              <Tap onPress={() => onOpen(message.id)} haptic="none" scaleTo={0.98} style={{ paddingHorizontal: 26, paddingVertical: 12 }}>
                <Text className="text-caption text-ink-muted dark:text-dark-ink-muted">
                  {message.role === 'user' ? 'You' : author}
                  {' · '}
                  {when(new Date(message.timestamp))}
                </Text>
                <Text className="mt-1 text-row text-ink-secondary dark:text-dark-ink-secondary" numberOfLines={2}>
                  {from > 0 ? '…' : ''}
                  {text.slice(from, at)}
                  <Text className="font-semibold text-primary-600 dark:text-dark-primary-500">{text.slice(at, at + wanted.length)}</Text>
                  {text.slice(at + wanted.length, at + 200)}
                </Text>
              </Tap>
            </Appear>
          );
        }}
      />
    </ReAnimated.View>
  );
}
